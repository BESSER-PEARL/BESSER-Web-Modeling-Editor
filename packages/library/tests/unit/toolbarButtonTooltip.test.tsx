import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ToolbarButton } from "@/components/toolbars/ToolbarButton"
import { useIsFinger } from "@/store/pointerStore"

/** After two taps that link two classes the toolbar opens under the finger, and "Lock" lay over its words. */
describe("the tooltip of a toolbar button", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    useIsFinger.setState(false)
  })

  const hover = () => {
    render(<ToolbarButton label="Lock">x</ToolbarButton>)
    fireEvent.mouseOver(screen.getByRole("button", { name: "Lock" }))
    act(() => vi.advanceTimersByTime(1000))
    return screen.queryByRole("tooltip")
  }

  it("shows for a mouse", () => {
    expect(hover()).not.toBeNull()
  })

  it("does not show for the hover that follows a tap", () => {
    useIsFinger.setState(true)
    expect(hover()).toBeNull()
  })

  it("closes when the mouse leaves after a finger was used, on a computer with both", () => {
    expect(hover()).not.toBeNull()
    act(() => useIsFinger.setState(true))
    fireEvent.mouseLeave(screen.getByRole("button", { name: "Lock" }))
    // It closes, then fades out.
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(500))
    expect(screen.queryByRole("tooltip")).toBeNull()
  })
})
