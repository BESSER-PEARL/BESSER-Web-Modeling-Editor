import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { Checkbox, FormControlLabel, TextField, ThemeProvider } from "@mui/material"
import { inspectorTheme } from "@/styles/inspector-theme"

/**
 * MUI paints disabled labels and helper texts in fixed greys of its light
 * palette: "Optional" of an ID attribute was 1.08:1 on the dark panel, the hint
 * under "Association name" 2.31:1. They follow the host's tokens instead.
 */
const colour = (text: string) => getComputedStyle(screen.getByText(text)).color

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

  it("do not fade the fields of a locked element", () => {
    const css = readFileSync(resolve(__dirname, "../../lib/styles/app.css"), "utf8")
    const rules = [...css.matchAll(/^(\.bp-lock-fields[^{]*)\{([^}]*)\}/gm)]
    expect(rules.length).toBeGreaterThan(1)
    expect(rules.filter(([, , body]) => /opacity/.test(body))).toEqual([])
  })
})
