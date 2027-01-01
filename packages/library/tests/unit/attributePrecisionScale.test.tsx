/**
 * Optional `precision` and `scale` of float attributes: the two fields in the
 * class inspector, what they refuse, the type change and the canvas row.
 */
import { describe, it, expect } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { ClassNodeElement, ClassNodeProps } from "@/types"
import {
  formatDisplayName,
  isPrecisionPair,
  parseScale,
  precisionPatchForTypeChange,
} from "@/utils/classifierMemberDisplay"

const renderPanel = (
  extra: Partial<ClassNodeElement> = {},
  data: Partial<ClassNodeProps> = {}
) => {
  const doc = new Y.Doc()
  const store = createDiagramStore(doc)
  new YjsSyncClass(doc, store, createMetadataStore(doc)) // an undo reaches the store through it
  const price = {
    id: "a1",
    name: "price",
    attributeType: "float",
    visibility: "public",
    // Keeps the per-row options section open.
    isDerived: true,
    ...extra,
  } as ClassNodeElement
  store.getState().setNodes([
    {
      id: "class-1",
      type: "class",
      position: { x: 0, y: 0 },
      width: 200,
      height: 110,
      data: { name: "Product", attributes: [price], methods: [], ...data },
    } as Node,
  ])
  const utils = render(
    <DiagramStoreContext.Provider value={store as StoreApi<DiagramStore>}>
      <ClassEditPanel elementId="class-1" />
    </DiagramStoreContext.Provider>
  )
  return { store, ...utils }
}

const pairOf = (store: StoreApi<DiagramStore>) => {
  const [attr] = (store.getState().nodes[0].data as ClassNodeProps).attributes
  return [attr.precision, attr.scale]
}
const field = (name: "Precision" | "Scale") => screen.getByRole("textbox", { name })
const enter = (name: "Precision" | "Scale", value: string) => {
  fireEvent.change(field(name), { target: { value } })
  fireEvent.blur(field(name))
}
const UP_TO_PRECISION = "Enter a whole number from 0 up to the precision"

describe("precision and scale — fields", () => {
  it("are there for a float, empty", () => {
    const { store } = renderPanel()
    expect(field("Precision")).toHaveValue("")
    expect(field("Scale")).toHaveValue("")
    expect(pairOf(store)).toEqual([undefined, undefined])
  })

  it.each(["str", "int", "bool", "date", "any", "Customer"])("are not there for %s", (attributeType) => {
    renderPanel({ attributeType })
    expect(screen.queryByRole("textbox", { name: "Precision" })).toBeNull()
    expect(screen.queryByRole("textbox", { name: "Scale" })).toBeNull()
  })

  it("are not there for an enumeration's literals", () => {
    renderPanel({}, { stereotype: "Enumeration" })
    expect(screen.queryByRole("textbox", { name: "Precision" })).toBeNull()
  })

  it("open with the options of a row that has them", () => {
    renderPanel({ isDerived: false, precision: 10, scale: 2 })
    expect(field("Precision")).toHaveValue("10")
    expect(field("Scale")).toHaveValue("2")
  })
})

describe("precision and scale — entry", () => {
  it("stores both as they are typed, also when the panel closes at once", async () => {
    const { store, unmount } = renderPanel()
    await userEvent.type(field("Precision"), "10")
    await userEvent.type(field("Scale"), "2")
    unmount()
    expect(pairOf(store)).toEqual([10, 2])
  })

  it("stores a precision alone and a scale of 0", () => {
    const { store } = renderPanel()
    enter("Precision", "8")
    expect(pairOf(store)).toEqual([8, undefined])
    enter("Scale", "0")
    expect(pairOf(store)).toEqual([8, 0])
  })

  it("refuses a scale alone, and stores it once the precision is there", () => {
    const { store } = renderPanel()
    enter("Scale", "2")
    expect(screen.getByText("Enter the precision too")).toBeInTheDocument()
    expect(pairOf(store)).toEqual([undefined, undefined])
    enter("Precision", "10")
    expect(pairOf(store)).toEqual([10, 2])
    expect(screen.queryByText("Enter the precision too")).toBeNull()
  })

  it.each(["11", "x", "-1", "1.5"])("refuses a scale of %s and keeps the stored one", (entry) => {
    const { store } = renderPanel({ precision: 10, scale: 2 })
    enter("Scale", entry)
    expect(screen.getByText(UP_TO_PRECISION)).toBeInTheDocument()
    expect(field("Scale")).toHaveValue(entry)
    expect(pairOf(store)).toEqual([10, 2])
  })

  it.each(["0", "x", "-3", "2.5", "1e3"])("refuses a precision of %s and keeps the stored one", (entry) => {
    const { store } = renderPanel({ precision: 10, scale: 2 })
    enter("Precision", entry)
    expect(screen.getByText("Enter a whole number of at least 1")).toBeInTheDocument()
    expect(pairOf(store)).toEqual([10, 2])
  })

  it("refuses to lower or clear the precision below the scale", () => {
    const { store } = renderPanel({ precision: 10, scale: 4 })
    enter("Precision", "3")
    expect(screen.getByText(UP_TO_PRECISION)).toBeInTheDocument()
    enter("Precision", "")
    expect(screen.getByText("Enter the precision too")).toBeInTheDocument()
    expect(pairOf(store)).toEqual([10, 4])
    enter("Scale", "")
    expect(pairOf(store)).toEqual([undefined, undefined])
  })

  it("says what is wrong with a pair that came from a file", () => {
    renderPanel({ precision: 2, scale: 5 })
    expect(screen.getByText(UP_TO_PRECISION)).toBeInTheDocument()
  })
})

