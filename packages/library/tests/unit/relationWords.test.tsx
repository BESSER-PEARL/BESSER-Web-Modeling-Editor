/**
 * What a line between two classes means, in words at the line. Before, a line
 * showed `1` and `0..*` only, and a newcomer who drew Hike to Trail did not see
 * that the wrong one belonged to many.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Connection, type Edge, type Node } from "@xyflow/react"
import { RelationWords, TurnRelationRoundButton } from "@/components/toolbars/edgeToolBar/RelationWords"
import { LinkButton, LinkNotice, useLinkTo } from "@/components/toolbars/LinkByTap"
import { useConnect } from "@/hooks/useConnect"
import { DiagramStoreContext, MetadataStoreContext, PopoverStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { useIsFinger } from "@/store/pointerStore"
import { createPopoverStore } from "@/store/popoverStore"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { UMLDiagramType } from "@/types"
import { canTurnRelationRound, relationCount, turnRelationRound } from "@/utils/relationWords"

const node = (id: string, name: string, x: number, data = {}): Node => ({
  id,
  type: "class",
  position: { x, y: 0 },
  width: 160,
  height: 100,
  measured: { width: 160, height: 100 },
  data: { name, attributes: [], methods: [], ...data },
})
const relation = (data: Record<string, unknown>, more: Partial<Edge> = {}): Edge => ({
  id: "e",
  source: "hike",
  target: "trail",
  type: "ClassBidirectional",
  data,
  ...more,
})

const setup = (nodes: Node[], edges: Edge[] = [], ui: React.ReactNode = null) => {
  const ydoc = new Y.Doc()
  const metadata = createMetadataStore(ydoc)
  const diagram = createDiagramStore(ydoc)
  const popover = createPopoverStore()
  new YjsSyncClass(ydoc, diagram, metadata)
  metadata.getState().updateDiagramType(UMLDiagramType.ClassDiagram)
  act(() => {
    diagram.getState().setNodesAndEdges(nodes, edges)
    diagram.getState().initializeUndoManager()
  })
  let onConnect!: (connection: Connection) => void
  let linkTo!: (node: Node) => void
  const Host = () => {
    onConnect = useConnect().onConnect
    linkTo = useLinkTo(onConnect)
    return null
  }
  const { container } = render(
    <DiagramStoreContext.Provider value={diagram}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={popover}>
          <ReactFlowProvider>
            <Host />
            {ui}
          </ReactFlowProvider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  const sentences = () => [...container.querySelectorAll(".besser-relation-words p")].map((p) => p.textContent)
  return {
    diagram,
    popover,
    sentences,
    connect: (connection: Connection) => act(() => (onConnect(connection), vi.runAllTimers())),
    tap: (id: string) => act(() => (linkTo(diagram.getState().nodes.find((n) => n.id === id)!), vi.runAllTimers())),
  }
}
const HIKE = node("hike", "Hike", 0)
const TRAIL = node("trail", "Trail", 300)
const TOOLBAR = (
  <>
    <RelationWords edgeId="e" />
    <TurnRelationRoundButton edgeId="e" />
  </>
)
const turnButton = () => screen.queryByRole("button", { name: "Other way round" })

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useIsFinger.setState(false)
})

describe("relationCount", () => {
  it.each([
    ["0..*", "any", "0"],
    ["*", "any", "0"],
    ["1", "exactly", "1"],
    ["1..1", "exactly", "1"],
    // No multiplicity is 1 to the backend.
    ["", "exactly", "1"],
    [undefined, "exactly", "1"],
    ["0..1", "optional", "0"],
    ["1..*", "atLeast", "1"],
    ["2..5", "between", "2"],
    ["(1,N)", "atLeast", "1"],
  ])("%s is %s", (multiplicity, key, min) => {
    expect(relationCount(multiplicity)).toMatchObject({ key, min })
  })

  it.each(["a..b", "5..2", "1..2..3", "*..1"])("has no words for %s", (multiplicity) => {
    expect(relationCount(multiplicity)).toBeNull()
  })
})

describe("the words at a relation", () => {
  it("says for each class how many of the other belong to it", () => {
    const { sentences } = setup([HIKE, TRAIL], [relation({ sourceMultiplicity: "1", targetMultiplicity: "0..*" })], TOOLBAR)
    expect(sentences()).toEqual(["Each Hike has any number of Trail", "Each Trail has exactly 1 Hike"])
  })

  it("shows a name as text, whatever is in it", () => {
    const { sentences } = setup(
      [node("hike", "{{to}} <b>x</b>", 0), TRAIL],
      [relation({ sourceMultiplicity: "0..1", targetMultiplicity: "2..5" })],
      TOOLBAR
    )
    expect(sentences()).toEqual(["Each {{to}} <b>x</b> has 2 to 5 Trail", "Each Trail has 0 or 1 {{to}} <b>x</b>"])
  })

  it("tells the ends of a relation of a class with itself apart by their roles", () => {
    const { sentences } = setup(
      [node("p", "Person", 0)],
      [relation({ sourceMultiplicity: "0..1", targetMultiplicity: "0..*", sourceRole: "boss", targetRole: "team" }, { source: "p", target: "p" })],
      TOOLBAR
    )
    expect(sentences()).toEqual(["Each Person has any number of Person (team)", "Each Person has 0 or 1 Person (boss)"])
  })

  // "has any number of Person" and "has 0 or 1 Person" said the opposite of each other.
  const PERSON = [node("p", "Person", 0)]
  const toItself = (data: Record<string, unknown>, type = "ClassBidirectional") =>
    relation(data, { source: "p", target: "p", type })

  it("does not contradict itself in a class linked to itself without roles", () => {
    const { sentences } = setup(PERSON, [toItself({ sourceMultiplicity: "0..1", targetMultiplicity: "0..*" })], TOOLBAR)
    expect(sentences()).toEqual(["Each Person has any number of Person", "Each Person belongs to 0 or 1 Person"])
  })

  it.each([
    [{ sourceRole: "boss" }, "Person", "Person (boss)"],
    [{ targetRole: "team" }, "Person (team)", "Person"],
  ])("nor with only one role, %o", (roles, first, second) => {
    const { sentences } = setup(PERSON, [toItself({ sourceMultiplicity: "0..1", targetMultiplicity: "0..*", ...roles })], TOOLBAR)
    expect(sentences()).toEqual([`Each Person has any number of ${first}`, `Each Person belongs to 0 or 1 ${second}`])
  })

  it("says of a part that it belongs to the whole", () => {
    // The whole is the target.
    const data = { sourceMultiplicity: "2..5", targetMultiplicity: "1" }
    const { sentences } = setup(PERSON, [toItself(data, "ClassComposition")], TOOLBAR)
    expect(sentences()).toEqual(["Each Person has 2 to 5 Person", "Each Person belongs to exactly 1 Person"])
  })

  it("says nothing about a multiplicity that is none", () => {
    const { sentences } = setup([HIKE, TRAIL], [relation({ sourceMultiplicity: "x", targetMultiplicity: "1" })], TOOLBAR)
    expect(sentences()).toEqual([])
  })
})

describe("turning a relation round", () => {
  it("takes one click and one undo step, and only the numbers change", () => {
    const { diagram, sentences } = setup([HIKE, TRAIL], [relation({ sourceMultiplicity: "1", targetMultiplicity: "0..*" })], TOOLBAR)
    act(() => vi.advanceTimersByTime(1000))
    fireEvent.click(turnButton()!)
    expect(sentences()).toEqual(["Each Hike has exactly 1 Trail", "Each Trail has any number of Hike"])
    act(() => diagram.getState().undo())
    expect(sentences()).toEqual(["Each Hike has any number of Trail", "Each Trail has exactly 1 Hike"])
  })

  it("leaves role names and navigability with their class", () => {
    const turned = turnRelationRound(
      relation({
        sourceMultiplicity: "1",
        targetMultiplicity: "0..*",
        sourceRole: "hike",
        targetRole: "route",
        sourceNavigable: false,
        targetNavigable: true,
      })
    )
    expect(turned).toMatchObject({
      source: "trail",
      target: "hike",
      data: { sourceMultiplicity: "1", targetMultiplicity: "0..*", sourceRole: "route", targetRole: "hike", sourceNavigable: true, targetNavigable: false },
    })
  })

  it("makes the other class the whole of a composition", () => {
    const turned = turnRelationRound(relation({ sourceMultiplicity: "0..*", targetMultiplicity: "1" }, { type: "ClassComposition" }))
    expect(turned).toMatchObject({ type: "ClassComposition", source: "trail", target: "hike" })
  })

  it("is offered for a class linked to itself only when its roles change places", () => {
    const people = [node("p", "Person", 0)]
    const data = { sourceMultiplicity: "0..1", targetMultiplicity: "0..*" }
    const toItself = (more = {}, type = "ClassBidirectional") =>
      relation({ ...data, ...more }, { source: "p", target: "p", type })
    for (const type of ["ClassBidirectional", "ClassUnidirectional", "ClassComposition", "ClassAggregation"]) {
      expect(canTurnRelationRound(toItself({}, type), people)).toBe(false)
    }
    expect(canTurnRelationRound(toItself({ sourceRole: "peer", targetRole: "peer" }), people)).toBe(false)
    expect(canTurnRelationRound(toItself({ targetRole: "team" }), people)).toBe(true)

    // Two classes that happen to have the same name still change places.
    const twins = [HIKE, { ...TRAIL, data: HIKE.data }]
    expect(canTurnRelationRound(relation(data), twins)).toBe(true)

    const { sentences } = setup(people, [toItself({ sourceRole: "boss", targetRole: "team" })], TOOLBAR)
    fireEvent.click(turnButton()!)
    expect(sentences()).toEqual(["Each Person has any number of Person (boss)", "Each Person has 0 or 1 Person (team)"])
  })

  it("is not offered without words, as for 1..n in an older file", () => {
    setup([HIKE, TRAIL], [relation({ sourceMultiplicity: "1", targetMultiplicity: "1..n" })], TOOLBAR)
    expect(turnButton()).toBeNull()
  })

  it("is not offered when it says the same", () => {
    expect(canTurnRelationRound(relation({ sourceMultiplicity: "*", targetMultiplicity: "0..*" }), [HIKE, TRAIL])).toBe(false)
    setup([HIKE, TRAIL], [relation({ sourceMultiplicity: "0..*", targetMultiplicity: "0..*" })], TOOLBAR)
    expect(turnButton()).toBeNull()
  })
})

describe("a relation that was just drawn", () => {
  it("is selected, so that its words show, and stored as before", () => {
    const { diagram, connect } = setup([{ ...HIKE, selected: true }, TRAIL])
    connect({ source: "hike", target: "trail", sourceHandle: null, targetHandle: null })
    const { edges, nodes, selectedElementIds } = diagram.getState()
    expect(edges).toHaveLength(1)
    expect(edges[0]).toMatchObject({
      source: "hike",
      target: "trail",
      data: { sourceMultiplicity: "1", targetMultiplicity: "0..*", multiplicitiesAsDrawn: "source" },
    })
    expect(selectedElementIds).toEqual([edges[0].id])
    expect(nodes.some((n) => n.selected)).toBe(false)
  })
})

describe("linking two classes with a finger", () => {
  const linkButton = () => screen.queryByRole("button", { name: "Link" })
  const UI = (
    <>
      <LinkButton elementId="hike" />
      <LinkNotice />
    </>
  )
  const COLOUR = node("colour", "Colour", 600, { stereotype: "Enumeration" })

  it("takes a tap on Link and one on the other class", () => {
    useIsFinger.setState(true)
    const { diagram, popover, tap } = setup([HIKE, TRAIL], [], UI)
    fireEvent.click(linkButton()!)
    expect(screen.getByRole("status").textContent).toBe("Tap the class to link with Hike")
    tap("trail")
    expect(diagram.getState().edges).toHaveLength(1)
    expect(diagram.getState().edges[0]).toMatchObject({ source: "hike", target: "trail" })
    expect(popover.getState().linkFromId).toBeNull()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("links nothing before Link was tapped, with the class itself or after Cancel", () => {
    useIsFinger.setState(true)
    const { diagram, popover, tap } = setup([HIKE, TRAIL], [], UI)
    tap("trail")
    fireEvent.click(linkButton()!)
    tap("hike")
    expect(popover.getState().linkFromId).toBe("hike")
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    tap("trail")
    expect(diagram.getState().edges).toEqual([])
  })

  it("ends when the class is gone", () => {
    useIsFinger.setState(true)
    const { diagram, popover } = setup([HIKE, TRAIL], [], UI)
    fireEvent.click(linkButton()!)
    act(() => diagram.getState().setNodes([TRAIL]))
    expect(popover.getState().linkFromId).toBeNull()
  })

  it("refuses an enumeration and waits for a class", () => {
    useIsFinger.setState(true)
    const { diagram, popover, tap } = setup([HIKE, TRAIL, COLOUR], [], UI)
    fireEvent.click(linkButton()!)
    tap("colour")
    expect(diagram.getState().edges).toEqual([])
    expect(popover.getState().linkFromId).toBe("hike")
  })

  it("is not there for a mouse, nor without a second class", () => {
    setup([HIKE, TRAIL], [], UI)
    expect(linkButton()).toBeNull()
    cleanup()
    useIsFinger.setState(true)
    setup([HIKE, COLOUR], [], UI)
    expect(linkButton()).toBeNull()
  })
})
