import type { LayoutRect } from "./autoLayoutHandles"
import type { Box } from "./edgeLabelPlacement"

/** Media query that gives the toolbar buttons their touch size in `app.css`. */
export const COARSE_POINTER_QUERY = "(pointer: coarse)"

/**
 * Size of a node or edge toolbar as `app.css` draws it: square buttons 2px
 * apart, with 3px padding and a 1px border around them.
 */
export const toolbarSize = (buttons: number, coarsePointer: boolean) => {
  const button = coarsePointer ? 36 : 28
  return { width: button * buttons + 2 * (buttons - 1) + 8, height: button + 8 }
}

/** Usual distance between a selected node and the toolbar above it, in screen pixels. */
export const NODE_TOOLBAR_OFFSET = 10

/**
 * Distance at which the toolbar (`toolbar`, in screen pixels, right-aligned
 * with the node) covers none of `labels` (canvas coordinates, like `node`): the
 * usual one, or just above the labels in its way.
 */
export const offsetClearOfLabels = (
  node: LayoutRect,
  labels: readonly Box[],
  zoom: number,
  toolbar: { width: number; height: number }
): number => {
  const right = node.x + node.width
  const left = right - toolbar.width / zoom
  const inColumn = labels
    .filter((label) => label.x1 > left && label.x0 < right)
    .sort((a, b) => b.y1 - a.y1)
  let offset = NODE_TOOLBAR_OFFSET
  for (const label of inColumn) {
    const bottom = node.y - offset / zoom
    const top = bottom - toolbar.height / zoom
    if (label.y1 > top && label.y0 < bottom) {
      offset = (node.y - label.y0) * zoom + NODE_TOOLBAR_OFFSET
    }
  }
  return offset
}
