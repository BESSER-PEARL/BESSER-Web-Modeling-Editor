import React, { useCallback, useEffect, useRef, useState } from "react"
import { CANVAS, DROPS, DropElementConfig, ZINDEX } from "@/constants"
import { DropNodeData } from "@/types"
import { createPortal } from "react-dom"
import { useReactFlow, useStoreApi, type Node } from "@xyflow/react"
import {
  generateUUID,
  getPositionOnCanvas,
  isParentNodeType,
  resizeAllParents,
} from "@/utils"
import {
  canDropIntoParent,
  clampIntoLaneBody,
  requiresParent,
} from "@/utils/bpmnConstraints"
import { POOL_HEADER_WIDTH, stackPoolLanes } from "@/hooks/useSwimlaneLayout"
import { useDiagramStore, useDiagramStoreApi } from "@/store/context"
import type { DiagramStore } from "@/store/diagramStore"
import { useShallow } from "zustand/shallow"
import { log } from "../logger"
import { translate, useTranslation } from "@/i18n"
import { Locale } from "@/typings"
import { createNewNodeDataWithNewIds } from "@/utils/copyPasteUtils"
import {
  withNumberedPaletteName,
  withUniqueNNName,
} from "@/utils/elementNaming"
import { withMandatoryNNDefaults } from "@/utils/nnMandatoryDefaults"
import { orderParentsFirst } from "@/utils/bpmnContainment"
import { clearOfOverlays, revealShift } from "@/utils/fitViewport"

/**
 * Wire a lane just appended to `nodes` into its pool. The pool's first lane
 * adopts the pool's direct children (as BPMNPoolEditPopover's "add lane");
 * the lanes are re-stacked, and the array is re-ordered parents-first: the
 * lane comes after the children it adopted, and React Flow drops a child
 * listed before its parent out of the container on the next interaction.
 */
export function insertLaneIntoPool(
  nodes: Node[],
  laneId: string,
  poolId: string
): Node[] {
  const hadLanes = nodes.some(
    (n) => n.parentId === poolId && n.type === "bpmnSwimlane" && n.id !== laneId
  )
  const adopted = hadLanes
    ? nodes
    : nodes.map((n) =>
        n.parentId === poolId && n.id !== laneId
          ? {
              ...n,
              parentId: laneId,
              position: clampIntoLaneBody(
                { x: n.position.x - POOL_HEADER_WIDTH, y: n.position.y },
                "bpmnSwimlane"
              ),
            }
          : n
      )
  return orderParentsFirst(stackPoolLanes(adopted, poolId))
}

/* ========================================================================
   Utility functions to manage page scrolling during dragging
   ======================================================================== */
const disableScroll = () => {
  document.body.style.overflow = "hidden"
  document.body.style.touchAction = "none"
}

const enableScroll = () => {
  document.body.style.overflow = ""
  document.body.style.touchAction = ""
}

/* ========================================================================
   Palette template row re-iding
   ======================================================================== */
/**
 * Clone a palette entry's `defaultData` and assign fresh ids to every
 * template row in every id-bearing list -- `methods` (and their
 * `parameters`) / `attributes` / `bodies` / `fallbackBodies` /
 * `training_phrases` / `entity_slots` / `oclConstraints` / ... (upstream
 * Apollon `instantiatePaletteData`, shared with paste via
 * `remintNestedChildIds`). Row ids become top-level v3 element ids when
 * the modeling agent converts the model to v3 (`elements[row.id]`), so two
 * drops of the same pre-populated palette card would collide without this.
 *
 * NN-layer palette entries store `attributes` as a slug→value dict
 * (e.g. `{"pooling.dimension": "2D"}`) — non-array shapes are left
 * untouched; their keys are stable, no ids needed.
 *
 * Exported for tests (palette-drop unique-id guarantees).
 */
export const cloneDefaultDataWithFreshRowIds = (
  configDefaultData: Record<string, unknown> | undefined
): Record<string, unknown> =>
  createNewNodeDataWithNewIds(structuredClone(configDefaultData ?? {}))

