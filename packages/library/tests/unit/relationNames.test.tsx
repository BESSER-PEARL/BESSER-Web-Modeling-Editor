/**
 * The name of a relation and its two roles become names in the generated code. Words typed there ("plays in", a
 * trailing space) were stored as they were, and the model could then not be generated at all.
 */
import { afterEach, beforeEach, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { ClassEdgeEditPanel } from "@/components/inspectors/classDiagram/ClassEdgeEditPanel"
import { DiagramStoreContext, MetadataStoreContext, PopoverStoreContext } from "@/store/context"
import { createDiagramStore, type DiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"

let diagram: StoreApi<DiagramStore>
const data = () => diagram.getState().edges[0].data as Record<string, unknown>

const openPanel = (stored: Record<string, unknown> = {}) => {
  const ydoc = new Y.Doc()
  diagram = createDiagramStore(ydoc)
  diagram.getState().setNodes(["Player", "Team"].map((id) => ({
    id, type: "class", position: { x: 0, y: 0 }, data: { name: id, attributes: [], methods: [] },
  })))
  diagram.getState().setEdges([{ id: "line", source: "Player", target: "Team", type: "ClassBidirectional", data: stored }])
  render(
    <DiagramStoreContext.Provider value={diagram}>
      <MetadataStoreContext.Provider value={createMetadataStore(ydoc)}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <ReactFlowProvider><ClassEdgeEditPanel elementId="line" /></ReactFlowProvider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
}
const type = (field: string, value: string) => fireEvent.change(screen.getByLabelText(field), { target: { value } })

beforeEach(cleanup)
afterEach(cleanup)

it.each([
  ["Association name", "name"],
  ["Role: Player", "sourceRole"],
  ["Role: Team", "targetRole"],
])("keeps the words typed as %s as a name, and says so", (field, key) => {
  openPanel()
  type(field, "plays in")
  expect(data()[key]).toBe("plays_in")
  expect(screen.getByLabelText(field)).toHaveValue("plays in")
  expect(screen.getByRole("status")).toHaveTextContent("Saved as plays_in")
  type(field, "team ")
  expect(data()[key]).toBe("team")
  type(field, "")
  expect(data()[key]).toBe("")
})

it("leaves a stored name as it is until someone types in the field", () => {
  openPanel({ name: "joue !" })
  expect(screen.getByLabelText("Association name")).toHaveValue("joue !")
  expect(screen.queryByRole("status")).toBeNull()
  expect(data().name).toBe("joue !")
})
