/**
 * A relation left as drawn had no multiplicities. The canvas showed nothing
 * and the backend read 1 to 1, so the generated app asked for a record of the
 * other class before the first one could be saved.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { BesserEditor } from "@/besser-editor"
import { ClassEdgeEditPanel } from "@/components/inspectors/classDiagram/ClassEdgeEditPanel"
import { finalizeNewEdge, useConnect } from "@/hooks/useConnect"
import { useHandleDelete } from "@/hooks/useHandleDelete"
import { useReconnect } from "@/hooks/useReconnect"
import { useSelectionForCopyPaste } from "@/hooks/useSelectionForCopyPaste"
import { DiagramStoreContext, MetadataStoreContext, PopoverStoreContext } from "@/store/context"
import { createDiagramStore, type DiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"

// Store-level API: loading a model needs no canvas.
vi.mock("@/App", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/App")>()),
  AppWithProvider: () => null,
}))

const node = (id: string, type = "class", data = {}): Node => ({
  id,
  type,
  position: { x: 0, y: 0 },
  width: 120,
  height: 80,
  measured: { width: 120, height: 80 },
  data: { name: id, attributes: [], methods: [], ...data },
})

let diagram: StoreApi<DiagramStore>
let hooks: {
  connect: ReturnType<typeof useConnect>
  reconnect: ReturnType<typeof useReconnect>
  selection: ReturnType<typeof useSelectionForCopyPaste>
  deleteEmployee: () => void
}

const inStores = (child: React.ReactNode, metadata = createMetadataStore(new Y.Doc())) => (
  <DiagramStoreContext.Provider value={diagram}>
    <MetadataStoreContext.Provider value={metadata}>
      <PopoverStoreContext.Provider value={createPopoverStore()}>
        <ReactFlowProvider>{child}</ReactFlowProvider>
      </PopoverStoreContext.Provider>
    </MetadataStoreContext.Provider>
  </DiagramStoreContext.Provider>
)

/** An empty diagram with these nodes and the hooks of the canvas. */
const open = (nodes: Node[], type: UMLDiagramType = UMLDiagramType.ClassDiagram) => {
  cleanup()
  const ydoc = new Y.Doc()
  const metadata = createMetadataStore(ydoc)
  diagram = createDiagramStore(ydoc)
  new YjsSyncClass(ydoc, diagram, metadata)
  metadata.getState().updateDiagramType(type)
  diagram.getState().setNodes(nodes)
  diagram.getState().initializeUndoManager()
  const Host = () => {
    hooks = {
      connect: useConnect(),
      reconnect: useReconnect(),
      selection: useSelectionForCopyPaste(),
      deleteEmployee: useHandleDelete("Employee"),
    }
    return null
  }
  render(inStores(<Host />, metadata))
}
const openClasses = () =>
  open(["Customer", "Order", "Product", "Employee", "Manager", "Director"].map((id) => node(id)))

const edges = () => diagram.getState().edges
const edge = (id: string) => edges().find((e) => e.id === id)!

/** Draws a line as the mouse does; returns its id. */
const draw = (source: string, target: string) => {
  act(() => {
    // A line back to its own class needs a pointer that left it.
    if (source !== target) hooks.connect.onConnect({ source, target, sourceHandle: "right", targetHandle: "left" })
    else diagram.getState().addEdge({ id: "self", source, target, ...finalizeNewEdge([node(source)], "ClassBidirectional", source, target)! })
  })
  return edges()[edges().length - 1]?.id
}

/** Uses the panel of a relation. */
const inPanel = (id: string, action: () => void) => {
  const { unmount } = render(inStores(<ClassEdgeEditPanel elementId={id} />))
  action()
  unmount()
}
const retype = (id: string, type: "Association" | "Composition" | "Generalization") =>
  inPanel(id, () => {
    // The menu of the kind of relation; the multiplicity fields are comboboxes too.
    fireEvent.mouseDown(screen.getByText(/^(Association|Composition|Generalization)$/, { selector: "div[role=combobox]" }))
    fireEvent.click(screen.getByRole("option", { name: type }))
  })
const flip = (id: string) =>
  inPanel(id, () => fireEvent.click(document.querySelector(`path[d^="M280-160 80-"]`)!))
const type = (id: string, end: "source" | "target", ...values: string[]) =>
  inPanel(id, () => {
    const field = document.querySelector(`[data-testid="${end}-multiplicity"]`)!
    fireEvent.focus(field)
    for (const value of values) fireEvent.change(field, { target: { value } })
    fireEvent.blur(field)
  })
const inherit = (child: string, parent: string) => {
  const id = draw(child, parent)
  retype(id, "Generalization")
  return id
}

/** The multiplicity each class has at a relation, e.g. `Customer 1, Order 0..*`. */
const shown = (id: string) => {
  const { source, target, data } = edge(id)
  return [`${source} ${data?.sourceMultiplicity}`, `${target} ${data?.targetMultiplicity}`]
    .sort()
    .join(", ")
}