/**
 * Resolve a palette entry's `defaultData` for the given locale: when the
 * entry declares a `nameKey`, the default `name` is translated (the English
 * `defaultData.name` is the fallback). v3 parity — only the BPMN palette
 * translated default names (`bpmn-diagram-preview.ts`); the result is
 * model content, frozen at creation like in v3. Used for both the sidebar
 * preview and the dropped node. Returns the input unchanged without a key.
 */
export const resolvePaletteDefaultData = (
  config: Pick<DropElementConfig, "defaultData" | "nameKey">,
  locale: Locale
): Record<string, unknown> | undefined => {
  if (!config.nameKey || !config.defaultData) return config.defaultData
  const fallback =
    typeof config.defaultData.name === "string"
      ? config.defaultData.name
      : undefined
  return {
    ...config.defaultData,
    name: translate(config.nameKey, fallback, locale),
  }
}

/** Accessible name of a palette item. */
export const paletteLabel = (
  config: DropElementConfig,
  locale: Locale
): string => {
  if (config.labelKey) return translate(config.labelKey, config.label, locale)
  if (config.label) return config.label
  const name = resolvePaletteDefaultData(config, locale)?.name
  return typeof name === "string" && name ? name : config.type
}

/* ========================================================================
   Click / keyboard insert
   ======================================================================== */
type InsertRect = { x: number; y: number; width: number; height: number }

const INSERT_GRID_PX = 10
const INSERT_STEP_PX = 20
/** What the toolbar above an element takes at every zoom: 10px to the element, and buttons of 36px for a finger. */
const INSERT_TOOLBAR_PX = 50
/** How many places are looked at for one with that space. */
const INSERT_LOOKAHEAD = 20

const rectsOverlap = (a: InsertRect, b: InsertRect) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height

/**
 * The free place nearest the centre of `view` for one more element, or null
 * without one: first down-right of the centre in 20 px steps, then on a grid.
 */
const findFreePlace = (
  view: InsertRect,
  size: { width: number; height: number },
  start: { x: number; y: number },
  isFree: (x: number, y: number) => boolean
): { x: number; y: number } | null => {
  const right = view.x + view.width - size.width
  const bottom = view.y + view.height - size.height
  for (
    let x = start.x, y = start.y;
    x <= right && y <= bottom;
    x += INSERT_STEP_PX, y += INSERT_STEP_PX
  ) {
    if (isFree(x, y)) return { x, y }
  }
  // Coarser grid when zoomed far out, to bound the search (~60 x 60 spots).
  const step =
    Math.max(
      INSERT_STEP_PX / INSERT_GRID_PX,
      Math.ceil(Math.max(view.width, view.height) / 60 / INSERT_GRID_PX)
    ) * INSERT_GRID_PX
  let best: { x: number; y: number } | null = null
  let bestDistance = Infinity
  for (let x = start.x - Math.floor((start.x - view.x) / step) * step; x <= right; x += step) {
    for (let y = start.y - Math.floor((start.y - view.y) / step) * step; y <= bottom; y += step) {
      const distance = (x - start.x) ** 2 + (y - start.y) ** 2
      if (distance < bestDistance && isFree(x, y)) {
        best = { x, y }
        bestDistance = distance
      }
    }
  }
  return best
}

/**
 * Top-left for a palette click/keyboard insert, one step clear of the root
 * elements and near the centre of the visible canvas. Repeated inserts would
 * fill the free places one after the other; the first of these with room for a
 * toolbar above and below, all of it in view, is taken before its turn, which
 * costs none of the others, and without one it is the next in turn. The room
 * below is for the element under it, or for what the host has floating at the
 * bottom edge. In a view without a free place it is right outside, and the
 * caller moves the canvas there; only inside one element that fills the view it
 * is the centre.
 * `view` and the result are flow coordinates of a canvas at `zoom`. Exported
 * for tests.
 */
