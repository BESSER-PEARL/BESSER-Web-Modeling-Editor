import { afterEach, describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { BesserEditor } from "@/besser-editor"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { ClassOCLConstraintEditPanel } from "@/components/inspectors/classDiagram/ClassOCLConstraintEditPanel"

const EXPRESSION = "context Product inv: self.price > 0"
const EVENTS = [
  { kind: "InsertObject", class: "Product" },
  { kind: "UpdateAttribute", attribute: "price", class: "Product" },
  { kind: "DeleteLink", association: "sells", approximated: true },
]

const box = (data: Record<string, unknown>) => ({
  id: "ocl",
  type: "ClassOCLConstraint" as const,
  position: { x: 0, y: 0 },
  width: 200,
  height: 90,
  measured: { width: 200, height: 90 },
  data: { name: "", expression: EXPRESSION, ...data },
})

const renderPanel = (data: Record<string, unknown>) => {
  const store = createDiagramStore(new Y.Doc())
  store.getState().setNodes([box(data)])
  render(
    <DiagramStoreContext.Provider value={store}>
      <ClassOCLConstraintEditPanel elementId="ocl" />
    </DiagramStoreContext.Provider>
  )
}

const LABEL = "Potentially violating events"

describe("violating events in the OCL inspector", () => {
  it("lists the events of the last pre-analysis", () => {
    renderPanel({ violatingEvents: EVENTS, violatingEventsSource: EXPRESSION })
    expect(screen.getByText(LABEL)).toBeTruthy()
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent)
    ).toEqual([
      "InsertObject(Product)",
      "UpdateAttribute(price, Product)",
      "DeleteLink(sells) (approximate)",
    ])
    expect(screen.queryByText(/Out of date/)).toBeNull()
  })

  it("says so when the constraint changed after the pre-analysis", () => {
    renderPanel({ violatingEvents: EVENTS, violatingEventsSource: "old text" })
    expect(screen.getByText(/Out of date/)).toBeTruthy()
  })

  it("says so when no event can violate it", () => {
    renderPanel({ violatingEvents: [], violatingEventsSource: EXPRESSION })
    expect(screen.getByText(/No analyzed event/)).toBeTruthy()
  })

  it("shows nothing before the pre-analysis was run", () => {
    renderPanel({})
    expect(screen.queryByText(LABEL)).toBeNull()
  })
})

describe("violating events in the model", () => {
  let editor: BesserEditor | undefined
  afterEach(() => editor?.destroy())

  it("survive loading and saving", () => {
    editor = new BesserEditor(document.createElement("div"))
    editor.applyModel({
      ...editor.model,
      nodes: [box({ violatingEvents: EVENTS, violatingEventsSource: EXPRESSION })],
      edges: [],
    })
    expect(editor.model.nodes[0].data).toMatchObject({
      expression: EXPRESSION,
      violatingEvents: EVENTS,
      violatingEventsSource: EXPRESSION,
    })
  })
})
