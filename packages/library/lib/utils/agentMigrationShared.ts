// Agent helpers shared by the v3 -> v4 migrator (versionConverter.ts) and the
// test-only v4 -> v3 converter (tests/support/v4ToV3.ts). Not re-exported from
// the package index.
import { BesserEdge, BesserNode, UMLModel } from "../typings"

/**
 * smart-gen session-data-flow / GUI-reply fields of an AgentState body row
 * (v3 `AgentStateMember`). Carried verbatim in both migration directions —
 * v4 rows use the same field names (see the v4 spec, AgentDiagram).
 */
export const AGENT_ROW_PASSTHROUGH_FIELDS = [
  "actionType",
  "inputPromptMode",
  "customInputPrompt",
  "customInputPromptUseSessionVars",
  "systemPromptUseSessionVars",
  "promptUseSessionVars",
  "storeInSession",
  "useSessionVars",
  "systemMessagePrefixUseSessionVars",
  "sendReply",
  "guiId",
] as const

export const pickAgentRowPassthrough = (
  row: Record<string, unknown>
): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const key of AGENT_ROW_PASSTHROUGH_FIELDS) {
    if (row[key] !== undefined) out[key] = row[key]
  }
  return out
}

/**
 * The agent's entry state is drawn as on the state machine canvas: a
 * `StateInitialNode` marker wired to the state by an
 * `AgentStateTransitionInit` edge. Older v4 models (and the backend's
 * B-UML import) flag the state with `data.initial` instead; turn the first
 * flagged state without a marker into marker + init edge and drop the flag.
 *
 * Gated to `AgentDiagram`; idempotent (a model without the flag is
 * returned by reference).
 */
export function normalizeAgentInitialMarker(model: UMLModel): UMLModel {
  if (model.type !== "AgentDiagram") return model
  const flagged = model.nodes.filter(
    (n) =>
      n.type === "AgentState" &&
      (n.data as { initial?: boolean } | undefined)?.initial !== undefined
  )
  if (flagged.length === 0) return model

  const markerIds = new Set(
    model.nodes.filter((n) => n.type === "StateInitialNode").map((n) => n.id)
  )
  const hasMarker = model.edges.some(
    (e) => e.type === "AgentStateTransitionInit" || markerIds.has(e.source)
  )
  const initialState = flagged.find(
    (n) => (n.data as { initial?: boolean }).initial === true
  )

  const nodes = model.nodes.map((n) => {
    if (!flagged.includes(n)) return n
    const { initial: _initial, ...data } = n.data as Record<string, unknown>
    return { ...n, data } as BesserNode
  })
  const edges = [...model.edges]
  if (initialState && !hasMarker) {
    const markerId = `${initialState.id}__initial`
    const stateHeight = initialState.height ?? initialState.measured?.height ?? 100
    nodes.push({
      id: markerId,
      type: "StateInitialNode",
      position: {
        x: initialState.position.x - 120,
        y: initialState.position.y + stateHeight / 2 - 22.5,
      },
      width: 45,
      height: 45,
      measured: { width: 45, height: 45 },
      data: { name: "" },
    } as BesserNode)
    edges.push({
      id: `${initialState.id}__initial-edge`,
      type: "AgentStateTransitionInit",
      source: markerId,
      target: initialState.id,
      sourceHandle: "right",
      targetHandle: "left",
      data: { params: {}, points: [] },
    } as BesserEdge)
  }
  return { ...model, nodes, edges }
}
