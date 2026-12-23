import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import {
  Checkbox,
  FormControlLabel,
  MenuItem,
  MenuList,
  Radio,
  TextField,
  ThemeProvider,
} from "@mui/material"
import { inspectorTheme } from "@/styles/inspector-theme"

/**
 * MUI paints disabled labels and helper texts in fixed greys of its light
 * palette: "Optional" of an ID attribute was 1.08:1 on the dark panel, the hint
 * under "Association name" 2.31:1. They follow the host's tokens instead.
 */
const colour = (text: string) => getComputedStyle(screen.getByText(text)).color

const css = readFileSync(resolve(__dirname, "../../lib/styles/app.css"), "utf8")

/** One of each kind of field, in the panel; `locked` wraps them the way InspectorLockGate does. */
const looksOfFields = (locked: boolean) => {
  const fields = (
    <>
      <div className="bp-field" data-testid="row" />
      <TextField defaultValue="books" slotProps={{ input: { "data-testid": "text" } as object }} />
      <TextField type="number" defaultValue={3} slotProps={{ input: { "data-testid": "number" } as object }} />
      <TextField select value="a" slotProps={{ input: { "data-testid": "list" } as object }}>
        <MenuItem value="a">Association</MenuItem>
      </TextField>
      <Checkbox data-testid="checkbox" />
      <Checkbox checked data-testid="checked" />
      <Radio checked data-testid="radio" />
    </>
  )
  const { unmount } = render(
    <ThemeProvider theme={inspectorTheme}>
      <style>{css}</style>
      <div className="besser-properties-panel">
        {locked ? <fieldset className="bp-lock-fields" disabled>{fields}</fieldset> : fields}
      </div>
    </ThemeProvider>
  )
  const looks = ["row", "text", "number", "list", "checkbox", "checked", "radio"].map((id) => {
    const { background, backgroundColor, color, opacity } = getComputedStyle(screen.getByTestId(id))
    return { id, fill: background || backgroundColor, ink: color, opacity }
  })
  unmount()
  return looks
}

describe("fields of a locked element", () => {
  it("all look the same, unlike an editable one, and are not faded", () => {
    const editable = looksOfFields(false)
    const locked = looksOfFields(true)
    for (const [i, { id, fill, ink, opacity }] of locked.entries()) {
      expect({ id, fill, ink }).toEqual({ id, fill: locked[0].fill, ink: "var(--bp-muted)" })
      expect(fill, id).toMatch(/--bp-fg/)
      expect(fill, id).not.toBe(editable[i].fill)
      expect(opacity || "1", id).toBe("1")
    }
  })
})

describe("inspector text colours", () => {
  it("draw a disabled label in the muted text colour", () => {
    render(
      <ThemeProvider theme={inspectorTheme}>
        <FormControlLabel disabled control={<Checkbox />} label="Optional" />
      </ThemeProvider>
    )
    expect(screen.getByText("Optional")).toHaveClass("Mui-disabled")
    expect(colour("Optional")).toMatch(/--besser-gray-variant/)
  })

  it("draw helper texts in the muted, and errors in the danger colour", () => {
    render(
      <ThemeProvider theme={inspectorTheme}>
        <TextField helperText="Hidden on the canvas" />
        <TextField disabled helperText="Locked" />
        <TextField error helperText="Not a multiplicity" />
      </ThemeProvider>
    )
    expect(colour("Hidden on the canvas")).toMatch(/--besser-gray-variant/)
    expect(colour("Locked")).toMatch(/--besser-gray-variant/)
    expect(colour("Not a multiplicity")).toMatch(/--besser-danger/)
  })

  it("draw a heading of a menu, a disabled item, unfaded in the muted text colour", () => {
    render(
      <ThemeProvider theme={inspectorTheme}>
        <MenuList>
          <MenuItem disabled>── classes ──</MenuItem>
        </MenuList>
      </ThemeProvider>
    )
    expect(getComputedStyle(screen.getByText("── classes ──")).opacity).toBe("1")
    expect(colour("── classes ──")).toMatch(/--besser-gray-variant/)
  })
})
