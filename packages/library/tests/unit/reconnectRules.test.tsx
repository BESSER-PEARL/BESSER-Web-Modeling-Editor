/**
 * Moving the end of an existing edge skipped rules that a new edge follows: a
 * sequence flow could be moved into another pool, a message flow back into its
 * own pool, a class association onto an OCL note, and an object link kept the
 * association of its old classes. The canvas accepted each move and validation
 * or generation failed afterwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FC, ReactNode } from "react"
import { act, cleanup, render, renderHook } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Edge, type Node } from "@xyflow/react"
import {
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { useReconnect } from "@/hooks/useReconnect"
import { useFloatingEndpointDrag } from "@/hooks/useFloatingEndpointDrag"
import { clearConnectionNotice } from "@/edges/connectionNotice"
import { diagramBridge } from "@/services/diagramBridge"
import type { FloatingEdgeLayout } from "@/utils/floatingEdges"
import { UMLDiagramType } from "@/types"

const node = (id: string, type: string, x: number, y: number, data = {}): Node => ({
  id,
  type,
  position: { x, y },
  width: 100,
  height: 60,
  measured: { width: 100, height: 60 },
  data: { name: id, ...data },
})

const pool = (id: string, y: number): Node => ({
  ...node(id, "bpmnPool", 0, y),
  width: 900,
  height: 200,
  measured: { width: 900, height: 200 },
})
/** Absolute positions, with the pool as parent. */
const inPool = (n: Node, parentId: string, poolY: number): Node => ({
  ...n,
  parentId,
  position: { x: n.position.x, y: n.position.y - poolY },
})

const BPMN = [
  pool("customer", 0),
  pool("vendor", 400),
  inPool(node("select", "bpmnTask", 50, 50), "customer", 0),
  inPool(node("order", "bpmnTask", 250, 50), "customer", 0),
  inPool(node("eat", "bpmnTask", 450, 50), "customer", 0),
  inPool(node("calm", "bpmnTask", 250, 450), "vendor", 400),
  inPool(node("bake", "bpmnTask", 450, 450), "vendor", 400),
]
const CLASSES = [
  node("library", "class", 0, 0),
  node("book", "class", 300, 0),
  node("author", "class", 600, 0),
  node("ocl", "ClassOCLConstraint", 300, 300),
]
const OBJECTS = [
  node("lib_1", "objectName", 0, 0, { classId: "Library" }),
  node("lib_2", "objectName", 0, 300, { classId: "Library" }),
  node("book_1", "objectName", 300, 0, { classId: "Book" }),
  node("author_1", "objectName", 600, 0, { classId: "Author" }),
  node("loose", "objectName", 600, 300),
]

const edge = (type: string, source: string, target: string, data = {}): Edge => ({
  id: "e1",
  type,
  source,
  target,
  sourceHandle: "right",
  targetHandle: "left",
  data,
})

const association = (id: string, source: string, target: string) => ({
  id,
  type: "ClassBidirectional",
  source,
  target,
  data: { name: id },
})

