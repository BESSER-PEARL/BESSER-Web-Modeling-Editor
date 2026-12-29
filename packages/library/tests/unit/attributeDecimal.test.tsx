/**
 * Optional (precision, scale) pair of float attributes: the "Precision
 * (optional)" and "Scale (optional)" fields in the class inspector (under the
 * default value), their validation, clearing, the type change and the pair on
 * the canvas row (`float(10,2)`).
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
  decimalFitsType,
  decimalPatchForTypeChange,
  formatDisplayName,
  isDecimalType,
  parseDecimalPart,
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
  name: "price",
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
    data: { name: "Item", attributes: attrs, methods: [] },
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

const PRECISION = "Precision (optional)"
const SCALE = "Scale (optional)"
const precisionField = () => screen.getByRole("textbox", { name: PRECISION })
const scaleField = () => screen.getByRole("textbox", { name: SCALE })
const queryPrecisionField = () =>
  screen.queryByRole("textbox", { name: PRECISION })

// A value is left (blur) or confirmed with Enter.
const enter = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

describe("attribute precision and scale — fields", () => {
  it("shows both fields for float", () => {
    renderPanel([attribute("float")])
    expect(precisionField()).toBeInTheDocument()
    expect(scaleField()).toBeInTheDocument()
    expect(screen.getByTestId("attribute-decimal")).toBeInTheDocument()
  })

  it.each(["int", "str", "bool", "date", "datetime", "time", "any", "Customer"])(
    "hides the fields for %s",
    (type) => {
      renderPanel([attribute(type)])
      expect(queryPrecisionField()).toBeNull()
    }
  )

  it("sits under the default value", () => {
    renderPanel([attribute("float")])
    const defaultField = screen.getByRole("textbox", { name: "Default value" })
    const FOLLOWING = 4
    expect(
      defaultField.compareDocumentPosition(precisionField()) & FOLLOWING
    ).toBeTruthy()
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
          attributes: [attribute("float")],
          methods: [],
        },
      } as Node,
    ])
    render(
      <DiagramStoreContext.Provider value={store as StoreApi<DiagramStore>}>
        <ClassEditPanel elementId="class-1" />
      </DiagramStoreContext.Provider>
    )
    expect(queryPrecisionField()).toBeNull()
  })

  it("leaves a new attribute without a pair", () => {
    const { store } = renderPanel([attribute("float")])
    expect(getAttr(store).precision).toBeUndefined()
    expect(getAttr(store).scale).toBeUndefined()
    expect(precisionField()).toHaveValue("")
    expect(scaleField()).toHaveValue("")
  })

  it("opens the options section for a row that has a pair", () => {
    renderPanel([
      attribute("float", { isDerived: false, precision: 10, scale: 2 }),
    ])
    expect(precisionField()).toHaveValue("10")
    expect(scaleField()).toHaveValue("2")
  })
})

describe("attribute precision and scale — entry", () => {
  it("stores a precision as it is typed, and a scale after it", async () => {
    const { store } = renderPanel([attribute("float")])
    await userEvent.type(precisionField(), "10")
    expect(getAttr(store).precision).toBe(10)
    expect(getAttr(store).scale).toBeUndefined()
    await userEvent.type(scaleField(), "2")
    expect(getAttr(store)).toMatchObject({ precision: 10, scale: 2 })
  })

  it("keeps the pair when the panel closes with a field still focused", async () => {
    const { store, unmount } = renderPanel([attribute("float")])
    await userEvent.type(precisionField(), "8")
    await userEvent.type(scaleField(), "3")
    unmount()
    expect(getAttr(store)).toMatchObject({ precision: 8, scale: 3 })
  })

  it("takes a scale of 0", () => {
    const { store } = renderPanel([attribute("float", { precision: 5 })])
    enter(scaleField(), "0")
    expect(getAttr(store)).toMatchObject({ precision: 5, scale: 0 })
  })

  it.each(["0", "-5", "1.5", "abc", "1e3"])(
    "refuses a precision of %s and keeps the stored one",
    (entry) => {
      const { store } = renderPanel([
        attribute("float", { precision: 10, scale: 2 }),
      ])
      enter(precisionField(), entry)
      expect(getAttr(store)).toMatchObject({ precision: 10, scale: 2 })
      expect(
        screen.getByText("Enter a whole number of at least 1")
      ).toBeInTheDocument()
    }
  )

  it.each(["-1", "1.5", "abc"])(
    "refuses a scale of %s and keeps the stored one",
    (entry) => {
      const { store } = renderPanel([
        attribute("float", { precision: 10, scale: 2 }),
      ])
      enter(scaleField(), entry)
      expect(getAttr(store)).toMatchObject({ precision: 10, scale: 2 })
      expect(
        screen.getByText("Enter a whole number of at least 0")
      ).toBeInTheDocument()
    }
  )

  it("refuses a scale above the precision", () => {
    const { store } = renderPanel([
      attribute("float", { precision: 5, scale: 2 }),
    ])
    enter(scaleField(), "6")
    expect(getAttr(store)).toMatchObject({ precision: 5, scale: 2 })
    expect(
      screen.getByText("Scale must not be greater than Precision")
    ).toBeInTheDocument()
  })

  it("refuses a precision below the stored scale", () => {
    const { store } = renderPanel([
      attribute("float", { precision: 10, scale: 4 }),
    ])
    enter(precisionField(), "3")
    expect(getAttr(store)).toMatchObject({ precision: 10, scale: 4 })
    expect(
      screen.getByText("Scale must not be greater than Precision")
    ).toBeInTheDocument()
  })

  it("refuses a scale without a precision", () => {
    const { store } = renderPanel([attribute("float")])
    enter(scaleField(), "2")
    expect(getAttr(store).scale).toBeUndefined()
    expect(screen.getByText("Set a precision first")).toBeInTheDocument()
  })

  it("clears the scale with the precision when the precision is emptied", () => {
    const { store } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    enter(precisionField(), "")
    expect(getAttr(store).precision).toBeUndefined()
    expect(getAttr(store).scale).toBeUndefined()
  })

  it("clears only the scale when the scale is emptied", () => {
    const { store } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    enter(scaleField(), "")
    expect(getAttr(store).precision).toBe(10)
    expect(getAttr(store).scale).toBeUndefined()
  })
})

describe("attribute precision and scale — type changes", () => {
  it("clears the pair when the type is no longer float", () => {
    const { store } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    fireEvent.mouseDown(screen.getByText("float"))
    fireEvent.click(screen.getByRole("option", { name: /^int/ }))
    const attr = getAttr(store)
    expect(attr.attributeType).toBe("int")
    expect(attr.precision).toBeUndefined()
    expect(attr.scale).toBeUndefined()
    expect(queryPrecisionField()).toBeNull()
  })

  it("clears the pair when the shorthand in the name field changes the type", () => {
    const { store } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    const nameField = screen.getByDisplayValue("price")
    fireEvent.change(nameField, { target: { value: "price: str" } })
    fireEvent.blur(nameField)
    expect(getAttr(store).attributeType).toBe("str")
    expect(getAttr(store).precision).toBeUndefined()
    expect(getAttr(store).scale).toBeUndefined()
  })

  it("clears the pair when the panel closes with the shorthand still focused", async () => {
    const { store, unmount } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    await userEvent.type(screen.getByDisplayValue("price"), ": int")
    unmount()
    expect(getAttr(store).attributeType).toBe("int")
    expect(getAttr(store).precision).toBeUndefined()
    expect(getAttr(store).scale).toBeUndefined()
  })

  it("keeps the pair when the panel closes on a type that ends as float", async () => {
    const { store, unmount } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    await userEvent.type(screen.getByDisplayValue("price"), ": float")
    unmount()
    expect(getAttr(store)).toMatchObject({
      attributeType: "float",
      precision: 10,
      scale: 2,
    })
  })

  it("writes nothing when the panel closes and no pair has to go", () => {
    const { store, unmount } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    const nodes = store.getState().nodes
    unmount()
    expect(store.getState().nodes).toBe(nodes)
  })

  it("does not bring back a class deleted while the type is typed", async () => {
    const { store, unmount } = renderPanel([
      attribute("float", { precision: 10, scale: 2 }),
    ])
    await userEvent.type(screen.getByDisplayValue("price"), ": int")
    act(() => store.getState().setNodes([]))
    unmount()
    expect(store.getState().nodes).toEqual([])
  })
})

describe("attribute precision and scale — helpers", () => {
  it("isDecimalType: only float", () => {
    expect(isDecimalType("float")).toBe(true)
    for (const type of ["int", "str", "bool", "date", "Customer", undefined]) {
      expect(isDecimalType(type)).toBe(false)
    }
  })

  it("parseDecimalPart: empty clears, whole numbers only", () => {
    expect(parseDecimalPart("", "precision")).toBeUndefined()
    expect(parseDecimalPart("  ", "scale")).toBeUndefined()
    expect(parseDecimalPart("10", "precision")).toBe(10)
    expect(parseDecimalPart(" 2 ", "scale")).toBe(2)
    expect(parseDecimalPart("0", "scale")).toBe(0)
    expect(parseDecimalPart("0", "precision")).toBeNull()
    for (const bad of ["-1", "1.5", "abc", "1e3", "5 0", "-"]) {
      expect(parseDecimalPart(bad, "precision")).toBeNull()
      expect(parseDecimalPart(bad, "scale")).toBeNull()
    }
  })

  it("decimalFitsType: a precision and a scale up to it, on float only", () => {
    expect(decimalFitsType(undefined, undefined, "float")).toBe(true)
    expect(decimalFitsType(10, undefined, "float")).toBe(true)
    expect(decimalFitsType(10, 2, "float")).toBe(true)
    expect(decimalFitsType(10, 10, "float")).toBe(true)
    expect(decimalFitsType(10, 0, "float")).toBe(true)
    expect(decimalFitsType(10, 11, "float")).toBe(false)
    expect(decimalFitsType(0, undefined, "float")).toBe(false)
    expect(decimalFitsType(undefined, 2, "float")).toBe(false)
    expect(decimalFitsType(10, 2, "int")).toBe(false)
    expect(decimalFitsType(10.5, 2, "float")).toBe(false)
  })

  it("decimalPatchForTypeChange only names what no longer fits", () => {
    expect(decimalPatchForTypeChange({ precision: 10, scale: 2 }, "float")).toEqual(
      {}
    )
    expect(decimalPatchForTypeChange({}, "int")).toEqual({})
    const patch = decimalPatchForTypeChange({ precision: 10, scale: 2 }, "int")
    expect(Object.keys(patch).sort()).toEqual(["precision", "scale"])
    expect(patch.precision).toBeUndefined()
    expect(patch.scale).toBeUndefined()
    expect(
      Object.keys(decimalPatchForTypeChange({ precision: 10 }, "str"))
    ).toEqual(["precision"])
  })
})

describe("attribute precision and scale — canvas row", () => {
  const row = (extra: Partial<ClassNodeElement>) => ({
    name: "price",
    attributeType: "float",
    ...extra,
  })

  it("shows the pair in the type", () => {
    expect(formatDisplayName(row({ precision: 10, scale: 2 }))).toBe(
      "+ price: float(10,2)"
    )
  })

  it("shows the precision alone", () => {
    expect(formatDisplayName(row({ precision: 10 }))).toBe(
      "+ price: float(10)"
    )
  })

  it("shows nothing without a precision", () => {
    expect(formatDisplayName(row({}))).toBe("+ price: float")
  })

  it("ignores a pair on a type other than float", () => {
    expect(
      formatDisplayName(row({ attributeType: "int", precision: 10, scale: 2 }))
    ).toBe("+ price: int")
  })

  it("goes with the other markers and in ER mode", () => {
    expect(
      formatDisplayName(row({ precision: 10, scale: 2, isOptional: true }))
    ).toBe("+ price?: float(10,2)")
    expect(formatDisplayName(row({ precision: 10, scale: 2 }), "ER")).toBe(
      "price: float(10,2)"
    )
  })
})
