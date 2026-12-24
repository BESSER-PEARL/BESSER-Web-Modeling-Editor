/**
 * The "+" on the sides of a class, and a line dropped on empty canvas: both add
 * a class there, connected and with its name ready to type. Before, a line
 * dropped on empty canvas did nothing and no sign showed that a class connects.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlow, ReactFlowProvider, useStoreApi, type Node, type ReactFlowInstance } from "@xyflow/react"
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
import { BesserEditor } from "@/besser-editor"
import { useConnect } from "@/hooks/useConnect"
import { useFitView } from "@/hooks/useFitView"
import { Class } from "@/nodes/classDiagram/Class"
import { classPaddingRight } from "@/utils/fitViewport"
import { computeFloatingLayout } from "@/utils/floatingEdges"
import { connectButtonRects, connectedClassPosition } from "@/utils/connectButtons"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"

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
  const drop = (from: string, x: number, y: number, under = ".react-flow__pane") => {
    const at = { clientX: x * zoom, clientY: y * zoom + pan }
    document.elementFromPoint = () => document.querySelector(under)
    act(() => {
      connect.onConnectStart(new MouseEvent("mousedown") as never, { nodeId: from, handleId: "port", handleType: "source" })
      document.dispatchEvent(new PointerEvent("pointermove", at))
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
  return { container, diagram, popover, select, drop, click, fitView: () => fitView, flow: () => flow }
}
const buttons = () => screen.queryAllByRole("button", { name: "Click to add a connected class, or drag to connect" })

beforeEach(() => {
  vi.useFakeTimers()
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

it("adds a class when a tap on the + quickly follows the one on its class", () => {
  const { diagram, select } = setup([nodeAt("A", 0, 0)])
  select("A")
  // The browser counts both taps as one double tap.
  fireEvent.click(buttons()[2], { detail: 2 })
  expect(diagram.getState().nodes).toHaveLength(2)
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
})

describe("where the + and the new class go", () => {
  const box = { x: 0, y: 0, width: WIDTH, height: HEIGHT }

  it("puts a + at the middle of a side, with a larger area for a finger", () => {
    expect(connectButtonRects(box, 1, [], [], false).top).toEqual({ x: 64, y: -32, width: 32, height: 32 })
    expect(connectButtonRects(box, 1, [], [], true).right).toEqual({ x: WIDTH, y: 13, width: 44, height: 44 })
    // The same size on the screen at half the zoom.
    expect(connectButtonRects({ ...box, height: 200 }, 0.5, [], [], true).left!.width).toBe(88)
    // No larger than a small class.
    expect(connectButtonRects(box, 0.5, [], [], true).left!.height * 0.5).toBe(35)
  })

  it("has no + where its area would take a click from another class", () => {
    const beside = (gap: number, zoom: number, touch: boolean) =>
      connectButtonRects(box, zoom, [], [{ ...box, x: WIDTH + gap }], touch).right
    expect(beside(20, 1, false)).toBeUndefined()
    expect(beside(40, 1, false)).toBeUndefined()
    expect(beside(60, 1, false)).toBeDefined()
    // A finger's area is larger, and more so in the diagram when it is zoomed out.
    expect(beside(50, 1, true)).toBeUndefined()
    expect(beside(60, 1, true)).toBeDefined()
    expect(beside(60, 0.5, true)).toBeUndefined()
    // Beside a class that only covers part of the side, the + moves along it.
    const tall = { ...box, height: 200 }
    const { right } = connectButtonRects(tall, 1, [], [{ x: WIDTH + 20, y: 60, width: WIDTH, height: 140 }], false)
    expect(right!.y).toBeGreaterThanOrEqual(0)
    expect(right!.y + right!.height).toBeLessThanOrEqual(60)
  })

  it("keeps the + off a relation and its numbers", () => {
    const layout = computeFloatingLayout([nodeAt("A", 0, 0), nodeAt("B", 0, 300)], [relation]).get("e")!
    const rects = connectButtonRects(box, 1, [layout], [], false)
    const bottom = rects.bottom!
    expect(rects.top!.x).toBe(64)
    const sign = { x0: bottom.x + 6, x1: bottom.x + 26, y0: bottom.y + 6, y1: bottom.y + 26 }
    const line = layout.points[0].x
    expect(sign.x1 <= line || sign.x0 >= line).toBe(true)
    for (const label of layout.labels.boxes!) {
      expect(sign.x1 <= label.x0 || sign.x0 >= label.x1 || sign.y1 <= label.y0 || sign.y0 >= label.y1).toBe(true)
    }
  })

  it("never lays two + of a class over each other", () => {
    // Zoomed out, a relation pushes the upper one past the corner.
    const small = { x: 0, y: 0, width: WIDTH, height: 80 }
    const line = (x0: number, y0: number, x1: number, y1: number) => ({ points: [{ x: x0, y: y0 }, { x: x1, y: y1 }], labels: {} }) as never
    const rects = Object.values(connectButtonRects(small, 0.25, [line(80, 0, 80, -400)], [], true))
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
  /** The toolbar's transform anchors it by its lower edge above the class, by its upper edge below it. */
  const isBelow = (pan: number) => {
    const { container, flow, select } = setup([nodeAt("A", 0, 0)], { pan })
    act(() => flow().setState({ width: 1000, height: 700 }))
    select("A")
    const { transform } = container.querySelector<HTMLElement>(".react-flow__node-toolbar")!.style
    return transform.endsWith("translate(-100%, 0%)")
  }

  it("lies below the class, where it is not cut off", () => {
    expect(isBelow(20)).toBe(true)
    cleanup()
    expect(isBelow(300)).toBe(false)
  })
})

