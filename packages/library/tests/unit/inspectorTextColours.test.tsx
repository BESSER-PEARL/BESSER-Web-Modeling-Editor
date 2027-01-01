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
  Switch,
  TextField,
  ThemeProvider,
} from "@mui/material"
import CodeEditorImpl from "@/components/inspectors/_shared/CodeEditorImpl"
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

/** The background and ink of parts of a code box and a switch, in the panel. */
const looksOf = (selectors: string[], { locked = false, theme = "light" as "light" | "dark" }) => {
  document.documentElement.setAttribute("data-theme", theme)
  const fields = (
    <>
      <CodeEditorImpl value={"# total\nreturn 1"} language="python" theme={theme} />
      <Switch checked />
    </>
  )
  const { container, unmount } = render(
    <ThemeProvider theme={inspectorTheme}>
      <div className="besser-properties-panel">
        {locked ? <fieldset className="bp-lock-fields" disabled>{fields}</fieldset> : fields}
      </div>
    </ThemeProvider>
  )
  // After CodeMirror's own rules: jsdom goes by the order of the rules, not by their specificity.
  const style = document.head.appendChild(document.createElement("style"))
  style.textContent = css
  const looks = selectors.map((selector) => {
    const { background, backgroundColor, color } = getComputedStyle(container.querySelector(selector)!)
    return { fill: background || backgroundColor, ink: color }
  })
  unmount()
  style.remove()
  document.documentElement.removeAttribute("data-theme")
  return looks
}

type Rgba = [number, number, number, number]

/** Surface and ink of the web app's two themes. */
const APP = {
  light: { "--bp-surface": "#ffffff", "--bp-fg": "#18181b" },
  dark: { "--bp-surface": "#111111", "--bp-fg": "#f5f5f5" },
}

/** A colour in a theme of the app; jsdom leaves `var()` and `color-mix()` as they are written. */
const rgba = (value: string, theme: "light" | "dark"): Rgba => {
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, transparent\)$/.exec(value)
  if (mix) return [...rgba(mix[1], theme).slice(0, 3), Number(mix[2]) / 100] as Rgba
  const token = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  if (token) {
    const tokens: Record<string, string> = APP[theme]
    return rgba(tokens[token] ?? new RegExp(`${token}: ([^;]+);`).exec(css)![1], theme)
  }
  const hex = /^#(..)(..)(..)$/.exec(value)
  const [r, g, b, a = 1] = hex ? hex.slice(1).map((v) => parseInt(v, 16)) : value.match(/[\d.]+/g)!.map(Number)
  return [r, g, b, a]
}
const over = ([r, g, b, a]: Rgba, below: Rgba) =>
  [...[r, g, b].map((v, i) => a * v + (1 - a) * below[i]), 1] as Rgba
const luminance = (colour: Rgba) => {
  const [r, g, b] = colour.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (ink: Rgba, fill: Rgba) => {
  const [hi, lo] = [luminance(over(ink, fill)), luminance(fill)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const CODE = {
  python: '@cached\ndef total(self, a: int = 1) -> str:\n    # comment\n    if a is None and True:\n        raise ValueError("no")\n    return f"Hello {self.name}\\n" + "a\\tb"\nclass Book(Item):\n    price = 12.5',
  bal: 'def total(a: int) -> str {\n  // comment\n  if (true) { return "none"; }\n  return this.price + 12.5;\n}',
}
/** One word of each colour the check is about. */
const WORDS = {
  python: ["def", "# comment", 'f"Hello ', "\\t", '"no"', "12.5", "None"],
  bal: ["def", "// comment", "int", '"none"', "12.5", "true"],
}

/** The words of a code box, and the one with the lowest contrast on its line, with the caret on it or not. */
const contrastsOfCode = (theme: "light" | "dark", language: "python" | "bal") => {
  document.documentElement.setAttribute("data-theme", theme)
  const { container, unmount } = render(
    <div className="besser-properties-panel" style={{ color: APP[theme]["--bp-fg"] }}>
      <CodeEditorImpl value={CODE[language]} language={language} theme={theme} />
    </div>
  )
  const style = document.head.appendChild(document.createElement("style"))
  style.textContent = css
  const fill = (selector: string) => {
    const { background, backgroundColor } = getComputedStyle(container.querySelector(selector)!)
    return rgba(background || backgroundColor, theme)
  }
  const measured = [
    { parts: ".cm-line, .cm-line span", box: ".cm-editor", active: ".cm-line.cm-activeLine" },
    { parts: ".cm-lineNumbers .cm-gutterElement", box: ".cm-gutters", active: ".cm-activeLineGutter" },
  ].flatMap(({ parts, box, active }) =>
    [...container.querySelectorAll(parts)].map((part) => {
      const ink = rgba(getComputedStyle(part).color, theme)
      const fills = [fill(box), over(fill(active), fill(box))]
      return { word: part.textContent!, contrast: Math.min(...fills.map((f) => contrast(ink, f))) }
    })
  )
  unmount()
  style.remove()
  document.documentElement.removeAttribute("data-theme")
  const lowest = measured.reduce((a, b) => (b.contrast < a.contrast ? b : a))
  return { words: measured.map((m) => m.word), lowest }
}

describe("the code box and the switch", () => {
  it.each(["light", "dark"] as const)("are muted on the grey fill when locked, in the %s theme", (theme) => {
    const parts = [".cm-editor", ".cm-gutters", ".cm-line", ".MuiSwitch-thumb", ".MuiSwitch-track"]
    const [box, gutters, line, thumb, track] = looksOf(parts, { locked: true, theme })
    expect(box.fill).toMatch(/--bp-fg.*8%/)
    expect(gutters).toEqual({ fill: "rgba(0, 0, 0, 0)", ink: "var(--bp-muted)" })
    expect(line.ink).toBe("var(--bp-muted)")
    expect([thumb.fill, track.fill]).toEqual(["var(--bp-muted)", "var(--bp-muted)"])

    const [openBox, , , openThumb] = looksOf(parts, { theme })
    expect(openBox.fill).not.toBe(box.fill)
    expect(openThumb.fill).not.toBe(thumb.fill)
  })

  it.each([
    ["light", "python"],
    ["light", "bal"],
    ["dark", "python"],
    ["dark", "bal"],
  ] as const)("give every word and line number 4.5:1, also on the line with the caret, %s %s", (theme, language) => {
    const { words, lowest } = contrastsOfCode(theme, language)
    expect(words).toEqual(expect.arrayContaining(WORDS[language]))
    expect(lowest.contrast, JSON.stringify(lowest)).toBeGreaterThanOrEqual(4.5)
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
