/**
 * Develop #315 Component bindings and role edits on the v4 engine. Ported from
 * develop's webapp tests `features/editors/__tests__/component-bindings.test.ts`
 * and `component-copy-bindings.test.ts`, which drove the old Redux editor; the
 * same cases here drive the library's planner (`utils/componentEdits.ts`), the
 * diagram store (one write = one undo step) and the edge renderer.
 */
import { afterEach, describe, expect, it } from "vitest"
import React from "react"
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react"
import * as Y from "yjs"
import {
  Position,
  ReactFlowProvider,
  type Edge,
  type Node,
} from "@xyflow/react"
import type { StoreApi } from "zustand"
import {
  AssessmentSelectionStoreContext,
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createAssessmentSelectionStore } from "@/store/assessmentSelectionStore"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { ComponentDiagramEdge } from "@/edges/edgeTypes/ComponentDiagramEdge"
import { ComponentEditDialog } from "@/components/componentDiagram/ComponentEditDialog"
import { ComponentEditPopover } from "@/components/popovers/componentDiagram"
import { ComponentEdgeEditPopover } from "@/components/popovers/edgePopovers/ComponentDiagramEdgeEditPopover"
import {
  planComponentEdit,
  planComponentDeletion,
  planComponentRelationship,
  planComponentReconnection,
  planComponentStereotype,
  resolveComponentEditRequest,
  type ComponentEditPlan,
} from "@/utils/componentEdits"
import { componentBindingFromInterfaces } from "@/utils/componentProfile"
import {
  createClipboardData,
  materializeClipboardData,
} from "@/utils/copyPasteUtils"
import { convertV3ToV4, normalizeV4Model } from "@/utils/versionConverter"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { useReconnect } from "@/hooks/useReconnect"
import { finalizeNewEdge } from "@/hooks/useConnect"
import { dropElementConfigs } from "@/constants"
import { UMLDiagramType } from "@/types"
import {
  DEFAULT_COMPONENT_AGENT_ROLE,
  isAgentStereotype,
} from "@/utils/agenticTokens"

afterEach(cleanup)

const node = (
  id: string,
  type: string,
  x: number,
  y: number,
  stereotype?: string
): Node => {
  const size =
    type === "componentInterface"
      ? 30
      : type === "componentSubsystem"
        ? 400
        : 120
  return {
    id,
    type,
    position: { x, y },
    width: size,
    height: type === "component" ? 70 : size,
    data: { name: id, ...(stereotype ? { stereotype } : {}) },
  }
}
const edge = (
  id: string,
  source: string,
  target: string,
  type: string,
  data: Record<string, unknown> = {}
): Edge => ({
  id,
  source,
  target,
  type,
  sourceHandle: "right",
  targetHandle: "left",
  data: { points: [], ...data },
})
const dependency = (
  id: string,
  source: string,
  target: string,
  stereotype = "uses"
) => edge(id, source, target, "ComponentDependency", { stereotype })

const read = edge("provide-read", "repo", "read", "ComponentProvidedInterface")
const write = edge(
  "provide-write",
  "repo",
  "write",
  "ComponentProvidedInterface"
)
const query = edge(
  "require-query",
  "agent",
  "query",
  "ComponentRequiredInterface"
)
const uses = dependency("uses", "agent", "repo")
const explicit = edge("uses", "agent", "repo", "ComponentDependency", {
  stereotype: "uses",
  interfaceBinding: { required: "query", provided: "read" },
})

const baseNodes = (): Node[] => [
  node("agent", "component", 20, 20, "solution"),
  node("agent2", "component", 20, 150, "solution"),
  node("supervisor", "component", 20, 280, "supervision"),
  node("repo", "component", 550, 20, "tool"),
  node("read", "componentInterface", 450, 25),
  node("write", "componentInterface", 450, 140),
  node("query", "componentInterface", 220, 25),
]

