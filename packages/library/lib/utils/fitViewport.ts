import type { Rect, Viewport } from "@xyflow/react"

/**
 * Space kept free around a fitted diagram; the bottom one clears the canvas
 * toolbar and the host's prompt pill that float over the canvas.
 */
const PADDING = { top: 40, right: 40, bottom: 96, left: 40 }

/** What the controls bar takes at the right edge (`app.css`: 15px margin, 42px bar). */
export const CONTROLS_WIDTH = 57
/** What the host's pill takes at the bottom edge ("Describe your app": 18px margin, 36px pill, and a gap). */
export const HOST_PILL_HEIGHT = 60
/** The part of the visible `canvas` that nothing floats over: beside the controls bar and above the host's pill. */
export const clearOfOverlays = ({ x, y, width, height }: Rect, zoom: number): Rect => ({
  x,
  y,
  width: Math.max(0, width - CONTROLS_WIDTH / zoom),
  height: Math.max(0, height - HOST_PILL_HEIGHT / zoom),
})
/** Right padding that keeps classes, and the "+" of the right-most one, clear of that bar. */
export const CLASS_PADDING_RIGHT = CONTROLS_WIDTH + 30

/**
 * Viewport that shows all of `bounds` in a `width` x `height` canvas, clear of
 * what floats over it, and whether they fit. A diagram too large for `minZoom`
 * is pinned to its top-left corner instead of being cut off on every side.
 */
export const fittedViewport = (
  bounds: Rect,
  width: number,
  height: number,
  { minZoom, maxZoom, right = PADDING.right }: { minZoom: number; maxZoom: number; right?: number }
): Viewport & { fits: boolean } => {
  const availW = Math.max(1, width - PADDING.left - right)
  const availH = Math.max(1, height - PADDING.top - PADDING.bottom)
  const needed = Math.min(availW / bounds.width, availH / bounds.height)
  const zoom = Math.min(maxZoom, Math.max(minZoom, needed))
  const spareX = Math.max(0, availW - bounds.width * zoom)
  const spareY = Math.max(0, availH - bounds.height * zoom)
  return {
    x: PADDING.left + spareX / 2 - bounds.x * zoom,
    y: PADDING.top + spareY / 2 - bounds.y * zoom,
    zoom,
    fits: needed >= minZoom,
  }
}

/** Space kept between an element brought into view and the canvas edge. */
const REVEAL_MARGIN_PX = 24

/**
 * Viewport shift (screen px) that brings `rect` inside a `width` x `height`
 * canvas with `margin` around it; an element larger than the canvas is
 * aligned to its top-left. Zero when already visible. Exported for tests.
 */
export const revealShift = (
  rect: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
  margin = REVEAL_MARGIN_PX
): { dx: number; dy: number } => {
  const axis = (start: number, size: number, extent: number) => {
    let d = 0
    if (start + size > extent - margin) d = extent - margin - (start + size)
    if (start + d < margin) d = margin - start
    return d
  }
  return {
    dx: axis(rect.x, rect.width, width),
    dy: axis(rect.y, rect.height, height),
  }
}