export const getClickInsertPosition = (
  view: InsertRect,
  size: { width: number; height: number },
  nodes: readonly Node[],
  zoom = 1
): { x: number; y: number; isOutsideView?: true } => {
  const snap = (v: number) => Math.round(v / INSERT_GRID_PX) * INSERT_GRID_PX
  const start = {
    x: snap(view.x + (view.width - size.width) / 2),
    y: snap(view.y + (view.height - size.height) / 2),
  }
  const siblings = nodes.flatMap((n) => {
    const width = n.width ?? n.measured?.width ?? 0
    const height = n.height ?? n.measured?.height ?? 0
    return !n.parentId && !n.hidden && width > 0 && height > 0
      ? [{ x: n.position.x, y: n.position.y, width, height }]
      : []
  })
  const isFree = (x: number, y: number, rects: InsertRect[], spaceY = INSERT_STEP_PX) => {
    const spot = {
      x: x - INSERT_STEP_PX,
      y: y - spaceY,
      width: size.width + 2 * INSERT_STEP_PX,
      height: size.height + 2 * spaceY,
    }
    return !rects.some((rect) => rectsOverlap(spot, rect))
  }
  const toolbar = INSERT_TOOLBAR_PX / zoom
  const hasRoom = ({ x, y }: { x: number; y: number }) =>
    y - toolbar >= view.y &&
    y + size.height + toolbar <= view.y + view.height &&
    isFree(x, y, siblings, toolbar)
  const placeAmong = (rects: InsertRect[], within = view) =>
    findFreePlace(within, size, start, (x, y) => isFree(x, y, rects))

  const next = placeAmong(siblings)
  const taken = [...siblings]
  for (let place = next, i = 0; place && i < INSERT_LOOKAHEAD; i++) {
    if (hasRoom(place)) return place
    taken.push({ ...place, ...size })
    place = placeAmong(taken)
  }
  if (next) return next

  const isInsideOne = siblings.some(
    (r) =>
      r.x <= view.x &&
      r.y <= view.y &&
      r.x + r.width >= view.x + view.width &&
      r.y + r.height >= view.y + view.height
  )
  const [moreX, moreY] = [size.width + INSERT_STEP_PX, size.height + INSERT_STEP_PX]
  const beside =
    !isInsideOne &&
    placeAmong(siblings, {
      x: view.x - moreX,
      y: view.y - moreY,
      width: view.width + 2 * moreX,
      height: view.height + 2 * moreY,
    })
  return beside && (beside.x !== start.x || beside.y !== start.y) ? { ...beside, isOutsideView: true } : start
}

/**
 * Viewport shift (screen px) that brings a new element and its toolbar into the
 * part of a `width` x `height` canvas that nothing floats over. Exported for tests.
 */
export const insertShift = (rect: InsertRect, width: number, height: number) => {
  const clear = clearOfOverlays({ x: 0, y: 0, width, height }, 1)
  return revealShift(
    { ...rect, y: rect.y - INSERT_TOOLBAR_PX, height: rect.height + INSERT_TOOLBAR_PX },
    clear.width,
    clear.height,
    INSERT_GRID_PX
  )
}

/**
 * Creation-time data of a palette element: NN layers get their mandatory
 * attribute defaults and a name unique among their siblings, classes /
 * agent states a numbered name (Class1, ...).
 */
export const finalizeNewNode = (node: Node, nodes: readonly Node[]): Node =>
  withUniqueNNName(
    withNumberedPaletteName(
      { ...node, data: withMandatoryNNDefaults(node.type ?? "", node.data) },
      nodes
    ),
    nodes
  )

/** Make `newNodeId` the only selected element (palette click-insert and drop). */
const selectOnly = (
  state: DiagramStore,
  nodes: Node[],
  newNodeId: string
) => {
  state.setNodes(
    nodes.map((n) =>
      n.id === newNodeId
        ? { ...n, selected: true }
        : n.selected
          ? { ...n, selected: false }
          : n
    )
  )
  if (state.edges.some((e) => e.selected)) {
    state.setEdges(
      state.edges.map((e) => (e.selected ? { ...e, selected: false } : e))
    )
  }
  state.setSelectedElementsId([newNodeId])
}

// A pointer that travels further than this between press and release was a drag, not a click.
const CLICK_TOLERANCE_PX = 4

/* ========================================================================
   DraggableGhost Component
   Wraps a child element with drag & drop behavior and drop logic.
   ======================================================================== */
interface DraggableGhostProps {
  children: React.ReactNode
  dropElementConfig: DropElementConfig
}