/** An editor-like harness: the diagram store with undo, and plan application as the hook does it. */
function editor(edges: Edge[], nodes: Node[] = baseNodes()) {
  const store = createDiagramStore(new Y.Doc())
  act(() => {
    store.getState().setNodesAndEdges(nodes, edges)
    store.getState().initializeUndoManager()
  })
  let pending:
    | Extract<ComponentEditPlan, { kind: "request" }>["request"]
    | null = null
  const state = () => ({
    nodes: store.getState().nodes,
    edges: store.getState().edges,
  })
  const run = (plan: ComponentEditPlan) => {
    if (plan.kind === "apply") {
      act(() => store.getState().setNodesAndEdges(plan.nodes, plan.edges))
      // Each user edit is its own undo step (no 500 ms capture merge in a test).
      store.getState().undoManager?.stopCapturing()
    }
    if (plan.kind === "request") pending = plan.request
    return plan.kind
  }
  return {
    store,
    state,
    edge: (id: string) => store.getState().edges.find((e) => e.id === id),
    request: () => pending,
    cancel: () => (pending = null),
    resolve: (choices: Record<string, string | null>) => {
      if (!pending) return "refused"
      const plan = resolveComponentEditRequest(state(), pending, choices)
      if (plan.kind !== "refused") pending = null
      return run(plan)
    },
    apply: (e: Edge) => run(planComponentEdit(state(), { edges: [e] })),
    remove: (ids: string[]) => run(planComponentDeletion(state(), ids)),
    stereotype: (id: string, s: string) =>
      run(planComponentStereotype(state(), id, s)),
    relationship: (
      id: string,
      changes: Parameters<typeof planComponentRelationship>[2]
    ) => run(planComponentRelationship(state(), id, changes)),
    // As the Yjs sync does after an undo/redo transaction.
    undo: () =>
      act(() => {
        store.getState().undo()
        store.getState().updateNodesFromYjs()
        store.getState().updateEdgesFromYjs()
      }),
    redo: () =>
      act(() => {
        store.getState().redo()
        store.getState().updateNodesFromYjs()
        store.getState().updateEdgesFromYjs()
      }),
  }
}

