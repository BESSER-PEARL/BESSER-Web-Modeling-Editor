/**
 * A class the generators would refuse looked like any other on the canvas:
 * the refusal came only when generating, as one message for the whole diagram.
 */
import { describe, expect, it } from "vitest"
import type { ComponentProps } from "react"
import { act, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Node } from "@xyflow/react"
import {
  AssessmentSelectionStoreContext,
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createAssessmentSelectionStore } from "@/store/assessmentSelectionStore"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { Class } from "@/nodes/classDiagram/Class"

const cls = (id: string, attributes: { id: string; name: string; attributeType: string }[]): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  width: 160,
  height: 40 + 30 * attributes.length,
  data: { name: id, attributes, methods: [] },
})

const mount = (nodes: Node[], shown = nodes[0].id) => {
  const ydoc = new Y.Doc()
  const store = createDiagramStore(ydoc)
  const popovers = createPopoverStore()
  store.getState().setNodes(nodes)
  const node = nodes.find((n) => n.id === shown)!
  const view = render(
    <DiagramStoreContext.Provider value={store}>
      <MetadataStoreContext.Provider value={createMetadataStore(ydoc)}>
        <PopoverStoreContext.Provider value={popovers}>
          <AssessmentSelectionStoreContext.Provider value={createAssessmentSelectionStore()}>
            <ReactFlowProvider>
              <Class
                {...({ id: node.id, width: node.width, height: node.height, data: node.data } as unknown as ComponentProps<
                  typeof Class
                >)}
              />
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  return { store, popovers, view }
}

describe("problem sign of a class", () => {
  it("says what is wrong and opens the class", () => {
    const { popovers } = mount([
      cls("Book", [
        { id: "a1", name: "price", attributeType: "flaot" },
        { id: "a2", name: "price", attributeType: "int" },
      ]),
    ])
    const sign = screen.getByRole("button", { name: /To correct before generating/ })
    expect(sign).toHaveAccessibleName(/No type is named flaot\./)
    expect(sign).toHaveAccessibleName(/Another attribute of this class is named price\./)
    expect(sign).toHaveTextContent("2")
    // Not part of an exported picture.
    expect(sign).toHaveAttribute("data-export-skip")

    fireEvent.click(sign)
    expect(popovers.getState().popoverElementId).toBe("Book")
  })

  it("is absent on a sound class, and goes when the problem is solved elsewhere", () => {
    const { store } = mount([
      cls("Book", [{ id: "a1", name: "genre", attributeType: "Genre" }]),
      cls("Author", [{ id: "b1", name: "name", attributeType: "str" }]),
    ])
    expect(screen.getByRole("button", { name: /No type is named Genre/ })).toBeInTheDocument()
    // The enumeration is drawn afterwards: the attribute of Book is sound without being touched.
    act(() =>
      store.getState().setNodes((nodes) => [
        ...nodes,
        { ...cls("Genre", []), data: { name: "Genre", stereotype: "Enumeration", attributes: [], methods: [] } },
      ])
    )
    expect(screen.queryByRole("button", { name: /To correct before generating/ })).toBeNull()
  })
})
