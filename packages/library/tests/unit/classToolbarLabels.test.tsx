/**
 * A new relation shows its multiplicities. Drawn between two classes above each
 * other, one of them lay under the toolbar of the lower class, which is still
 * selected after it was dropped.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlow, ReactFlowProvider, type Edge, type Node } from "@xyflow/react"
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
import { finalizeNewEdge } from "@/hooks/useConnect"
import { Class } from "@/nodes/classDiagram/Class"
import { estimateLabelWidth, type LabelPos } from "@/utils/edgeLabelPlacement"
import { computeFloatingLayout } from "@/utils/floatingEdges"
import { applyNewRelationMultiplicities } from "@/utils/multiplicity"
import { UMLDiagramType } from "@/types"

vi.mock("@/nodes/wrappers", () => ({
  DefaultNodeWrapper: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

const WIDTH = 160
const HEIGHT = 70
const classAt = (id: string, x: number, y: number): Node => ({
  id,
  type: "class",
  position: { x, y },
  width: WIDTH,
  height: HEIGHT,
  measured: { width: WIDTH, height: HEIGHT },
  data: { name: id, attributes: [], methods: [] },
})

const drawn = (nodes: Node[], source: string, target: string): Edge => {
  const edge = finalizeNewEdge(nodes, "ClassBidirectional", source, target)!
  // As the diagram store does.
  return applyNewRelationMultiplicities([{ id: "e", source, target, ...edge }])[0]
}

/** Lower right corner of the toolbar of the selected class, on the screen. */
const toolbarCorner = (nodes: Node[], edges: Edge[], selected: string, zoom: number) => {
  const ydoc = new Y.Doc()
  const diagram = createDiagramStore(ydoc)
  const metadata = createMetadataStore(ydoc)
  metadata.getState().updateDiagramType(UMLDiagramType.ClassDiagram)
  act(() => {
    diagram.getState().setNodes(nodes)
    diagram.getState().setEdges(edges)
    diagram.getState().setSelectedElementsId([selected])
  })
  const { container } = render(
    <DiagramStoreContext.Provider value={diagram}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <AssessmentSelectionStoreContext.Provider value={createAssessmentSelectionStore()}>
            <ReactFlowProvider>
              <ReactFlow nodes={nodes} nodeTypes={{ class: Class }} defaultViewport={{ x: 0, y: 0, zoom }} />
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  const toolbar = container.querySelector<HTMLElement>(".react-flow__node-toolbar")!
  const [, x, y] = toolbar.style.transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\) translate\(-100%, -100%\)/)!
  return { x: Number(x), y: Number(y) }
}

/** The numbers under a toolbar with this corner; three buttons, as `app.css` draws them. */
const covered = (nodes: Node[], edge: Edge, corner: { x: number; y: number }, zoom: number) => {
  const { source, target } = computeFloatingLayout(nodes, [edge]).get("e")!.labels
  const isCovered = ({ x, y, anchor }: LabelPos, text: string, [width, height]: number[]) => {
    const x0 = anchor === "end" ? x - estimateLabelWidth(text) : x
    return (
      x0 * zoom < corner.x &&
      (x0 + estimateLabelWidth(text)) * zoom > corner.x - width &&
      // 16px text around its baseline.
      (y - 13) * zoom < corner.y &&
      (y + 4) * zoom > corner.y - height
    )
  }
  const numbers: [LabelPos, string][] = [
    [source.multiplicity!, edge.data!.sourceMultiplicity as string],
    [target.multiplicity!, edge.data!.targetMultiplicity as string],
  ]
  const [mouse, touch] = [[96, 36], [120, 44]]
  return numbers
    .filter(([at, text]) => isCovered(at, text, mouse) || isCovered(at, text, touch))
    .map(([, text]) => text)
}

afterEach(cleanup)

describe("the toolbar of the class dropped last", () => {
  it.each([
    ["from top to bottom", "Upper", "Lower", 210, 1],
    ["from bottom to top", "Lower", "Upper", 210, 1],
    ["between classes close to each other", "Upper", "Lower", 80, 1],
    ["on a canvas zoomed out", "Upper", "Lower", 210, 0.5],
    ["on a canvas zoomed in", "Upper", "Lower", 210, 1.5],
  ])("leaves both numbers of a new relation free: %s", (_label, source, target, gap, zoom) => {
    const nodes = [classAt("Upper", 0, 0), classAt("Lower", 0, HEIGHT + gap)]
    const edge = drawn(nodes, source, target)
    const usual = { x: WIDTH * zoom, y: (HEIGHT + gap) * zoom - 10 }
    expect(covered(nodes, edge, usual, zoom)).not.toEqual([])

    expect(covered(nodes, edge, toolbarCorner(nodes, [edge], "Lower", zoom), zoom)).toEqual([])
  })

  it("stays in its usual place, just above the +, when no number is there", () => {
    const nodes = [classAt("Left", 0, 100), classAt("Right", 400, 100)]
    const usual = { x: 400 + WIDTH, y: 66 }
    expect(toolbarCorner(nodes, [], "Right", 1)).toEqual(usual)
    expect(toolbarCorner(nodes, [drawn(nodes, "Left", "Right")], "Right", 1)).toEqual(usual)
  })
})
