/**
 * v3 → v4 migration coverage for the diagram types that had no realistic
 * v3 fixture: Communication, Component, Deployment, BPMN, Activity,
 * UseCase, Flowchart, PetriNet, ReachabilityGraph, SyntaxTree. Plus the
 * three v3 element types that have no v4 counterpart
 * (`AgentSectionTitle`, `AgentSectionSeparator`, `CommunicationLinkMessage`).
 *
 * `communicationDiagram.json` is the real develop test resource
 * (`packages/editor/src/tests/unit/test-resources/communication-diagram.json`);
 * the others follow develop's v3 element/relationship shapes.
 */
import { describe, it, expect } from "vitest"
import {
  importDiagram,
  convertV3ToV4,
  migrateBpmnDiagramV3ToV4,
} from "@/utils/versionConverter"
import type { UMLModel } from "@/typings"
import communicationV3 from "../fixtures/v3/communicationDiagram.json"
import componentV3 from "../fixtures/v3/componentDiagram.json"
import deploymentV3 from "../fixtures/v3/deploymentDiagram.json"
import bpmnV3 from "../fixtures/v3/bpmnDiagram.json"
import activityV3 from "../fixtures/v3/activityDiagram.json"
import useCaseV3 from "../fixtures/v3/useCaseDiagram.json"
import flowchartV3 from "../fixtures/v3/flowchartDiagram.json"
import petriV3 from "../fixtures/v3/petriNetDiagram.json"
import reachabilityV3 from "../fixtures/v3/reachabilityGraphDiagram.json"
import syntaxTreeV3 from "../fixtures/v3/syntaxTreeDiagram.json"
import agentV3 from "../fixtures/v3/agentDiagram.json"

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const migrate = (v3: unknown): UMLModel => importDiagram(clone(v3))
const node = (m: UMLModel, id: string) => m.nodes.find((n) => n.id === id)!
const edge = (m: UMLModel, id: string) => m.edges.find((e) => e.id === id)!
const types = (xs: { type?: string }[]) => xs.map((x) => x.type).sort()

describe("CommunicationDiagram v3 → v4", () => {
  it("retags v3 ObjectName objects as communicationObjectName with free-text rows", () => {
    const m = migrate(communicationV3)
    expect(m.type).toBe("CommunicationDiagram")
    expect(m.nodes).toHaveLength(2)
    expect(types(m.nodes)).toEqual([
      "communicationObjectName",
      "communicationObjectName",
    ])
    const data = m.nodes[0].data as {
      name: string
      attributes: { id: string; name: string }[]
    }
    expect(data.name).toBe("Object")
    expect(data.attributes).toEqual([
      { id: "fbc0789f-4f3b-4297-b190-82b271ec3299", name: "+ attribute: Type" },
    ])
  })

  it("keeps CommunicationLinkMessage entries as edge data.messages, id and text intact", () => {
    const m = migrate(communicationV3)
    expect(m.edges).toHaveLength(1)
    const e = m.edges[0]
    expect(e.type).toBe("CommunicationLink")
    const messages = (
      e.data as unknown as {
        messages: { id: string; text: string; direction: string }[]
      }
    ).messages
    expect(messages).toHaveLength(2)
    expect(messages.map((x) => x.id)).toEqual([
      "75beeac0-c2da-44aa-8268-53a4bfd52de0",
      "47ca1330-1cfe-46d9-aed3-f3297f83825d",
    ])
    expect(messages.map((x) => x.text)).toEqual(["halo", "hola"])
    // v3 `source` message = arrow toward the target = v4 forward (`target`).
    expect(messages.map((x) => x.direction)).toEqual(["target", "source"])
  })

  it("does not mutate its input", () => {
    const input = clone(communicationV3)
    convertV3ToV4(input as never)
    expect(input).toEqual(communicationV3)
  })

  it("drops a stray top-level CommunicationLinkMessage instead of emitting an unknown node", () => {
    const input = clone(communicationV3) as {
      elements: Record<string, unknown>
    }
    input.elements["stray"] = {
      id: "stray",
      type: "CommunicationLinkMessage",
      name: "x",
      owner: null,
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      direction: "source",
    }
    const m = importDiagram(input)
    expect(m.nodes).toHaveLength(2)
    expect(m.nodes.some((n) => n.id === "stray")).toBe(false)
  })
})

