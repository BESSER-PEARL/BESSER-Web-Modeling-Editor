/**
 * Build-time feature flags (scripts/features.mjs decides them; scripts/build.mjs bakes them in).
 * Off unless the build explicitly opted in: unbundled code (the unit tests) and a main process
 * built without `__BESSER_FEATURES__` see everything off.
 *
 * Enable the Claude Code engine in a public release only after Anthropic has approved this
 * integration (see the Agent SDK overview, authentication note), and the Codex engine only once
 * OpenAI's terms clearly allow it. Only `npm run dev:desktop` opts in by default.
 */
export interface FeatureFlags {
  /** "Claude Code (your installed CLI)" as the assistant engine. */
  claudeCodeProvider: boolean;
  /** "Codex (your installed CLI)" as the assistant engine. */
  codexProvider: boolean;
}

declare const __BESSER_FEATURES__: FeatureFlags | undefined;

export const DEFAULT_FEATURES: FeatureFlags = Object.freeze({ claudeCodeProvider: false, codexProvider: false });

export const FEATURES: FeatureFlags =
  typeof __BESSER_FEATURES__ === 'object' && __BESSER_FEATURES__ !== null
    ? { ...DEFAULT_FEATURES, ...__BESSER_FEATURES__ }
    : DEFAULT_FEATURES;

/** For the startup log: which assistant engines this build offers. */
export function describeEngines(features: FeatureFlags): string {
  const cli = [features.claudeCodeProvider && 'Claude Code CLI', features.codexProvider && 'Codex CLI'].filter(Boolean);
  return `Assistant engines in this build: API key${cli.length ? `, ${cli.join(', ')}` : ' only (CLI engines off)'}.`;
}
