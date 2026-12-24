import { expect, it } from "vitest"
import * as Y from "yjs"
import { createDiagramStore } from "@/store/diagramStore"
import { getEdgesMap, getNodesMap } from "@/sync/ydoc"

function diagram(size: number) {
  const doc = new Y.Doc()
  const store = createDiagramStore(doc)
  const nodes = Array.from({ length: size }, (_, i) => ({
    id: "n" + i,
    type: "class",
    position: { x: i, y: 0 },
    data: {},
  }))
  store.getState().setNodes(nodes)
  store.getState().setEdges(nodes.slice(1).map((node, i) => ({
    id: "e" + i,
    source: nodes[i].id,
    target: node.id,
  })))
  return { doc, store }
}

it("prunes only deleted IDs from mixed selections during Yjs updates", () => {
  const { doc, store } = diagram(3)
  store.getState().setSelectedElementsId(["n0", "e0", "n2", "e1"])
  getEdgesMap(doc).delete("e1")
  store.getState().updateEdgesFromYjs()
  expect(store.getState().selectedElementIds).toEqual(["n0", "e0", "n2"])
  getNodesMap(doc).delete("n2")
  store.getState().updateNodesFromYjs()
  expect(store.getState().selectedElementIds).toEqual(["n0", "e0"])
  doc.destroy()
})

it("publishes one consistent selection per batch and keeps untouched nodes", () => {
  const { doc, store } = diagram(3)
  const untouched = store.getState().nodes[2]
  const seen: string[][] = []
  const unsubscribe = store.subscribe((state) => {
    seen.push(state.selectedElementIds)
    const flags = [...state.nodes, ...state.edges]
      .filter((element) => element.selected)
      .map((element) => element.id)
    expect(new Set(flags)).toEqual(new Set(state.selectedElementIds))
  })

  store.getState().onNodesChange([
    { type: "select", id: "n0", selected: true },
    { type: "select", id: "n1", selected: true },
    { type: "select", id: "n0", selected: false },
    { type: "select", id: "n0", selected: true },
  ])
  store.getState().onEdgesChange([
    { type: "select", id: "e0", selected: true },
    { type: "select", id: "e1", selected: true },
    { type: "select", id: "e0", selected: false },
  ])
  expect(seen).toEqual([["n1", "n0"], ["n1", "n0", "e1"]])
  expect(store.getState().nodes[2]).toBe(untouched)
  unsubscribe()
  doc.destroy()
})
