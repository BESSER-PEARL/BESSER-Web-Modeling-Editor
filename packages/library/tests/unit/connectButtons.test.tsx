/**
 * The "+" on the sides of a class, and a line dropped on empty canvas: both add
 * a class there, connected and with its name ready to type. Before, a line
 * dropped on empty canvas did nothing and no sign showed that a class connects.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlow, ReactFlowProvider, useStoreApi, type Node } from "@xyflow/react"
import {
  AssessmentSelectionStoreContext,
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createAssessmentSelectionStore } from "@/store/assessmentSelectionStore"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { useIsFinger } from "@/store/pointerStore"
import { createPopoverStore } from "@/store/popoverStore"
import { useConnect } from "@/hooks/useConnect"
import { useFitView } from "@/hooks/useFitView"
import { Class } from "@/nodes/classDiagram/Class"
import { computeFloatingLayout } from "@/utils/floatingEdges"
import { connectButtonRects, connectedClassPosition } from "@/utils/connectButtons"
import { UMLDiagramType } from "@/types"

const WIDTH = 160
const HEIGHT = 70
const nodeAt = (id: string, x: number, y: number, more: Partial<Node> = {}): Node => ({
  id,
  type: "class",
  position: { x, y },
  width: WIDTH,
  height: HEIGHT,
  measured: { width: WIDTH, height: HEIGHT },
  data: { name: id, attributes: [], methods: [] },
  ...more,
})
/** Presses this pointer somewhere on the page. */
const press = (pointerType: string) => act(() => void document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType })))
const relation = { id: "e", source: "A", target: "B", type: "ClassBidirectional", data: { sourceMultiplicity: "1", targetMultiplicity: "0..*" } }

