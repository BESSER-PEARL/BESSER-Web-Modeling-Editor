import {
  useDiagramModifiable,
  useElementLock,
} from "@/hooks/useDiagramModifiable"
import { useHandleDelete } from "@/hooks/useHandleDelete"
import { useIsOnlyThisElementSelected } from "@/hooks/useIsOnlyThisElementSelected"
import { usePopoverStore } from "@/store"
import { Position, NodeToolbar as ReactFlowNodeToolbar, useStore } from "@xyflow/react"
import { FC, useLayoutEffect, useRef, useState, type MouseEvent, type SyntheticEvent } from "react"
import { useShallow } from "zustand/shallow"
import { DeleteIcon, EditIcon } from "../Icon"
import { AddAssociatedObjectButton } from "./AddAssociatedObjectButton"
import { LinkButton } from "./LinkByTap"
import { LockToggleButton } from "./LockToggleButton"
import { ToolbarButton } from "./ToolbarButton"
import { useTranslation } from "@/i18n"

// Keep a press on a toolbar icon away from React Flow (upstream Apollon
// #708): without this, pressing a button starts a pane pan / selection box
// or a node drag, so the canvas jumps. Only events that originate inside
// the toolbar's own DOM are stopped -- the (+) button's MUI Popover is
// portaled to <body> but still bubbles through this React subtree, and its
// buttons must keep receiving their pointer events.
const stopToolbarPointer = (event: SyntheticEvent<HTMLElement>) => {
  if (event.currentTarget.contains(event.target as Node)) {
    event.stopPropagation()
  }
}

/** Whether the last press was on a node. */
let isPressOnNode = false
window.addEventListener(
  "pointerdown",
  ({ target }) => {
    isPressOnNode = target instanceof Element && !!target.closest(".react-flow__node")
  },
  true
)
/**
 * The browser gives a tap to a button close to where the finger was lifted: one
 * that slips off a class would hit the toolbar beside it. A key has no `detail`.
 */
const stopClickFromNode = (event: MouseEvent) => {
  if (isPressOnNode && event.detail > 0) event.stopPropagation()
}

interface Props {
  elementId: string
  showEdit?: boolean
  position?: Position
  /** Distance to the node in screen pixels. */
  offset?: number
  /**
   * The toolbar of a class, for a finger: screen pixels to the right of its place
   * at the right end of the node. Without it, it picks an end that is on the canvas.
   */
  shift?: number
  onWidth?: (width: number) => void
}
export const NodeToolbar: FC<Props> = ({
  elementId,
  showEdit = true,
  position = Position.Top,
  offset = 10,
  shift,
  onWidth,
}) => {
  const { t } = useTranslation()
  const setPopOverElementId = usePopoverStore(
    useShallow((state) => state.setPopOverElementId)
  )
  // While the inspector already shows this element the pencil is redundant.
  const inspectingThis = usePopoverStore(
    (state) => state.popoverElementId === elementId
  )
  const handleDelete = useHandleDelete(elementId)
  const { undeletable } = useElementLock(elementId)

  const isDiagramModifiable = useDiagramModifiable()
  const selected = useIsOnlyThisElementSelected(elementId)
  // The edit (pencil) button opens the inspector for this element — it is
  // the explicit affordance the user expects, alongside double-click. It
  // works in both editing modes: in popover mode it opens the floating
  // popover, in properties-panel mode it opens the right-side panel (both
  // via `setPopOverElementId`). The panel no longer auto-opens on selection,
  // so the pencil stays visible until the inspector shows this element.
  const showEditButton = showEdit && !inspectingThis
  const isLinking = usePopoverStore((state) => state.linkFromId !== null)

  // At the right end of the node, unless a narrow canvas cuts it off there.
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || box.offsetWidth === width) return
    setWidth(box.offsetWidth)
    onWidth?.(box.offsetWidth)
  })
  const align = useStore((state) => {
    const node = selected && shift === undefined ? state.nodeLookup.get(elementId) : undefined
    if (!node) return "end"
    const [x, , zoom] = state.transform
    const left = node.internals.positionAbsolute.x * zoom + x
    if (left + (node.measured.width ?? 0) * zoom >= width) return "end"
    return left + width <= state.width ? "start" : "center"
  })

  return (
    <ReactFlowNodeToolbar
      isVisible={isDiagramModifiable && !!selected && !isLinking}
      position={position}
      align={align}
      offset={offset}
      // The toolbar wrapper is larger than its icons; left opaque to the
      // pointer, its empty margins and the gaps between the icons swallow
      // clicks meant for whatever node sits beneath (the toolbar floats at
      // the node's top-right). Make the box transparent and re-enable only
      // the icons (upstream Apollon #791) -- matching the edge toolbar.
      style={{ pointerEvents: "none", marginLeft: shift }}
    >
      <div
        ref={boxRef}
        className="besser-canvas-toolbar nodrag nopan"
        onPointerDownCapture={stopToolbarPointer}
        onMouseDownCapture={stopToolbarPointer}
        onTouchStartCapture={stopToolbarPointer}
        onClickCapture={shift === undefined ? undefined : stopClickFromNode}
      >
        <LinkButton elementId={elementId} />

        {showEditButton && (
          <ToolbarButton
            label={t("actions.edit", "Edit")}
            onClick={() => {
              setPopOverElementId(elementId)
            }}
          >
            <EditIcon />
          </ToolbarButton>
        )}

        {/* ObjectDiagram / UserDiagram only: (+) "Add and connect to new
            Object" (v3 updatable.tsx onAdd). Self-gating. */}
        <AddAssociatedObjectButton elementId={elementId} />

        <LockToggleButton elementId={elementId} />

        {!undeletable && (
          <ToolbarButton label={t("actions.delete", "Delete")} danger onClick={handleDelete}>
            <DeleteIcon />
          </ToolbarButton>
        )}
      </div>
    </ReactFlowNodeToolbar>
  )
}