describe("Component capability bindings", () => {
  it("binds the shorthand together with the second provision, in one undo step", () => {
    const wme = editor([uses, read])
    wme.apply(edge("p-write", "repo", "write", "ComponentProvidedInterface"))
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "read",
      provided: "read",
    })
    expect(wme.state().edges).toHaveLength(4) // uses, read, write, the agent's new socket on read
    wme.undo()
    expect(wme.edge("uses")?.data).not.toHaveProperty("interfaceBinding")
    expect(wme.state().edges).toHaveLength(2)
  })

  it("uses the selected agent socket when a required interface is shared", () => {
    const edges = [
      read,
      write,
      edge("first-socket", "agent", "read", "ComponentRequiredInterface"),
      edge("second-socket", "agent2", "read", "ComponentRequiredInterface"),
    ]
    expect(
      componentBindingFromInterfaces(baseNodes(), edges, "read", "write")
    ).toBeUndefined()
    expect(
      componentBindingFromInterfaces(
        baseNodes(),
        edges,
        "second-socket",
        "write"
      )
    ).toMatchObject({
      source: "agent2",
      target: "repo",
      interfaceBinding: { required: "read", provided: "write" },
    })
  })

  it("expands every shorthand at the second distinct provision and undoes the whole edit", () => {
    const wme = editor([
      uses,
      dependency("another", "agent", "repo"),
      dependency("another-agent", "agent2", "repo"),
      query,
    ])
    wme.apply(edge("p1", "repo", "read", "ComponentProvidedInterface"))
    expect(wme.edge("uses")?.data).not.toHaveProperty("interfaceBinding")
    wme.apply(edge("p2", "repo", "read", "ComponentProvidedInterface")) // same interface counts once
    expect(wme.edge("uses")?.data).not.toHaveProperty("interfaceBinding")
    wme.apply(edge("p3", "repo", "write", "ComponentProvidedInterface"))
    for (const id of ["uses", "another", "another-agent"]) {
      expect(wme.edge(id)).toMatchObject({
        id,
        source: id === "another-agent" ? "agent2" : "agent",
        target: "repo",
        data: { interfaceBinding: { required: "read", provided: "read" } },
      })
    }
    const requiredToRead = () =>
      wme
        .state()
        .edges.filter(
          (e) => e.type === "ComponentRequiredInterface" && e.target === "read"
        )
    expect(requiredToRead()).toHaveLength(2)

    wme.undo()
    expect(requiredToRead()).toHaveLength(0)
    expect(wme.edge("uses")?.data).not.toHaveProperty("interfaceBinding")
    expect(wme.state().edges.some((e) => e.target === "write")).toBe(false)
    wme.redo()
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "read",
      provided: "read",
    })
  })

  it("draws one dependency from a socket and a lollipop; deleting it keeps the socket and interface", () => {
    const wme = editor([read, write, query])
    const binding = componentBindingFromInterfaces(
      baseNodes(),
      wme.state().edges,
      "query",
      "read"
    )!
    expect(binding).toEqual({
      source: "agent",
      target: "repo",
      stereotype: "uses",
      interfaceBinding: { required: "query", provided: "read" },
    })
    wme.apply(
      edge("connector", binding.source, binding.target, "ComponentDependency", {
        stereotype: binding.stereotype,
        interfaceBinding: binding.interfaceBinding,
      })
    )
    expect(
      wme.state().edges.filter((e) => e.type === "ComponentDependency")
    ).toHaveLength(1)
    wme.remove(["connector"])
    expect(wme.edge("connector")).toBeUndefined()
    expect(wme.edge("require-query")).toBeDefined()
    expect(wme.state().nodes.some((n) => n.id === "query")).toBe(true)
  })

  it("does not bind a consensus agent as a USES provider", () => {
    const nodes = baseNodes().map((n) =>
      n.id === "repo"
        ? { ...n, data: { ...n.data, stereotype: "consensus" } }
        : n
    )
    expect(
      componentBindingFromInterfaces(
        nodes,
        [read, write, query],
        "query",
        "read"
      )
    ).toBeUndefined()
  })

  it("lifts unbound and bound v3 snapshots without changing them", () => {
    const v3 = {
      version: "3.0.0",
      type: "ComponentDiagram",
      size: { width: 800, height: 600 },
      assessments: {},
      elements: {
        agent: {
          id: "agent",
          type: "Component",
          name: "agent",
          owner: null,
          bounds: { x: 0, y: 0, width: 120, height: 70 },
          stereotype: "solution",
        },
        repo: {
          id: "repo",
          type: "Component",
          name: "repo",
          owner: null,
          bounds: { x: 500, y: 0, width: 120, height: 70 },
          stereotype: "tool",
        },
        read: {
          id: "read",
          type: "ComponentInterface",
          name: "read",
          owner: null,
          bounds: { x: 400, y: 0, width: 20, height: 20 },
        },
        query: {
          id: "query",
          type: "ComponentInterface",
          name: "query",
          owner: null,
          bounds: { x: 200, y: 0, width: 20, height: 20 },
        },
      },
      relationships: Object.fromEntries(
        [
          [
            "uses",
            "ComponentDependency",
            "agent",
            "repo",
            {
              stereotype: "uses",
              interfaceBinding: { required: "query", provided: "read" },
            },
          ],
          [
            "plain",
            "ComponentDependency",
            "agent",
            "repo",
            { stereotype: "uses" },
          ],
          ["provide-read", "ComponentInterfaceProvided", "repo", "read", {}],
          ["require-query", "ComponentInterfaceRequired", "agent", "query", {}],
        ].map(([id, type, s, t, extra]) => [
          id,
          {
            id,
            type,
            name: "",
            owner: null,
            bounds: { x: 0, y: 0, width: 120, height: 1 },
            path: [
              { x: 0, y: 0 },
              { x: 120, y: 0 },
            ],
            source: { element: s, direction: "Right" },
            target: { element: t, direction: "Left" },
            ...(extra as object),
          },
        ])
      ),
    }
    const model = convertV3ToV4(v3 as never, {
      expectedType: "ComponentDiagram",
    })
    const byId = (id: string) => model.edges.find((e) => e.id === id)
    expect(byId("uses")?.data).toMatchObject({
      interfaceBinding: { required: "query", provided: "read" },
    })
    expect(byId("plain")?.data).not.toHaveProperty("interfaceBinding")
  })

  it("asks before deleting the last provision a binding uses, and keeps the socket and shorthand", () => {
    const shorthand = dependency("abstract", "agent", "repo")
    const wme = editor([explicit, shorthand, read, query])
    expect(wme.remove([read.id])).toBe("request")
    expect(wme.request()?.affected).toMatchObject([
      { id: "uses", alternatives: [] },
    ])
    expect(wme.edge(read.id)).toBeDefined()
    wme.resolve({})
    expect(wme.edge(read.id)).toBeUndefined()
    expect(wme.edge("uses")).toBeUndefined()
    expect(wme.edge(query.id)).toBeDefined()
    expect(wme.edge(shorthand.id)?.data).not.toHaveProperty("interfaceBinding")
    wme.undo()
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "query",
      provided: "read",
    })
    expect(wme.edge(read.id)).toBeDefined()
  })

  it("keeps unaffected bindings and lets the user cancel or choose a rebind", () => {
    const wme = editor([explicit, read, write, query])
    expect(wme.remove([write.id])).toBe("apply")
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "query",
      provided: "read",
    })
    expect(wme.request()).toBeNull()
    wme.undo()
    wme.remove([read.id])
    expect(wme.request()?.affected).toMatchObject([
      { id: "uses", alternatives: ["write"] },
    ])
    expect(wme.resolve({})).toBe("refused") // a connector with alternatives needs a choice
    expect(wme.edge(read.id)).toBeDefined()
    wme.cancel()
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "query",
      provided: "read",
    })
    wme.remove([read.id])
    wme.resolve({ uses: "write" })
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "query",
      provided: "write",
    })
    expect(wme.edge(read.id)).toBeUndefined()
    expect(wme.edge(query.id)).toBeDefined()
  })

  it("expands the shorthand when an ownership link changes from required to provided", () => {
    const wme = editor([
      uses,
      read,
      { ...write, type: "ComponentRequiredInterface" },
    ])
    wme.relationship(write.id, { type: "ComponentProvidedInterface" })
    expect(wme.edge("uses")?.data?.interfaceBinding).toEqual({
      required: "read",
      provided: "read",
    })
    wme.undo()
    expect(wme.edge("uses")?.data).not.toHaveProperty("interfaceBinding")
    expect(wme.edge(write.id)?.type).toBe("ComponentRequiredInterface")
  })
})

