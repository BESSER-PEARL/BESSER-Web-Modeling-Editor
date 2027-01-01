/**
 * A press on the empty canvas drops the selection on pointerdown, before the
 * browser moves the focus. The panel closed at once, its field was removed with
 * the focus in it and got no blur, and what was typed was lost.
 */
import { expect, it } from "vitest"
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import { DiagramStoreContext, MetadataStoreContext, PopoverStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { PropertiesPanel } from "@/components/propertiesPanel/PropertiesPanel"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { registerInspector } from "@/components/inspectors/registry"
import type { ClassNodeProps } from "@/types"

registerInspector("class", "edit", ClassEditPanel)

const openPanel = () => {
  const ydoc = new Y.Doc()
  const diagram = createDiagramStore(ydoc)
  const popover = createPopoverStore()
  const book: Node = {
    id: "book",
    type: "class",
    position: { x: 0, y: 0 },
    data: { name: "Book", attributes: [], methods: [] },
  }
  diagram.getState().setNodes([book])
  render(
    <DiagramStoreContext.Provider value={diagram}>
      <MetadataStoreContext.Provider value={createMetadataStore(ydoc)}>
        <PopoverStoreContext.Provider value={popover}>
          <PropertiesPanel />
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  const select = (selected: boolean) =>
    act(() => diagram.getState().onNodesChange([{ type: "select", id: "book", selected }]))
  select(true)
  act(() => popover.getState().setPopOverElementId("book"))
  return { select, data: () => diagram.getState().nodes[0].data as unknown as ClassNodeProps }
}

it.each([
  { label: "add attribute", typed: "price: float", rows: (d: ClassNodeProps) => d.attributes, name: "price" },
  { label: "add method", typed: "sell()", rows: (d: ClassNodeProps) => d.methods, name: "sell" },
])("keeps what is typed in '$label' when the canvas takes the selection away", async ({ label, typed, rows, name }) => {
  const user = userEvent.setup({ delay: null })
  const { select, data } = openPanel()
  await user.type(screen.getByLabelText(label), typed)
  select(false)
  expect(screen.queryByLabelText("Close editor")).toBeNull()
  expect(rows(data()).map((row) => row.name)).toEqual([name])
}, 30_000)
