import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { __testing } from "@/utils/exportUtils"

/**
 * Models and agent configs saved by develop's editor carry colours such as
 * `var(--apollon-primary-contrast)`; the old engine's theme defined 19
 * `--apollon-*` variables (webapp `themings.json` on develop).
 */
const DEVELOP_THEME_VARIABLES = [
  "primary",
  "primary-contrast",
  "secondary",
  "alert-warning-yellow",
  "alert-warning-background",
  "alert-warning-border",
  "background",
  "background-inverse",
  "background-variant",
  "gray",
  "grid",
  "gray-variant",
  "alert-danger-color",
  "alert-danger-background",
  "alert-danger-border",
  "switch-box-border-color",
  "list-group-color",
  "btn-outline-secondary-color",
  "modal-bottom-border",
]

describe("old editor colour variables", () => {
  it("are aliased to the --besser-* tokens on the canvas", () => {
    const css = readFileSync(
      resolve(__dirname, "../../lib/styles/app.css"),
      "utf8"
    )
    for (const name of DEVELOP_THEME_VARIABLES) {
      expect(css).toContain(`--apollon-${name}: var(--besser-${name});`)
    }
  })

  it("resolve in an exported SVG like their --besser-* counterpart", () => {
    const { resolveCSSVariable } = __testing
    expect(resolveCSSVariable("var(--apollon-primary-contrast)")).toBe(
      resolveCSSVariable("var(--besser-primary-contrast)")
    )
    expect(resolveCSSVariable("var(--apollon-background, #123456)")).toBe(
      "#ffffff"
    )
    expect(
      resolveCSSVariable("var(--apollon-primary)", {
        "--besser-primary": "#abcdef",
      })
    ).toBe("#abcdef")
  })
})