describe("Agent palette section helpers", () => {
  it("drops AgentSectionTitle / AgentSectionSeparator rather than emitting unregistered nodes", () => {
    const baseline = migrate(agentV3)
    const input = clone(agentV3) as { elements: Record<string, unknown> }
    for (const [id, type] of [
      ["sec-title", "AgentSectionTitle"],
      ["sec-sep", "AgentSectionSeparator"],
    ]) {
      input.elements[id] = {
        id,
        type,
        name: "packages.AgentDiagram.palette.flow",
        owner: null,
        bounds: { x: 0, y: 0, width: 100, height: 40 },
      }
    }
    const m = importDiagram(input)
    expect(m.nodes).toHaveLength(baseline.nodes.length)
    expect(m.edges).toHaveLength(baseline.edges.length)
    expect(m.nodes.some((n) => /section/i.test(n.type as string))).toBe(false)
  })
})

describe("ComponentDiagram v3 → v4", () => {
  const m = migrate(componentV3)
  it("keeps every element and relationship with the right types", () => {
    expect(m.type).toBe("ComponentDiagram")
    expect(m.nodes).toHaveLength(5)
    expect(m.edges).toHaveLength(4)
    expect(types(m.nodes)).toEqual([
      "component",
      "component",
      "component",
      "componentInterface",
      "componentSubsystem",
    ])
    expect(types(m.edges)).toEqual([
      "ComponentDependency",
      "ComponentDependency",
      "ComponentProvidedInterface",
      "ComponentRequiredInterface",
    ])
  })
  it("keeps stereotype, header flag, nesting and edge ends", () => {
    expect(node(m, "c1").data).toMatchObject({
      name: "WebShop",
      stereotype: "component",
      isComponentHeaderShown: true,
    })
    expect(node(m, "c2").data).toMatchObject({ isComponentHeaderShown: false })
    expect(node(m, "s1").data).toMatchObject({
      name: "Backend",
      isComponentSubsystemHeaderShown: true,
    })
    expect(node(m, "c3").parentId).toBe("s1")
    expect(edge(m, "r1")).toMatchObject({
      source: "c1",
      target: "c2",
      sourceHandle: "right",
      targetHandle: "left",
    })
    expect(edge(m, "r1").data).toMatchObject({ label: "uses" })
  })
})

describe("DeploymentDiagram v3 → v4", () => {
  const m = migrate(deploymentV3)
  it("keeps every element and relationship with the right types", () => {
    expect(m.type).toBe("DeploymentDiagram")
    expect(m.nodes).toHaveLength(5)
    expect(m.edges).toHaveLength(4)
    expect(types(m.nodes)).toEqual([
      "deploymentArtifact",
      "deploymentComponent",
      "deploymentInterface",
      "deploymentNode",
      "deploymentNode",
    ])
    expect(types(m.edges)).toEqual([
      "DeploymentAssociation",
      "DeploymentDependency",
      "DeploymentProvidedInterface",
      "DeploymentRequiredInterface",
    ])
  })
  it("keeps stereotypes, nesting and labels", () => {
    expect(node(m, "n1").data).toMatchObject({
      name: "Web Server",
      stereotype: "node",
    })
    expect(node(m, "n2").data).toMatchObject({ stereotype: "device" })
    expect(node(m, "d1").parentId).toBe("n1")
    expect(node(m, "a1").parentId).toBe("n1")
    expect(edge(m, "r1").data).toMatchObject({ label: "TCP/IP" })
  })
})

describe("BPMN v3 → v4", () => {
  // The fixture uses the legacy wire value `type: "BPMN"`.
  const m = migrateBpmnDiagramV3ToV4(clone(bpmnV3) as never)
  it("normalises the legacy type and keeps all nodes and flows", () => {
    expect(bpmnV3.type).toBe("BPMN")
    expect(m.type).toBe("BPMNDiagram")
    expect(m.nodes).toHaveLength(9)
    expect(m.edges).toHaveLength(7)
    expect(types(m.nodes)).toEqual([
      "bpmnAnnotation",
      "bpmnDataObject",
      "bpmnEndEvent",
      "bpmnGateway",
      "bpmnPool",
      "bpmnStartEvent",
      "bpmnSubprocess",
      "bpmnTask",
      "bpmnTask",
    ])
  })
  it("keeps pool containment and task/gateway/event data", () => {
    for (const id of ["st", "t1", "g1", "t2", "sp", "en", "da", "an"]) {
      expect(node(m, id).parentId).toBe("p1")
    }
    expect(node(m, "t1").data).toMatchObject({
      name: "Check order",
      taskType: "user",
      marker: "parallel multi instance",
    })
    expect(node(m, "g1").data).toMatchObject({ gatewayType: "exclusive" })
    expect(node(m, "st").data).toMatchObject({ eventType: "message" })
    expect(node(m, "en").data).toMatchObject({ eventType: "terminate" })
    expect(node(m, "sp").data).toMatchObject({ isExpanded: true })
  })
  it("maps flowType to the v4 edge type and keeps isDefault", () => {
    expect(edge(m, "f1").type).toBe("BPMNSequenceFlow")
    expect(edge(m, "f5").type).toBe("BPMNMessageFlow")
    expect(edge(m, "f6").type).toBe("BPMNDataAssociationFlow")
    expect(edge(m, "f7").type).toBe("BPMNAssociationFlow")
    expect(edge(m, "f3").data).toMatchObject({ label: "yes", isDefault: true })
  })
})