afterEach(cleanup)

describe("a relation as drawn", () => {
  it("is one to many, read from the class it was drawn from", () => {
    openClasses()
    draw("Customer", "Order")
    expect(edges()).toMatchObject([
      {
        type: "ClassBidirectional",
        source: "Customer",
        target: "Order",
        data: { sourceMultiplicity: "1", targetMultiplicity: "0..*", sourceNavigable: true, targetNavigable: true },
      },
    ])
  })

  it.each([
    ["a constraint link", UMLDiagramType.ClassDiagram, "class", "ClassOCLConstraint", "ClassOCLLink"],
    ["a comment link", UMLDiagramType.ClassDiagram, "class", "comment", "CommentLink"],
    ["a component dependency", UMLDiagramType.ComponentDiagram, "component", "component", "ComponentDependency"],
    ["a state transition", UMLDiagramType.StateMachineDiagram, "State", "State", "StateTransition"],
  ])("adds nothing to %s", (_label, diagramType, from, to, edgeType) => {
    open([node("a", from), node("b", to)], diagramType)
    draw("a", "b")
    expect(edges()).toMatchObject([{ type: edgeType }])
    expect(JSON.stringify(edges())).not.toMatch(/ultiplicit/)
  })

  it("adds nothing to a generalization and still refuses an enumeration", () => {
    open([node("Employee"), node("Manager"), node("Status", "class", { stereotype: "Enumeration" })])
    expect(edge(inherit("Manager", "Employee")).data).toEqual({})
    draw("Employee", "Status")
    expect(edges()).toHaveLength(1)
  })
})

// "Customer>Order" is a relation drawn that way. The result belongs to the
// diagram, so it must not matter which line was drawn first.
describe.each(["generalizations", "relations"])("%s drawn first", (first) => {
  it.each([
    ["a class and its parent", "Manager>Employee", "0..1"],
    ["a parent and its class", "Employee>Manager", "0..1"],
    ["another class and a parent", "Customer>Employee", "0..1"],
    ["another class and a child", "Manager>Customer", "0..1"],
    ["two classes that inherit nothing", "Customer>Order", "1"],
    ["two relations the same way", "Customer>Order Customer>Order", "1 1"],
    ["a class with itself", "Customer>Customer", "0..1"],
    ["two relations there and back", "Customer>Order Order>Customer", "0..1 0..1"],
    ["a circle of three, and one beside it", "Customer>Order Order>Product Product>Customer Customer>Director", "0..1 0..1 0..1 1"],
    ["no circle, because one class inherits", "Customer>Employee Employee>Order Order>Customer", "0..1 0..1 1"],
  ])("%s", (_label, relations, expected) => {
    openClasses()
    if (first === "generalizations") inherit("Manager", "Employee")
    const ids = relations.split(" ").map((line) => draw(...(line.split(">") as [string, string])))
    if (first === "relations") inherit("Manager", "Employee")
    expect(ids.map((id) => edge(id).data?.sourceMultiplicity).join(" ")).toBe(expected)
    expect(ids.every((id) => edge(id).data?.targetMultiplicity === "0..*")).toBe(true)
  })
})

describe("a relation follows the generalizations, however they change", () => {
  const start = () => {
    openClasses()
    const relation = draw("Manager", "Customer")
    const generalization = inherit("Manager", "Employee")
    act(() => diagram.getState().undoManager!.stopCapturing())
    expect(shown(relation)).toBe("Customer 0..*, Manager 0..1")
    return { relation, generalization }
  }
  const select = (id: string) => act(() => diagram.getState().setSelectedElementsId([id]))

  it.each<[string, (generalization: string) => void]>([
    ["the generalization, Delete key", (id) => {
      select(id)
      act(() => void hooks.selection.deleteSelectedElements())
    }],
    ["the generalization, its toolbar", (id) =>
      // What React Flow's deleteElements calls.
      act(() => diagram.getState().onEdgesChange([{ type: "remove", id }]))],
    ["the parent class, Delete key", () => {
      select("Employee")
      act(() => void hooks.selection.deleteSelectedElements())
    }],
    ["the parent class, its toolbar", () => act(() => hooks.deleteEmployee())],
  ])("deleting %s gives the 1 back, and undo takes both back", (_label, remove) => {
    const { relation, generalization } = start()
    remove(generalization)
    expect(edges().map((e) => e.id)).toEqual([relation])
    expect(shown(relation)).toBe("Customer 0..*, Manager 1")

    act(() => diagram.getState().undo())
    expect(edge(generalization).type).toBe("ClassInheritance")
    expect(shown(relation)).toBe("Customer 0..*, Manager 0..1")
    act(() => diagram.getState().redo())
    expect(shown(relation)).toBe("Customer 0..*, Manager 1")
  })

  it("made an association, it gives the 1 back", () => {
    const { relation, generalization } = start()
    retype(generalization, "Association")
    expect([relation, generalization].map(shown)).toEqual([
      "Customer 0..*, Manager 1",
      "Employee 0..*, Manager 1",
    ])
  })

  it("dragged to other classes, it gives the 1 back", () => {
    const { relation, generalization } = start()
    const drag = (source: string, target: string) =>
      act(() => hooks.reconnect(edge(generalization), { source, target, sourceHandle: "right", targetHandle: "left" }))
    drag("Director", "Employee")
    expect(shown(relation)).toBe("Customer 0..*, Manager 1")
    drag("Director", "Customer")
    expect(shown(relation)).toBe("Customer 0..*, Manager 0..1")
  })

  it("leaves a relation alone whose multiplicities somebody edited", () => {
    openClasses()
    const typed = draw("Manager", "Customer")
    // The same numbers as before, but now they are the user's.
    type(typed, "source", "", "1")
    const lookedAt = draw("Manager", "Customer")
    type(lookedAt, "source")
    const generalization = inherit("Manager", "Employee")
    expect([typed, lookedAt].map(shown)).toEqual(["Customer 0..*, Manager 1", "Customer 0..*, Manager 0..1"])
    type(lookedAt, "source", "", "0..1")
    act(() => diagram.getState().onEdgesChange([{ type: "remove", id: generalization }]))
    expect(shown(lookedAt)).toBe("Customer 0..*, Manager 0..1")
  })
})

