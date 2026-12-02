/**
 * The agentic profile of Component dependencies: the dependency kinds BESSER's
 * `AgenticEdgeKind` defines, which endpoint roles each kind allows, the kinds an
 * older modeling agent or editor wrote, and the collaboration direction.
 *
 * A dependency's kind, like a component's role, is derived from its free-text
 * `stereotype`; `interfaceBinding` (a `knows` / `uses` dependency) and
 * `collaborationDirection` (a `collaborates` one) are their own `data` fields.
 */
import { AGENT_CATEGORY_TOKENS, CAPABILITY_TOKENS } from "./agenticTokens"

/** The required and provided `componentInterface` node ids a `knows` / `uses` dependency is bound through. */
export type InterfaceBinding = { required: string; provided: string }
/** A `collaborates` dependency's direction; legacy collaborations omit it and are reciprocal. */
export type CollaborationDirection = "directed" | "reciprocal"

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
/** Suggestions offered in the ComponentDependency stereotype field. */
export const COMPONENT_EDGE_STEREOTYPE_PRESETS: readonly string[] =
  AGENTIC_EDGE_KIND_TOKENS

/** Split a free-text stereotype into lowercase tokens; mirrors the BESSER converter's token splitting. */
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

/** The agent role a component's stereotype names; undefined for a capability or a plain component. */
export function getComponentAgentRole(
  stereotype?: string
): ComponentAgentRole | undefined {
  const tokens = stereotypeTokens(stereotype)
  if (CAPABILITY_TOKENS.some((token) => tokens.includes(token)))
    return undefined
  return roles.find((role) => tokens.includes(role))
}

/** True when the stereotype makes the component an agent (it would convert to an `AgenticComponent`). */
export function isAgentStereotype(stereotype?: string): boolean {
  return getComponentAgentRole(stereotype) !== undefined
}

export function getComponentEdgeKind(
  stereotype?: string
): ComponentEdgeKind | undefined {
  const tokens = stereotypeTokens(stereotype)
  return AGENTIC_EDGE_KIND_TOKENS.find((kind) => tokens.includes(kind))
}

/** True when the stereotype names an agentic dependency kind (the dependency is an `AgenticEdge`). */
export function isAgenticEdgeStereotype(stereotype?: string): boolean {
  return getComponentEdgeKind(stereotype) !== undefined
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

export function getRetiredEdgeKind(
  stereotype?: string
): RetiredEdgeKind | undefined {
  if (getComponentEdgeKind(stereotype)) return undefined
  const tokens = stereotypeTokens(stereotype)
  return RETIRED_EDGE_KIND_TOKENS.find((kind) => tokens.includes(kind))
}

/**
 * Whether a dependency of `kind` may connect components of these roles: `supervises` goes from a
 * supervision to a solution agent, `submits` back, and `collaborates` joins two distinct agents of
 * the same role. Any other kind (or none) fits any roles.
 */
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
        stereotypeTokens(target).find((token) =>
          capabilities.includes(token)
        ) === "skill"
        ? "knows"
        : undefined
    case "revises":
      return isValidComponentRoleEdge(
        "submits",
        sourceRole,
        targetRole,
        distinct
      )
        ? "submits"
        : undefined
    case "delegates":
      return isValidComponentRoleEdge(
        "supervises",
        sourceRole,
        targetRole,
        distinct
      )
        ? "supervises"
        : undefined
    default:
      return undefined
  }
}

/** A `collaborates` dependency's direction (reciprocal when unset); undefined for any other kind. */
export function getCollaborationDirection({
  stereotype,
  collaborationDirection,
}: {
  stereotype?: string
  collaborationDirection?: CollaborationDirection
}): CollaborationDirection | undefined {
  if (getComponentEdgeKind(stereotype) === "collaborates") {
    return collaborationDirection === undefined
      ? "reciprocal"
      : collaborationDirection
  }
  return undefined
}
