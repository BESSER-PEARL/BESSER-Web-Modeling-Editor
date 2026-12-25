import { useMemo, useState } from "react"
import { sameExceptSelection } from "@/utils/storeUtils"
import { Position, useStore, type Edge, type Node } from "@xyflow/react"
import { useShallow } from "zustand/shallow"
import { useDiagramStore, useDiagramStoreApi } from "@/store/context"
import { useIsFinger } from "@/store/pointerStore"
import { useClassNotation } from "@/store/settingsStore"
import { computeFloatingLayout, nodeRects, type FloatingEdgeLayout } from "@/utils/floatingEdges"
import { estimateLabelWidth } from "@/utils/edgeLabelPlacement"
import { connectButtonRects, grow, neighbourRects } from "@/utils/connectButtons"
import type { LayoutRect } from "@/utils/autoLayoutHandles"
import { CONTROLS_WIDTH, HOST_PILL_HEIGHT } from "@/utils/fitViewport"
import { useIsOnlyThisElementSelected } from "./useIsOnlyThisElementSelected"

let measureCtx: CanvasRenderingContext2D | null | undefined
/** Width of a 16px edge label in the editor font (canvas), estimate headless. */
const measureLabel = (text: string): number => {
  if (measureCtx === undefined) {
    measureCtx = null
    const headless =
      typeof document === "undefined" ||
      typeof navigator === "undefined" ||
      /jsdom/i.test(navigator.userAgent)
    if (!headless) {
      measureCtx = document.createElement("canvas").getContext("2d")
      if (measureCtx) {
        const host = document.querySelector(".react-flow") ?? document.body
        measureCtx.font = `16px ${getComputedStyle(host).fontFamily || "sans-serif"}`
      }
    }
  }
  return measureCtx ? Math.ceil(measureCtx.measureText(text).width) + 2 : estimateLabelWidth(text)
}

interface Cached {
  nodes: readonly Node[]
  edges: readonly Edge[]
  er: boolean
  layout: Map<string, FloatingEdgeLayout>
}

/** Latest layout per diagram store; per-edge objects are reused while unchanged. */
const cacheByStore = new WeakMap<object, Cached>()

const sameLayout = (a: FloatingEdgeLayout, b: FloatingEdgeLayout) =>
  JSON.stringify(a) === JSON.stringify(b)

const layoutFor = (
  storeKey: object,
  nodes: readonly Node[],
  edges: readonly Edge[],
  er: boolean
): Map<string, FloatingEdgeLayout> => {
  const cached = cacheByStore.get(storeKey)
  if (
    cached && cached.er === er &&
    sameExceptSelection(nodes, cached.nodes) &&
    sameExceptSelection(edges, cached.edges)
  ) {
    // Advance the snapshot so subsequent edge selectors hit the identity fast path.
    cached.nodes = nodes
    cached.edges = edges
    return cached.layout
  }
  const next = computeFloatingLayout(nodes, edges, {
    measure: measureLabel,
    erNotation: er,
    previous: cached?.er === er ? cached.layout : undefined,
  })
  if (cached) {
    // Keep identities of unchanged edges so their components skip re-rendering.
    for (const [id, layout] of next) {
      const prev = cached.layout.get(id)
      if (prev && sameLayout(prev, layout)) next.set(id, prev)
    }
  }
  cacheByStore.set(storeKey, { nodes, edges, er, layout: next })
  return next
}

/**
 * Floating ports, route and end-label placement of one class-diagram edge,
 * recomputed for the whole diagram once per store snapshot (live while a
 * class moves). Undefined for an edge that has no node at one end.
 */
export const useFloatingEdgeLayout = (edgeId: string, enabled = true): FloatingEdgeLayout | undefined => {
  const storeApi = useDiagramStoreApi()
  const er = useClassNotation() === "ER"
  return useDiagramStore((state) =>
    enabled ? layoutFor(storeApi, state.nodes, state.edges, er).get(edgeId) : undefined
  )
}

/** A class and the areas of its "+", in flow coordinates; follows the class, its relations and its neighbours. */
export const useConnectButtonRects = (nodeId: string, zoom: number) => {
  const storeApi = useDiagramStoreApi()
  const er = useClassNotation() === "ER"
  const nodes = useDiagramStore((state) => state.nodes)
  const layout = useDiagramStore((state) => layoutFor(storeApi, state.nodes, state.edges, er))
  return useMemo(() => {
    const node = nodeRects(nodes).get(nodeId)
    return node && { node, buttons: connectButtonRects(node, zoom, layout.values(), neighbourRects(nodes, nodeId)) }
  }, [nodes, nodeId, zoom, layout])
}

/** The toolbar of a class: its height, distance and, for three buttons, width at their touch size (`app.css`), the larger one. */
const TOOLBAR = { width: 120, height: 44, offset: 10 }

interface Box { x0: number; y0: number; x1: number; y1: number }

