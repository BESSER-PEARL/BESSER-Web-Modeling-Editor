import { describe, it, expect } from "vitest"
import { migrateAgentDiagramV3ToV4 } from "@/utils/versionConverter"
import { convertV4ToV3Agent } from "../support/v4ToV3"
import type { AgentStateNodeProps } from "@/types"

// Develop added `ws_options_label` (the text shown with option buttons) to options replies.
const v3 = {
  version: "3.0.0",
  type: "AgentDiagram",
  size: { width: 800, height: 600 },
  interactive: { elements: {}, relationships: {} },
  assessments: {},
  relationships: {},
  elements: {
    s1: {
      id: "s1",
      name: "Ask",
      type: "AgentState",
      owner: null,
      bounds: { x: 0, y: 0, width: 240, height: 80 },
      replyType: "ws_options",
    },
    b1: {
      id: "b1",
      name: "Options: 2 option(s)",
      type: "AgentStateBody",
      owner: "s1",
      bounds: { x: 0, y: 40, width: 240, height: 30 },
      replyType: "ws_options",
      ws_options: "Yes\nNo",
      ws_options_label: "Pick one",
    },
  },
}

describe("options reply label", () => {
  it("keeps ws_options_label through v3 → v4 → v3", () => {
    const v4 = migrateAgentDiagramV3ToV4(v3 as never)
    const state = v4.nodes.find((n) => n.id === "s1")!
    const row = (state.data as unknown as AgentStateNodeProps).bodies?.[0]
    expect(row?.ws_options_label).toBe("Pick one")

    const back = convertV4ToV3Agent(v4) as unknown as {
      elements: Record<string, { ws_options_label?: string }>
    }
    expect(back.elements.b1.ws_options_label).toBe("Pick one")
  })
})