describe("Component role edits", () => {
  it("keeps ordinary UML edges and restores both directional role edges on undo", () => {
    const wme = editor([
      dependency("s", "supervisor", "agent", "supervises"),
      dependency("t", "agent", "supervisor", "submits"),
      dependency("u", "agent2", "agent", "HTTPS"),
    ])
    wme.stereotype("supervisor", "solution")
    expect(wme.request()?.affected.map(({ id }) => id)).toEqual(["s", "t"])
    expect(wme.edge("s")).toBeDefined()
    wme.cancel()
    expect(wme.edge("t")).toBeDefined()
    wme.stereotype("supervisor", "solution")
    wme.resolve({})
    expect(wme.state().edges.map((e) => e.id)).toEqual(["u"])
    expect(
      wme.state().nodes.find((n) => n.id === "supervisor")?.data.stereotype
    ).toBe("solution")
    wme.undo()
    expect(wme.state().edges.map((e) => e.id)).toEqual(["s", "t", "u"])
    expect(
      wme.state().nodes.find((n) => n.id === "supervisor")?.data.stereotype
    ).toBe("supervision")
  })

  it("edits and undoes collaboration direction without replacing the dependency", () => {
    const wme = editor([dependency("c", "agent", "agent2", "collaborates")])
    wme.relationship("c", { data: { collaborationDirection: "directed" } })
    expect(wme.edge("c")).toMatchObject({
      id: "c",
      data: { collaborationDirection: "directed" },
    })
    wme.relationship("c", { data: { stereotype: "HTTPS" } })
    expect(wme.edge("c")?.data).not.toHaveProperty("collaborationDirection")
    wme.undo()
    expect(wme.edge("c")).toMatchObject({
      id: "c",
      data: { collaborationDirection: "directed" },
    })
    wme.undo()
    expect(wme.edge("c")?.data?.stereotype).toBe("collaborates")
    expect(wme.edge("c")?.data).not.toHaveProperty("collaborationDirection")
  })

  it.each(["none", "solution", "supervision"] as const)(
    "keeps one imported collaboration between %s agents",
    (role) => {
      const nodes = baseNodes().map((n) =>
        n.id === "agent" || n.id === "agent2"
          ? { ...n, data: { ...n.data, stereotype: role } }
          : n
      )
      const wme = editor(
        [
          dependency("c", "agent", "agent2", "collaborates"),
          dependency("r", "agent2", "agent", "HTTPS"),
        ],
        nodes
      )
      expect(
        wme.relationship("r", { data: { stereotype: "collaborates" } })
      ).toBe("refused")
      expect(wme.edge("r")?.data?.stereotype).toBe("HTTPS")
      expect(wme.edge("c")?.data?.stereotype).toBe("collaborates")
      wme.stereotype("agent2", role === "solution" ? "supervision" : "solution")
      expect(wme.request()?.affected).toMatchObject([{ id: "c" }])
      wme.resolve({})
      expect(wme.edge("c")).toBeUndefined()
      wme.undo()
      expect(wme.edge("c")?.data?.stereotype).toBe("collaborates")
    }
  )

  it("keeps an older unrecognized stereotype and discards permission metadata on import", () => {
    const model = convertV3ToV4(
      {
        version: "3.0.0",
        type: "ComponentDiagram",
        size: { width: 800, height: 600 },
        assessments: {},
        elements: {
          agent: {
            id: "agent",
            type: "Component",
            name: "agent",
            owner: null,
            bounds: { x: 0, y: 0, width: 120, height: 70 },
          },
          repo: {
            id: "repo",
            type: "Component",
            name: "repo",
            owner: null,
            bounds: { x: 300, y: 0, width: 120, height: 70 },
          },
        },
        relationships: {
          legacy: {
            id: "legacy",
            type: "ComponentDependency",
            name: "",
            owner: null,
            bounds: { x: 0, y: 0, width: 120, height: 1 },
            path: [
              { x: 0, y: 0 },
              { x: 120, y: 0 },
            ],
            source: { element: "agent", direction: "Right" },
            target: { element: "repo", direction: "Left" },
            stereotype: "granted {permission: repo:write}",
            permission: "repo:write",
          },
        },
      } as never,
      { expectedType: "ComponentDiagram" }
    )
    const legacy = model.edges.find((e) => e.id === "legacy")!
    expect(legacy).toMatchObject({
      type: "ComponentDependency",
      data: { stereotype: "granted" },
    })
    expect(legacy.data).not.toHaveProperty("permission")
    expect(legacy.data).not.toHaveProperty("interfaceBinding")
  })
})