const editor = (diagramType: UMLDiagramType, nodes: Node[], moved: Edge) => {
  const doc = new Y.Doc()
  const store = createDiagramStore(doc)
  const metadata = createMetadataStore(doc)
  metadata.getState().updateDiagramType(diagramType)
  store.getState().setNodesAndEdges(nodes, [moved])
  const Wrapper: FC<{ children: ReactNode }> = ({ children }) => (
    <DiagramStoreContext.Provider value={store}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <ReactFlowProvider initialNodes={nodes}>
            <div className="react-flow">{children}</div>
          </ReactFlowProvider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  return { store, Wrapper }
}

type Move = (
  diagramType: UMLDiagramType,
  nodes: Node[],
  moved: Edge,
  end: "source" | "target",
  to: string
) => Edge

/** Diagrams with continuous ports: the end is dropped inside the node. */
const dragEnd: Move = (diagramType, nodes, moved, end, to) => {
  const { store, Wrapper } = editor(diagramType, nodes, moved)
  let start: ReturnType<typeof useFloatingEndpointDrag>
  const Host = () => {
    start = useFloatingEndpointDrag({
      id: "e1",
      source: moved.source,
      target: moved.target,
      floating: {
        source: { x: 0, y: 0, side: "right" },
        target: { x: 0, y: 0, side: "left" },
        points: [],
      } as unknown as FloatingEdgeLayout,
      isReconnectingRef: { current: false },
      setTempReconnectPoints: () => {},
    })
    return null
  }
  render(<Host />, { wrapper: Wrapper })
  const target = nodes.find((n) => n.id === to)!
  const parentY = nodes.find((n) => n.id === target.parentId)?.position.y ?? 0
  const at = {
    clientX: target.position.x + 50,
    clientY: target.position.y + parentY + 30,
  }
  act(() => {
    start({ stopPropagation: vi.fn(), preventDefault: vi.fn() } as never, end)
    document.dispatchEvent(new PointerEvent("pointerup", at))
  })
  return store.getState().edges[0]
}

/** Diagrams with fixed handles. */
const reconnect: Move = (diagramType, nodes, moved, end, to) => {
  const { store, Wrapper } = editor(diagramType, nodes, moved)
  const { result } = renderHook(() => useReconnect(), { wrapper: Wrapper })
  act(() =>
    result.current(moved, {
      source: moved.source,
      target: moved.target,
      sourceHandle: null,
      targetHandle: null,
      [end]: to,
    })
  )
  return store.getState().edges[0]
}

const notice = () =>
  document.querySelector(".besser-connection-notice")?.textContent ?? null

beforeEach(() => {
  diagramBridge.setClassDiagramData({
    nodes: ["Library", "Book", "Author"].map((id) => node(id, "class", 0, 0, { attributes: [] })),
    edges: [association("books", "Library", "Book"), association("writes", "Author", "Book")],
  } as never)
})
afterEach(() => {
  diagramBridge.clearDiagramData()
  clearConnectionNotice()
  cleanup()
})

describe.each([
  ["dragging a continuous end", dragEnd],
  ["reconnecting a fixed handle", reconnect],
])("%s", (_, move) => {
  it("refuses a sequence flow moved into another pool", () => {
    const e = move(UMLDiagramType.BPMN, BPMN, edge("BPMNSequenceFlow", "select", "order"), "target", "calm")
    expect(e.target).toBe("order")
    expect(notice()).toMatch(/draw a new/i)
  })

  it("refuses a message flow moved into its own pool", () => {
    const e = move(UMLDiagramType.BPMN, BPMN, edge("BPMNMessageFlow", "order", "calm"), "target", "eat")
    expect(e.target).toBe("calm")
    expect(notice()).toBe("Message flows only connect different pools.")
  })

  it("still moves flows between elements that suit them", () => {
    const sequence = move(UMLDiagramType.BPMN, BPMN, edge("BPMNSequenceFlow", "select", "order"), "target", "eat")
    expect(sequence).toMatchObject({ target: "eat", type: "BPMNSequenceFlow" })
    const message = move(UMLDiagramType.BPMN, BPMN, edge("BPMNMessageFlow", "order", "calm"), "target", "bake")
    expect(message).toMatchObject({ target: "bake", type: "BPMNMessageFlow" })
    expect(notice()).toBeNull()
  })

  it("refuses an association moved onto an OCL constraint", () => {
    const e = move(UMLDiagramType.ClassDiagram, CLASSES, edge("ClassBidirectional", "library", "book"), "target", "ocl")
    expect(e.target).toBe("book")
    expect(notice()).toMatch(/draw a new/i)
  })

  it.each(["ClassComposition", "ClassInheritance"])("keeps a %s what it is", (type) => {
    const e = move(UMLDiagramType.ClassDiagram, CLASSES, edge(type, "library", "book"), "target", "author")
    expect(e).toMatchObject({ target: "author", type })
  })

  it("gives a moved object link the association of its new classes", () => {
    const books = edge("ObjectLink", "lib_1", "book_1", { associationId: "books", name: "books" })
    const e = move(UMLDiagramType.ObjectDiagram, OBJECTS, books, "source", "author_1")
    expect(e.source).toBe("author_1")
    expect(e.data).toMatchObject({ associationId: "writes", name: "writes" })
  })

  it("keeps the association, and a name typed by hand, when it still fits", () => {
    const books = edge("ObjectLink", "lib_1", "book_1", { associationId: "books", name: "on shelf 3" })
    const e = move(UMLDiagramType.ObjectDiagram, OBJECTS, books, "source", "lib_2")
    expect(e.source).toBe("lib_2")
    expect(e.data).toMatchObject({ associationId: "books", name: "on shelf 3" })
  })

  it("clears the association when none fits any more", () => {
    const books = edge("ObjectLink", "lib_1", "book_1", { associationId: "books", name: "books" })
    const e = move(UMLDiagramType.ObjectDiagram, OBJECTS, books, "target", "loose")
    expect(e.target).toBe("loose")
    expect(e.data).not.toHaveProperty("associationId")
    expect(e.data).not.toHaveProperty("name")
  })
})

it("moves a configuration's edge to another configuration of the same container", () => {
  // The edge being moved counted as the container's configuration.
  const nodes = [
    node("cfg1", "Configuration", 0, 0),
    node("cfg2", "Configuration", 0, 300),
    node("net", "NNContainer", 300, 0),
  ]
  const e = dragEnd(UMLDiagramType.NNDiagram, nodes, edge("NNComposition", "cfg1", "net"), "source", "cfg2")
  expect(e).toMatchObject({ source: "cfg2", type: "NNComposition" })
})