export const DraggableGhost: React.FC<DraggableGhostProps> = ({
  children,
  dropElementConfig,
}) => {
  const diagramId = useDiagramStore(useShallow((state) => state.diagramId))
  // A locked diagram takes no new elements.
  const disabled = useDiagramStore((state) => state.diagramLocked)
  const { locale } = useTranslation()
  // Hooks from react-flow and zustand store for node management
  const { screenToFlowPosition, getIntersectingNodes, getViewport, setViewport } = useReactFlow()
  const flowStoreApi = useStoreApi()
  // Live nodes are read on drop: subscribing to them would re-render every
  // palette item on every drag step.
  const diagramStoreApi = useDiagramStoreApi()
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null)

  // Local state to track drag status, ghost position, and pointer offset
  const [isDragging, setIsDragging] = useState(false)
  const [ghostPosition, setGhostPosition] = useState({ x: 0, y: 0 })
  const [clickOffset, setClickOffset] = useState({ x: 0, y: 0 })
  // The palette preview is drawn at SIDEBAR_PREVIEW_SCALE; the ghost is
  // scaled to the canvas zoom so it previews the dropped size.
  const [ghostScale, setGhostScale] = useState(1)

  /* ----------------------------------------------------------------------
     onDrop: Handles the pointer up event by calculating the drop position,
     checking boundaries, and creating/updating the new node.
     ---------------------------------------------------------------------- */
  const onDrop = useCallback(
    (event: PointerEvent) => {
      event.preventDefault()

      const canvas = document.getElementById(`react-flow-library-${diagramId}`)
      if (!canvas) {
        log.warn("Canvas element not found")
        return
      }

      // Convert drop position from screen to flow coordinates (with grid snapping)
      const dropPosition = screenToFlowPosition(
        { x: event.clientX, y: event.clientY },
        { snapToGrid: true }
      )

      // Check if the drop occurred outside the canvas bounds
      const canvasBounding = canvas.getBoundingClientRect()
      const isOutsideCanvas =
        event.clientX < canvasBounding.left ||
        event.clientY < canvasBounding.top ||
        event.clientX > canvasBounding.right ||
        event.clientY > canvasBounding.bottom

      if (isOutsideCanvas) {
        return
      }

      const { nodes } = diagramStoreApi.getState()

      // Deep clone defaultData (avoids mutating the original config) and
      // assign fresh ids to template rows — see
      // `cloneDefaultDataWithFreshRowIds` for the why.
      const defaultData = cloneDefaultDataWithFreshRowIds(
        resolvePaletteDefaultData(dropElementConfig, locale)
      )

      // Prepare the drop data including offset adjustments
      const dropData: DropNodeData = {
        type: dropElementConfig.type,
        data: defaultData,
        offsetX: clickOffset.x / DROPS.SIDEBAR_PREVIEW_SCALE,
        offsetY: clickOffset.y / DROPS.SIDEBAR_PREVIEW_SCALE,
      }

      // Find potential parent node by checking intersections with a potential Parent node type
      const intersectingNodes = getIntersectingNodes({
        x: dropPosition.x,
        y: dropPosition.y,
        width: CANVAS.MOUSE_UP_OFFSET_PX,
        height: CANVAS.MOUSE_UP_OFFSET_PX,
      }).filter((node) => {
        return (
          isParentNodeType(node.type) &&
          node.type &&
          canDropIntoParent(dropElementConfig.type, node.type, node.data)
        )
      })

      const parentNode = intersectingNodes[intersectingNodes.length - 1]
      const parentId = parentNode ? parentNode.id : undefined

      // Some elements only exist inside a container (a BPMN lane only
      // inside a pool): a drop on the bare canvas is ignored.
      if (!parentId && requiresParent(dropElementConfig.type)) {
        log.debug(`Drop of ${dropElementConfig.type} ignored: it needs a parent`)
        return
      }

      // Adjust node position based on pointer offset
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })

      // Snap position to grid
      position.x -=
        Math.floor(
          clickOffset.x / DROPS.SIDEBAR_PREVIEW_SCALE / CANVAS.SNAP_TO_GRID_PX
        ) * CANVAS.SNAP_TO_GRID_PX
      position.y -=
        Math.floor(
          clickOffset.y / DROPS.SIDEBAR_PREVIEW_SCALE / CANVAS.SNAP_TO_GRID_PX
        ) * CANVAS.SNAP_TO_GRID_PX

      if (parentId) {
        const parentPositionOnCanvas = getPositionOnCanvas(parentNode, nodes)
        position.x -= parentPositionOnCanvas.x
        position.y -= parentPositionOnCanvas.y
      }

      const isLaneIntoPool =
        dropData.type === "bpmnSwimlane" && parentNode?.type === "bpmnPool"

      // Create the new node with a unique ID and calculated position
      const newNode: Node = finalizeNewNode({
        id: generateUUID(),
        width: dropElementConfig.dropWidth ?? dropElementConfig.width,
        height: dropElementConfig.dropHeight ?? dropElementConfig.height,
        type: dropData.type,
        // Children of a BPMN lane stay out of its header strip.
        position: clampIntoLaneBody({ ...position }, parentNode),
        data: { ...defaultData, ...dropData.data },
        parentId: parentId,
        measured: {
          width: dropElementConfig.dropWidth ?? dropElementConfig.width,
          height: dropElementConfig.dropHeight ?? dropElementConfig.height,
        },
        // Lanes are pool-driven, not free-dragging (as BPMNPoolEditPopover).
        ...(isLaneIntoPool ? { draggable: false } : {}),
      }, nodes)

      // Update nodes and resize parent nodes if necessary
      let updatedNodes = structuredClone([...nodes, newNode])
      if (isLaneIntoPool && parentId) {
        updatedNodes = insertLaneIntoPool(updatedNodes, newNode.id, parentId)
      } else if (parentId) {
        resizeAllParents(newNode, updatedNodes)
      }

      selectOnly(diagramStoreApi.getState(), updatedNodes, newNode.id)
    },
    [
      diagramId,
      screenToFlowPosition,
      getIntersectingNodes,
      diagramStoreApi,
      clickOffset.x,
      clickOffset.y,
      dropElementConfig,
      locale,
    ]
  )

  /* ----------------------------------------------------------------------
     insertOnCanvas: palette click / Enter / Space. Creates the element on
     the visible canvas, or right beside a full one (see
     `getClickInsertPosition`), at the canvas root and makes it the only
     selection (develop parity).
     ---------------------------------------------------------------------- */
  const insertOnCanvas = useCallback(() => {
    // Lanes only exist inside a pool; a bare-canvas insert is a no-op, as a drop.
    if (requiresParent(dropElementConfig.type)) return
    const canvas = document.getElementById(`react-flow-library-${diagramId}`)
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const left = Math.max(rect.left, 0)
    const top = Math.max(rect.top, 0)
    const right = Math.min(rect.right, window.innerWidth)
    const bottom = Math.min(rect.bottom, window.innerHeight)
    if (right <= left || bottom <= top) return
    const topLeft = screenToFlowPosition({ x: left, y: top })
    const bottomRight = screenToFlowPosition({ x: right, y: bottom })

    const width = dropElementConfig.dropWidth ?? dropElementConfig.width
    const height = dropElementConfig.dropHeight ?? dropElementConfig.height
    const state = diagramStoreApi.getState()
    const { x, y, zoom } = getViewport()
    const { isOutsideView, ...position } = getClickInsertPosition(
      {
        x: topLeft.x,
        y: topLeft.y,
        width: bottomRight.x - topLeft.x,
        height: bottomRight.y - topLeft.y,
      },
      { width, height },
      state.nodes,
      zoom
    )

    const newNode: Node = finalizeNewNode(
      {
        id: generateUUID(),
        width,
        height,
        type: dropElementConfig.type,
        position,
        data: cloneDefaultDataWithFreshRowIds(
          resolvePaletteDefaultData(dropElementConfig, locale)
        ),
        measured: { width, height },
      },
      state.nodes
    )

    selectOnly(state, [...state.nodes, newNode], newNode.id)

    if (isOutsideView) {
      const { dx, dy } = insertShift(
        {
          x: position.x * zoom + x,
          y: position.y * zoom + y,
          width: width * zoom,
          height: height * zoom,
        },
        right - rect.left,
        bottom - rect.top
      )
      void setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 200 })
    }
  }, [
    diagramId,
    diagramStoreApi,
    dropElementConfig,
    getViewport,
    locale,
    screenToFlowPosition,
    setViewport,
  ])

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current
    pointerStartRef.current = null
    // detail === 0 is a keyboard-generated click; handleKeyDown already handled it.
    if (!start || event.detail === 0) return
    if (
      Math.hypot(event.clientX - start.x, event.clientY - start.y) >
      CLICK_TOLERANCE_PX
    ) {
      return
    }
    insertOnCanvas()
    // Hand focus back to the page: a still-focused item would show its ring
    // on the next keypress and swallow keys meant for the canvas.
    event.currentTarget.blur()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    event.stopPropagation()
    insertOnCanvas()
  }

  /* ----------------------------------------------------------------------
     Pointer Event Handlers
     ---------------------------------------------------------------------- */
  // Initiate drag: disable scrolling and record click offset
  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    disableScroll()
    pointerStartRef.current = { x: event.clientX, y: event.clientY }

    const elementRect = (event.target as HTMLElement).getBoundingClientRect()
    const offsetX = event.clientX - elementRect.left
    const offsetY = event.clientY - elementRect.top

    const scale =
      flowStoreApi.getState().transform[2] / DROPS.SIDEBAR_PREVIEW_SCALE
    setClickOffset({ x: offsetX, y: offsetY })
    setGhostScale(scale)
    setGhostPosition({
      x: event.clientX - offsetX * scale,
      y: event.clientY - offsetY * scale,
    })
    setIsDragging(true)
  }

  // Update ghost position during dragging
  const handlePointerMove = useCallback(
    (event: PointerEvent) => {
      if (!isDragging) return
      setGhostPosition({
        x: event.clientX - clickOffset.x * ghostScale,
        y: event.clientY - clickOffset.y * ghostScale,
      })
    },
    [isDragging, clickOffset, ghostScale]
  )

  // End dragging: re-enable scrolling, reset state, and trigger drop logic
  const handlePointerUp = useCallback(
    (event: PointerEvent) => {
      enableScroll()
      setIsDragging(false)
      setGhostPosition({ x: 0, y: 0 })
      onDrop(event)
    },
    [onDrop]
  )

  /* ----------------------------------------------------------------------
     Attach global pointer event listeners when dragging
     ---------------------------------------------------------------------- */
  useEffect(() => {
    if (isDragging) {
      document.addEventListener("pointermove", handlePointerMove)
      document.addEventListener("pointerup", handlePointerUp)
    } else {
      document.removeEventListener("pointermove", handlePointerMove)
      document.removeEventListener("pointerup", handlePointerUp)
    }
    return () => {
      document.removeEventListener("pointermove", handlePointerMove)
      document.removeEventListener("pointerup", handlePointerUp)
    }
  }, [isDragging, handlePointerMove, handlePointerUp])

  /* ----------------------------------------------------------------------
     Render the ghost element via a portal when dragging
     ---------------------------------------------------------------------- */
  const ghostElement = (
    <div
      style={{
        // The ghost follows client (viewport) coordinates and is portaled to
        // <body>; `fixed` keeps it under the pointer when the host page is
        // scrolled (upstream Apollon #841).
        position: "fixed",
        left: `${ghostPosition.x}px`,
        top: `${ghostPosition.y}px`,
        pointerEvents: "none",
        zIndex: ZINDEX.DRAGGABLE_ELEMENT,
        opacity: 0.8,
        transform: `scale(${ghostScale})`,
        transformOrigin: "0 0",
      }}
    >
      {children}
    </div>
  )

  return (
    <>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={paletteLabel(dropElementConfig, locale)}
        aria-disabled={disabled || undefined}
        className={`besser-palette-item${disabled ? " besser-palette-item--disabled" : ""}`}
        onPointerDown={disabled ? undefined : handlePointerDown}
        onClick={disabled ? undefined : handleClick}
        onKeyDown={disabled ? undefined : handleKeyDown}
        style={{
          touchAction: "none",
        }}
      >
        {children}
      </div>
      {isDragging && createPortal(ghostElement, document.body)}
    </>
  )
}
