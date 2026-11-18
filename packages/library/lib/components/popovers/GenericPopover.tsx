import React, { ReactNode, useMemo } from "react"
import { Popover, PopoverOrigin, Paper } from "@mui/material"

interface GenericPopoverProps {
  id: string
  anchorEl: Element | null
  open: boolean
  onClose: () => void
  children: ReactNode
  anchorOrigin?: PopoverOrigin
  transformOrigin?: PopoverOrigin
  maxHeight?: number
  maxWidth?: number
  minWidth?: number
  style?: React.CSSProperties
}

export const GenericPopover: React.FC<GenericPopoverProps> = ({
  id,
  anchorEl,
  open,
  onClose,
  children,
  anchorOrigin = { vertical: "top", horizontal: "right" },
  transformOrigin = { vertical: "top", horizontal: "left" },
  maxHeight = 500,
  maxWidth = 278,
  minWidth = 200,
  style,
}) => {
  // Resolve the closest .besser-editor container so the popover portal
  // inherits the scoped CSS custom properties (theme variables).
  const container = useMemo(() => {
    if (!anchorEl) return undefined
    const el =
      anchorEl instanceof SVGElement
        ? (anchorEl.closest(".besser-editor") ??
          anchorEl.ownerSVGElement?.closest(".besser-editor"))
        : anchorEl.closest(".besser-editor")
    return (el as HTMLElement) ?? undefined
  }, [anchorEl])

  return (
    <Popover
      id={open ? id : undefined}
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={anchorOrigin}
      transformOrigin={transformOrigin}
      container={container}
      style={{ maxHeight, width: "100%", ...style }}
      // The visible surface is the inner Paper; MUI's own popover paper only positions it.
      slotProps={{
        paper: {
          sx: { background: "transparent", boxShadow: "none", borderRadius: "12px" },
        },
      }}
      onClick={(e) => {
        e.stopPropagation()
      }}
    >
      <Paper
        elevation={0}
        sx={{
          // The app's popover surface: hairline, 12px radius, soft drop.
          border: "1px solid var(--besser-gray, #e9ecef)",
          borderRadius: "12px",
          boxShadow: "var(--shadow-popover, 0 8px 24px -12px rgb(0 0 0 / 22%))",
          color: "var(--besser-primary-contrast, #0f172a)",
          width: "100%",
          maxWidth,
          minWidth,
          px: 1,
          py: 1.25,
          display: "flex",
          flex: 1,
          flexDirection: "column",
          backgroundColor: "var(--besser-background-variant, #f8f9fa)",
        }}
      >
        {children}
      </Paper>
    </Popover>
  )
}
