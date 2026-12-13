/**
 * Optional value range (`minValue` / `maxValue`) of int and float
 * attributes: the Min / Max fields in the class inspector, the integer-only
 * rule, clearing, and the range on the canvas row.
 */
import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { ClassNodeElement, ClassNodeProps } from "@/types"
import {
  boundFitsType,
  formatDisplayName,
  formatValueRange,
  parseRangeBound,
  rangePatchForTypeChange,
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
  name: "age",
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

// A bound is written when its field is left (blur) or on Enter.
const enter = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

const minField = () => screen.getByRole("textbox", { name: "Min" })
const maxField = () => screen.getByRole("textbox", { name: "Max" })

describe("attribute value range — fields", () => {
  it.each(["int", "float"])("shows Min and Max for %s", (type) => {
    renderPanel([attribute(type)])
    expect(minField()).toBeInTheDocument()
    expect(maxField()).toBeInTheDocument()
  })

  it.each(["str", "bool", "date", "datetime", "time", "any", "Customer"])(
    "hides Min and Max for %s",
    (type) => {
      renderPanel([attribute(type)])
      expect(screen.queryByRole("textbox", { name: "Min" })).toBeNull()
      expect(screen.queryByRole("textbox", { name: "Max" })).toBeNull()
    }
  )

  it("leaves a new attribute without a range", () => {
    const { store } = renderPanel([attribute("int")])
    expect(getAttr(store).minValue).toBeUndefined()
    expect(getAttr(store).maxValue).toBeUndefined()
  })

  it("stores the bounds typed into the fields, either one alone", () => {
    const { store } = renderPanel([attribute("int")])
    enter(minField(), "0")
    expect(getAttr(store).minValue).toBe(0)
    expect(getAttr(store).maxValue).toBeUndefined()
    enter(maxField(), "130")
    expect(getAttr(store)).toMatchObject({ minValue: 0, maxValue: 130 })
  })

  it("takes negative bounds", () => {
    const { store } = renderPanel([attribute("int")])
    enter(minField(), "-5")
    expect(getAttr(store).minValue).toBe(-5)
  })

  it("refuses a fractional bound on an int attribute", () => {
    const { store } = renderPanel([attribute("int")])
    enter(minField(), "1.5")
    expect(getAttr(store).minValue).toBeUndefined()
    expect(screen.getByText("Whole numbers only")).toBeInTheDocument()
  })

  it("accepts a fractional bound on a float attribute", () => {
    const { store } = renderPanel([attribute("float")])
    enter(minField(), "0.5")
    expect(getAttr(store).minValue).toBe(0.5)
  })

  it("refuses an entry that is not a number", () => {
    const { store } = renderPanel([attribute("float")])
    enter(maxField(), "abc")
    expect(getAttr(store).maxValue).toBeUndefined()
    expect(screen.getByText("Not a number")).toBeInTheDocument()
  })

  it("refuses a minimum above the maximum", () => {
    const { store } = renderPanel([attribute("int", { maxValue: 10 })])
    enter(minField(), "11")
    expect(getAttr(store).minValue).toBeUndefined()
    expect(
      screen.getByText("Min must not be greater than Max")
    ).toBeInTheDocument()
  })

  it("clears the bound when its field is emptied", () => {
    const { store } = renderPanel([
      attribute("int", { minValue: 0, maxValue: 130 }),
    ])
    expect(minField()).toHaveValue("0")
    enter(minField(), "")
    expect(getAttr(store).minValue).toBeUndefined()
    expect(getAttr(store).maxValue).toBe(130)
  })

  it("opens the options section for a row that has a range", () => {
    renderPanel([
      attribute("int", { isDerived: false, minValue: 1 }),
    ])
    expect(minField()).toHaveValue("1")
  })
})

describe("attribute value range — type changes", () => {
  it("clears both bounds when the type becomes non-numeric", () => {
    const { store } = renderPanel([
      attribute("int", { minValue: 0, maxValue: 130 }),
    ])
    fireEvent.mouseDown(screen.getByText("int"))
    fireEvent.click(screen.getByRole("option", { name: "str (string)" }))
    const attr = getAttr(store)
    expect(attr.attributeType).toBe("str")
    expect(attr.minValue).toBeUndefined()
    expect(attr.maxValue).toBeUndefined()
  })

  it("keeps whole bounds when a float becomes an int, clears a fractional one", () => {
    const { store } = renderPanel([
      attribute("float", { minValue: 0.5, maxValue: 10 }),
    ])
    fireEvent.mouseDown(screen.getByText("float"))
    fireEvent.click(screen.getByRole("option", { name: "int (integer)" }))
    const attr = getAttr(store)
    expect(attr.attributeType).toBe("int")
    expect(attr.minValue).toBeUndefined()
    expect(attr.maxValue).toBe(10)
  })

  it("keeps the bounds when an int becomes a float", () => {
    const { store } = renderPanel([
      attribute("int", { minValue: 0, maxValue: 130 }),
    ])
    fireEvent.mouseDown(screen.getByText("int"))
    fireEvent.click(screen.getByRole("option", { name: "float (double)" }))
    expect(getAttr(store)).toMatchObject({
      attributeType: "float",
      minValue: 0,
      maxValue: 130,
    })
  })

  it("clears the bounds when the shorthand in the name field changes the type", () => {
    const { store } = renderPanel([attribute("int", { minValue: 0 })])
    const nameField = screen.getByDisplayValue("age")
    fireEvent.change(nameField, { target: { value: "age: str" } })
    fireEvent.blur(nameField)
    expect(getAttr(store).attributeType).toBe("str")
    expect(getAttr(store).minValue).toBeUndefined()
  })
})

const replaceWith = (field: HTMLElement, text: string) =>
  userEvent.type(field, text, {
    initialSelectionStart: 0,
    initialSelectionEnd: (field as HTMLInputElement).value.length,
  })

describe("attribute value range — typed keystroke by keystroke", () => {
  it("keeps the stored minimum when the typed one is above the maximum", async () => {
    const { store } = renderPanel([
      attribute("int", { minValue: 0, maxValue: 10 }),
    ])
    await replaceWith(minField(), "15")
    await userEvent.tab()
    expect(getAttr(store)).toMatchObject({ minValue: 0, maxValue: 10 })
    expect(
      screen.getByText("Min must not be greater than Max")
    ).toBeInTheDocument()
  })

  it("keeps the stored bound when a fractional one is typed on an int", async () => {
    const { store } = renderPanel([attribute("int", { minValue: 7 })])
    await replaceWith(minField(), "1.5")
    await userEvent.tab()
    expect(getAttr(store).minValue).toBe(7)
    expect(screen.getByText("Whole numbers only")).toBeInTheDocument()
  })

  it.each([
    ["Min first", [minField, "20", maxField, "30"]],
    ["Max first", [maxField, "30", minField, "20"]],
  ] as const)("moves a range above its old maximum, %s", async (_, steps) => {
    const { store } = renderPanel([
      attribute("int", { minValue: 0, maxValue: 10 }),
    ])
    await replaceWith(steps[0](), steps[1])
    await replaceWith(steps[2](), steps[3])
    await userEvent.tab()
    expect(getAttr(store)).toMatchObject({ minValue: 20, maxValue: 30 })
    expect(minField()).toHaveValue("20")
    expect(maxField()).toHaveValue("30")
    expect(screen.queryByText("Min must not be greater than Max")).toBeNull()
  })

  it("keeps the stored bound when the field is cleared and a refused entry typed", async () => {
    const { store } = renderPanel([attribute("float", { minValue: 7 })])
    await userEvent.clear(minField())
    await userEvent.type(minField(), "a")
    await userEvent.tab()
    expect(getAttr(store).minValue).toBe(7)
    expect(screen.getByText("Not a number")).toBeInTheDocument()
  })

  it("writes the bound on Enter", async () => {
    const { store } = renderPanel([attribute("int", { minValue: 0 })])
    await replaceWith(minField(), "12{Enter}")
    expect(getAttr(store).minValue).toBe(12)
  })

  it("writes nothing while the entry is being typed", async () => {
    const { store } = renderPanel([attribute("int", { minValue: 0 })])
    await replaceWith(minField(), "12")
    expect(getAttr(store).minValue).toBe(0)
  })

  it("drops a refused entry when the type changes", async () => {
    const { store } = renderPanel([attribute("int", { minValue: 7 })])
    await replaceWith(minField(), "1.5")
    await userEvent.tab()
    fireEvent.mouseDown(screen.getByText("int"))
    fireEvent.click(screen.getByRole("option", { name: "float (double)" }))
    expect(minField()).toHaveValue("7")
    expect(getAttr(store).minValue).toBe(7)
  })

  it("keeps the range when the same type is retyped in the name field", async () => {
    const { store } = renderPanel([
      attribute("int", { minValue: 0, maxValue: 130 }),
    ])
    await replaceWith(screen.getByDisplayValue("age"), "age: int")
    await userEvent.tab()
    expect(getAttr(store)).toMatchObject({
      attributeType: "int",
      minValue: 0,
      maxValue: 130,
    })
  })
})

describe("attribute value range — helpers", () => {
  it("parseRangeBound: empty clears, int is whole-only, float is any number", () => {
    expect(parseRangeBound("", "int")).toBeUndefined()
    expect(parseRangeBound("  ", "float")).toBeUndefined()
    expect(parseRangeBound("12", "int")).toBe(12)
    expect(parseRangeBound("-3", "int")).toBe(-3)
    expect(parseRangeBound("1.5", "int")).toBeNull()
    expect(parseRangeBound("1.5", "float")).toBe(1.5)
    expect(parseRangeBound("-.5", "float")).toBe(-0.5)
    expect(parseRangeBound("1e3", "float")).toBe(1000)
    expect(parseRangeBound("-", "float")).toBeNull()
    expect(parseRangeBound("abc", "float")).toBeNull()
  })

  it("boundFitsType: a finite number on int / float, whole on int", () => {
    expect(boundFitsType(130, "int")).toBe(true)
    expect(boundFitsType(130.0, "int")).toBe(true)
    expect(boundFitsType(0, "int")).toBe(true)
    expect(boundFitsType(1.5, "float")).toBe(true)
    expect(boundFitsType(1.5, "int")).toBe(false)
    expect(boundFitsType(5, "str")).toBe(false)
    expect(boundFitsType(5, undefined)).toBe(false)
    expect(boundFitsType("5", "int")).toBe(false)
    expect(boundFitsType(NaN, "float")).toBe(false)
    expect(boundFitsType(Infinity, "float")).toBe(false)
  })

  it("rangePatchForTypeChange only names the bounds that no longer fit", () => {
    expect(Object.keys(rangePatchForTypeChange({ minValue: 0, maxValue: 5 }, "float"))).toEqual([])
    expect(Object.keys(rangePatchForTypeChange({}, "str"))).toEqual([])
    const toStr = rangePatchForTypeChange({ minValue: 0, maxValue: 5 }, "str")
    expect(Object.keys(toStr).sort()).toEqual(["maxValue", "minValue"])
    const toInt = rangePatchForTypeChange({ minValue: 0.5, maxValue: 5 }, "int")
    expect(Object.keys(toInt)).toEqual(["minValue"])
  })
})

describe("attribute value range — canvas row", () => {
  const row = (extra: object) => ({
    name: "age",
    attributeType: "int",
    visibility: "public" as const,
    ...extra,
  })

  it("shows both bounds as {min..max}", () => {
    expect(formatDisplayName(row({ minValue: 0, maxValue: 130 }))).toBe(
      "+ age: int {0..130}"
    )
  })

  it("shows one bound as {>= n} or {<= n}", () => {
    expect(formatDisplayName(row({ minValue: 0 }))).toBe("+ age: int {>= 0}")
    expect(formatDisplayName(row({ maxValue: 130 }))).toBe("+ age: int {<= 130}")
  })

  it("puts the range after the id markers in one brace group", () => {
    expect(
      formatDisplayName(row({ isId: true, minValue: 1, maxValue: 9 }))
    ).toBe("+ age: int {id, 1..9}")
    expect(
      formatDisplayName(row({ isId: true, isExternalId: true, maxValue: 9 }))
    ).toBe("+ age: int {id, external id, <= 9}")
  })

  it("shows a float range, with a default value before it", () => {
    expect(
      formatDisplayName(
        row({
          attributeType: "float",
          minValue: 0.5,
          maxValue: 2.5,
          defaultValue: 1,
        })
      )
    ).toBe("+ age: float = 1 {0.5..2.5}")
  })

  it("keeps the range in ER notation, where the id markers are dropped", () => {
    expect(
      formatDisplayName(
        row({ isId: true, minValue: 0, maxValue: 130 }),
        "ER"
      )
    ).toBe("age: int {0..130}")
  })

  it("leaves a row without a range unchanged", () => {
    expect(formatDisplayName(row({}))).toBe("+ age: int")
    expect(formatDisplayName(row({}), "ER")).toBe("age: int")
    expect(formatDisplayName(row({ isId: true }))).toBe("+ age: int {id}")
  })

  it("shows no range for a non-numeric type", () => {
    expect(
      formatDisplayName(row({ attributeType: "str", minValue: 0, maxValue: 5 }))
    ).toBe("+ age: str")
    expect(formatValueRange({ name: "d", attributeType: "date", minValue: 1 })).toBeNull()
  })

  it("shows a range with bound 0 (zero is a bound)", () => {
    expect(formatValueRange({ name: "n", attributeType: "int", maxValue: 0 })).toBe(
      "<= 0"
    )
  })

  it("shows no range in an enumeration", () => {
    expect(
      formatDisplayName(
        row({ minValue: 0, maxValue: 5 }),
        "UML",
        "Enumeration"
      )
    ).toBe("age")
  })
})