/** Distance in screen pixels at which a toolbar above (or below) `node` is clear of all `boxes` there. */
const clearOffset = (node: LayoutRect, boxes: readonly Box[], zoom: number, below: boolean) => {
  const spans = boxes
    .map(({ y0, y1 }) => (below ? [y0 - node.y - node.height, y1 - node.y - node.height] : [node.y - y1, node.y - y0]))
    .map(([near, far]) => ({ near: near * zoom, far: far * zoom }))
    .sort((a, b) => a.near - b.near)
  let distance = TOOLBAR.offset
  for (const { near, far } of spans) {
    if (near < distance + TOOLBAR.height && far > distance) distance = far + TOOLBAR.offset
  }
  return distance
}

/**
 * With a finger the toolbar covers no class of the `others`, where a tap meant
 * for that class would hit a button: it lies above or below its own one, where
 * the canvas has room closest by, and beside the controls bar. It keeps a
 * distance to the others too: the browser gives a tap to a button close by. In
 * its usual place, just above the class, where the canvas has no such room.
 */
const fingerPlacement = (
  node: LayoutRect,
  labels: readonly Box[],
  others: readonly LayoutRect[],
  width: number,
  canvas: { x: number; y: number; zoom: number; width: number; height: number }
): [Position, number, number] => {
  const { zoom } = canvas
  const right = (node.x + node.width) * zoom + canvas.x
  const top = node.y * zoom + canvas.y
  const bottom = top + node.height * zoom
  const isInView = right > 0 && right - node.width * zoom < canvas.width && bottom > 0 && top < canvas.height
  const end = isInView ? Math.max(width, Math.min(right, canvas.width - CONTROLS_WIDTH)) : right
  const inColumn = (box: Box) => box.x0 * zoom + canvas.x < end && box.x1 * zoom + canvas.x > end - width
  const near = labels.filter(inColumn)
  const boxes = others
    .map((other) => grow(other, TOOLBAR.offset / zoom))
    .map(({ x, y, width, height }) => ({ x0: x, y0: y, x1: x + width, y1: y + height }))
  const all = [...near, ...boxes.filter(inColumn)]
  const above = clearOffset(node, all, zoom, false)
  const below = clearOffset(node, all, zoom, true)
  const fitsAbove = top - above - TOOLBAR.height >= 0
  const fitsBelow = bottom + below + TOOLBAR.height <= canvas.height - HOST_PILL_HEIGHT
  if (isInView && fitsBelow && (!fitsAbove || below < above)) return [Position.Bottom, below, end - right]
  return [Position.Top, isInView && fitsAbove ? above : clearOffset(node, near, zoom, false), end - right]
}

/**
 * Side of a selected class its toolbar is on, and the distance in screen pixels:
 * the usual one, or just past the "+", roles and multiplicities it would cover.
 * Above the class, or below it when the canvas has room only there. With a
 * finger, which gets no "+", past the other classes as well, and moved by
 * `shift` to stay on the canvas; that needs its width, from `onWidth`.
 */
export const useClassToolbarPlacement = (
  nodeId: string
): { position: Position; offset: number; shift?: number; onWidth: (width: number) => void } => {
  const storeApi = useDiagramStoreApi()
  const er = useClassNotation() === "ER"
  const selected = useIsOnlyThisElementSelected(nodeId)
  const finger = useIsFinger()
  const [width, onWidth] = useState(TOOLBAR.width)
  const [panX, panY, zoom, canvasWidth, canvasHeight] = useStore(
    useShallow((state) => (selected ? [...state.transform, state.width, state.height] : [0, 0, 1, 0, 0]))
  )
  const [position, offset, shift] = useDiagramStore(
    useShallow((state): [Position, number, number?] => {
      const node = selected && nodeRects(state.nodes).get(nodeId)
      if (!node) return [Position.Top, TOOLBAR.offset]
      const layouts = [...layoutFor(storeApi, state.nodes, state.edges, er).values()]
      const labels = layouts.flatMap((layout) => layout.labels.boxes ?? [])
      const others = neighbourRects(state.nodes, nodeId)
      if (finger) {
        return fingerPlacement(node, labels, others, width, { x: panX, y: panY, zoom, width: canvasWidth, height: canvasHeight })
      }
      const { top, bottom } = connectButtonRects(node, zoom, layouts, others)
      const right = node.x + node.width
      const obstacles = [
        ...labels,
        // Less the free space inside the area of a "+", which is distance enough.
        ...[top, bottom].flatMap((r) => r ? [{ x0: r.x, y0: r.y + 8 / zoom, x1: r.x + r.width, y1: r.y + r.height - 8 / zoom }] : []),
      ].filter((box) => box.x0 < right && box.x1 > right - TOOLBAR.width / zoom)

      const above = clearOffset(node, obstacles, zoom, false)
      const topEdge = node.y * zoom + panY
      if (!canvasHeight || topEdge - above - TOOLBAR.height >= 0) return [Position.Top, above]
      const below = clearOffset(node, obstacles, zoom, true)
      const bottomEdge = topEdge + node.height * zoom
      if (bottomEdge + below + TOOLBAR.height <= canvasHeight) return [Position.Bottom, below]
      return [Position.Top, above]
    })
  )
  return { position, offset, shift, onWidth }
}
