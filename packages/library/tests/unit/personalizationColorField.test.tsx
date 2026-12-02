/**
 * The text-colour field of the personalization editor keeps develop's picker:
 * preset swatches, an "Original" reset and a custom chip that opens react-color's
 * SketchPicker inline, without an alpha slider.
 */
import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { PersonalizationEditor } from "@/services/userMetaModel/personalization/PersonalizationEditor"
import { Locale } from "@/typings"

const renderEditor = (color?: string) => {
  const onChange = vi.fn()
  render(
    <PersonalizationEditor
      locale={Locale.en}
      defaultOpen
      value={color ? { presentation: { color } } : {}}
      onChange={onChange}
    />
  )
  return onChange
}

const lastColor = (onChange: ReturnType<typeof vi.fn>) =>
  onChange.mock.calls[onChange.mock.calls.length - 1][0]?.presentation?.color

describe("personalization text colour", () => {
  it("opens the SketchPicker inline from the custom chip, without alpha", () => {
    const onChange = renderEditor()
    fireEvent.click(screen.getAllByRole("button", { name: "Custom color" })[0])

    const hex = screen.getByDisplayValue("000000")
    expect(screen.getByText("hex")).toBeTruthy()
    // disableAlpha hides the alpha field
    expect(screen.getByText("a").parentElement!.parentElement!.style.display).toBe("none")
    fireEvent.change(hex, { target: { value: "123abc" } })
    expect(lastColor(onChange)).toBe("#123abc")
  })

  it("picks a preset and resets to the original colour", () => {
    const onChange = renderEditor("#ff0000")
    fireEvent.click(screen.getAllByRole("button", { name: "blue" })[0])
    expect(lastColor(onChange)).toBe("#0000ff")

    fireEvent.click(screen.getAllByTitle("Keep the original text color")[0])
    expect(lastColor(onChange)).toBeUndefined()
  })
})
