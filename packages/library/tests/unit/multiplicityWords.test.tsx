/**
 * A multiplicity had to be typed in UML (`0..*`); the field said nothing about
 * what the text means.
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Edge, Node } from "@xyflow/react"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { useSettingsStore } from "@/store/settingsStore"
import { ClassEdgeEditPanel } from "@/components/inspectors/classDiagram/ClassEdgeEditPanel"
import { multiplicityWords } from "@/utils/multiplicity"

vi.setConfig({ testTimeout: 30_000 })

describe("multiplicityWords", () => {
  it.each([
    ["1", "exactly", "1", "1"],
    ["1..1", "exactly", "1", "1"],
    ["0..1", "optional", "0", "1"],
    ["*", "any", "0", "*"],
    ["0..*", "any", "0", "*"],
    ["1..*", "atLeast", "1", "*"],
    ["3..*", "atLeast", "3", "*"],
    ["2..5", "between", "2", "5"],
    ["(0,N)", "any", "0", "*"],
    ["(1,1)", "exactly", "1", "1"],
  ])("reads %s", (text, key, min, max) => {
    expect(multiplicityWords(text)).toEqual({ key, min, max })
  })

  it.each(["", "abc", "5..2", "1..n", "*..1", undefined, null])("has no words for %j", (text) => {
    expect(multiplicityWords(text)).toBeNull()
  })
})

const node = (id: string): Node => ({ id, type: "class", position: { x: 0, y: 0 }, data: { name: id, attributes: [], methods: [] } })

const open = (data: Record<string, unknown> = {}) => {
  const store = createDiagramStore(new Y.Doc())
  store.getState().setNodes([node("Customer"), node("Order")])
  store.getState().setEdges([
    { id: "e", source: "Customer", target: "Order", type: "ClassBidirectional", data } as Edge,
  ])
  render(
    <DiagramStoreContext.Provider value={store}>
      <ClassEdgeEditPanel elementId="e" />
    </DiagramStoreContext.Provider>
  )
  return () => store.getState().edges[0].data as Record<string, unknown>
}

describe("multiplicity of a relation end", () => {
  it("says in words what the field holds", () => {
    open({ sourceMultiplicity: "1", targetMultiplicity: "2..5" })
    expect(screen.getByText("exactly 1")).toBeInTheDocument()
    expect(screen.getByText("2 to 5")).toBeInTheDocument()
  })

  it("offers the usual multiplicities in words, with the UML form beside them", async () => {
    // A relation nobody edited: the store gives it 1 and 0..*.
    const data = open({ multiplicitiesAsDrawn: "source" })
    expect(data().targetMultiplicity).toBe("0..*")
    await userEvent.click(screen.getByTestId("target-multiplicity"))
    const options = within(screen.getByRole("listbox", { name: "Multiplicity" })).getAllByRole("option")
    expect(options.map((o) => o.textContent)).toEqual(["exactly 11", "0 or 10..1", "any number0..*", "1 or more1..*"])

    await userEvent.click(screen.getByRole("option", { name: /1 or more/ }))
    expect(data().targetMultiplicity).toBe("1..*")
    // Picked by the person: it no longer follows the diagram.
    expect(data().multiplicitiesAsDrawn).toBeUndefined()
    expect(screen.getByTestId("target-multiplicity")).toHaveValue("1..*")
    expect(screen.getByText("1 or more")).toBeInTheDocument()
  })

  it("is picked with the keyboard alone", async () => {
    const data = open({ sourceMultiplicity: "1", targetMultiplicity: "1" })
    const field = screen.getByTestId("source-multiplicity")
    field.focus()
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}")
    expect(data().sourceMultiplicity).toBe("0..1")
  })

  it("still takes any typed multiplicity, and shows the error instead of words for a text that is none", () => {
    const data = open({ sourceMultiplicity: "1" })
    const field = screen.getByTestId("source-multiplicity")
    fireEvent.change(field, { target: { value: "3..7" } })
    expect(data().sourceMultiplicity).toBe("3..7")
    expect(screen.getByText("3 to 7")).toBeInTheDocument()
    fireEvent.change(field, { target: { value: "3..x" } })
    expect(data().sourceMultiplicity).toBe("3..7")
    expect(screen.getByText(/Use e\.g\. 1, 0\.\.1/)).toBeInTheDocument()
    expect(screen.queryByText("3 to 7")).toBeNull()
  })

  it("shows the ER form beside the words in ER notation", async () => {
    useSettingsStore.setState({ classNotation: "ER" })
    try {
      open({ sourceMultiplicity: "1", targetMultiplicity: "0..*" })
      await userEvent.click(screen.getByTestId("source-multiplicity"))
      expect(screen.getByRole("option", { name: /any number/ })).toHaveTextContent("any number(0,N)")
    } finally {
      useSettingsStore.setState({ classNotation: "UML" })
    }
  })
})
