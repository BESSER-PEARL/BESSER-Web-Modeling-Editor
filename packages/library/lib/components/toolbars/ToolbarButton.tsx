import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react"
import { Tooltip } from "@mui/material"
import { ThemeProvider } from "@mui/material/styles"
import { useIsFinger } from "@/store/pointerStore"
import { inspectorTheme } from "@/styles/inspector-theme"
import { keyboardButtonProps } from "./keyboardActivation"

interface ToolbarButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name and tooltip text. */
  label: string
  danger?: boolean
  children: ReactNode
}

/**
 * 28px icon button for the floating node / edge toolbars (styles in
 * app.css, `.besser-toolbar-button`). Tooltip uses the inspector theme so
 * it matches the properties pane. A finger has to rest on the button for it:
 * the browser counts a tap as hovering too, and the toolbar may open there.
 */
export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  ({ label, danger = false, children, className, style, ...rest }, ref) => {
    const [open, setOpen] = useState(false)
    return (
      <ThemeProvider theme={inspectorTheme}>
        <Tooltip
          title={label}
          open={open}
          onOpen={({ type }) => setOpen(type !== "mouseover" || !useIsFinger.getState())}
          onClose={() => setOpen(false)}
          enterDelay={400}
          disableInteractive
          placement="top"
        >
          <button
            ref={ref}
            type="button"
            {...keyboardButtonProps(label)}
            {...rest}
            className={`besser-toolbar-button${danger ? " besser-toolbar-button--danger" : ""}${
              className ? ` ${className}` : ""
            }`}
            // The toolbar box is pointer-transparent; the button captures.
            style={{ pointerEvents: "auto", ...style }}
          >
            {children}
          </button>
        </Tooltip>
      </ThemeProvider>
    )
  }
)
ToolbarButton.displayName = "ToolbarButton"
