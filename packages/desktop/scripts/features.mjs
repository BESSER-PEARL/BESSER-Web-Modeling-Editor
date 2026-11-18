// Build-time feature flags of the desktop app, baked into the main process by scripts/build.mjs
// (Vite `define` → `__BESSER_FEATURES__`, read by src/shared/features.ts).
//
// ┌────────────────────────────────────────────────────────────────────────────────────────┐
// │ BESSER_ENABLE_CLAUDE_CODE_PROVIDER: the "Claude Code (your installed CLI)" engine.     │
// │   Enable in a public release only after Anthropic has approved this integration (see   │
// │   the Agent SDK overview, authentication note: "Unless previously approved, Anthropic  │
// │   does not allow third party developers to offer claude.ai login or rate limits for    │
// │   their products ...").                                                                │
// │ BESSER_ENABLE_CODEX_PROVIDER: the "Codex (your installed CLI)" engine.                 │
// │   Enable in a public release only once OpenAI's terms clearly allow a third-party app  │
// │   to drive the user's Codex CLI on their ChatGPT sign-in (OpenAI recommends API keys   │
// │   for programmatic Codex use; see deliverables/agent-cli/HANDOFF.md).                  │
// └────────────────────────────────────────────────────────────────────────────────────────┘
//
// Default: ON for development builds (`npm run build`, `npm run dev`), OFF for release builds
// (`npm run dist`, `build.mjs --release`, or BESSER_DESKTOP_RELEASE=1 as in desktop-release.yml).
// An explicit 1/0 (true/false, on/off, yes/no) in the variable always wins.

export const FEATURE_FLAGS = {
  claudeCodeProvider: 'BESSER_ENABLE_CLAUDE_CODE_PROVIDER',
  codexProvider: 'BESSER_ENABLE_CODEX_PROVIDER',
};

const ON = ['1', 'true', 'on', 'yes'];
const OFF = ['0', 'false', 'off', 'no'];

/** Whether this is a release build: `--release` on the command line or BESSER_DESKTOP_RELEASE=1. */
export function isReleaseBuild(argv, env) {
  return argv.includes('--release') || ON.includes(String(env.BESSER_DESKTOP_RELEASE ?? '').trim().toLowerCase());
}

/** The flags for a build: each variable's explicit value, else on for development, off for release. */
export function resolveFeatureFlags(env, { release }) {
  const flags = {};
  for (const [flag, variable] of Object.entries(FEATURE_FLAGS)) {
    const value = String(env[variable] ?? '').trim().toLowerCase();
    flags[flag] = ON.includes(value) ? true : OFF.includes(value) ? false : !release;
  }
  return flags;
}
