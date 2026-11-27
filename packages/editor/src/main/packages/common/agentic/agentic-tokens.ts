/** Stereotype suggestions shared by the Component and Deployment component popups. */
export const AGENT_CATEGORY_TOKENS = ['solution', 'supervision'] as const;
export const CAPABILITY_TOKENS = ['skill', 'tool', 'llm', 'db', 'rag'] as const;
export const LOCALITY_TOKENS = ['local', 'external', 'hybrid'] as const;

export const COMPONENT_STEREOTYPE_PRESETS: readonly string[] = [
  ...AGENT_CATEGORY_TOKENS,
  ...CAPABILITY_TOKENS,
  ...LOCALITY_TOKENS,
];

/** The agent glyph on Deployment components follows the existing role suggestions. */
export function hasAgentRolePreset(stereotype?: string): boolean {
  const tokens = (stereotype ?? '').toLowerCase().split(/[,\s]+/);
  return AGENT_CATEGORY_TOKENS.some((role) => tokens.includes(role));
}
