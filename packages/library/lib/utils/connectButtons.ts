/**
 * Geometry of the "+" at the four sides of a class (`ConnectButtons`) and of
 * the class they add. All in flow coordinates.
 */
import type { LayoutPoint, LayoutRect } from "./autoLayoutHandles"
import type { Node } from "@xyflow/react"
import type { PortSide } from "./edgePorts"
import { nodeRects, type FloatingEdgeLayout } from "./floatingEdges"

export const CONNECT_SIDES: readonly PortSide[] = ["top", "right", "bottom", "left"]

/** Screen pixels: the drawn sign, and the square around it that takes the pointer. */
export const CONNECT_SIGN = 20
export const CONNECT_AREA = { min: 24, mouse: 32, touch: 44 }

/** Flow units outside its box in which a node still takes the pointer (`PORT_BAND_OUTSIDE`). */
const NODE_REACH = 9

/** Space between a class and the one its "+" adds: room for the numbers at both ends. */
const NEW_CLASS_GAP = 140
const NEW_CLASS_MARGIN = 20

export const isTouchScreen = () => window.matchMedia?.("(pointer: coarse)").matches ?? false
const isBeside = (side: PortSide) => side === "left" || side === "right"

const overlaps = (a: LayoutRect, b: LayoutRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const grow = (r: LayoutRect, by: number): LayoutRect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
})

/** A box outside `side`, `gap` away from it, its middle at `centre` along that side. */
const boxAt = (
  { x, y, width, height }: LayoutRect,
  side: PortSide,
  size: { width: number; height: number },
  centre: number,
  gap = 0
): LayoutRect => ({
  ...size,
  x: isBeside(side) ? (side === "left" ? x - gap - size.width : x + width + gap) : centre - size.width / 2,
  y: isBeside(side) ? centre - size.height / 2 : side === "top" ? y - gap - size.height : y + height + gap,
})

const middleOf = ({ x, y, width, height }: LayoutRect, side: PortSide) =>
  isBeside(side) ? y + height / 2 : x + width / 2

/** The boxes of the other nodes a "+" or a new class must not cover; a package holds classes. */
export const neighbourRects = (nodes: readonly Node[], nodeId: string): LayoutRect[] => {
  const rects = nodeRects(nodes)
  return nodes.flatMap((n) => (n.id === nodeId || n.type === "package" ? [] : (rects.get(n.id) ?? [])))
}

/**
 * The area of each "+" of a class: at the middle of its side, or as near to it
 * as a relation that ends there and its numbers leave room. A side has none
 * where that area would take the pointer from one of the `others`.
 */
export const connectButtonRects = (
  node: LayoutRect,
  zoom: number,
  layouts: Iterable<FloatingEdgeLayout>,
  others: readonly LayoutRect[],
  touch = isTouchScreen()
): Partial<Record<PortSide, LayoutRect>> => {
  const near = grow(node, (2 * CONNECT_AREA.touch) / zoom)
  const taken = [...layouts]
    .flatMap(({ points, labels }) => [
      ...(labels.boxes ?? []).map((b) => ({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 })),
      ...points.slice(1).map((p, i) => ({
        x: Math.min(p.x, points[i].x),
        y: Math.min(p.y, points[i].y),
        width: Math.abs(p.x - points[i].x),
        height: Math.abs(p.y - points[i].y),
      })),
    ])
    .filter((box) => overlaps(box, near))
  const nodesNear = others.map((other) => grow(other, NODE_REACH)).filter((other) => overlaps(other, near))

  const place = (side: PortSide) => {
    const length = isBeside(side) ? node.height : node.width
    const size = Math.max(CONNECT_AREA.min, Math.min(length * zoom, CONNECT_AREA[touch ? "touch" : "mouse"])) / zoom
    const sign = (rect: LayoutRect) => grow(rect, (CONNECT_SIGN / zoom - size) / 2)
    let best: { rect: LayoutRect; hits: number } | undefined
    for (let shift = 0; shift <= length / 2 + size; shift += 4 / zoom) {
      // Past the corner only to clear a relation, not to get round another node.
      if (shift > length / 2 && !best) return undefined
      for (const centre of [middleOf(node, side) - shift, middleOf(node, side) + shift]) {
        const rect = boxAt(node, side, { width: size, height: size }, centre)
        if (nodesNear.some((other) => overlaps(other, rect))) continue
        const hits = taken.filter((box) => overlaps(box, sign(rect))).length
        if (hits === 0) return rect
        if (!best || hits < best.hits) best = { rect, hits }
      }
    }
    return best?.rect
  }
  const placed: Partial<Record<PortSide, LayoutRect>> = {}
  for (const side of CONNECT_SIDES) {
    const rect = place(side)
    if (!rect) continue
    placed[side] = rect
    // Nor over another "+" of the class; they may touch.
    nodesNear.push(grow(rect, -1 / zoom))
  }
  return placed
}

/**
 * Top left corner of a class added at `side` of `node`: beside it, moved along
 * the side until it covers none of the `others`, or with its near side where
 * a line was dropped.
 */
export const connectedClassPosition = (
  node: LayoutRect,
  side: PortSide,
  size: { width: number; height: number },
  others: readonly LayoutRect[],
  drop?: LayoutPoint
): LayoutPoint => {
  if (drop) {
    const { x, y } = boxAt({ ...drop, width: 0, height: 0 }, side, size, isBeside(side) ? drop.y : drop.x)
    return { x, y }
  }
  const step = (isBeside(side) ? size.height : size.width) + 2 * NEW_CLASS_MARGIN
  const spots = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((i) =>
    boxAt(node, side, size, middleOf(node, side) + i * step, NEW_CLASS_GAP)
  )
  const free = spots.find((spot) => !others.some((other) => overlaps(grow(spot, NEW_CLASS_MARGIN), other)))
  const { x, y } = free ?? spots[0]
  return { x, y }
}
