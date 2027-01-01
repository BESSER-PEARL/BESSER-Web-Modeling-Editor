/** A box in screen pixels, such as a DOMRect. */
interface ScreenBox {
  left: number
  top: number
  right: number
  bottom: number
}

/** Free space left between a moved tooltip and what it makes room for. */
const GAP = 4

/** How far a tooltip has to move up (negative) or down so that it covers none of the obstacles: the shortest way. */
export function verticalShiftToClear(tooltip: ScreenBox, obstacles: readonly ScreenBox[]): number {
  const beside = obstacles.filter((o) => o.left < tooltip.right && o.right > tooltip.left)
  const isClear = (shift: number) =>
    beside.every((o) => o.top >= tooltip.bottom + shift || o.bottom <= tooltip.top + shift)
  return (
    [0, ...beside.flatMap((o) => [o.top - GAP - tooltip.bottom, o.bottom + GAP - tooltip.top])]
      .filter(isClear)
      .sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0
  )
}
