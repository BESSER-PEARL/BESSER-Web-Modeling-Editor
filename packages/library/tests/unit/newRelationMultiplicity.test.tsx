/**
 * A relation left as drawn had no multiplicities. The canvas showed nothing
 * and the backend read 1 to 1, so the generated app asked for a record of the
 * other class before the first one could be saved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Connection, type Edge, type Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { BesserEditor } from "@/besser-editor"
import { ClassEdgeEditPanel } from "@/components/inspectors/classDiagram/ClassEdgeEditPanel"
import { finalizeNewEdge, useConnect } from "@/hooks/useConnect"
import {
  AssessmentSelectionStoreContext,
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createAssessmentSelectionStore } from "@/store/assessmentSelectionStore"
import { createDiagramStore, type DiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"
import { applyAssociationTypeChange } from "@/utils/uml-association-navigability"

// Store-level API: the round trip needs no canvas.
vi.mock("@/App", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/App")>()),
  AppWithProvider: () => null,
}))

const node = (id: string, type: string, x = 0, data = {}): Node => ({
  id,
  type,
  position: { x, y: 0 },
  width: 120,
  height: 80,
  measured: { width: 120, height: 80 },
  data: { name: id, attributes: [], methods: [], ...data },
})

let onConnect: (c: Connection) => void

/** Stores of a diagram with `Child` (a hook host or a panel) mounted in it. */
const mount = (diagramType: UMLDiagramType, nodes: Node[], edges: Edge[] = [], panelFor?: string) => {
  const ydoc = new Y.Doc()
  const metadata = createMetadataStore(ydoc)
  const diagram = createDiagramStore(ydoc)
  metadata.getState().updateDiagramType(diagramType)
  act(() => {
    diagram.getState().setNodes(nodes)
    diagram.getState().setEdges(edges)
  })
  const Host = () => {
    onConnect = useConnect().onConnect
    return panelFor ? <ClassEdgeEditPanel elementId={panelFor} /> : null
  }
  render(
    <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <AssessmentSelectionStoreContext.Provider value={createAssessmentSelectionStore()}>
            <ReactFlowProvider>
              <Host />
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  return diagram
}

const draw = (diagramType: UMLDiagramType, nodes: Node[], source: string, target: string) => {
  const diagram = mount(diagramType, nodes)
  act(() => onConnect({ source, target, sourceHandle: "right", targetHandle: "left" }))
  return diagram.getState().edges
}

const ends = (edge: { data?: object | null }) => {
  const data = edge.data as Record<string, unknown> | undefined
  return [data?.sourceMultiplicity, data?.targetMultiplicity]
}

afterEach(cleanup)

describe("a relation as drawn", () => {
  const classes = [node("Customer", "class"), node("Order", "class", 300)]

  it("is one to many, read from the class it was drawn from", () => {
    expect(draw(UMLDiagramType.ClassDiagram, classes, "Customer", "Order")).toMatchObject([
      {
        type: "ClassBidirectional",
        source: "Customer",
        target: "Order",
        data: {
          sourceMultiplicity: "1",
          targetMultiplicity: "0..*",
          sourceNavigable: true,
          targetNavigable: true,
        },
      },
    ])
  })

  it("does not require an earlier record when a class relates to itself", () => {
    const edge = finalizeNewEdge(classes, "ClassBidirectional", "Customer", "Customer")
    expect(ends(edge!)).toEqual(["0..1", "0..*"])
  })

  it.each([
    ["a constraint link", UMLDiagramType.ClassDiagram, node("x", "ClassOCLConstraint", 300), "ClassOCLLink"],
    ["a comment link", UMLDiagramType.ClassDiagram, node("x", "comment", 300), "CommentLink"],
    ["a component dependency", UMLDiagramType.ComponentDiagram, node("x", "component", 300), "ComponentDependency"],
    ["a state transition", UMLDiagramType.StateMachineDiagram, node("x", "State", 300), "StateTransition"],
  ] as const)("adds nothing to %s", (_label, diagramType, other, type) => {
    const first = diagramType === UMLDiagramType.ClassDiagram ? "class" : (other.type as string)
    const [edge] = draw(diagramType, [node("a", first), other], "a", "x")
    expect(edge.type).toBe(type)
    expect(ends(edge)).toEqual([undefined, undefined])
  })

  it("still refuses an enumeration as an end", () => {
    const status = node("Status", "class", 300, { stereotype: "Enumeration" })
    expect(draw(UMLDiagramType.ClassDiagram, [classes[0], status], "Customer", "Status")).toEqual([])
  })
})

describe("multiplicities nobody edited follow the relation's type", () => {
  const flags = { sourceNavigable: true, targetNavigable: true }
  const drawn = (data = {}, target = "b"): Edge => ({
    id: "e",
    source: "a",
    target,
    type: "ClassBidirectional",
    data: { ...flags, sourceMultiplicity: "1", targetMultiplicity: "0..*", ...data },
  })

  it("leaves none on a generalization and starts over when it becomes an association", () => {
    const generalization = applyAssociationTypeChange(drawn(), "ClassInheritance")
    expect(generalization.data).toEqual({})
    expect(applyAssociationTypeChange(generalization, "ClassBidirectional")).toEqual(drawn())
  })

  it("puts the 1 of a composition at the diamond", () => {
    const composition = applyAssociationTypeChange(drawn(), "ClassComposition")
    expect(ends(composition)).toEqual(["0..*", "1"])
    expect(applyAssociationTypeChange(composition, "ClassBidirectional")).toEqual(drawn())
  })

  it("keeps the whole optional when a class is composed of itself", () => {
    const self = drawn({ sourceMultiplicity: "0..1" }, "a")
    expect(ends(applyAssociationTypeChange(self, "ClassComposition"))).toEqual(["0..*", "0..1"])
  })

  it("keeps edited ones", () => {
    const edited = drawn({ targetMultiplicity: "1..*" })
    expect(ends(applyAssociationTypeChange(edited, "ClassComposition"))).toEqual(["1", "1..*"])
    expect(ends(applyAssociationTypeChange(edited, "ClassInheritance"))).toEqual(["1", "1..*"])
  })

  it("adds none to an association saved without any", () => {
    const saved: Edge = { ...drawn(), data: flags }
    expect(ends(applyAssociationTypeChange(saved, "ClassComposition"))).toEqual([undefined, undefined])
  })

  const flip = (edge: Edge) => {
    const diagram = mount(UMLDiagramType.ClassDiagram, [node("a", "class"), node("b", "class", 300)], [edge], "e")
    fireEvent.click(document.querySelector(`path[d^="M280-160 80-"]`)!)
    return diagram.getState().edges[0]
  }

  it("flipping an unedited composition moves the diamond and the 1 with it", () => {
    const flipped = flip(applyAssociationTypeChange(drawn(), "ClassComposition"))
    expect([flipped.source, flipped.target]).toEqual(["b", "a"])
    expect(ends(flipped)).toEqual(["0..*", "1"])
  })

  it("flipping an association keeps each multiplicity at its class", () => {
    expect(ends(flip(drawn()))).toEqual(["0..*", "1"])
  })
})

describe("a project saved before relations started as one to many", () => {
  let editor: BesserEditor
  beforeEach(() => {
    act(() => {
      editor = new BesserEditor(document.createElement("div"), { type: UMLDiagramType.ClassDiagram })
    })
  })
  afterEach(() => act(() => editor.destroy()))

  const nodes = [
    node("Customer", "class"),
    node("Order", "class", 300),
    node("Vip", "class", 600),
  ].map(({ measured: _measured, ...n }) => n)
  const navigable = { sourceNavigable: true, targetNavigable: true, points: [] }
  const edge = (id: string, type: string, target: string, data: object) => ({
    id,
    source: "Customer",
    target,
    type,
    sourceHandle: "right",
    targetHandle: "left",
    data,
  })
  const saved = {
    version: "4.0.0",
    id: "old",
    title: "Old",
    type: UMLDiagramType.ClassDiagram,
    nodes,
    edges: [
      edge("untouched", "ClassBidirectional", "Order", navigable),
      edge("panel-opened", "ClassBidirectional", "Order", { ...navigable, sourceMultiplicity: "" }),
      edge("typed", "ClassBidirectional", "Order", {
        ...navigable,
        sourceMultiplicity: "0..1",
        targetMultiplicity: "1..*",
      }),
      edge("whole", "ClassComposition", "Order", navigable),
      edge("parent", "ClassInheritance", "Vip", { points: [] }),
    ],
    assessments: {},
  } as unknown as UMLModel

  const reopen = (model: UMLModel): UMLModel => {
    act(() => {
      editor.model = JSON.parse(JSON.stringify(model))
    })
    return JSON.parse(JSON.stringify(editor.model))
  }

  it("opens with the same relations and does not change when saved again", () => {
    const once = reopen(saved)
    expect(once.edges).toEqual(saved.edges)
    expect(reopen(once)).toEqual(once)
  })
})