describe("Component binding copy and paste", () => {
  const nodes = (): Node[] => [
    node("subsystem", "componentSubsystem", 0, 0),
    {
      ...node("agent", "component", 20, 60, "solution"),
      parentId: "subsystem",
    },
    { ...node("provider", "component", 220, 60), parentId: "subsystem" },
    node("query", "componentInterface", 500, 0),
    node("read", "componentInterface", 500, 100),
  ]
  const edges = (requiredOwner = "agent"): Edge[] => [
    edge("bound", "agent", "provider", "ComponentDependency", {
      stereotype: "uses",
      interfaceBinding: { required: "query", provided: "read" },
    }),
    edge("required", requiredOwner, "query", "ComponentRequiredInterface"),
    edge("provided", "provider", "read", "ComponentProvidedInterface"),
    edge("plain", "agent", "provider", "ComponentDependency"),
  ]
  const paste = (selection: string[], requiredOwner?: string) =>
    materializeClipboardData(
      createClipboardData(selection, nodes(), edges(requiredOwner)),
      1
    )

  it("copies a binding to the cloned components and interfaces, including nested components", () => {
    const pasted = paste(["subsystem", "query", "read"])
    const ids = Object.fromEntries(pasted.nodes.map((n) => [n.data.name, n.id]))
    expect(pasted.edges).toHaveLength(4)
    expect(pasted.edges).toContainEqual(
      expect.objectContaining({
        type: "ComponentDependency",
        source: ids.agent,
        target: ids.provider,
        data: expect.objectContaining({
          stereotype: "uses",
          interfaceBinding: { required: ids.query, provided: ids.read },
        }),
      })
    )
  })

  it.each([
    { selection: ["subsystem", "query"], requiredOwner: "agent" },
    { selection: ["subsystem", "query", "read"], requiredOwner: "provider" },
  ])(
    "keeps the ordinary dependency when a matching ownership link is missing",
    ({ selection, requiredOwner }) => {
      const pasted = paste(selection, requiredOwner)
      const dependencies = pasted.edges.filter(
        (e) => e.type === "ComponentDependency"
      )
      expect(dependencies).toHaveLength(1)
      expect(dependencies[0].data).not.toHaveProperty("interfaceBinding")
      expect(pasted.newElementIds).not.toContain(undefined)
    }
  )
})