const setup = (
  nodes: Node[],
  { type = UMLDiagramType.ClassDiagram, readonly = false, zoom = 1, pan = 300 } = {}
) => {
  const ydoc = new Y.Doc()
  const diagram = createDiagramStore(ydoc)
  const metadata = createMetadataStore(ydoc)
  const popover = createPopoverStore()
  metadata.getState().updateDiagramType(type)
  metadata.getState().setReadonly(readonly)
  act(() => {
    diagram.getState().setNodes(nodes)
    diagram.getState().initializeUndoManager()
  })
  // As YjsSyncClass does.
  ydoc.on("afterTransaction", (transaction: Y.Transaction) => {
    if (transaction.origin !== diagram.getState().undoManager) return
    diagram.getState().updateNodesFromYjs()
    diagram.getState().updateEdgesFromYjs()
  })
  let connect!: ReturnType<typeof useConnect>
  let fitView!: ReturnType<typeof useFitView>
  let flow!: ReturnType<typeof useStoreApi>
  const Host = () => {
    connect = useConnect()
    fitView = useFitView()
    flow = useStoreApi()
    return null
  }
  const { container } = render(
    <DiagramStoreContext.Provider value={diagram}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={popover}>
          <AssessmentSelectionStoreContext.Provider value={createAssessmentSelectionStore()}>
            <ReactFlowProvider>
              <ReactFlow nodes={nodes} nodeTypes={{ class: Class }} defaultViewport={{ x: 0, y: pan, zoom }}>
                <Host />
              </ReactFlow>
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  const select = (id: string) => act(() => diagram.getState().setSelectedElementsId([id]))
  /** Drags a line from `from` and releases it at this point of the diagram, over `under`. */
  const drop = (from: string, x: number, y: number, under = ".react-flow__pane", pointerType = "mouse") => {
    const at = { clientX: x * zoom, clientY: y * zoom + pan }
    press(pointerType)
    document.elementFromPoint = () => document.querySelector(under)
    act(() => {
      connect.onConnectStart(new MouseEvent("mousedown") as never, { nodeId: from, handleId: "port", handleType: "source" })
      document.dispatchEvent(new PointerEvent("pointermove", { ...at, bubbles: true, pointerType }))
      connect.onConnectEnd(new MouseEvent("mouseup", at), {
        isValid: false,
        fromNode: { id: from, type: nodes.find((n) => n.id === from)!.type },
        fromHandle: { id: "port", nodeId: from, type: "source" },
      } as never)
      vi.runAllTimers()
    })
  }
  /** Presses and releases one pixel further, on a "+" or on the edge of the class, once with and once without a handle close by. */
  const click = (from: string, x: number, y: number, button: Element | null) => {
    const at = { clientX: x * zoom, clientY: y * zoom + pan }
    const moved = { ...at, clientX: at.clientX + 1 }
    document.elementFromPoint = () => button ?? document.querySelector(".react-flow__pane")
    const target = nodes.find((n) => n.id !== from)!.id
    for (const isValid of [false, true]) {
      act(() => {
        const down = new MouseEvent("mousedown", at)
        Object.defineProperty(down, "target", { value: button ?? container })
        connect.onConnectStart(down as never, { nodeId: from, handleId: "port", handleType: "source" })
        document.dispatchEvent(new PointerEvent("pointermove", moved))
        if (isValid) connect.onConnect({ source: from, target, sourceHandle: "port", targetHandle: "port" })
        connect.onConnectEnd(new MouseEvent("mouseup", moved), {
          isValid,
          fromNode: { id: from, type: "class" },
          fromHandle: { id: "port", nodeId: from, type: "source" },
        } as never)
        vi.runAllTimers()
      })
    }
  }
  /** A finger goes along these points, from the edge of a class, and is lifted at the last one; over `to`, if that is a class. */
  const finger = (from: string, points: [number, number][], to?: string) => {
    press("touch")
    document.elementFromPoint = () => document.querySelector(".react-flow__pane")
    const at = points.map(([x, y]) => ({ clientX: x * zoom, clientY: y * zoom + pan }))
    act(() => {
      connect.onConnectStart(new MouseEvent("mousedown", at[0]) as never, { nodeId: from, handleId: "port", handleType: "source" })
      for (const point of at) document.dispatchEvent(new PointerEvent("pointermove", { ...point, bubbles: true, pointerType: "touch" }))
      if (to) connect.onConnect({ source: from, target: to, sourceHandle: "port", targetHandle: "port" })
      connect.onConnectEnd(new MouseEvent("mouseup", at[at.length - 1]), {
        isValid: !!to,
        fromNode: { id: from, type: "class" },
        fromHandle: { id: "port", nodeId: from, type: "source" },
      } as never)
      vi.runAllTimers()
    })
  }
  return { container, diagram, popover, select, drop, click, finger, fitView: () => fitView, flow: () => flow }
}
const buttons = () => screen.queryAllByRole("button", { name: "Click to add a connected class, or drag to connect" })

beforeEach(() => {
  vi.useFakeTimers()
  useIsFinger.setState(false)
  document.elementsFromPoint = () => []
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("the + of a class", () => {
  it("shows on four sides while the class is hovered, and while it is selected", () => {
    const { container, select } = setup([nodeAt("A", 0, 0)])
    expect(buttons()).toHaveLength(0)
    const node = container.querySelector(".react-flow__node")!
    fireEvent.pointerEnter(node, { pointerType: "mouse" })
    expect(buttons()).toHaveLength(4)
    fireEvent.pointerLeave(node)
    expect(buttons()).toHaveLength(0)
    select("A")
    expect(buttons()).toHaveLength(4)
  })

  it("is for a mouse and a pen, not for a finger, also where a computer has both", () => {
    const { container, select } = setup([nodeAt("A", 0, 0)])
    press("touch")
    select("A")
    expect(buttons()).toHaveLength(0)
    act(() => void fireEvent.pointerMove(container, { pointerType: "mouse" }))
    expect(buttons()).toHaveLength(4)
    press("touch")
    expect(buttons()).toHaveLength(0)
    press("pen")
    expect(buttons()).toHaveLength(4)
  })

  it.each([
    ["a read-only canvas", [nodeAt("A", 0, 0)], { readonly: true }],
    ["an enumeration", [nodeAt("A", 0, 0, { data: { name: "A", stereotype: "Enumeration", attributes: [], methods: [] } })], {}],
  ])("does not show on %s", (_label, nodes, options) => {
    const { select } = setup(nodes, options)
    select("A")
    expect(buttons()).toHaveLength(0)
  })

  it("does not show over a class close by; the package around a class does not count", () => {
    const { select } = setup([nodeAt("P", -200, -200, { type: "package", width: 900, height: 700, measured: { width: 900, height: 700 } }), nodeAt("A", 0, 0), nodeAt("B", WIDTH + 20, 0)])
    select("A")
    expect(buttons().map((b) => /--(\w+)/.exec(b.className)![1])).toEqual(["top", "bottom", "left"])
  })

  it("adds a connected class with its name ready to type; one undo takes both away", () => {
    const { container, diagram, popover } = setup([nodeAt("A", 0, 0)])
    fireEvent.pointerEnter(container.querySelector(".react-flow__node")!, { pointerType: "mouse" })
    fireEvent.click(buttons()[1], { detail: 1 })
    // The second click of a double-click.
    fireEvent.click(buttons()[1], { detail: 2 })

    const { nodes, edges, selectedElementIds } = diagram.getState()
    expect(nodes).toHaveLength(2)
    const added = nodes[1]
    expect(added.type).toBe("class")
    expect(added.position.x).toBeGreaterThan(WIDTH)
    expect(added.position.y).toBe(0)
    expect(edges).toHaveLength(1)
    expect(edges[0]).toMatchObject({
      source: "A",
      target: added.id,
      type: "ClassBidirectional",
      data: { sourceMultiplicity: "1", targetMultiplicity: "0..*" },
    })
    expect(selectedElementIds).toEqual([added.id])
    expect(popover.getState().popoverElementId).toBe(added.id)

    act(() => diagram.getState().undo())
    expect(diagram.getState().nodes.map((n) => n.id)).toEqual(["A"])
    expect(diagram.getState().edges).toEqual([])
  })
})

describe("the second click of a double-click on a +", () => {
  const CLICK = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"]
  /** Clicks a "+", then somewhere else on the page; returns what the page gets of the second click. */
  const clickTwice = ({ after = 200, moved = 0, detail = 2 } = {}) => {
    const { select, diagram } = setup([nodeAt("A", 0, 0)])
    select("A")
    const at = (timeStamp: number) => (event: Event) => (Object.defineProperty(event, "timeStamp", { value: timeStamp }), event)
    act(() => void buttons()[0].dispatchEvent(at(1000)(new MouseEvent("click", { bubbles: true, clientX: 80, clientY: 50, detail: 1 }))))
    expect(diagram.getState().nodes).toHaveLength(2)

    const got: string[] = []
    const note = ({ type }: Event) => void got.push(type)
    CLICK.forEach((type) => document.body.addEventListener(type, note))
    const events = CLICK.map((type) =>
      at(1000 + after)(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 80 + moved, clientY: 50, detail: type.startsWith("pointer") ? 0 : detail }))
    )
    act(() => events.forEach((event) => void document.body.dispatchEvent(event)))
    const isFocusKept = events[1].defaultPrevented
    // A key on a button, and the next click, count again.
    const later = [new MouseEvent("click", { bubbles: true }), ...["pointerdown", "mousedown"].map((type) => at(5000)(new MouseEvent(type, { bubbles: true, clientX: 80, clientY: 50 })))]
    later.forEach((event) => document.body.dispatchEvent(event))
    CLICK.forEach((type) => document.body.removeEventListener(type, note))
    return { got, isFocusKept }
  }

  it("hits nothing and leaves the focus on the name of the new class", () => {
    expect(clickTwice()).toEqual({ got: ["click", "pointerdown", "mousedown"], isFocusKept: true })
  })

  it.each([
    ["a click somewhere else", { moved: 40, detail: 1 }],
    ["a click later on", { after: 900, detail: 1 }],
  ])("is not %s, which counts", (_label, second) => {
    expect(clickTwice(second)).toEqual({ got: [...CLICK, "click", "pointerdown", "mousedown"], isFocusKept: false })
  })
})

it.each([
  ["a member of the package around it", 900, "P", { x: 500, y: 200 }],
  ["no member of a package it lies outside of", 500, undefined, { x: 300, y: 0 }],
])("adds a class to a class in a package as %s", (_label, width, parentId, position) => {
  const { diagram, select } = setup([
    nodeAt("P", -200, -200, { type: "package", width, height: 700, measured: { width, height: 700 } }),
    nodeAt("A", 200, 200, { parentId: "P" }),
  ])
  select("A")
  fireEvent.click(buttons().find((b) => b.className.includes("--right"))!, { detail: 1 })
  const added = diagram.getState().nodes[2]
  expect(added.parentId).toBe(parentId)
  expect(added.position).toEqual(position)
})

describe("a line dropped on empty canvas", () => {
  it("adds a connected class there; one undo takes both away", () => {
    const { diagram, popover, drop } = setup([nodeAt("A", 0, 0)])
    drop("A", 80, 300)
    const { nodes, edges } = diagram.getState()
    expect(nodes).toHaveLength(2)
    // Its near side is where the line ended.
    expect(nodes[1].position).toEqual({ x: 0, y: 300 })
    expect(edges.map((e) => [e.source, e.target, e.type])).toEqual([["A", nodes[1].id, "ClassBidirectional"]])
    expect(popover.getState().popoverElementId).toBe(nodes[1].id)

    act(() => diagram.getState().undo())
    expect(diagram.getState().nodes).toHaveLength(1)
    expect(diagram.getState().edges).toEqual([])
  })

  it.each([
    ["on a +, over the package around the class", 80, HEIGHT + 16, true],
    ["on the edge of a class, right beside another", 80, HEIGHT + 8, false],
  ])("does not come from a click %s", (_label, x, y, onButton) => {
    const around = nodeAt("P", -200, -200, { type: "package", width: 900, height: 700, measured: { width: 900, height: 700 } })
    const { diagram, select, click } = setup([onButton ? around : nodeAt("B", 0, HEIGHT + 12), nodeAt("A", 0, 0)])
    select("A")
    click("A", x, y, onButton ? buttons().find((b) => b.className.includes("--bottom"))! : null)
    expect(diagram.getState().edges).toEqual([])
    expect(diagram.getState().nodes).toHaveLength(2)
  })

  it("connects to a class it just missed", () => {
    const { diagram, drop } = setup([nodeAt("A", 0, 0), nodeAt("B", 400, 0)])
    drop("A", 400 - 14, 35)
    expect(diagram.getState().nodes).toHaveLength(2)
    expect(diagram.getState().edges.map((e) => [e.source, e.target])).toEqual([["A", "B"]])
  })

  it.each([
    ["off the canvas", UMLDiagramType.ClassDiagram, "class", 300, "body"],
    ["right beside its own class", UMLDiagramType.ClassDiagram, "class", HEIGHT + 14, ".react-flow__pane"],
    ["in another diagram", UMLDiagramType.ObjectDiagram, "objectName", 300, ".react-flow__pane"],
  ])("adds nothing %s", (_label, type, nodeType, y, under) => {
    const { diagram, drop } = setup([nodeAt("A", 0, 0, { type: nodeType })], { type })
    drop("A", 80, y, under)
    expect(diagram.getState().nodes).toHaveLength(1)
    expect(diagram.getState().edges).toEqual([])
  })

  it("adds nothing for a finger", () => {
    const { diagram, drop } = setup([nodeAt("A", 0, 0)])
    drop("A", 80, 300, ".react-flow__pane", "touch")
    expect(diagram.getState().nodes).toHaveLength(1)
  })

  it.each([
    ["towards a class 20px away", 1, 6, 20],
    ["on a canvas zoomed out", 0.5, 12, 1000],
  ])("does not come from a press on the edge that slips %s", (_label, zoom, slip, gap) => {
    const { diagram, drop } = setup([nodeAt("A", 0, 0), nodeAt("B", 0, HEIGHT + gap)], { zoom })
    drop("A", 80, HEIGHT + slip / zoom)
    expect(diagram.getState().nodes).toHaveLength(2)
    expect(diagram.getState().edges).toEqual([])
  })
})

describe("a finger on the side of a class", () => {
  const nodes = [nodeAt("A", 0, 0), nodeAt("B", WIDTH + 6, 0)]
  const relations = (diagram: ReturnType<typeof setup>["diagram"]) => diagram.getState().edges.map((e) => [e.source, e.target])

  it.each([1, 0.25])("draws no relation when it slips up to 10 pixels, at zoom %s", (zoom) => {
    const { diagram, finger } = setup(nodes, { zoom })
    const slipped: [number, number][] = [[WIDTH, 35], [WIDTH + 10 / zoom, 35]]
    // Over the class beside it, over nothing React Flow connects to, and back again.
    finger("A", slipped, "B")
    finger("A", slipped)
    finger("A", [...slipped, [WIDTH - 2, 35]])
    expect(relations(diagram)).toEqual([])
    expect(diagram.getState().nodes).toHaveLength(2)
  })

  it("draws one when it goes on to another class, or round to its own", () => {
    const { diagram, finger } = setup(nodes)
    finger("A", [[WIDTH, 35], [WIDTH + 30, 35]], "B")
    finger("A", [[WIDTH, 35], [WIDTH + 30, 35]])
    finger("A", [[WIDTH / 2, HEIGHT], [WIDTH / 2, HEIGHT + 40], [WIDTH / 2, HEIGHT - 3]])
    expect(relations(diagram)).toEqual([["A", "B"], ["A", "B"], ["A", "A"]])
  })
})

describe("where the + and the new class go", () => {
  const box = { x: 0, y: 0, width: WIDTH, height: HEIGHT }

  it("puts a + at the middle of a side, in the same size on the screen at any zoom", () => {
    expect(connectButtonRects(box, 1, [], []).top).toEqual({ x: 64, y: -32, width: 32, height: 32 })
    expect(connectButtonRects(box, 0.5, [], []).top).toEqual({ x: 48, y: -64, width: 64, height: 64 })
  })

  it("has no + where its area would take a click from another class", () => {
    const beside = (gap: number, zoom: number) => connectButtonRects(box, zoom, [], [{ ...box, x: WIDTH + gap }]).right
    expect(beside(40, 1)).toBeUndefined()
    expect(beside(60, 1)).toBeDefined()
    // The area is larger in the diagram when it is zoomed out.
    expect(beside(60, 0.5)).toBeUndefined()
    // Beside a class that only covers part of the side, the + moves along it.
    const tall = { ...box, height: 200 }
    const { right } = connectButtonRects(tall, 1, [], [{ x: WIDTH + 20, y: 60, width: WIDTH, height: 140 }])
    expect(right!.y).toBeGreaterThanOrEqual(0)
    expect(right!.y + right!.height).toBeLessThanOrEqual(60)
  })

  it("keeps the + off a relation and its numbers", () => {
    const layout = computeFloatingLayout([nodeAt("A", 0, 0), nodeAt("B", 0, 300)], [relation]).get("e")!
    const rects = connectButtonRects(box, 1, [layout], [])
    const bottom = rects.bottom!
    expect(rects.top!.x).toBe(64)
    const sign = { x0: bottom.x + 6, x1: bottom.x + 26, y0: bottom.y + 6, y1: bottom.y + 26 }
    const line = layout.points[0].x
    // A relation takes the pointer up to 7.5 beside its line.
    expect(sign.x1 <= line - 7.5 || sign.x0 >= line + 7.5).toBe(true)
    for (const label of layout.labels.boxes!) {
      expect(sign.x1 <= label.x0 || sign.x0 >= label.x1 || sign.y1 <= label.y0 || sign.y0 >= label.y1).toBe(true)
    }
  })

  it("has no + where relations cover every spot", () => {
    const line = (x: number) => ({ points: [{ x, y: 0 }, { x, y: -400 }], labels: {} }) as never
    expect(connectButtonRects(box, 0.25, [line(80)], []).top).toBeDefined()
    expect(Object.keys(connectButtonRects(box, 0.25, [line(20), line(80), line(140)], []))).toEqual(["right", "bottom", "left"])
  })

  it("never lays two + of a class over each other", () => {
    // Zoomed out, a relation pushes the upper one to the corner.
    const line = { points: [{ x: 80, y: 0 }, { x: 80, y: -400 }], labels: {} } as never
    const rects = Object.values(connectButtonRects({ ...box, height: 80 }, 0.25, [line], []))
    expect(rects).toHaveLength(4)
    for (const a of rects) for (const b of rects) {
      if (a === b) continue
      expect(Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) <= 4 || Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) <= 4).toBe(true)
    }
  })

  it("puts the new class beside the others, not on one", () => {
    const size = { width: WIDTH, height: HEIGHT }
    const first = connectedClassPosition(box, "right", size, [box])
    expect(first).toEqual({ x: 300, y: 0 })
    const second = connectedClassPosition(box, "right", size, [box, { ...first, ...size }])
    expect(second.x).toBe(300)
    expect(Math.abs(second.y)).toBeGreaterThanOrEqual(HEIGHT + 20)
  })
})

