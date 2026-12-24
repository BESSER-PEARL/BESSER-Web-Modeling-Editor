import type { Rect, Viewport } from "@xyflow/react"

/** Phone-width canvases and windows. */
export const NARROW_CANVAS_WIDTH = 480
const NARROW_VIEWPORT_QUERY = `(max-width: ${NARROW_CANVAS_WIDTH - 1}px)`

export const subscribeNarrowViewport = (onChange: () => void) => {
  const query = window.matchMedia?.(NARROW_VIEWPORT_QUERY)
  query?.addEventListener("change", onChange)
  return () => query?.removeEventListener("change", onChange)
}
export const isNarrowViewport = () =>
  window.matchMedia?.(NARROW_VIEWPORT_QUERY).matches ?? false

/**
 * Space kept free around a fitted diagram; the bottom one clears the host's
 * prompt pill that floats over the canvas.
 */
const PADDING = { top: 40, right: 40, bottom: 96, left: 40 }

/** What the controls bar takes at the right edge (`app.css`: 15px margin + width). */
export const controlsWidth = () => (isNarrowViewport() ? 51 : 57)

/**
 * Right padding that keeps classes clear of the controls bar, and the "+" of
 * the right-most one too, except on a phone, where the space is short.
 */
export const classPaddingRight = () => controlsWidth() + (isNarrowViewport() ? 12 : 30)

/**
 * Viewport that shows all of `bounds` in a `width` x `height` canvas, clear of
 * what floats over it. A diagram too large for `minZoom` is pinned to its top
 * left corner instead of being cut off on every side.
 */
export const fittedViewport = (
  bounds: Rect,
  width: number,
  height: number,
  { minZoom, maxZoom, right = PADDING.right }: { minZoom: number; maxZoom: number; right?: number }
): Viewport => {
  const availW = Math.max(1, width - PADDING.left - right)
  const availH = Math.max(1, height - PADDING.top - PADDING.bottom)
  const zoom = Math.min(
    maxZoom,
    Math.max(minZoom, Math.min(availW / bounds.width, availH / bounds.height))
  )
  const spareX = Math.max(0, availW - bounds.width * zoom)
  const spareY = Math.max(0, availH - bounds.height * zoom)
  return {
    x: PADDING.left + spareX / 2 - bounds.x * zoom,
    y: PADDING.top + spareY / 2 - bounds.y * zoom,
    zoom,
  }
}
