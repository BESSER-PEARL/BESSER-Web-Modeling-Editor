/**
 * v3 -> v4 migrator data-loss regressions (9.0.0 release review, H1).
 */
import { describe, it, expect } from "vitest"
import { convertV3ToV4, normalizeAgentBodies } from "@/utils/versionConverter"

type Row = Record<string, unknown>
const toV3 = (m: unknown) => m as Parameters<typeof convertV3ToV4>[0]
const bounds = (x: number, y: number, width = 160, height = 100) => ({
  x,
  y,
  width,
  height,
})

// Every reply-type field of a v3 `AgentStateMember` that is not part of the
// original whitelist of normalizeAgentBodies.
const RICH_ROW: Row = {
  name: "ask",
  replyType: "llm",
  llm_name: "gpt-x",
  prompt: "p",
  system_message: "sm",
  system_message_prefix: "pre",
  actionType: "AgentReplyLLM",
  inputPromptMode: "custom",
  customInputPrompt: "cip",
  customInputPromptUseSessionVars: true,
  systemPromptUseSessionVars: true,
  promptUseSessionVars: true,
  systemMessagePrefixUseSessionVars: true,
  storeInSession: true,
  useSessionVars: true,
  sendReply: false,
  guiId: "gui-1",
  initial_url: "https://x.y",
  max_depth: 3,
  max_pages: 9,
  crawl_format: "md",
  base_url_prefix: "https://x.y/docs",
  run_crawl: true,
  no_crawl_error_message: "nope",
  ws_message: "hello",
  ws_audio_speed: 1.5,
  ws_options: "a,b",
  ws_options_label: "pick",
  ws_latitude: 1.5,
  ws_longitude: 2.5,
}

function agentModel(stateType: "AgentState" | "AgentReasoningState"): Row {
  return {
    version: "3.0.0",
    type: "AgentDiagram",
    size: { width: 800, height: 600 },
    interactive: { elements: {}, relationships: {} },
    elements: {
      s1: {
        id: "s1",
        name: "S1",
        type: stateType,
        owner: null,
        bounds: bounds(0, 0),
        bodies: ["b1"],
        fallbackBodies: [],
      },
      b1: {
        id: "b1",
        type: "AgentStateBody",
        owner: "s1",
        bounds: bounds(0, 30, 160, 30),
        ...RICH_ROW,
      },
    },
    relationships: {},
    assessments: {},
  }
}

describe("normalizeAgentBodies keeps every reply field (bug 1)", () => {
  it("does not drop llm_name, prompt, session vars, crawl or ws_* fields", () => {
    const { name, replyType, ...rest } = RICH_ROW
    const model = {
      id: "t",
      version: "4.0.0",
      title: "A",
      type: "AgentDiagram",
      nodes: [
        {
          id: "st",
          type: "AgentState",
          position: { x: 0, y: 0 },
          width: 160,
          height: 100,
          data: { name: "S", replyType: "text" },
        },
        {
          id: "fb",
          type: "AgentStateFallbackBody",
          parentId: "st",
          position: { x: 0, y: 30 },
          data: { name, replyType, ...rest },
        },
        {
          id: "bd",
          type: "AgentStateBody",
          parentId: "st",
          position: { x: 0, y: 60 },
          data: { name, replyType, ...rest },
        },
      ],
      edges: [],
    }
    const out = normalizeAgentBodies(model as never)
    const data = out.nodes[0].data as {
      bodies: Row[]
      fallbackBodies: Row[]
    }
    for (const row of [data.bodies[0], data.fallbackBodies[0]]) {
      for (const [k, v] of Object.entries(RICH_ROW)) {
        expect(row[k], k).toEqual(v)
      }
    }
  })
})

describe("v3 AgentReasoningState bodies (bug 2)", () => {
  it("collapses owned body rows with their reply fields", () => {
    const v4 = convertV3ToV4(toV3(agentModel("AgentReasoningState")))
    expect(v4.nodes.map((n) => n.type)).toEqual(["AgentState"])
    const data = v4.nodes[0].data as { stateType?: string; bodies?: Row[] }
    expect(data.stateType).toBe("reasoning")
    expect(data.bodies).toHaveLength(1)
    expect(data.bodies![0].id).toBe("b1")
    // `replyType` is re-derived from `actionType` by the v3 fold (existing
    // behaviour), so it is not compared verbatim here.
    expect(data.bodies![0].replyType).toBeDefined()
    for (const [k, v] of Object.entries(RICH_ROW)) {
      if (k === "replyType") continue
      expect(data.bodies![0][k], k).toEqual(v)
    }
  })

  it("still collapses owned bodies of a plain AgentState", () => {
    const v4 = convertV3ToV4(toV3(agentModel("AgentState")))
    expect(v4.nodes).toHaveLength(1)
    expect((v4.nodes[0].data as { bodies?: Row[] }).bodies).toHaveLength(1)
  })
})

