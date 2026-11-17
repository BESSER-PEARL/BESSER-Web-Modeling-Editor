import { afterEach, describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"
import type { Node, ReactFlowInstance } from "@xyflow/react"
import { BesserEditor } from "@/besser-editor"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"

vi.mock("@/App", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/App")>()),
  AppWithProvider: () => null,
}))

type Internals = Pick<BesserEditor, keyof BesserEditor> & {
  diagramStore: { getState: () => { nodes: Node[] } }
  setReactFlowInstance: (instance: ReactFlowInstance) => void
}

let editor: BesserEditor | null = null
afterEach(() => {
  act(() => editor?.destroy())
  editor = null
  document.body.innerHTML = ""
})

const model = (): UMLModel =>
  ({
    version: "4.0.0",
    id: "m",
    title: "M",
    type: UMLDiagramType.ClassDiagram,
    nodes: [
      {
        id: "A",
        type: "class",
        position: { x: 0, y: 0 },
        width: 200,
        height: 100,
        data: { name: "A", attributes: [{ id: "a1", name: "x" }], methods: [] },
      },
      {
        id: "B",
        type: "class",
        position: { x: 400, y: 200 },
        width: 200,
        height: 100,
        data: { name: "B", attributes: [], methods: [] },
      },
    ],
    edges: [
      {
        id: "r1",
        type: "ClassBidirectional",
        source: "A",
        target: "B",
        data: {},
      },
    ],
    assessments: {},
  }) as unknown as UMLModel

const frames = async (n: number) => {
  for (let i = 0; i < n; i++)
    await new Promise((resolve) => requestAnimationFrame(resolve))
}

const mounted = async () => {
  const el = document.createElement("div")
  document.body.appendChild(el)
  act(() => {
    editor = new BesserEditor(el, { type: UMLDiagramType.ClassDiagram })
  })
  const e = editor as unknown as Internals
  const nodes = () => e.diagramStore.getState().nodes
  const instance = {
    getNodes: nodes,
    getNode: (id: string) => nodes().find((n) => n.id === id),
    getInternalNode: (id: string) => {
      const node = nodes().find((n) => n.id === id)
      return node && { ...node, measured: { width: 200, height: 100 } }
    },
    getNodesBounds: (shown: Node[]) => {
      const xs = shown.map((n) => n.position.x)
      const ys = shown.map((n) => n.position.y)
      const x = Math.min(...xs)
      const y = Math.min(...ys)
      return {
        x,
        y,
        width: Math.max(...xs) + 200 - x,
        height: Math.max(...ys) + 100 - y,
      }
    },
    getZoom: () => 0.75,
    getViewport: () => ({ x: 0, y: 0, zoom: 0.75 }),
    fitView: vi.fn(async () => true),
    setViewport: vi.fn(async () => true),
    setCenter: vi.fn(async () => true),
  }
  act(() => e.setReactFlowInstance(instance as unknown as ReactFlowInstance))
  act(() => {
    e.model = model()
  })
  await frames(6)
  instance.setCenter.mockClear()
  return { e, instance }
}

describe("scrollToElement", () => {
  it("centres a node at the current zoom", async () => {
    const { e, instance } = await mounted()
    expect(e.scrollToElement("B")).toBe("B")
    await frames(2)
    expect(instance.setCenter).toHaveBeenCalledWith(500, 250, {
      zoom: 0.75,
      duration: 300,
    })
  })

  it("shows an edge between its ends", async () => {
    const { e, instance } = await mounted()
    expect(e.scrollToElement("r1")).toBe("r1")
    await frames(2)
    expect(instance.setCenter).toHaveBeenCalledWith(300, 150, {
      zoom: 0.75,
      duration: 300,
    })
  })

  it("shows the node that holds a member row, and reports that node", async () => {
    const { e, instance } = await mounted()
    expect(e.scrollToElement("a1")).toBe("A")
    await frames(2)
    expect(instance.setCenter).toHaveBeenCalledWith(100, 50, {
      zoom: 0.75,
      duration: 300,
    })
  })

  it("returns null for an unknown id", async () => {
    const { e, instance } = await mounted()
    expect(e.scrollToElement("nope")).toBeNull()
    await frames(2)
    expect(instance.setCenter).not.toHaveBeenCalled()
  })
})