describe("the toolbar of a class near the top of the canvas", () => {
  /** Where the toolbar ends up: its transform anchors it by its lower edge above the class, by its upper edge below it. */
  const place = (pan: number, height = HEIGHT) => {
    const { container, flow, select } = setup([nodeAt("A", 0, 0, { height, measured: { width: WIDTH, height } })], { pan })
    act(() => flow().setState({ width: 1000, height: 700 }))
    select("A")
    const { transform } = container.querySelector<HTMLElement>(".react-flow__node-toolbar")!.style
    cleanup()
    return { below: transform.endsWith("translate(-100%, 0%)"), y: Number(/translate\([^,]+, (-?[\d.]+)px\)/.exec(transform)![1]) }
  }

  it("lies below the class, where it is not cut off", () => {
    expect(place(20).below).toBe(true)
    expect(place(300).below).toBe(false)
  })

  it("does not lie over a class taller than the canvas, where a double-click could hit its delete button", () => {
    const { below, y } = place(-100, 2000)
    expect(below).toBe(false)
    expect(y).toBeLessThan(-100)
  })

  it("lies below it for a finger as well, right beside the class, which has no + then", () => {
    useIsFinger.setState(true)
    expect(place(20)).toEqual({ below: true, y: 20 + HEIGHT + 10 })
    expect(place(300)).toEqual({ below: false, y: 290 })
    expect(place(-100, 2000).below).toBe(false)
  })
})