describe("orphan agent body rows (bug 3)", () => {
  const state = (id: string, x: number, y: number) => ({
    id,
    type: "AgentState",
    position: { x, y },
    width: 160,
    height: 100,
    data: { name: id, replyType: "text" },
  })
  const model = (nodes: unknown[]) => ({
    id: "t",
    version: "4.0.0",
    title: "A",
    type: "AgentDiagram",
    nodes,
    edges: [],
  })
  const body = (extra: Row) => ({
    id: "bd",
    type: "AgentStateBody",
    width: 100,
    height: 30,
    data: { name: "row", replyType: "text" },
    ...extra,
  })
  const bodiesOf = (
    out: { nodes: Array<{ id: string; data: unknown }> },
    id: string
  ) =>
    (out.nodes.find((n) => n.id === id)!.data as { bodies?: Row[] }).bodies ??
    []

  it("keeps the explicit owner even when another state is nearer", () => {
    const out = normalizeAgentBodies(
      model([
        state("far", 0, 0),
        state("near", 1000, 0),
        body({ parentId: "far", position: { x: 1010, y: 10 } }),
      ]) as never
    )
    expect(bodiesOf(out, "far")).toHaveLength(1)
    expect(bodiesOf(out, "near")).toHaveLength(0)
  })

  it("does not move an ownerless row outside every state to the nearest one", () => {
    const out = normalizeAgentBodies(
      model([
        state("a", 0, 0),
        state("b", 1000, 0),
        body({ position: { x: 600, y: 500 } }),
      ]) as never
    )
    expect(out.nodes.map((n) => n.id).sort()).toEqual(["a", "b"])
    expect(bodiesOf(out, "a")).toHaveLength(0)
    expect(bodiesOf(out, "b")).toHaveLength(0)
  })

  it("attaches an ownerless row that sits inside a state's bounds", () => {
    const out = normalizeAgentBodies(
      model([
        state("a", 0, 0),
        state("b", 1000, 0),
        body({ position: { x: 1020, y: 40 } }),
      ]) as never
    )
    expect(bodiesOf(out, "b")).toHaveLength(1)
    expect(bodiesOf(out, "a")).toHaveLength(0)
  })
})

describe("standalone UserModelAttribute (bug 4)", () => {
  it("keeps personalization, attributeId and value like the owned path", () => {
    const v3 = {
      version: "3.0.0",
      type: "UserDiagram",
      size: { width: 800, height: 600 },
      interactive: { elements: {}, relationships: {} },
      elements: {
        ua: {
          id: "ua",
          name: "age >= 18",
          type: "UserModelAttribute",
          owner: null,
          bounds: bounds(0, 0, 100, 30),
          attributeType: "int",
          attributeId: "attr-42",
          value: "18",
          personalization: { mapping: "x" },
        },
      },
      relationships: {},
      assessments: {},
    }
    const v4 = convertV3ToV4(toV3(v3))
    const d = v4.nodes[0].data as Row
    expect(d.attributeId).toBe("attr-42")
    expect(d.value).toBe("18")
    expect(d.personalization).toEqual({ mapping: "x" })
  })
})

describe("relationships of agent components moved off canvas (bug 5)", () => {
  it("warns naming each dropped relationship", () => {
    const v3 = {
      version: "3.0.0",
      type: "AgentDiagram",
      size: { width: 800, height: 600 },
      interactive: { elements: {}, relationships: {} },
      elements: {
        s1: {
          id: "s1",
          name: "S1",
          type: "AgentState",
          owner: null,
          bounds: bounds(0, 0),
        },
        llm1: {
          id: "llm1",
          name: "L",
          type: "AgentLLM",
          owner: null,
          bounds: bounds(300, 0),
        },
      },
      relationships: {
        rel1: {
          id: "rel1",
          name: "",
          type: "AgentStateTransition",
          owner: null,
          bounds: bounds(160, 50, 140, 1),
          path: [
            { x: 0, y: 0 },
            { x: 140, y: 0 },
          ],
          source: { element: "s1", direction: "Right" },
          target: { element: "llm1", direction: "Left" },
        },
      },
      assessments: {},
    }
    const warnings: string[] = []
    const v4 = convertV3ToV4(toV3(v3), { warnings })
    expect(v4.edges).toHaveLength(0)
    expect(warnings.some((w) => w.includes("rel1") && w.includes("llm1"))).toBe(
      true
    )
  })
})
