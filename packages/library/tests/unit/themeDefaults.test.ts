/**
 * The package drew solid black classes in a host that sets no theme: app.css
 * read `--besser-background`, `--besser-primary-contrast` and others that only
 * the web app's theme switcher defined, and an SVG fill without a value is
 * black.
 */
import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { CSS_VARIABLE_FALLBACKS } from "@/constants"

const lib = resolve(__dirname, "../../lib")
const css = readFileSync(resolve(lib, "styles/app.css"), "utf8")

/** Variables of the first rule whose selector is exactly `selector`. */
const block = (selector: string): Record<string, string> => {
  const start = css.indexOf(`\n${selector} {`)
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start))
  return Object.fromEntries(
    [...body.matchAll(/(--besser-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]])
  )
}
const light = block(":where(:root)")
const dark = block(':where(html.dark, :root[data-theme="dark"])')

describe("theme defaults in app.css", () => {
  it("defines the palette the exports fall back to", () => {
    expect(light).toMatchObject(CSS_VARIABLE_FALLBACKS)
  })

  it("defines every variable that is read without a fallback", () => {
    const sources = readdirSync(lib, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(css|tsx?)$/.test(f))
      .map((f) => readFileSync(resolve(lib, f), "utf8"))
    const read = sources.flatMap((s) =>
      [...s.matchAll(/var\(\s*(--besser-[\w-]+)\s*\)/g)].map((m) => m[1])
    )
    const defined = new Set(
      [...css.matchAll(/(--besser-[\w-]+)\s*:/g)].map((m) => m[1])
    )
    expect([...new Set(read)].filter((name) => !defined.has(name))).toEqual([])
  })

  it("sets the palette without specificity, so a host's own :root values win", () => {
    // jsdom counts the specificity of `:where`, so read the selectors instead.
    const selectors = [...css.matchAll(/^([^{}@/*]+)\{[^}]*--besser-primary:/gm)].map((m) => m[1].trim())
    expect(selectors).toHaveLength(2)
    expect(selectors.filter((selector) => !/^:where\(.*\)$/.test(selector))).toEqual([])
  })

  it("has a dark value for each colour, so a dark host gets no white boxes", () => {
    // The selection orange is the same in both themes.
    const { "--besser-interactive-selection": _, ...colours } = light
    expect(Object.keys(dark).sort()).toEqual(Object.keys(colours).sort())
  })
})
