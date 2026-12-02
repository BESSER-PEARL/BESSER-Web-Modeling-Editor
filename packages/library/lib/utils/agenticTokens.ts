/**
 * Agentic-swarm token vocabulary for the Component and Deployment diagrams.
 *
 * These strings are the `.value` strings of the BESSER metamodel enums in
 * `besser/BUML/metamodel/uml_component/agentic.py` (AgentCategory,
 * AgenticEdgeKind). The BESSER converter keys on the `stereotype` string, so
 * this module is the WME-side mirror of that contract. Agentic-ness is
 * derived from the stereotype, never stored as a typed field.
 */

/** Stereotype suggestions shared by the Component and Deployment component popovers. */
export const AGENT_CATEGORY_TOKENS = ["solution", "supervision"] as const
export const CAPABILITY_TOKENS = ["skill", "tool", "llm", "db", "rag"] as const
export const LOCALITY_TOKENS = ["local", "external", "hybrid"] as const

export const COMPONENT_STEREOTYPE_PRESETS: readonly string[] = [
  ...AGENT_CATEGORY_TOKENS,
  ...CAPABILITY_TOKENS,
  ...LOCALITY_TOKENS,
]

/** The agent glyph on Deployment components follows the role suggestions. */
export function hasAgentRolePreset(stereotype?: string): boolean {
  const tokens = (stereotype ?? "").toLowerCase().split(/[,\s]+/)
  return AGENT_CATEGORY_TOKENS.some((role) => tokens.includes(role))
}

export const DEFAULT_COMPONENT_AGENT_ROLE = AGENT_CATEGORY_TOKENS[0]
/** consensus and collaboration are BESSER AgentCategory values that are read but not offered as presets. */
export type ComponentAgentRole =
  | (typeof AGENT_CATEGORY_TOKENS)[number]
  | "consensus"
  | "collaboration"
  | "none"

export const AGENTIC_EDGE_KIND_TOKENS = [
  "knows",
  "uses",
  "supervises",
  "submits",
  "collaborates",
] as const
export type ComponentEdgeKind = (typeof AGENTIC_EDGE_KIND_TOKENS)[number]
export const COMPONENT_EDGE_STEREOTYPE_PRESETS: readonly string[] = AGENTIC_EDGE_KIND_TOKENS

/** A ComponentDependency's required/provided interface pair (`edge.data.interfaceBinding`). */
export type InterfaceBinding = { required: string; provided: string }
/** Direction of a `collaborates` dependency; legacy collaborations omit it and are reciprocal. */
export type CollaborationDirection = "directed" | "reciprocal"

/** Mirrors the BESSER converter's token splitting. */
export function stereotypeTokens(stereotype?: string): string[] {
  if (typeof stereotype !== "string") return []
  return stereotype
    .toLowerCase()
    .split(/[,\s]+/)
    .map((token) => token.replace(/^[«»"']+|[«»"']+$/g, ""))
    .filter(Boolean)
}

const roles: readonly ComponentAgentRole[] = [
  ...AGENT_CATEGORY_TOKENS,
  "consensus",
  "collaboration",
  "none",
]

export function getComponentAgentRole(stereotype?: string): ComponentAgentRole | undefined {
  const tokens = stereotypeTokens(stereotype)
  if (CAPABILITY_TOKENS.some((token) => tokens.includes(token))) return undefined
  return roles.find((role) => tokens.includes(role))
}

export function isAgentStereotype(stereotype?: string): boolean {
  return getComponentAgentRole(stereotype) !== undefined
}

export function getComponentEdgeKind(stereotype?: string): ComponentEdgeKind | undefined {
  const tokens = stereotypeTokens(stereotype)
  return AGENTIC_EDGE_KIND_TOKENS.find((kind) => tokens.includes(kind))
}

/** Dependency kinds an older modeling agent or editor wrote. */
export const RETIRED_EDGE_KIND_TOKENS = [
  "has",
  "delegates",
  "revises",
  "granted",
  "implements",
] as const
export type RetiredEdgeKind = (typeof RETIRED_EDGE_KIND_TOKENS)[number]

export function getRetiredEdgeKind(stereotype?: string): RetiredEdgeKind | undefined {
  if (getComponentEdgeKind(stereotype)) return undefined
  const tokens = stereotypeTokens(stereotype)
  return RETIRED_EDGE_KIND_TOKENS.find((kind) => tokens.includes(kind))
}

/**
 * The kind a retired token became when the endpoint stereotypes fit it: has -> knows (agent to skill),
 * revises -> submits, delegates -> supervises. Undefined otherwise, including granted and implements.
 */
export function retiredEdgeKindSuccessor(
  retired: RetiredEdgeKind,
  source?: string,
  target?: string,
  distinct = true
): ComponentEdgeKind | undefined {
  const sourceRole = getComponentAgentRole(source)
  const targetRole = getComponentAgentRole(target)
  const capabilities: readonly string[] = CAPABILITY_TOKENS
  switch (retired) {
    case "has":
      return sourceRole &&
        stereotypeTokens(target).find((token) => capabilities.includes(token)) === "skill"
        ? "knows"
        : undefined
    case "revises":
      return isValidComponentRoleEdge("submits", sourceRole, targetRole, distinct)
        ? "submits"
        : undefined
    case "delegates":
      return isValidComponentRoleEdge("supervises", sourceRole, targetRole, distinct)
        ? "supervises"
        : undefined
    default:
      return undefined
  }
}

export function isAgenticEdgeStereotype(stereotype?: string): boolean {
  return getComponentEdgeKind(stereotype) !== undefined
}

export function getCollaborationDirection({
  stereotype,
  collaborationDirection,
}: {
  stereotype?: string
  collaborationDirection?: CollaborationDirection
}): CollaborationDirection | undefined {
  if (getComponentEdgeKind(stereotype) === "collaborates") {
    return collaborationDirection === undefined ? "reciprocal" : collaborationDirection
  }
  return undefined
}

export function isValidComponentRoleEdge(
  kind: ComponentEdgeKind | undefined,
  source: ComponentAgentRole | undefined,
  target: ComponentAgentRole | undefined,
  distinct = true
): boolean {
  switch (kind) {
    case "supervises":
      return source === "supervision" && target === "solution"
    case "submits":
      return source === "solution" && target === "supervision"
    case "collaborates":
      return distinct && source !== undefined && source === target
    default:
      return true
  }
}