describe("Fit view", () => {
  const fitted = async (type: UMLDiagramType, nodeType: string) => {
    const { fitView, flow } = setup([nodeAt("A", 0, 0, { type: nodeType }), nodeAt("B", 1500, 0, { type: nodeType })], { type })
    act(() => flow().setState({ width: 1000, height: 700 }))
    // Where React Flow's own fit reads the size.
    Object.defineProperties(flow().getState().domNode, { offsetWidth: { value: 1000 }, offsetHeight: { value: 700 } })
    await act(async () => {
      void fitView()(0)
      await vi.runAllTimersAsync()
    })
    const [x, , zoom] = flow().getState().transform
    return x + (1500 + WIDTH) * zoom
  }

  it("keeps classes clear of the controls bar, and leaves other diagrams as they were", async () => {
    expect(await fitted(UMLDiagramType.ClassDiagram, "class")).toBeLessThanOrEqual(1000 - 57)
    cleanup()
    expect(await fitted(UMLDiagramType.ObjectDiagram, "objectName")).toBeGreaterThan(1000 - 57)
  })
})

it("counts the full width of the controls bar on a phone", () => {
  // 15px margin, 36px bar (`app.css`), and some air.
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  expect(classPaddingRight()).toBe(15 + 36 + 12)
  vi.unstubAllGlobals()
})

describe("a tap on a class on a phone", () => {
  /** Right edge of a class on a 298px wide canvas after a tap, `right` before it. */
  const rightAfterTap = async (right: number) => {
    vi.useRealTimers()
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 298, 756))
    const el = document.body.appendChild(document.createElement("div"))
    const model = { version: "4.0.0", id: "m", title: "M", type: "ClassDiagram", nodes: [nodeAt("A", 0, 0)], edges: [], assessments: {} }
    let editor!: BesserEditor
    act(() => {
      editor = new BesserEditor(el, { type: UMLDiagramType.ClassDiagram, model: model as unknown as UMLModel })
    })
    const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)))
    await wait()
    const { reactFlowInstance } = editor as unknown as { reactFlowInstance: ReactFlowInstance }
    await act(() => reactFlowInstance.setViewport({ x: right - WIDTH, y: 300, zoom: 1 }))
    act(() => {
      fireEvent.click(el.querySelector('.react-flow__node[data-id="A"]')!)
    })
    await wait()
    const { x } = reactFlowInstance.getViewport()
    act(() => editor.destroy())
    el.remove()
    return x + WIDTH
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("does not move the canvas, so that a second tap still finds the class", async () => {
    // Its right "+" lies under the controls bar.
    expect(await rightAfterTap(230)).toBe(230)
  })

  it("leaves a finger all of the area of a +, also on the edge of the class and at its corners", () => {
    const css = readFileSync(join(__dirname, "../../lib/styles/connections.css"), "utf8")
    const touch = css.slice(css.indexOf("@media (pointer: coarse)"))
    // Over the port band (5) and the resize grips (20).
    expect(touch).toMatch(/besser-port-band:has\(\.besser-connect-button\) \{\s*z-index: auto;/)
    expect(touch).toMatch(/\.besser-connect-button\.besser-connect-button \{\s*z-index: 21;/)
  })
})
