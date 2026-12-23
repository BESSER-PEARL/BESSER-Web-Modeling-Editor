import type { LayoutRect } from "./autoLayoutHandles"
import type { Box } from "./edgeLabelPlacement"

/**
 * The toolbar above a selected node, right-aligned with it, in screen pixels:
 * its usual distance to the node and its size with three buttons (`app.css`).
 */
export const NODE_TOOLBAR = { OFFSET: 10, WIDTH: 96, HEIGHT: 36 }

/**
 * Distance at which the toolbar covers none of `labels` (canvas coordinates,
 * like `node`): the usual one, or just above the labels in its way.
 */
export const offsetClearOfLabels = (
  node: LayoutRect,
  labels: readonly Box[],
  zoom: number
): number => {
  const right = node.x + node.width
  const left = right - NODE_TOOLBAR.WIDTH / zoom
  const inColumn = labels
    .filter((label) => label.x1 > left && label.x0 < right)
    .sort((a, b) => b.y1 - a.y1)
  let offset = NODE_TOOLBAR.OFFSET
  for (const label of inColumn) {
    const bottom = node.y - offset / zoom
    const top = bottom - NODE_TOOLBAR.HEIGHT / zoom
    if (label.y1 > top && label.y0 < bottom) {
      offset = (node.y - label.y0) * zoom + NODE_TOOLBAR.OFFSET
    }
  }
  return offset
}
