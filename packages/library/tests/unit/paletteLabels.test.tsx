/**
 * Palette items were named after the default name of the element they create,
 * or after the node type: the class palette read "Class, Class, Enumeration,
 * constraint", and the state palette "State" three times, "StateInitialNode"
 * and "StateCodeBlock" three times, also in a German editor.
 */
import { describe, expect, it } from "vitest"
import { CommentConfig, dropElementConfigs, type DropElementConfig } from "@/constants"
import { paletteLabel } from "@/components/DraggableGhost"
import { hasTranslation } from "@/i18n"
import { Locale, UMLDiagramType } from "@/typings"

const labels = (diagramType: UMLDiagramType, locale = Locale.en) =>
  [...dropElementConfigs[diagramType], CommentConfig].map((entry) =>
    paletteLabel(entry, locale)
  )

describe("accessible names of the palette items", () => {
  it.each(Object.values(UMLDiagramType))("are distinct in %s", (diagramType) => {
    const all = labels(diagramType)
    expect(new Set(all).size).toBe(all.length)
  })

  it.each(Object.values(UMLDiagramType))("are words, not node types, in %s", (diagramType) => {
    const types = new Set<string>(
      dropElementConfigs[diagramType].map((entry) => entry.type)
    )
    // These type names are the plain English word.
    for (const word of ["State", "Configuration"]) types.delete(word)
    expect(labels(diagramType).filter((label) => types.has(label))).toEqual([])
  })

  it("say what differs between variants of one element", () => {
    expect(labels(UMLDiagramType.ClassDiagram).slice(0, 2)).toEqual([
      "Class",
      "Class with method",
    ])
    expect(labels(UMLDiagramType.StateMachineDiagram)).toEqual(
      expect.arrayContaining([
        "State",
        "State with entry action",
        "State with entry and error actions",
        "Initial State",
        "Code block: transition condition",
      ])
    )
  })

  it("follow the editor language", () => {
    expect(labels(UMLDiagramType.StateMachineDiagram, Locale.de)).toEqual(
      expect.arrayContaining(["Zustand", "Startzustand", "Endzustand"])
    )
    expect(labels(UMLDiagramType.ClassDiagram, Locale.de)).toContain("Klasse")
  })

  it("have a translation or an English text for every key", () => {
    for (const diagramType of Object.values(UMLDiagramType)) {
      for (const { type, label, labelKey } of dropElementConfigs[diagramType]) {
        if (labelKey) expect(!!label || hasTranslation(labelKey), type).toBe(true)
      }
    }
  })

  it("stay the default name, or the type, of an entry a host registers", () => {
    const entry = { type: "class", width: 1, height: 1, svg: () => null } as DropElementConfig
    expect(paletteLabel({ ...entry, defaultData: { name: "Customer" } }, Locale.de)).toBe("Customer")
    expect(paletteLabel(entry, Locale.de)).toBe("class")
  })
})
