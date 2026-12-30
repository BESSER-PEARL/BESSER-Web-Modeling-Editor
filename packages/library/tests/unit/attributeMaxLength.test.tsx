/**
 * Optional maximum length (`maxLength`) of str attributes: the "Maximum length
 * (optional)" field in the class inspector (under the default value), its
 * validation, clearing, the type change and the length on the canvas row.
 */
import { describe, it, expect, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { ClassNodeElement, ClassNodeProps } from "@/types"
import {
  formatDisplayName,
  isLengthType,
  lengthPatchForTypeChange,
  parseMaxLength,
} from "@/utils/classifierMemberDisplay"

vi.mock("@uiw/react-codemirror", async () => {
  const ReactModule = await import("react")
  return {
    default: (props: { value?: string }) =>
      ReactModule.createElement("textarea", {
        "data-testid": "codemirror",
        value: props.value ?? "",
        readOnly: true,
      }),
  }
})
vi.mock("@codemirror/lang-python", () => ({ python: () => [] }))

const attribute = (
  type: string,
  extra: Partial<ClassNodeElement> = {}
): ClassNodeElement => ({
  id: "a1",
  name: "name",
  attributeType: type,
  visibility: "public",
  // Keeps the per-row options section open.
  isDerived: true,
  ...extra,
})

const renderPanel = (attrs: ClassNodeElement[]) => {
  const store = createDiagramStore(new Y.Doc())
  const node: Node = {
    id: "class-1",
    type: "class",
    position: { x: 0, y: 0 },
    width: 200,
    height: 110,
    data: { name: "Person", attributes: attrs, methods: [] },
  }
  store.getState().setNodes([node])
  const utils = render(
    <DiagramStoreContext.Provider value={store as StoreApi<DiagramStore>}>
      <ClassEditPanel elementId="class-1" />
    </DiagramStoreContext.Provider>
  )
  return { store, ...utils }
}

const getAttr = (store: StoreApi<DiagramStore>): ClassNodeElement =>
  (
    store.getState().nodes.find((n) => n.id === "class-1")!
      .data as ClassNodeProps
  ).attributes[0]

const LABEL = "Maximum length (optional)"
const lengthField = () => screen.getByRole("textbox", { name: LABEL })
const queryLengthField = () => screen.queryByRole("textbox", { name: LABEL })

// A length is written when its field is left (blur) or on Enter.
const enter = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

describe("attribute max length — field", () => {
  it("shows the field for str, with the label as placeholder", () => {
    renderPanel([attribute("str")])
    expect(lengthField()).toBeInTheDocument()
    expect(lengthField()).toHaveAttribute("placeholder", LABEL)
  })

  it.each(["int", "float", "bool", "date", "datetime", "time", "any", "Customer"])(
    "hides the field for %s",
    (type) => {
      renderPanel([attribute(type)])
      expect(queryLengthField()).toBeNull()
    }
  )

  it("sits directly under the default value and above the range row", () => {
    renderPanel([attribute("str")])
    const defaultField = screen.getByRole("textbox", { name: "Default value" })
    const DOCUMENT_POSITION_FOLLOWING = 4
    expect(
      defaultField.compareDocumentPosition(lengthField()) &
        DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    // Nothing else sits between the two fields.
    const all = Array.from(
      document.querySelectorAll<HTMLInputElement>("input[type='text'], input:not([type])")
    )
    expect(all.indexOf(lengthField() as HTMLInputElement)).toBe(
      all.indexOf(defaultField as HTMLInputElement) + 1
    )
  })

  it("is hidden for an enumeration's literals", () => {
    const store = createDiagramStore(new Y.Doc())
    store.getState().setNodes([
      {
        id: "class-1",
        type: "class",
        position: { x: 0, y: 0 },
        width: 200,
        height: 110,
        data: {
          name: "Color",
          stereotype: "Enumeration",
          attributes: [attribute("str")],
          methods: [],
        },
      } as Node,
    ])
    render(
      <DiagramStoreContext.Provider value={store as StoreApi<DiagramStore>}>
        <ClassEditPanel elementId="class-1" />
      </DiagramStoreContext.Provider>
    )
    expect(queryLengthField()).toBeNull()
  })

  it("leaves a new attribute without a length", () => {
    const { store } = renderPanel([attribute("str")])
    expect(getAttr(store).maxLength).toBeUndefined()
    expect(lengthField()).toHaveValue("")
  })

  it("opens the options section for a row that has a length", () => {
    renderPanel([attribute("str", { isDerived: false, maxLength: 50 })])
    expect(lengthField()).toHaveValue("50")
  })
})

describe("attribute max length — entry", () => {
  it("stores the length typed into the field on blur", () => {
    const { store } = renderPanel([attribute("str")])
    enter(lengthField(), "100")
    expect(getAttr(store).maxLength).toBe(100)
  })

  it("stores a valid length as it is typed, without waiting for blur", async () => {
    const { store } = renderPanel([attribute("str")])
    await userEvent.type(lengthField(), "50")
    expect(getAttr(store).maxLength).toBe(50)
    expect(lengthField()).toHaveValue("50")
  })

  it("keeps the length when the panel closes with the field still focused", async () => {
    const { store, unmount } = renderPanel([attribute("str")])
    await userEvent.type(lengthField(), "100")
    unmount()
    expect(getAttr(store).maxLength).toBe(100)
  })

  it("keeps the stored length while a refused entry is typed", async () => {
    const { store } = renderPanel([attribute("str", { maxLength: 20 })])
    fireEvent.change(lengthField(), { target: { value: "2x" } })
    expect(getAttr(store).maxLength).toBe(20)
  })

  it.each(["0", "-5", "1.5", "abc", "1e3"])(
    "refuses %s and keeps the stored length",
    (entry) => {
      const { store } = renderPanel([attribute("str", { maxLength: 20 })])
      enter(lengthField(), entry)
      expect(getAttr(store).maxLength).toBe(20)
      expect(
        screen.getByText("Enter a whole number of at least 1")
      ).toBeInTheDocument()
    }
  )

  it("puts the length back when what is typed is refused in the end", async () => {
    const { store } = renderPanel([attribute("str", { maxLength: 80 })])
    await userEvent.clear(lengthField())
    await userEvent.type(lengthField(), "5x")
    expect(getAttr(store).maxLength).toBe(80)
  })

  it("clears the length when the field is emptied", () => {
    const { store } = renderPanel([attribute("str", { maxLength: 50 })])
    expect(lengthField()).toHaveValue("50")
    enter(lengthField(), "")
    expect(getAttr(store).maxLength).toBeUndefined()
  })
})

describe("attribute max length — type changes", () => {
  it("clears the length when the type is no longer str", () => {
    const { store } = renderPanel([attribute("str", { maxLength: 50 })])
    fireEvent.mouseDown(screen.getByText("str"))
    fireEvent.click(screen.getByRole("option", { name: "int (integer)" }))
    const attr = getAttr(store)
    expect(attr.attributeType).toBe("int")
    expect(attr.maxLength).toBeUndefined()
    expect(queryLengthField()).toBeNull()
  })

  it("keeps the length when str is chosen again", () => {
    const { store } = renderPanel([attribute("str", { maxLength: 50 })])
    fireEvent.mouseDown(screen.getByText("str"))
    fireEvent.click(screen.getByRole("option", { name: "str (string)" }))
    expect(getAttr(store).maxLength).toBe(50)
  })

  it("clears the length when the shorthand in the name field changes the type", () => {
    const { store } = renderPanel([attribute("str", { maxLength: 50 })])
    const nameField = screen.getByDisplayValue("name")
    fireEvent.change(nameField, { target: { value: "name: int" } })
    fireEvent.blur(nameField)
    expect(getAttr(store).attributeType).toBe("int")
    expect(getAttr(store).maxLength).toBeUndefined()
  })

  // Closing the panel removes the focused field without a blur.
  it("clears the length when the panel closes with the shorthand still focused", async () => {
    const { store, unmount } = renderPanel([attribute("str", { maxLength: 50 })])
    await userEvent.type(screen.getByDisplayValue("name"), ": int")
    unmount()
    expect(getAttr(store).attributeType).toBe("int")
    expect(getAttr(store).maxLength).toBeUndefined()
  })

  it("clears the value range too when the panel closes that way", async () => {
    const { store, unmount } = renderPanel([attribute("int", { minValue: 18, maxValue: 65 })])
    await userEvent.type(screen.getByDisplayValue("name"), ": str")
    unmount()
    expect(getAttr(store).attributeType).toBe("str")
    expect(getAttr(store).minValue).toBeUndefined()
    expect(getAttr(store).maxValue).toBeUndefined()
  })

  it("does not bring back a class deleted while the type is typed", async () => {
    const { store, unmount } = renderPanel([attribute("str", { maxLength: 50 })])
    await userEvent.type(screen.getByDisplayValue("name"), ": int")
    act(() => store.getState().setNodes([]))
    unmount()
    expect(store.getState().nodes).toEqual([])
  })

  it("keeps the length when the panel closes on a type that ends as str", async () => {
    const { store, unmount } = renderPanel([attribute("str", { maxLength: 50 })])
    await userEvent.type(screen.getByDisplayValue("name"), ": str")
    unmount()
    expect(getAttr(store)).toMatchObject({ attributeType: "str", maxLength: 50 })
  })

  it("writes nothing when the panel closes and no length has to go", () => {
    const { store, unmount } = renderPanel([attribute("str", { maxLength: 50 })])
    const nodes = store.getState().nodes
    unmount()
    expect(store.getState().nodes).toBe(nodes)
  })

  it("keeps the length when the same type is retyped in the name field", async () => {
    const { store } = renderPanel([attribute("str", { maxLength: 50 })])
    await userEvent.type(screen.getByDisplayValue("name"), "{Backspace}e")
    await userEvent.tab()
    expect(getAttr(store)).toMatchObject({ attributeType: "str", maxLength: 50 })
  })
})

describe("attribute max length — helpers", () => {
  it("isLengthType: only str", () => {
    expect(isLengthType("str")).toBe(true)
    for (const type of ["int", "float", "bool", "date", "Customer", undefined]) {
      expect(isLengthType(type)).toBe(false)
    }
  })

  it("parseMaxLength: empty clears, a positive whole number only", () => {
    expect(parseMaxLength("")).toBeUndefined()
    expect(parseMaxLength("   ")).toBeUndefined()
    expect(parseMaxLength("50")).toBe(50)
    expect(parseMaxLength(" 100 ")).toBe(100)
    for (const bad of ["0", "-1", "1.5", "abc", "1e3", "5 0", "-"]) {
      expect(parseMaxLength(bad)).toBeNull()
    }
  })

  it("lengthPatchForTypeChange only names a length that no longer fits", () => {
    expect(lengthPatchForTypeChange({ maxLength: 50 }, "str")).toEqual({})
    expect(lengthPatchForTypeChange({}, "int")).toEqual({})
    const patch = lengthPatchForTypeChange({ maxLength: 50 }, "int")
    expect(Object.keys(patch)).toEqual(["maxLength"])
    expect(patch.maxLength).toBeUndefined()
  })
})

describe("attribute max length — canvas row", () => {
  const row = (extra: Partial<ClassNodeElement>) => ({
    name: "name",
    attributeType: "str",
    ...extra,
  })

  it("shows the length in the type", () => {
    expect(formatDisplayName(row({ maxLength: 50 }))).toBe("+ name: str(50)")
  })

  it("shows nothing without a length", () => {
    expect(formatDisplayName(row({}))).toBe("+ name: str")
  })

  it("ignores a length on a type other than str", () => {
    expect(
      formatDisplayName(row({ attributeType: "int", maxLength: 50 }))
    ).toBe("+ name: int")
  })

  it("goes with the other markers and in ER mode", () => {
    expect(
      formatDisplayName(row({ maxLength: 50, isId: true, isOptional: true }))
    ).toBe("+ name?: str(50) {id}")
    expect(formatDisplayName(row({ maxLength: 50 }), "ER")).toBe(
      "name: str(50)"
    )
  })
})
