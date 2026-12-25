import { useState, type ReactElement } from "react"
import { Tooltip, type PopperProps } from "@mui/material"
import { verticalShiftToClear } from "@/utils/tooltipPlacement"

/** Moves the tooltip off the "+" of a class: it opens over the canvas, where a selected class can show one. */
const CLEAR_OF_CONNECT_BUTTONS: NonNullable<PopperProps["modifiers"]>[number] = {
  name: "clearOfConnectButtons",
  enabled: true,
  phase: "main",
  requires: ["popperOffsets"],
  fn: ({ state }) => {
    const { popperOffsets } = state.modifiersData
    if (!popperOffsets) return
    const reference = state.elements.reference.getBoundingClientRect()
    // From the offsets, which are relative to the page, to the screen.
    const left = reference.left + popperOffsets.x - state.rects.reference.x
    const top = reference.top + popperOffsets.y - state.rects.reference.y
    const { width, height } = state.rects.popper
    const buttons = [...document.querySelectorAll(".besser-connect-button")]
    popperOffsets.y += verticalShiftToClear(
      { left, top, right: left + width, bottom: top + height },
      buttons.map((button) => button.getBoundingClientRect())
    )
  },
}

/**
 * Tooltip of a canvas control. It opens to the left, over the canvas, so it stays out of the way there: it lets
 * clicks through, waits before it opens, and is gone as soon as the control is pressed or left.
 */
export function ControlTooltip({ title, children }: { title: string; children: ReactElement }) {
  const [open, setOpen] = useState(false)
  return (
    <Tooltip
      placement="left"
      title={title}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      // The control may zoom or lay out, which moves a "+" under an open tooltip.
      onPointerDown={() => setOpen(false)}
      enterDelay={400}
      disableInteractive
      slotProps={{
        popper: { modifiers: [CLEAR_OF_CONNECT_BUTTONS] },
        transition: { timeout: { enter: 150, exit: 0 } },
      }}
    >
      {children}
    </Tooltip>
  )
}