describe("Activity / UseCase / Flowchart v3 → v4", () => {
  it("ActivityDiagram", () => {
    const m = migrate(activityV3)
    expect(m.type).toBe("ActivityDiagram")
    expect(m.nodes).toHaveLength(8)
    expect(m.edges).toHaveLength(4)
    expect(types(m.nodes)).toEqual([
      "activity",
      "activityActionNode",
      "activityActionNode",
      "activityFinalNode",
      "activityForkNode",
      "activityInitialNode",
      "activityMergeNode",
      "activityObjectNode",
    ])
    expect(types(m.edges)).toEqual(Array(4).fill("ActivityControlFlow"))
    expect(node(m, "a2").parentId).toBe("a1")
    expect(edge(m, "r3").data).toMatchObject({ label: "ok" })
  })
  it("UseCaseDiagram", () => {
    const m = migrate(useCaseV3)
    expect(m.type).toBe("UseCaseDiagram")
    expect(m.nodes).toHaveLength(5)
    expect(types(m.nodes)).toEqual([
      "useCase",
      "useCase",
      "useCase",
      "useCaseActor",
      "useCaseSystem",
    ])
    expect(types(m.edges)).toEqual([
      "UseCaseAssociation",
      "UseCaseExtend",
      "UseCaseInclude",
    ])
    expect(node(m, "u3").parentId).toBe("u2")
    expect(node(m, "u1").data).toMatchObject({ name: "Customer" })
  })
  it("Flowchart", () => {
    const m = migrate(flowchartV3)
    expect(m.type).toBe("Flowchart")
    expect(m.nodes).toHaveLength(6)
    expect(m.edges).toHaveLength(5)
    expect(types(m.nodes)).toEqual([
      "flowchartDecision",
      "flowchartFunctionCall",
      "flowchartInputOutput",
      "flowchartProcess",
      "flowchartTerminal",
      "flowchartTerminal",
    ])
    expect(types(m.edges)).toEqual(Array(5).fill("FlowChartFlowline"))
    expect(edge(m, "r3").data).toMatchObject({ label: "yes" })
  })
})

describe("PetriNet / ReachabilityGraph / SyntaxTree v3 → v4", () => {
  it("PetriNet keeps tokens and capacity", () => {
    const m = migrate(petriV3)
    expect(m.type).toBe("PetriNet")
    expect(m.nodes).toHaveLength(3)
    expect(m.edges).toHaveLength(2)
    expect(types(m.nodes)).toEqual([
      "petriNetPlace",
      "petriNetPlace",
      "petriNetTransition",
    ])
    expect(node(m, "p1").data).toMatchObject({
      tokens: 3,
      capacity: "Infinity",
    })
    expect(node(m, "p2").data).toMatchObject({ tokens: 0, capacity: 5 })
    expect(edge(m, "r1").type).toBe("PetriNetArc")
    expect(edge(m, "r1").data).toMatchObject({ label: "2" })
  })
  it("ReachabilityGraph keeps the initial marking flag", () => {
    const m = migrate(reachabilityV3)
    expect(m.type).toBe("ReachabilityGraph")
    expect(m.nodes).toHaveLength(2)
    expect(m.edges).toHaveLength(1)
    expect(node(m, "m1").data).toMatchObject({
      name: "(3,0)",
      isInitialMarking: true,
    })
    expect(node(m, "m2").data).toMatchObject({ isInitialMarking: false })
    expect(edge(m, "r1")).toMatchObject({
      type: "ReachabilityGraphArc",
      source: "m1",
      target: "m2",
    })
  })
  it("SyntaxTree keeps the tree shape", () => {
    const m = migrate(syntaxTreeV3)
    expect(m.type).toBe("SyntaxTree")
    expect(m.nodes).toHaveLength(5)
    expect(m.edges).toHaveLength(4)
    expect(types(m.nodes)).toEqual([
      "syntaxTreeNonterminal",
      "syntaxTreeNonterminal",
      "syntaxTreeNonterminal",
      "syntaxTreeTerminal",
      "syntaxTreeTerminal",
    ])
    expect(types(m.edges)).toEqual(Array(4).fill("SyntaxTreeLink"))
    expect(m.edges.filter((e) => e.source === "s1")).toHaveLength(2)
  })
})