describe("the type and direction of a relation", () => {
  it("put the 1 of an unedited composition at the diamond, and back at the class it was drawn from", () => {
    openClasses()
    const id = draw("Customer", "Order")
    flip(id)
    expect(edge(id).source).toBe("Order")
    expect(shown(id)).toBe("Customer 1, Order 0..*")
    retype(id, "Composition")
    expect([edge(id).target, shown(id)]).toEqual(["Customer", "Customer 1, Order 0..*"])
    flip(id)
    expect([edge(id).target, shown(id)]).toEqual(["Order", "Customer 0..*, Order 1"])
    retype(id, "Association")
    expect(shown(id)).toBe("Customer 1, Order 0..*")
  })

  it("leave edited multiplicities at their class", () => {
    openClasses()
    const id = draw("Customer", "Order")
    type(id, "target", "1..*")
    for (const change of [() => retype(id, "Composition"), () => flip(id), () => retype(id, "Association")]) {
      change()
      expect(shown(id)).toBe("Customer 1, Order 1..*")
    }
  })
})

describe("a stored project", () => {
  const relation = (id: string, edgeType: string, data: object, target = "Order") => ({
    id,
    source: "Customer",
    target,
    type: edgeType,
    sourceHandle: "right",
    targetHandle: "left",
    data: { points: [], ...data },
  })
  const model = (stored: ReturnType<typeof relation>[]) =>
    ({
      version: "4.0.0",
      id: "stored",
      title: "Stored",
      type: UMLDiagramType.ClassDiagram,
      nodes: ["Customer", "Order", "Vip"].map((id) => ({ ...node(id), measured: undefined })),
      edges: stored,
      assessments: {},
    }) as unknown as UMLModel
  const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value))

  let editor: BesserEditor
  const load = (stored: UMLModel, how: "open" | "apply" = "open") => {
    act(() => {
      editor ??= new BesserEditor(document.createElement("div"), { type: UMLDiagramType.ClassDiagram })
      if (how === "open") editor.model = copy(stored)
      else editor.applyModel(copy(stored))
    })
    return copy(editor.model)
  }

  const flags = { sourceNavigable: true, targetNavigable: true }
  const parent = relation("parent", "ClassInheritance", {}, "Vip")

  it("saved before this rule opens with the same relations and does not change when saved again", () => {
    const old = model([
      relation("untouched", "ClassBidirectional", flags),
      relation("panel-opened", "ClassBidirectional", { ...flags, sourceMultiplicity: "" }),
      relation("same-as-new", "ClassBidirectional", { ...flags, sourceMultiplicity: "1", targetMultiplicity: "0..*" }),
      relation("unknown-mark", "ClassBidirectional", { ...flags, sourceMultiplicity: "1", multiplicitiesAsDrawn: "?" }),
      relation("whole", "ClassComposition", flags),
      parent,
    ])
    const once = load(old)
    expect(once.edges).toEqual(old.edges)
    expect(load(once)).toEqual(once)
  })

  it("keeps an unedited relation unedited, also when the assistant changes the diagram", () => {
    const drawn = relation("new", "ClassBidirectional", {
      ...flags,
      sourceMultiplicity: "1",
      targetMultiplicity: "0..*",
      multiplicitiesAsDrawn: "source",
    })
    expect(load(model([drawn])).edges).toEqual([drawn])
    expect(load(model([drawn, parent]), "apply").edges[0].data).toMatchObject({ sourceMultiplicity: "0..1" })
    expect(load(model([drawn]), "apply").edges).toEqual([drawn])
  })
})