describe("the toolbar of a class for a finger", () => {
  const TOOLBAR = { width: 186, height: 44 }
  const PAN = 300
  /** The area the toolbar of `id` takes on a canvas of a phone. */
  const area = (nodes: Node[], id: string, zoom = 1, { width = 298, height = 756 } = {}) => {
    const { container, flow, select } = setup(nodes, { zoom, pan: PAN })
    act(() => flow().setState({ width, height }))
    act(() => useIsFinger.setState(true))
    select(id)
    const { transform, marginLeft } = container.querySelector<HTMLElement>(".react-flow__node-toolbar")!.style
    const [, x, y, shiftX, shiftY] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) translate\((-?[\d.]+)%, (-?[\d.]+)%\)/.exec(transform)!.map(Number)
    cleanup()
    return { x: x + (parseFloat(marginLeft) || 0) + (shiftX / 100) * TOOLBAR.width, y: y + (shiftY / 100) * TOOLBAR.height, ...TOOLBAR }
  }
  const covers = (toolbar: ReturnType<typeof area>, node: Node, zoom = 1) => {
    const box = { x: node.position.x * zoom, y: node.position.y * zoom + PAN, width: node.width! * zoom, height: node.height! * zoom }
    // With the distance at which a tap still goes to the class; its own one is as far away.
    const gap = 10
    return toolbar.x < box.x + box.width + gap && box.x < toolbar.x + toolbar.width + gap && toolbar.y < box.y + box.height + gap && box.y < toolbar.y + toolbar.height + gap
  }

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(TOOLBAR.width)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([1, 0.5, 0.22])("covers no other class, at zoom %s", (zoom) => {
    // Three rows of classes; the outer ones have free canvas beside them, the inner row has none.
    const nodes = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => nodeAt(`${row}${column}`, 10 + column * (WIDTH + 30), row * (HEIGHT + 60))))
    for (const { id } of nodes.filter((node) => node.position.x * zoom < 298)) {
      const toolbar = area(nodes, id, zoom)
      expect(nodes.filter((node) => covers(toolbar, node, zoom)).map((node) => node.id)).toEqual([])
      expect(toolbar.y).toBeGreaterThanOrEqual(0)
      expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(756 - 60)
    }
  })

  it("ignores a tap that began on a class, which the browser gives to a button close by", () => {
    const { container, diagram, flow, select } = setup([nodeAt("A", 0, 0)])
    act(() => flow().setState({ width: 298, height: 756 }))
    act(() => useIsFinger.setState(true))
    select("A")
    const node = container.querySelector(".react-flow__node")!
    const remove = () => screen.getByRole("button", { name: "Delete" })
    fireEvent.pointerDown(node, { pointerType: "touch" })
    fireEvent.click(remove(), { detail: 1 })
    expect(diagram.getState().nodes).toHaveLength(1)
    // On the button itself it counts, and so does a key.
    fireEvent.pointerDown(remove(), { pointerType: "touch" })
    fireEvent.click(remove(), { detail: 1 })
    expect(diagram.getState().nodes).toHaveLength(0)
    act(() => diagram.getState().undo())
    select("A")
    fireEvent.pointerDown(node, { pointerType: "touch" })
    fireEvent.keyDown(remove(), { key: "Enter" })
    expect(diagram.getState().nodes).toHaveLength(0)
  })

  it("takes the side with room closer by", () => {
    const above = [nodeAt("A", 0, 0), nodeAt("Above", 0, -HEIGHT - 20)]
    const below = [nodeAt("A", 0, 0), nodeAt("Below", 0, HEIGHT + 20)]
    expect(area(above, "A").y).toBe(PAN + HEIGHT + 10)
    expect(area(below, "A").y).toBe(PAN - 10 - TOOLBAR.height)
  })

  it("lies on the canvas beside the controls bar, wherever its class is", () => {
    for (const x of [-100, 0, 60, 130, 250]) {
      const toolbar = area([nodeAt("A", x, 0)], "A")
      expect(toolbar.x).toBeGreaterThanOrEqual(0)
      expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(298 - 57)
    }
  })

  it("stays just above its class where classes leave no room for it anywhere on the canvas", () => {
    const nodes = Array.from({ length: 25 }, (_, i) => nodeAt(`${i}`, 0, (i - 12) * (HEIGHT + 20)))
    expect(area(nodes, "12").y).toBe(PAN - 10 - TOOLBAR.height)
  })

  it("leaves the canvas with its class", () => {
    expect(area([nodeAt("A", 320, 0)], "A").x).toBe(320 + WIDTH - TOOLBAR.width)
    expect(area([nodeAt("A", 0, -PAN - 100)], "A").y).toBeLessThan(0)
  })
})