const mountEdge = (
  props: React.ComponentProps<typeof ComponentDiagramEdge>,
  nodes: Node[],
  edges: Edge[]
) => {
  const ydoc = new Y.Doc()
  const diagram = createDiagramStore(ydoc)
  act(() => diagram.getState().setNodesAndEdges(nodes, edges))
  return render(
    <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
      <MetadataStoreContext.Provider value={createMetadataStore(ydoc)}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <AssessmentSelectionStoreContext.Provider
            value={createAssessmentSelectionStore()}
          >
            <ReactFlowProvider initialNodes={nodes} initialEdges={edges}>
              <svg>
                <ComponentDiagramEdge {...props} />
              </svg>
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
}

const edgeProps = (e: Edge) =>
  ({
    id: e.id,
    type: e.type,
    source: e.source,
    target: e.target,
    sourceX: 140,
    sourceY: 55,
    targetX: 550,
    targetY: 55,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    sourceHandleId: "right",
    targetHandleId: "left",
    data: e.data,
  }) as React.ComponentProps<typeof ComponentDiagramEdge>

describe("Component edge rendering", () => {
  it("renders a bound dependency as one solid assembly connector without an arrowhead", () => {
    const edges = [explicit, read, write, query]
    const { container } = mountEdge(edgeProps(explicit), baseNodes(), edges)
    const line = container.querySelector('[data-testid="component-assembly"]')
    expect(line).not.toBeNull()
    expect(line?.getAttribute("d")).toBe("M 235 40 L 465 40")
    expect((line as SVGPathElement).style.strokeDasharray).toBe("none")
    expect(
      container.querySelector('[data-testid="edge-stereotype-label"]')
    ).toBeNull()
  })

  it.each([undefined, "directed", "reciprocal"] as const)(
    "renders collaboration direction %s dashed, with an arrowhead only when directed",
    (collaborationDirection) => {
      const c = dependency("c", "agent", "agent2", "collaborates")
      c.data = {
        ...c.data,
        ...(collaborationDirection && { collaborationDirection }),
      }
      const { container } = mountEdge(edgeProps(c), baseNodes(), [c])
      const markerCount = container.querySelectorAll(
        "path, polygon, polyline"
      ).length
      const plain = dependency("d", "agent", "agent2", "HTTPS")
      cleanup()
      const { container: reference } = mountEdge(
        edgeProps(plain),
        baseNodes(),
        [plain]
      )
      const referenceCount = reference.querySelectorAll(
        "path, polygon, polyline"
      ).length
      // A reciprocal (or legacy, direction-less) collaboration drops the dependency's arrowhead.
      if (collaborationDirection === "directed")
        expect(markerCount).toBe(referenceCount)
      else expect(markerCount).toBeLessThan(referenceCount)
    }
  )
})

describe("Component inspectors and the edit dialog", () => {
  const mountUi = (ui: React.ReactElement, nodes: Node[], edges: Edge[]) => {
    const ydoc = new Y.Doc()
    const diagram = createDiagramStore(ydoc)
    act(() => diagram.getState().setNodesAndEdges(nodes, edges))
    render(
      <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
        <MetadataStoreContext.Provider value={createMetadataStore(ydoc)}>
          <PopoverStoreContext.Provider value={createPopoverStore()}>
            <AssessmentSelectionStoreContext.Provider
              value={createAssessmentSelectionStore()}
            >
              <ReactFlowProvider initialNodes={nodes} initialEdges={edges}>
                {ui}
                <ComponentEditDialog />
              </ReactFlowProvider>
            </AssessmentSelectionStoreContext.Provider>
          </PopoverStoreContext.Provider>
        </MetadataStoreContext.Provider>
      </DiagramStoreContext.Provider>
    )
    return diagram
  }

  it("asks before a role change removes dependencies, and removes them on confirmation", () => {
    const diagram = mountUi(
      <ComponentEditPopover elementId="supervisor" />,
      baseNodes(),
      [dependency("s", "supervisor", "agent", "supervises")]
    )
    const field = screen.getByLabelText("Stereotype")
    fireEvent.change(field, { target: { value: "solution" } })
    fireEvent.blur(field)
    expect(screen.getByRole("dialog")).toHaveTextContent("Change agent role")
    expect(diagram.getState().edges).toHaveLength(1)
    fireEvent.click(
      screen.getByRole("button", {
        name: "Change role and remove relationships",
      })
    )
    expect(diagram.getState().edges).toHaveLength(0)
    expect(
      diagram.getState().nodes.find((n) => n.id === "supervisor")?.data
        .stereotype
    ).toBe("solution")
  })

  it("offers the collaboration direction on a collaboration only", () => {
    const diagram = mountUi(
      <ComponentEdgeEditPopover elementId="c" />,
      baseNodes(),
      [dependency("c", "agent", "agent2", "collaborates")]
    )
    fireEvent.mouseDown(screen.getByLabelText("Collaboration direction"))
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Directed"))
    expect(diagram.getState().edges[0].data?.collaborationDirection).toBe(
      "directed"
    )
  })

  it("binds a capability dependency to the chosen interfaces", () => {
    const diagram = mountUi(
      <ComponentEdgeEditPopover elementId="uses" />,
      baseNodes(),
      [uses, read, write, query]
    )
    expect(screen.getByText(/multiple interfaces/)).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByLabelText("Required interface"))
    fireEvent.click(within(screen.getByRole("listbox")).getByText("query"))
    fireEvent.mouseDown(screen.getByLabelText("Provided interface"))
    fireEvent.click(within(screen.getByRole("listbox")).getByText("write"))
    fireEvent.click(screen.getByRole("button", { name: "Apply binding" }))
    expect(
      diagram.getState().edges.find((e) => e.id === "uses")?.data
        ?.interfaceBinding
    ).toEqual({
      required: "query",
      provided: "write",
    })
  })
})

