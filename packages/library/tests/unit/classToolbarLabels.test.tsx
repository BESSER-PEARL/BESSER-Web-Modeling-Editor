/**
 * A new relation shows its multiplicities. The toolbar of the class it was
 * drawn from, still selected after drawing, lay on the 0..* of a line that
 * leaves the class at the top, until another click removed it.
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { useEffect, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, useStoreApi, type Edge, type Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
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
import { finalizeNewEdge } from "@/hooks/useConnect"
import { Class } from "@/nodes/classDiagram/Class"
import { boxOf, estimateLabelWidth, type Box } from "@/utils/edgeLabelPlacement"
import { computeFloatingLayout } from "@/utils/floatingEdges"
import { NODE_TOOLBAR_OFFSET, offsetClearOfLabels, toolbarSize } from "@/utils/toolbarOffset"
import { UMLDiagramType } from "@/types"

// React Flow's toolbar needs a mounted canvas; only the distance matters here.
vi.mock("@xyflow/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@xyflow/react")>()),
  NodeToolbar: ({ offset, isVisible }: { offset?: number; isVisible?: boolean; children: ReactNode }) =>
    isVisible ? <div data-testid="toolbar" data-offset={offset} /> : null,
  NodeResizer: () => null,
}))
vi.mock("@/nodes/wrappers", () => ({
  DefaultNodeWrapper: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

const classAt = (id: string, x: number, y: number): Node => ({
  id,
  type: "class",
  position: { x, y },
  width: 160,
  height: 70,
  measured: { width: 160, height: 70 },
  data: { name: id, attributes: [], methods: [] },
})
const A = classAt("A", 0, 0)

const relation = (nodes: Node[], target: string, data = {}): Edge => {
  const edge = finalizeNewEdge(nodes, "ClassBidirectional", "A", target)!
  return { id: "e", source: "A", target, ...edge, data: { ...edge.data, ...data } }
}

/** How far above the selected class `A` its toolbar is, in screen pixels. */
const toolbarOffset = (nodes: Node[], edges: Edge[], zoom = 1) => {
  const ydoc = new Y.Doc()
  const diagram = createDiagramStore(ydoc)
  const metadata = createMetadataStore(ydoc)
  metadata.getState().updateDiagramType(UMLDiagramType.ClassDiagram)
  act(() => {
    diagram.getState().setNodes(nodes)
    diagram.getState().setEdges(edges)
    diagram.getState().setSelectedElementsId(["A"])
  })
  const Zoom = () => {
    const flow = useStoreApi()
    useEffect(() => flow.setState({ transform: [0, 0, zoom] }), [flow])
    return null
  }
  const { getByTestId } = render(
    <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <AssessmentSelectionStoreContext.Provider value={createAssessmentSelectionStore()}>
            <ReactFlowProvider>
              <Zoom />
              <Class {...({ id: "A", width: 160, height: 70, data: A.data } as never as Parameters<typeof Class>[0])} />
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  return Number(getByTestId("toolbar").dataset.offset)
}

/** Three buttons, as measured in the browser. */
const MOUSE = { width: 96, height: 36 }
const TOUCH = { width: 120, height: 44 }

const covers = (offset: number, zoom: number, label: Box, toolbar = MOUSE, width = 160) => {
  const bottom = A.position.y - offset / zoom
  const right = A.position.x + width
  return (
    label.x1 > right - toolbar.width / zoom &&
    label.x0 < right &&
    label.y1 > bottom - toolbar.height / zoom &&
    label.y0 < bottom
  )
}

/** The labels at `A`, where the canvas draws them. */
const labelsAtA = (nodes: Node[], edge: Edge): Box[] => {
  const labels = computeFloatingLayout(nodes, [edge]).get("e")!.labels
  const data = edge.data as Record<string, string | undefined>
  return (["source", "target"] as const)
    .filter((end) => edge[end] === "A")
    .flatMap((end) => [
      ...(labels[end].multiplicity
        ? [boxOf(labels[end].multiplicity, estimateLabelWidth(data[`${end}Multiplicity`]!))]
        : []),
      ...(labels[end].role ? [boxOf(labels[end].role, estimateLabelWidth(data[`${end}Role`]!))] : []),
    ])
}

afterEach(cleanup)

describe("the toolbar of a selected class", () => {
  const above = [A, classAt("B", 0, -300)]

  it.each([
    ["a relation to itself", [A], relation([A], "A"), 1],
    ["a relation to a class above it", above, relation(above, "B"), 1],
    ["one with a role as well", above, relation(above, "B", { sourceRole: "customer" }), 1],
    ["a zoomed in diagram", [A], relation([A], "A"), 2],
    ["a zoomed out diagram", above, relation(above, "B"), 0.5],
  ])("leaves the numbers readable: %s", (_label, nodes, edge, zoom) => {
    const labels = labelsAtA(nodes, edge)
    expect(labels.some((label) => covers(NODE_TOOLBAR_OFFSET, zoom, label))).toBe(true)
    const offset = toolbarOffset(nodes, [edge], zoom)
    expect(labels.filter((label) => covers(offset, zoom, label))).toEqual([])
  })

  it.each([
    ["without a relation", [A], []],
    ["with one at its side", [A, classAt("B", 400, 0)], [relation([A, classAt("B", 400, 0)], "B")]],
    [
      "with a generalization, which shows no numbers",
      above,
      [{ ...relation(above, "B"), type: "ClassInheritance" }],
    ],
  ])("keeps its usual place %s", (_label, nodes, edges) => {
    expect(toolbarOffset(nodes, edges)).toBe(NODE_TOOLBAR_OFFSET)
  })

  it("rises past labels stacked above each other", () => {
    const rect = { x: 0, y: 0, width: 160, height: 70 }
    const stacked: Box[] = [
      { x0: 100, x1: 130, y0: -70, y1: -53 },
      { x0: 100, x1: 130, y0: -30, y1: -13 },
    ]
    expect(offsetClearOfLabels(rect, stacked, 1, MOUSE)).toBe(80)
  })

  // On touch screens the buttons are larger, and so is what the toolbar covers.
  describe("on a touch screen", () => {
    beforeEach(() => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query === "(pointer: coarse)",
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    })
    afterEach(() => vi.unstubAllGlobals())

    it("leaves the numbers of a wide class readable", () => {
      const wide = [A, classAt("B", 0, -300)].map((n) => ({ ...n, width: 290, measured: { width: 290, height: 70 } }))
      const edge = relation(wide, "B", { sourceMultiplicity: "0..*" })
      const labels = labelsAtA(wide, edge)
      // Clear of the mouse-sized toolbar, but not of this one.
      expect(labels.some((label) => covers(NODE_TOOLBAR_OFFSET, 1, label, MOUSE, 290))).toBe(false)
      expect(labels.some((label) => covers(NODE_TOOLBAR_OFFSET, 1, label, TOUCH, 290))).toBe(true)
      const offset = toolbarOffset(wide, [edge])
      expect(labels.filter((label) => covers(offset, 1, label, TOUCH, 290))).toEqual([])
    })
  })

  it("has the size app.css gives it", () => {
    const css = readFileSync(resolve(__dirname, "../../lib/styles/app.css"), "utf8")
    const buttons = [...css.matchAll(/\.besser-toolbar-button \{[^}]*?\bwidth: (\d+)px;\s*height: (\d+)px/g)]
    expect(buttons.map((m) => [m[1], m[2]])).toEqual([["28", "28"], ["36", "36"]])
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.besser-toolbar-button \{/)
    expect(css).toMatch(/\.besser-canvas-toolbar \{[^}]*gap: 2px;\s*padding: 3px;\s*border: 1px solid/)
    expect(toolbarSize(3, false)).toEqual(MOUSE)
    expect(toolbarSize(3, true)).toEqual(TOUCH)
  })
})
