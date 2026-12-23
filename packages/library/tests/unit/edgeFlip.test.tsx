/**
 * Flipping an edge swapped its source and target but kept the bends in their
 * old order, so the line ran from the new source to the far bend and back
 * across itself. An end pinned by hand stayed pinned on the wrong node.
 */
import { describe, expect, it } from "vitest"
import type { FC } from "react"
import { fireEvent, render } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlow, ReactFlowProvider, type Edge, type Node } from "@xyflow/react"
import { DiagramStoreContext, MetadataStoreContext, PopoverStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { useDiagramStore } from "@/store/context"
import type { PopoverProps } from "@/components/popovers/types"
import { ActivityDiagramEdgeEditPopover } from "@/components/popovers/edgePopovers/ActivityDiagramEdgeEditPopover"
import { BPMNDiagramEdgeEditPopover } from "@/components/popovers/edgePopovers/BPMNDiagramEdgeEditPopover"
import { ComponentEdgeEditPopover } from "@/components/popovers/edgePopovers/ComponentDiagramEdgeEditPopover"
import { StateMachineDiagramEdgeEditPanel } from "@/components/inspectors/stateMachineDiagram/StateMachineDiagramEdgeEditPanel"
import { ObjectLinkEditPanel } from "@/components/inspectors/objectDiagram/ObjectLinkEditPanel"
import { AgentDiagramEdgeEditPanel } from "@/components/inspectors/agentDiagram/AgentDiagramEdgeEditPanel"
import { AgentDiagramInitEdgeEditPanel } from "@/components/inspectors/agentDiagram/AgentDiagramInitEdgeEditPanel"
import { ClassEdgeEditPanel } from "@/components/inspectors/classDiagram/ClassEdgeEditPanel"

const POINTS = [
  { x: 0, y: 0 },
  { x: 0, y: 200 },
  { x: 300, y: 200 },
  { x: 300, y: 80 },
]
const PORT = { side: "bottom", t: 0.25 }

const Canvas: FC<{ Panel: FC<PopoverProps> }> = ({ Panel }) => {
  const nodes = useDiagramStore((s) => s.nodes)
  const edges = useDiagramStore((s) => s.edges)
  const onEdgesChange = useDiagramStore((s) => s.onEdgesChange)
  return (
    <ReactFlow nodes={nodes} edges={edges} onEdgesChange={onEdgesChange}>
      <Panel elementId="e1" />
    </ReactFlow>
  )
}

const flip = (
  Panel: FC<PopoverProps>,
  edge: { type: string; data?: Record<string, unknown> },
  nodeType: string,
  targetData: Record<string, unknown> = {},
  targetType = nodeType
) => {
  const doc = new Y.Doc()
  const store = createDiagramStore(doc)
  const node = (id: string, type: string, x: number, data = {}): Node => ({
    id, type, position: { x, y: 0 }, width: 100, height: 80,
    measured: { width: 100, height: 80 }, data: { name: id, ...data },
  })
  store.getState().setNodes([node("a", nodeType, 0), node("b", targetType, 300, targetData)])
  store.getState().setEdges([
    {
      id: "e1", source: "a", target: "b", sourceHandle: "bottom", targetHandle: "top",
      type: edge.type, data: { points: POINTS, sourcePort: PORT, ...edge.data },
    } as Edge,
  ])
  render(
    <DiagramStoreContext.Provider value={store}>
      <MetadataStoreContext.Provider value={createMetadataStore(doc)}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <ReactFlowProvider>
            <Canvas Panel={Panel} />
          </ReactFlowProvider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  // The flip icon has no label of its own in every popover.
  fireEvent.click(document.querySelector(`path[d^="M280-160 80-"]`)!)
  return store.getState().edges[0]
}

const PANELS: [string, FC<PopoverProps>, string][] = [
  ["StateTransition", StateMachineDiagramEdgeEditPanel, "State"],
  ["ObjectLink", ObjectLinkEditPanel, "objectName"],
  ["AgentStateTransition", AgentDiagramEdgeEditPanel, "AgentState"],
  ["AgentStateTransitionInit", AgentDiagramInitEdgeEditPanel, "AgentState"],
  ["ClassUnidirectional", ClassEdgeEditPanel, "class"],
  ["ActivityControlFlow", ActivityDiagramEdgeEditPopover, "activityActionNode"],
  ["ComponentDependency", ComponentEdgeEditPopover, "component"],
]

describe("flipping an edge with bends", () => {
  it.each(PANELS)("%s runs through its bends in the opposite order", (type, Panel, nodeType) => {
    const edge = flip(Panel, { type }, nodeType)
    expect(edge).toMatchObject({
      source: "b", target: "a", sourceHandle: "top", targetHandle: "bottom",
    })
    expect(edge.data?.points).toEqual([...POINTS].reverse())
    // Component edges attach to handles and have no pinned ports.
    if (type === "ComponentDependency") return
    expect(edge.data?.targetPort).toEqual(PORT)
    expect(edge.data?.sourcePort).toBeUndefined()
  })

  it("keeps the default mark off a BPMN flow whose new source cannot have one", () => {
    const edge = flip(
      BPMNDiagramEdgeEditPopover,
      { type: "BPMNSequenceFlow", data: { isDefault: true } },
      "bpmnTask",
      { gatewayType: "parallel" },
      "bpmnGateway"
    )
    expect(edge.source).toBe("b")
    expect(edge.data?.points).toEqual([...POINTS].reverse())
    expect(edge.data?.isDefault).toBeFalsy()
  })
})
