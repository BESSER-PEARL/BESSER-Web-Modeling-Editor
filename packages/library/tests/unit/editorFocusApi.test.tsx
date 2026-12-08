import { afterEach, describe, expect, it } from "vitest"
import { act } from "@testing-library/react"
import type { Edge, Node } from "@xyflow/react"
import { BesserEditor } from "@/besser-editor"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"

/**
 * Develop shows an element from outside the canvas ("Your model", a trace)
 * and keeps each diagram's zoom and scroll across editor switches
 * (`scrollToElement`, `view` / `restoreView` on the old editor).
 */

const classNode = (id: string, x: number) => ({
  id,
  type: "class",
  position: { x, y: 0 },
  width: 200,
  height: 100,
  data: {
    name: id,
    attributes: [{ id: `${id}-attr`, name: "x", attributeType: "int" }],
    methods: [],
  },
})

const model = {
  version: "4.0.0",
  id: "m",
  title: "M",
  type: UMLDiagramType.ClassDiagram,
  nodes: [classNode("A", 0), classNode("B", 1000)],
  edges: [
    {
      id: "AB",
      source: "A",
      target: "B",
      type: "ClassBidirectional",
      data: { points: [] },
    },
  ],
  assessments: {},
} as unknown as UMLModel

type Internals = {
  diagramStore: {
    getState: () => {
      nodes: Node[]
      edges: Edge[]
      selectedElementIds: string[]
    }
  }
}

let editor: BesserEditor | null = null
afterEach(() => {
  act(() => editor?.destroy())
  editor = null
  document.body.innerHTML = ""
})

// The load's own fit waits up to 120 animation frames for the nodes to be measured (never, in jsdom).
const settle = (ms = 600) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })

let host: HTMLElement
const mount = async () => {
  const el = document.createElement("div")
  host = el
  document.body.appendChild(el)
  act(() => {
    editor = new BesserEditor(el, { type: UMLDiagramType.ClassDiagram, model })
  })
  await settle(2600)
  return (editor as unknown as Internals).diagramStore
}

describe("editor viewport API", () => {
  it("restores a canvas view read from the editor", async () => {
    await mount()
    act(() => editor!.restoreView({ x: -120, y: 40, zoom: 1.5 }))
    await settle()
    expect(editor!.canvasView).toEqual({ x: -120, y: 40, zoom: 1.5 })
  })

  it("centres a node, an edge and an attribute row's node", async () => {
    await mount()
    // Flow point at the pane's centre, up to the pane's (unknown) half size.
    const centredOn = async (id: string) => {
      act(() => {
        void editor!.scrollToElement(id)
      })
      await settle()
      const { x, y, zoom } = editor!.canvasView!
      return { x: -x / zoom, y: -y / zoom, zoom }
    }
    const a = await centredOn("A")
    const b = await centredOn("B")
    const ab = await centredOn("AB")
    const row = await centredOn("A-attr")
    expect(a.zoom).toBeGreaterThanOrEqual(0.75)
    expect(Math.round(b.x - a.x)).toBe(1000)
    expect(Math.round(ab.x - a.x)).toBe(500)
    expect(Math.round(row.x - a.x)).toBe(0)
    expect(Math.round(b.y - a.y)).toBe(0)
  }, 15_000)

  it("tags each attribute row with its id, for marks drawn over the canvas", async () => {
    await mount()
    expect(
      host.querySelector('[data-id="A-attr"]')?.tagName.toLowerCase()
    ).toBe("rect")
  })

  it("selects the node of a selected attribute row", async () => {
    const store = await mount()
    act(() => editor!.select(["B-attr"]))
    expect(store.getState().selectedElementIds).toEqual(["B"])
  })
})

describe("editor viewport API: loads and moves", () => {
  const mountModel = async (m: UMLModel) => {
    const el = document.createElement("div")
    host = el
    document.body.appendChild(el)
    act(() => {
      editor = new BesserEditor(el, { type: m.type, model: m })
    })
    await settle(2600)
  }

  it("reads no canvas view while the diagram is empty, so a model loaded into it is fitted", async () => {
    await mountModel({ ...model, nodes: [], edges: [] } as UMLModel)
    expect(editor!.canvasView).toBeUndefined()
    act(() => {
      editor!.model = model
    })
    await settle(2600)
    expect(editor!.canvasView).toBeDefined()
  }, 15_000)

  it("resolves scrollToElement once the canvas has arrived, false for an unknown id", async () => {
    await mountModel(model)
    let arrived: boolean | undefined
    void editor!.scrollToElement("B").then((value) => (arrived = value))
    expect(arrived).toBeUndefined()
    await settle(800)
    expect(arrived).toBe(true)
    await expect(editor!.scrollToElement("nope")).resolves.toBe(false)
  })

  it("tags state-machine and agent-state body rows with their id, for marks drawn over the canvas", async () => {
    await mountModel({
      version: "4.0.0",
      id: "sm",
      title: "SM",
      type: UMLDiagramType.StateMachineDiagram,
      nodes: [
        {
          id: "S",
          type: "State",
          position: { x: 0, y: 0 },
          width: 200,
          height: 120,
          data: {
            name: "S",
            bodies: [{ id: "S-body", name: "work()" }],
            fallbackBodies: [{ id: "S-fb", name: "retry()" }],
          },
        },
      ],
      edges: [],
      assessments: {},
    } as unknown as UMLModel)
    expect(host.querySelector('[data-id="S-body"]')).not.toBeNull()
    expect(host.querySelector('[data-id="S-fb"]')).not.toBeNull()
    act(() => editor?.destroy())
    editor = null
    document.body.innerHTML = ""
    await mountModel({
      version: "4.0.0",
      id: "ag",
      title: "AG",
      type: UMLDiagramType.AgentDiagram,
      nodes: [
        {
          id: "A",
          type: "AgentState",
          position: { x: 0, y: 0 },
          width: 250,
          height: 140,
          data: {
            name: "A",
            bodies: [{ id: "A-body", name: "hello", replyType: "text" }],
            fallbackBodies: [{ id: "A-fb", name: "sorry", replyType: "text" }],
          },
        },
      ],
      edges: [],
      assessments: {},
    } as unknown as UMLModel)
    expect(host.querySelector('[data-id="A-body"]')).not.toBeNull()
    expect(host.querySelector('[data-id="A-fb"]')).not.toBeNull()
  }, 15_000)
})
