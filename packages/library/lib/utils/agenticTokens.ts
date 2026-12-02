/**
 * Stereotype vocabulary of the Component diagram's agentic profile.
 *
 * These strings are the `.value` strings of the BESSER metamodel enums in
 * `besser/BUML/metamodel/uml_component/agentic.py` (AgentCategory, the
 * capability kinds, Locality). The BESSER converter keys entirely on the
 * `stereotype` string, so this module is the editor-side mirror of that
 * contract. The dependency kinds and the role rules are in `componentTokens.ts`.
 */

/** Stereotype suggestions shared by the Component and Deployment component popups. */
export const AGENT_CATEGORY_TOKENS = ["solution", "supervision"] as const
export const CAPABILITY_TOKENS = ["skill", "tool", "llm", "db", "rag"] as const
export const LOCALITY_TOKENS = ["local", "external", "hybrid"] as const

/** Suggestions offered in the Component element stereotype field. */
export const COMPONENT_STEREOTYPE_PRESETS: readonly string[] = [
  ...AGENT_CATEGORY_TOKENS,
  ...CAPABILITY_TOKENS,
  ...LOCALITY_TOKENS,
]

/** The agent glyph on Deployment components follows the existing role suggestions. */
export function hasAgentRolePreset(stereotype?: string): boolean {
  const tokens = (stereotype ?? "").toLowerCase().split(/[,\s]+/)
  return AGENT_CATEGORY_TOKENS.some((role) => tokens.includes(role))
}