describe("Fit view", () => {
  /** Right edge of the diagram on the screen. */
  const fitted = async (type: UMLDiagramType, nodeType: string, x = 1500) => {
    const { fitView, flow } = setup([nodeAt("A", 0, 0, { type: nodeType }), nodeAt("B", x, 0, { type: nodeType })], { type })
    act(() => flow().setState({ width: 1000, height: 700 }))
    // Where React Flow's own fit reads the size.
    Object.defineProperties(flow().getState().domNode, { offsetWidth: { value: 1000 }, offsetHeight: { value: 700 } })
    await act(async () => {
      void fitView()(0)
      await vi.runAllTimersAsync()
    })
    const [left, , zoom] = flow().getState().transform
    cleanup()
    return left + (x + WIDTH) * zoom
  }

  it("keeps classes clear of the controls bar, and leaves other diagrams as they were", async () => {
    expect(await fitted(UMLDiagramType.ClassDiagram, "class")).toBeLessThanOrEqual(1000 - 57)
    expect(await fitted(UMLDiagramType.ObjectDiagram, "objectName")).toBeGreaterThan(1000 - 57)
  })
  it("does as before for a finger, and for a diagram that does not fit beside the bar", async () => {
    // At the lowest zoom, 50%, it is 980px wide.
    const wide = await fitted(UMLDiagramType.ClassDiagram, "class", 1800)
    expect(wide).toBeCloseTo(990)
    useIsFinger.setState(true)
    expect(await fitted(UMLDiagramType.ClassDiagram, "class")).toBe(await fitted(UMLDiagramType.ObjectDiagram, "objectName"))
  })
})
