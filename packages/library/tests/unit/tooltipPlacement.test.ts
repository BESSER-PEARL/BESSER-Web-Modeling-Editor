import { describe, expect, it } from "vitest"
import { verticalShiftToClear } from "@/utils/tooltipPlacement"

const box = (left: number, top: number, width: number, height: number) => ({
  left, top, right: left + width, bottom: top + height,
})

describe("verticalShiftToClear", () => {
  const tooltip = box(100, 100, 80, 24)

  it("leaves a tooltip that covers nothing where it is", () => {
    expect(verticalShiftToClear(tooltip, [])).toBe(0)
    expect(verticalShiftToClear(tooltip, [box(100, 130, 20, 20), box(200, 100, 20, 20)])).toBe(0)
  })

  it("moves it the shorter way, up or down", () => {
    expect(verticalShiftToClear(tooltip, [box(120, 118, 20, 20)])).toBe(-10)
    expect(verticalShiftToClear(tooltip, [box(120, 90, 20, 20)])).toBe(14)
  })

  it("does not move it onto another button", () => {
    // Up would be shorter, but another one is there.
    const shift = verticalShiftToClear(tooltip, [box(120, 110, 20, 20), box(120, 74, 20, 20)])
    expect(shift).toBe(34)
  })
})