describe("Component develop parity (#315): sync, undo, reconnect, sockets and palette", () => {
  const pair = () => {
    const make = () => {
      const doc = new Y.Doc()
      const store = createDiagramStore(doc)
      const sync = new YjsSyncClass(doc, store, createMetadataStore(doc))
      return { doc, store, sync }
    }
    const source = make()
    const receiver = make()
    act(() =>
      source.store.getState().setNodesAndEdges(baseNodes(), [uses, read])
    )
    Y.applyUpdate(receiver.doc, Y.encodeStateAsUpdate(source.doc), "remote")
    return { source, receiver }
  }

  it("publishes the second provision and binding together and applies them on receipt", () => {
    const { source, receiver } = pair()
    const messages: string[] = []
    source.sync.setSendBroadcastMessage((message) => messages.push(message))
    const plan = planComponentEdit(
      {
        nodes: source.store.getState().nodes,
        edges: source.store.getState().edges,
      },
      {
        edges: [edge("p-write", "repo", "write", "ComponentProvidedInterface")],
      }
    )
    expect(plan.kind).toBe("apply")
    if (plan.kind !== "apply") return
    act(() => source.store.getState().setNodesAndEdges(plan.nodes, plan.edges))
    // One store write, one update on the wire.
    expect(messages).toHaveLength(1)
    act(() => receiver.sync.handleReceivedData(messages[0]))
    const ids = (s: typeof source) =>
      s.store
        .getState()
        .edges.map((e) => e.id)
        .sort()
    expect(ids(receiver)).toEqual(ids(source))
    expect(receiver.store.getState().edges).toHaveLength(4)
    expect(
      receiver.store.getState().edges.find((e) => e.id === "uses")?.data
        ?.interfaceBinding
    ).toEqual({
      required: "read",
      provided: "read",
    })
  })

  const dialogEditor = () => {
    const doc = new Y.Doc()
    const diagram = createDiagramStore(doc)
    new YjsSyncClass(doc, diagram, createMetadataStore(doc))
    act(() => {
      diagram
        .getState()
        .setNodesAndEdges(baseNodes(), [
          dependency("s", "supervisor", "agent", "supervises"),
        ])
      diagram.getState().initializeUndoManager()
    })
    render(
      <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
        <MetadataStoreContext.Provider value={createMetadataStore(doc)}>
          <PopoverStoreContext.Provider value={createPopoverStore()}>
            <AssessmentSelectionStoreContext.Provider
              value={createAssessmentSelectionStore()}
            >
              <ReactFlowProvider>
                <ComponentEditPopover elementId="supervisor" />
                <ComponentEditDialog />
              </ReactFlowProvider>
            </AssessmentSelectionStoreContext.Provider>
          </PopoverStoreContext.Provider>
        </MetadataStoreContext.Provider>
      </DiagramStoreContext.Provider>
    )
    // An earlier edit, so there is something to undo.
    act(() => {
      const { nodes, edges } = diagram.getState()
      diagram.getState().setNodesAndEdges(
        nodes.map((n) =>
          n.id === "repo" ? { ...n, data: { ...n.data, name: "store" } } : n
        ),
        edges
      )
      diagram.getState().undoManager?.stopCapturing()
    })
    const field = screen.getByLabelText("Stereotype")
    fireEvent.change(field, { target: { value: "solution" } })
    fireEvent.blur(field)
    expect(screen.getByRole("dialog")).toHaveTextContent("Change agent role")
    return { doc, diagram }
  }

  it("undo closes a pending edit dialog", () => {
    const { diagram } = dialogEditor()
    act(() => diagram.getState().undo())
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(
      diagram.getState().nodes.find((n) => n.id === "repo")?.data.name
    ).toBe("repo")
    expect(diagram.getState().edges).toHaveLength(1)
  })

  it("a remote change closes a pending edit dialog", () => {
    const { doc } = dialogEditor()
    const other = new Y.Doc()
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc))
    other.getMap("nodes").delete("agent2")
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), "remote"))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  describe("reconnecting a Component relationship", () => {
    const state = (edges: Edge[]) => ({ nodes: baseNodes(), edges })
    const to = (source: string, target: string) => ({
      source,
      target,
      sourceHandle: "right",
      targetHandle: "left",
    })

    it("keeps a bound dependency's ends", () => {
      expect(
        planComponentReconnection(
          state([explicit, read, query]),
          "uses",
          to("agent2", "repo")
        )
      ).toEqual({
        kind: "refused",
      })
    })

    it("needs a component at the source and a component (dependency) or an interface (link) at the target", () => {
      expect(
        planComponentReconnection(state([uses]), "uses", to("agent", "read"))
      ).toEqual({ kind: "refused" })
      expect(
        planComponentReconnection(state([uses]), "uses", to("read", "repo"))
      ).toEqual({ kind: "refused" })
      expect(
        planComponentReconnection(
          state([read]),
          "provide-read",
          to("repo", "agent")
        )
      ).toEqual({
        kind: "refused",
      })
    })

    it("moves a valid end through the planner and leaves other diagrams' edges alone", () => {
      const plan = planComponentReconnection(
        state([uses]),
        "uses",
        to("agent2", "repo")
      )
      expect(plan?.kind).toBe("apply")
      expect(
        plan?.kind === "apply" && plan.edges.find((e) => e.id === "uses")
      ).toMatchObject({
        source: "agent2",
        target: "repo",
      })
      const classEdge = edge("c", "agent", "repo", "ClassBidirectional")
      expect(
        planComponentReconnection(state([classEdge]), "c", to("agent2", "repo"))
      ).toBeUndefined()
    })

    it("asks before a reconnected ownership link breaks a binding", () => {
      const plan = planComponentReconnection(
        state([explicit, read, query]),
        "provide-read",
        to("repo", "write")
      )
      expect(plan?.kind).toBe("request")
    })

    it("the editor's reconnect handler refuses a dependency dropped on an interface", () => {
      const doc = new Y.Doc()
      const diagram = createDiagramStore(doc)
      act(() => diagram.getState().setNodesAndEdges(baseNodes(), [uses]))
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
          <PopoverStoreContext.Provider value={createPopoverStore()}>
            {children}
          </PopoverStoreContext.Provider>
        </DiagramStoreContext.Provider>
      )
      const { result } = renderHook(() => useReconnect(), { wrapper })
      act(() => result.current(uses, to("agent", "read")))
      expect(
        diagram.getState().edges.find((e) => e.id === "uses")?.target
      ).toBe("repo")
      act(() => result.current(uses, to("agent2", "repo")))
      expect(
        diagram.getState().edges.find((e) => e.id === "uses")?.source
      ).toBe("agent2")
    })
  })

  it("starts a binding from the socket at the dragged port of a shared interface", () => {
    const edges = [
      read,
      write,
      {
        ...edge("first-socket", "agent", "read", "ComponentRequiredInterface"),
        targetHandle: "left",
      },
      {
        ...edge(
          "second-socket",
          "agent2",
          "read",
          "ComponentRequiredInterface"
        ),
        targetHandle: "bottom",
      },
    ]
    // Without a port the shared interface stays ambiguous.
    expect(
      finalizeNewEdge(
        baseNodes(),
        "ComponentDependency",
        "read",
        "write",
        edges
      )
    ).toBeNull()
    expect(
      finalizeNewEdge(
        baseNodes(),
        "ComponentDependency",
        "read",
        "write",
        edges,
        { sourceHandle: "bottom" }
      )
    ).toMatchObject({
      endpoints: { source: "agent2", target: "repo" },
      data: { interfaceBinding: { required: "read", provided: "write" } },
    })
    // Dragged the other way, from the lollipop onto a socket.
    expect(
      finalizeNewEdge(
        baseNodes(),
        "ComponentDependency",
        "write",
        "read",
        edges,
        { targetHandle: "left" }
      )
    ).toMatchObject({ endpoints: { source: "agent", target: "repo" } })
  })

  it("drops permission metadata from a v4 dependency on every load", () => {
    const model = normalizeV4Model({
      version: "4.0.0",
      id: "m",
      title: "C",
      type: UMLDiagramType.ComponentDiagram,
      nodes: baseNodes(),
      edges: [
        edge("legacy", "agent", "repo", "ComponentDependency", {
          stereotype: "uses {permission: repo:write}",
          permission: "repo:write",
        }),
      ],
      assessments: {},
    } as never)
    expect(model.edges[0].data).toMatchObject({ stereotype: "uses" })
    expect(model.edges[0].data).not.toHaveProperty("permission")
  })

  it("offers an Agent preset in the palette", () => {
    const agent = dropElementConfigs[UMLDiagramType.ComponentDiagram].find(
      (c) => c.defaultData?.name === "Agent"
    )
    expect(agent?.type).toBe("component")
    expect(agent?.defaultData?.stereotype).toBe(DEFAULT_COMPONENT_AGENT_ROLE)
    expect(isAgentStereotype(agent?.defaultData?.stereotype as string)).toBe(
      true
    )
  })
})
