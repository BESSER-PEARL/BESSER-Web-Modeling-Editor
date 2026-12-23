/**
 * A relation left as drawn had no multiplicities. The canvas showed nothing
 * and the backend read 1 to 1, so the generated app asked for a record of the
 * other class before the first one could be saved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Connection, type Edge, type Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { BesserEditor } from "@/besser-editor"
import { ClassEdgeEditPanel } from "@/components/inspectors/classDiagram/ClassEdgeEditPanel"
import { planReconnect } from "@/edges/connectRules"
import { finalizeNewEdge, useConnect } from "@/hooks/useConnect"
import { useReconnect } from "@/hooks/useReconnect"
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
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"
import { followGeneralizations } from "@/utils/multiplicity"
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
let onReconnect: ReturnType<typeof useReconnect>

/** Stores of a diagram with `Child` (a hook host or a panel) mounted in it. */
const mount = (diagramType: UMLDiagramType, nodes: Node[], edges: Edge[] = [], panelFor?: string) => {
  const ydoc = new Y.Doc()
  const metadata = createMetadataStore(ydoc)
  const diagram = createDiagramStore(ydoc)
  // Shows an undo or redo in the store.
  new YjsSyncClass(ydoc, diagram, metadata)
  metadata.getState().updateDiagramType(diagramType)
  act(() => {
    diagram.getState().setNodes(nodes)
    diagram.getState().setEdges(edges)
  })
  const Host = () => {
    onConnect = useConnect().onConnect
    onReconnect = useReconnect()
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

  // With a 1 on every relation of a loop, each class waits for another one and
  // the generated app accepts no first record of any of them.
  describe("leaves a class to start with", () => {
    const three = [...classes, node("Product", "class", 600)]
    const join = (edges: Edge[], source: string, target: string): Edge[] => [
      ...edges,
      { id: `${source}-${target}`, source, target, ...finalizeNewEdge(three, "ClassBidirectional", source, target, edges)! },
    ]

    it("when a second relation goes the other way", () => {
      const [first, second] = join(join([], "Customer", "Order"), "Order", "Customer")
      expect(ends(first)).toEqual(["1", "0..*"])
      expect(ends(second)).toEqual(["0..1", "0..*"])
    })

    it("when the last relation of a circle is drawn", () => {
      const circle = join(join(join([], "Customer", "Order"), "Order", "Product"), "Product", "Customer")
      expect(circle.map(ends)).toEqual([["1", "0..*"], ["1", "0..*"], ["0..1", "0..*"]])
    })

    it("and stays 1 to many when the relations around it close no loop", () => {
      const twice = join(join([], "Customer", "Order"), "Customer", "Order")
      expect(ends(join(twice, "Customer", "Product")[2])).toEqual(["1", "0..*"])
      expect(ends(twice[1])).toEqual(["1", "0..*"])
      const optional = twice.map((edge) => ({ ...edge, data: { ...edge.data, sourceMultiplicity: "0..1" } }))
      expect(ends(join(optional, "Order", "Customer")[2])).toEqual(["1", "0..*"])
      const parent: Edge = { id: "p", source: "Order", target: "Product", type: "ClassInheritance" }
      expect(ends(join([parent], "Customer", "Order")[1])).toEqual(["1", "0..*"])
      expect(ends(join([parent], "Customer", "Product")[1])).toEqual(["1", "0..*"])
      expect(ends(join([parent], "Order", "Customer")[1])).toEqual(["1", "0..*"])
    })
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

/** Chooses a type in the panel of a relation, next to the mounted diagram. */
const chooseType = (diagram: StoreApi<DiagramStore>, id: string, type: string) => {
  const { unmount } = render(
    <DiagramStoreContext.Provider value={diagram}>
      <ClassEdgeEditPanel elementId={id} />
    </DiagramStoreContext.Provider>
  )
  fireEvent.mouseDown(screen.getByRole("combobox"))
  fireEvent.click(screen.getByRole("option", { name: type }))
  unmount()
}

const flags = { sourceNavigable: true, targetNavigable: true }
const pair = [node("a", "class"), node("b", "class", 300)]
/** The relation the canvas makes from `a` to `b`, with nothing changed. */
const drawn = (target = "b"): Edge => ({
  id: "e",
  source: "a",
  target,
  ...finalizeNewEdge(pair, "ClassBidirectional", "a", target)!,
})
/** The same picture, but from a saved project, an import or typed by hand. */
const given = (type: string, sourceMultiplicity: string, targetMultiplicity: string, data = {}): Edge => ({
  id: "e",
  source: "a",
  target: "b",
  type,
  data: { ...flags, sourceMultiplicity, targetMultiplicity, ...data },
})

const openPanel = (edge: Edge, others: Edge[] = []) => {
  const diagram = mount(UMLDiagramType.ClassDiagram, pair, [edge, ...others], edge.id)
  return () => diagram.getState().edges[0]
}
const clickFlip = () => fireEvent.click(document.querySelector(`path[d^="M280-160 80-"]`)!)
const flip = (edge: Edge, others?: Edge[]) => {
  cleanup()
  const current = openPanel(edge, others)
  clickFlip()
  return current()
}

// A manager is an employee, so "an employee needs a manager" holds for managers
// too, and the generated app took no first record of either class. It is the
// same picture whichever was drawn first, the relation or the generalization.
describe("a relation next to a generalization leaves a class to start with", () => {
  const people = ["Employee", "Manager", "Director", "Department"].map((id, i) => node(id, "class", i * 300))
  const isA = (child: string, parent: string): Edge => ({
    id: `${child} is a ${parent}`,
    source: child,
    target: parent,
    type: "ClassBidirectional",
    data: { ...flags, sourceMultiplicity: "0..*", targetMultiplicity: "0..*" },
  })
  /** Draws `relations`, makes each `parents` line a generalization in its panel, in the given order. */
  const build = (relations: string[][], parents: string[][], first: "relations" | "parents") => {
    const diagram = mount(UMLDiagramType.ClassDiagram, people)
    const lines = parents.map(([child, parent]) => isA(child, parent))
    const inherit = () => {
      for (const line of lines) {
        act(() => diagram.getState().addEdge(line))
        chooseType(diagram, line.id, "Generalization")
      }
    }
    const relate = () => {
      for (const [source, target] of relations) {
        act(() => onConnect({ source, target, sourceHandle: "right", targetHandle: "left" }))
      }
    }
    for (const step of first === "parents" ? [inherit, relate] : [relate, inherit]) step()
    return diagram
  }
  const numbers = (diagram: StoreApi<DiagramStore>) =>
    diagram.getState().edges.filter((e) => e.type === "ClassBidirectional").map(ends)
  const [one, optional] = [["1", "0..*"], ["0..1", "0..*"]]
  const managerIsEmployee = [["Manager", "Employee"]]

  describe.each(["parents", "relations"] as const)("%s drawn first", (first) => {
    it.each([
      ["a class and its parent", [["Manager", "Employee"]], managerIsEmployee, [optional]],
      ["a parent and its class", [["Employee", "Manager"]], managerIsEmployee, [optional]],
      ["a class and its grandparent", [["Director", "Employee"]], [["Director", "Manager"], ["Manager", "Employee"]], [optional]],
      ["two relations to the parent", [["Manager", "Employee"], ["Manager", "Employee"]], managerIsEmployee, [optional, optional]],
      ["a circle over a third class", [["Department", "Employee"], ["Manager", "Department"]], managerIsEmployee, [one, optional]],
      ["a circle the other way round", [["Manager", "Department"], ["Department", "Employee"]], managerIsEmployee, [one, optional]],
      ["no circle", [["Department", "Employee"], ["Manager", "Director"]], managerIsEmployee, [one, one]],
      ["two classes with the same parent", [["Manager", "Director"]], [["Manager", "Employee"], ["Director", "Employee"]], [one]],
    ])("%s", (_label, relations, parents, expected) => {
      expect(numbers(build(relations, parents, first))).toEqual(expected)
    })
  })

  const related = () => build([["Manager", "Employee"]], managerIsEmployee, "relations")
  const generalization = "Manager is a Employee"

  it("is one change to undo with the generalization, and one to redo", () => {
    const diagram = build([["Manager", "Employee"]], [], "relations")
    act(() => diagram.getState().addEdge(isA("Manager", "Employee")))
    act(() => diagram.getState().initializeUndoManager())
    chooseType(diagram, generalization, "Generalization")
    expect(numbers(diagram)).toEqual([optional])
    act(() => diagram.getState().undo())
    expect(numbers(diagram)).toEqual([one, ["0..*", "0..*"]])
    act(() => diagram.getState().redo())
    expect(numbers(diagram)).toEqual([optional])
  })

  it("is 1 again when the generalization becomes an association", () => {
    const diagram = related()
    chooseType(diagram, generalization, "Association")
    expect(numbers(diagram)[0]).toEqual(one)
  })

  it.each([
    ["are roles", { sourceRole: "boss", targetRole: "team" }, optional],
    ["are given numbers", { multiplicitiesAsDrawn: undefined }, one],
  ])("gives way when there %s only if nobody edited the numbers", (_label, data, expected) => {
    const diagram = build([["Manager", "Employee"]], [], "relations")
    act(() => diagram.getState().setEdges((all) => all.map((e) => ({ ...e, data: { ...e.data, ...data } }))))
    act(() => diagram.getState().addEdge(isA("Manager", "Employee")))
    chooseType(diagram, generalization, "Generalization")
    expect(numbers(diagram)).toEqual([expected])
  })

  it("also after a named relation became a composition and was flipped", () => {
    const named = { ...drawn(), data: { ...drawn().data, sourceRole: "boss" } }
    const composition = flip(applyAssociationTypeChange(named, "ClassComposition"))
    expect(ends(composition)).toEqual(["0..*", "1"])
    const parent: Edge = { id: "p", source: "a", target: "b", type: "ClassInheritance" }
    expect(followGeneralizations([composition], [composition, parent]).map(ends)[0]).toEqual(["0..*", "0..1"])
    // Without the role the 1 is where it was drawn, at a.
    composition.data = { ...composition.data, sourceRole: "", targetRole: "" }
    const association = applyAssociationTypeChange(composition, "ClassBidirectional")
    expect([association.source, ...ends(association)]).toEqual(["b", "0..*", "1"])
  })

  it("leaves relations of which nothing changed alone", () => {
    const diagram = build([["Department", "Manager"]], [], "relations")
    const [before] = diagram.getState().edges
    act(() => diagram.getState().addEdge(isA("Manager", "Employee")))
    chooseType(diagram, generalization, "Generalization")
    expect(diagram.getState().edges[0]).toEqual(before)
  })

  it.each([
    ["dragged onto it", "Director", "Employee"],
    ["dragged away from it", "Employee", "Director"],
  ])("follows the parent's end %s", (_label, from, to) => {
    const relation = { ...drawn(), source: "Manager", target: "Employee" }
    const parent: Edge = { id: "p", source: "Manager", target: from, type: "ClassInheritance" }
    const start = followGeneralizations([relation], [relation, parent])
    const diagram = mount(UMLDiagramType.ClassDiagram, people, start)
    act(() =>
      onReconnect(parent, { source: "Manager", target: to, sourceHandle: "right", targetHandle: "left" })
    )
    expect(numbers(diagram)).toEqual([to === "Employee" ? optional : one])
  })
})

describe("multiplicities nobody edited follow the relation's type", () => {

  it("leaves none on a generalization and starts over when it becomes an association", () => {
    const generalization = applyAssociationTypeChange(drawn(), "ClassInheritance")
    expect(ends(generalization)).toEqual([undefined, undefined])
    expect(applyAssociationTypeChange(generalization, "ClassBidirectional")).toEqual(drawn())
  })

  it("puts the 1 of a composition at the diamond", () => {
    const composition = applyAssociationTypeChange(drawn(), "ClassComposition")
    expect(ends(composition)).toEqual(["0..*", "1"])
    expect(applyAssociationTypeChange(composition, "ClassBidirectional")).toEqual(drawn())
  })

  it("keeps the whole optional when a class is composed of itself", () => {
    expect(ends(applyAssociationTypeChange(drawn("a"), "ClassComposition"))).toEqual(["0..*", "0..1"])
  })

  it("adds none to an association saved without any", () => {
    const saved: Edge = { ...drawn(), data: flags }
    expect(ends(applyAssociationTypeChange(saved, "ClassComposition"))).toEqual([undefined, undefined])
  })

  it("flipping an unedited composition moves the diamond and the 1 with it", () => {
    const flipped = flip(applyAssociationTypeChange(drawn(), "ClassComposition"))
    expect([flipped.source, flipped.target]).toEqual(["b", "a"])
    expect(ends(flipped)).toEqual(["0..*", "1"])
  })

  /** The number each class shows, whichever end it is at. */
  const atClass = (edge: Edge) => {
    const [source, target] = ends(edge)
    return { [edge.source]: source, [edge.target]: target }
  }
  const become = (type: string) => (edge: Edge) => applyAssociationTypeChange(edge, type)
  const [toComposition, toGeneralization, toAssociation] = [
    "ClassComposition",
    "ClassInheritance",
    "ClassBidirectional",
  ].map(become)

  it.each([
    ["composition, flip", [toComposition, flip]],
    ["composition, two flips", [toComposition, flip, flip]],
    ["generalization, flip", [toGeneralization, flip]],
    ["flip, composition", [flip, toComposition]],
    ["flip, composition, flip", [flip, toComposition, flip]],
    ["composition, flip, generalization, flip, composition", [toComposition, flip, toGeneralization, flip, toComposition]],
  ])("an association again after %s: each class has its number back", (_label, steps) => {
    const again = toAssociation(steps.reduce((edge, step) => step(edge), drawn()))
    expect(atClass(drawn())).toEqual({ a: "1", b: "0..*" })
    expect(atClass(again)).toEqual({ a: "1", b: "0..*" })
  })

  it("flipping an association keeps each number at its class, and so does every type after it", () => {
    const flipped = flip(drawn())
    expect(ends(flipped)).toEqual(["0..*", "1"])
    const composition = applyAssociationTypeChange(flipped, "ClassComposition")
    expect(ends(composition)).toEqual(["0..*", "1"])
    expect(ends(applyAssociationTypeChange(composition, "ClassBidirectional"))).toEqual(["0..*", "1"])
  })

  it("the same, clicked in the panel: Composition, Flip, Association", () => {
    const current = openPanel(drawn())
    const choose = (type: string) => {
      fireEvent.mouseDown(screen.getByRole("combobox"))
      fireEvent.click(screen.getByRole("option", { name: type }))
    }
    choose("Composition")
    clickFlip()
    expect(current()).toMatchObject({ type: "ClassComposition", source: "b", target: "a" })
    choose("Association")
    expect(current().type).toBe("ClassBidirectional")
    expect(atClass(current())).toEqual({ a: "1", b: "0..*" })
  })

  it("a composition has the 1 at the diamond, however it was flipped", () => {
    for (const edge of [toComposition(drawn()), flip(toComposition(drawn())), flip(toComposition(flip(drawn())))]) {
      expect(ends(edge)).toEqual(["0..*", "1"])
    }
  })

  it("the panel looks at the other relations when it changes the type", () => {
    const [toOther, back] = [drawn(), { ...drawn(), id: "back", source: "b", target: "a" }]
    back.data = finalizeNewEdge(pair, "ClassBidirectional", "b", "a", [toOther])!.data
    const flipped = flip(applyAssociationTypeChange(back, "ClassComposition", [toOther, back]), [toOther])
    // b, the whole now, already needs an a.
    expect(flipped).toMatchObject({ source: "a", target: "b" })
    expect(ends(flipped)).toEqual(["0..*", "0..1"])
  })

  it("only looking at a relation in its panel is not editing it", () => {
    const current = openPanel(drawn())
    for (const end of ["source", "target"]) {
      const field = document.querySelector(`[data-testid="${end}-multiplicity"]`)!
      fireEvent.focus(field)
      fireEvent.blur(field)
    }
    expect(ends(applyAssociationTypeChange(current(), "ClassComposition"))).toEqual(["0..*", "1"])
  })

  it.each(["source", "target"] as const)("the %s end dragged onto the other class makes the 1 optional", (end) => {
    const other = end === "source" ? "b" : "a"
    const move = (edge: Edge, source: string, target: string) => {
      const plan = planReconnect(UMLDiagramType.ClassDiagram, pair, [edge], edge, source, target)
      if ("refused" in plan) throw new Error(plan.refused)
      return { ...edge, source, target, data: plan.data }
    }
    const loop = move(drawn(), other, other)
    expect(ends(loop)).toEqual(["0..1", "0..*"])
    expect(ends(move(loop, "a", "b"))).toEqual(["1", "0..*"])
    // Given numbers are the user's, also on a class related to itself.
    expect(ends(move(given("ClassBidirectional", "1", "0..*"), other, other))).toEqual(["1", "0..*"])
  })
})

/**
 * 1 and 0..* is the most common pair there is: typed, saved and imported
 * relations have it as often as new ones. Choosing Composition, or flipping
 * one, reversed the numbers and left the roles behind.
 */
describe("multiplicities somebody gave stay at their class", () => {
  const roles = { sourceRole: "buyer", targetRole: "orders" }

  it.each([
    ["without roles", {}],
    ["with roles", roles],
  ])("a saved 1 to 0..* %s becomes a composition as it is", (_label, data) => {
    const saved = given("ClassBidirectional", "1", "0..*", data)
    const composition = applyAssociationTypeChange(saved, "ClassComposition")
    expect(composition).toEqual({ ...saved, type: "ClassComposition" })
    expect(applyAssociationTypeChange(composition, "ClassBidirectional")).toEqual(saved)
  })

  it("a saved composition becomes an association as it is", () => {
    const saved = given("ClassComposition", "0..*", "1", roles)
    expect(applyAssociationTypeChange(saved, "ClassBidirectional")).toEqual({ ...saved, type: "ClassBidirectional" })
  })

  it("a generalization keeps them for the way back", () => {
    const saved = given("ClassBidirectional", "1", "0..*", roles)
    const back = applyAssociationTypeChange(applyAssociationTypeChange(saved, "ClassInheritance"), "ClassBidirectional")
    expect(back).toEqual(saved)
  })

  it("flipping a saved composition moves them with the roles", () => {
    const saved = given("ClassComposition", "0..*", "1", { sourceRole: "lines", targetRole: "order" })
    expect(flip(saved)).toMatchObject({
      source: "b",
      target: "a",
      data: { sourceMultiplicity: "1", sourceRole: "order", targetMultiplicity: "0..*", targetRole: "lines" },
    })
  })

  const type = (end: "source" | "target", ...values: string[]) => {
    const field = document.querySelector(`[data-testid="${end}-multiplicity"]`)!
    for (const value of values) fireEvent.change(field, { target: { value } })
    fireEvent.blur(field)
  }

  it.each([
    ["source", ["", "1"]],
    ["target", ["0..", "0..*"]],
  ] as const)("the drawn numbers typed again at the %s count as given", (end, values) => {
    const current = openPanel(drawn())
    type(end, ...values)
    expect(ends(current())).toEqual(["1", "0..*"])
    expect(ends(applyAssociationTypeChange(current(), "ClassComposition"))).toEqual(["1", "0..*"])
  })

  it.each([["1..*"], ["2"]])("so does another number, %s", (value) => {
    const current = openPanel(drawn())
    type("target", value)
    expect(ends(applyAssociationTypeChange(current(), "ClassComposition"))).toEqual(["1", value])
    expect(ends(applyAssociationTypeChange(current(), "ClassInheritance"))).toEqual(["1", value])
  })

  it("a role says which class each number belongs to", () => {
    const named = drawn()
    named.data = { ...named.data, targetRole: "orders" }
    const composition = applyAssociationTypeChange(named, "ClassComposition")
    expect(ends(composition)).toEqual(["1", "0..*"])
    expect(ends(flip(composition))).toEqual(["0..*", "1"])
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

  const classNodes = [node("Customer", "class"), node("Order", "class", 300), node("Vip", "class", 600)]
  const nodes = classNodes.map(({ measured: _measured, ...n }) => n)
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
      edge("same-as-new", "ClassBidirectional", "Order", {
        ...navigable,
        sourceMultiplicity: "1",
        targetMultiplicity: "0..*",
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

  it("a new relation saved untouched is still untouched when opened again", () => {
    const fresh = edge("new", "ClassBidirectional", "Order", {
      points: [],
      ...finalizeNewEdge(classNodes, "ClassBidirectional", "Customer", "Order")!.data,
    })
    const [reopened] = reopen({ ...saved, edges: [fresh] } as unknown as UMLModel).edges
    expect(ends(applyAssociationTypeChange(reopened, "ClassComposition"))).toEqual(["0..*", "1"])
  })
})