describe("precision and scale — typed digit by digit", () => {
  /** Types over what is in the field, slower than undo joins edits into one step. */
  const typeOver = async (store: StoreApi<DiagramStore>, name: "Precision" | "Scale", text: string) => {
    store.getState().initializeUndoManager()
    // Found and clicked once, as a user does; again for every digit is too slow on CI.
    const user = userEvent.setup()
    const input = field(name)
    await user.click(input)
    await user.clear(input)
    for (const digit of text) {
      store.getState().undoManager!.stopCapturing()
      await user.keyboard(digit)
    }
    expect(input).toHaveValue(text)
  }

  it.each([
    ["Scale", "10", UP_TO_PRECISION],
    ["Scale", "31", "At most 30"],
    ["Precision", "2.5", "Enter a whole number of at least 1"],
    ["Precision", "39", "At most 38"],
    ["Precision", "99999999999999999999", "At most 38"],
  ] as const)("a refused %s of %s changes nothing", async (name, entry, reason) => {
    const { store, unmount } = renderPanel({ precision: 5, scale: 2 })
    await typeOver(store, name, entry)
    expect(screen.getByText(reason)).toBeInTheDocument()
    fireEvent.blur(field(name))
    unmount()
    expect(pairOf(store)).toEqual([5, 2])
    expect(store.getState().canUndo).toBe(false)
  })

  it("an accepted entry is one step to undo", async () => {
    const { store } = renderPanel({ precision: 20, scale: 2 })
    await typeOver(store, "Scale", "12")
    fireEvent.keyDown(field("Scale"), { key: "Enter" })
    expect(pairOf(store)).toEqual([20, 12])
    act(() => store.getState().undo())
    expect(pairOf(store)).toEqual([20, 2])
  })

  it("takes the largest, and leaves a larger one from a file", () => {
    const { store } = renderPanel({ precision: 50, scale: 40 })
    expect(field("Precision")).toHaveValue("50")
    enter("Scale", "30")
    expect(pairOf(store)).toEqual([50, 30])
    enter("Precision", "38")
    expect(pairOf(store)).toEqual([38, 30])
  })
})

describe("precision and scale — type changes", () => {
  it("removes both when the type becomes a string", () => {
    const { store } = renderPanel({ precision: 10, scale: 2 })
    fireEvent.mouseDown(screen.getByText("float"))
    fireEvent.click(screen.getByRole("option", { name: "str (string)" }))
    expect(pairOf(store)).toEqual([undefined, undefined])
    expect(screen.queryByRole("textbox", { name: "Precision" })).toBeNull()
  })

  it("removes both when the type is typed in the name, also when the panel closes", async () => {
    const { store, unmount } = renderPanel({ precision: 10, scale: 2 })
    await userEvent.type(screen.getByDisplayValue("price"), ": str")
    unmount()
    expect(pairOf(store)).toEqual([undefined, undefined])
  })

  it("keeps both on a float, and names nothing when there is nothing to remove", () => {
    expect(precisionPatchForTypeChange({ precision: 10 }, "float")).toEqual({})
    expect(Object.keys(precisionPatchForTypeChange({}, "str"))).toEqual([])
    expect(Object.keys(precisionPatchForTypeChange({ precision: 10 }, "int"))).toEqual(["precision", "scale"])
  })
})

describe("precision and scale — rules and canvas row", () => {
  it("isPrecisionPair follows the agreed format", () => {
    for (const [p, s] of [[undefined, undefined], [10, undefined], [10, 0], [10, 10], [1, null]]) {
      expect(isPrecisionPair(p, s)).toBe(true)
    }
    for (const [p, s] of [[undefined, 2], [2, 3], [0, 0], [1.5, 1], [10, -1], [10, 1.5], ["10", 2], [NaN, 1]]) {
      expect(isPrecisionPair(p, s)).toBe(false)
    }
  })

  it("parseScale accepts 0", () => {
    expect(["", "0", " 2 ", "x", "-1", "1.5"].map(parseScale)).toEqual([undefined, 0, 2, null, null, null])
  })

  it("shows them in the type, as a length is shown", () => {
    const row = { name: "price", attributeType: "float" }
    expect(formatDisplayName({ ...row, precision: 10, scale: 2 })).toBe("+ price: float(10, 2)")
    expect(formatDisplayName({ ...row, precision: 10, scale: 0 }, "ER")).toBe("price: float(10, 0)")
    expect(formatDisplayName({ ...row, precision: 10, minValue: 0 })).toBe("+ price: float(10) {>= 0}")
    expect(formatDisplayName(row)).toBe("+ price: float")
    expect(formatDisplayName({ ...row, precision: 2, scale: 5 })).toBe("+ price: float")
    expect(formatDisplayName({ ...row, attributeType: "int", precision: 10 })).toBe("+ price: int")
  })
})
