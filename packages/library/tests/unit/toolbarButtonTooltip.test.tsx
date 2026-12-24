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
})
