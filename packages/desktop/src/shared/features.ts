/**
 * Build-time feature flags (scripts/features.mjs decides them; scripts/build.mjs bakes them in).
 * Unbundled code (the unit tests) sees the development defaults: everything on.
 *
 * Enable the Claude Code engine in a public release only after Anthropic has approved this
 * integration (see the Agent SDK overview, authentication note), and the Codex engine only once
 * OpenAI's terms clearly allow it. Both are off in release builds by default.
 */
export interface FeatureFlags {
  /** "Claude Code (your installed CLI)" as the assistant engine. */
  claudeCodeProvider: boolean;
  /** "Codex (your installed CLI)" as the assistant engine. */
  codexProvider: boolean;
}

declare const __BESSER_FEATURES__: FeatureFlags | undefined;

export const DEVELOPMENT_FEATURES: FeatureFlags = Object.freeze({ claudeCodeProvider: true, codexProvider: true });

export const FEATURES: FeatureFlags =
  typeof __BESSER_FEATURES__ === 'object' && __BESSER_FEATURES__ !== null ? __BESSER_FEATURES__ : DEVELOPMENT_FEATURES;
