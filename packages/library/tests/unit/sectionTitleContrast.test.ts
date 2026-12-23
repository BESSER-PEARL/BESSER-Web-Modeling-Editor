import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * The 12px section titles were 4.42:1 on the light theme, under WCAG AA. The
 * palette's own, darker colour never applied: `.bp-section-title` comes later
 * in app.css with the same specificity and won.
 */
const css = readFileSync(resolve(__dirname, "../../lib/styles/app.css"), "utf8")

type Rgb = [number, number, number]
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Foreground and surface of the web app's two themes. */
const THEMES: [string, Rgb, Rgb][] = [
  ["light", [19, 23, 32], [255, 255, 255]],
  ["dark", [231, 235, 239], [18, 23, 33]],
]

const colourOf = (className: string) => {
  const style = document.createElement("style")
  // jsdom resolves the cascade but not custom properties: keep the raw value.
  style.textContent = [...css.matchAll(/^\.(?:bp|besser-sidebar__)[^{}]*section-title \{[^}]*\}/gm)]
    .map((m) => m[0].replace(/(\n\s*)color: ([^;]+);/, '$1font-family: "$2";'))
    .join("\n")
  const el = document.createElement("div")
  el.className = className
  document.head.append(style)
  document.body.append(el)
  const value = getComputedStyle(el).fontFamily.replace(/"/g, "")
  style.remove()
  el.remove()
  return value
}

describe("section titles", () => {
  it.each(THEMES)("reach 4.5:1 in the inspector, %s theme", (_, fg, surface) => {
    const colour = colourOf("bp-section-title").replace(
      "var(--bp-muted)",
      /--bp-muted: ([^;]+);/.exec(css)![1]
    )
    const share = /var\(--bp-fg\) (\d+)%/.exec(colour)
    const p = Number(share?.[1]) / 100
    const mixed = fg.map((v, i) => p * v + (1 - p) * surface[i]) as Rgb
    expect(contrast(mixed, surface)).toBeGreaterThanOrEqual(4.5)
  })

  it("use the palette's own colour in the palette", () => {
    expect(colourOf("bp-section-title besser-sidebar__section-title")).toMatch(
      /--besser-gray-variant/
    )
  })
})
