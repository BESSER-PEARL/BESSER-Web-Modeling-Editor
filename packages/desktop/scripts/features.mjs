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
// Default: OFF in every build, development or release; an unbaked main process (src/shared/
// features.ts) is off too. Only an explicit 1 (true/on/yes) in the variable turns an engine on.
// `npm run dev:desktop` (scripts/dev.mjs) opts in for development via withDevEngines(); `npm run
// build`, `npm run dist`, electron-builder and desktop-release.yml never do. Every build prints
// which engines it bakes in, and the app logs them at startup.

export const FEATURE_FLAGS = {
  claudeCodeProvider: 'BESSER_ENABLE_CLAUDE_CODE_PROVIDER',
  codexProvider: 'BESSER_ENABLE_CODEX_PROVIDER',
};

const ON = ['1', 'true', 'on', 'yes'];

/** Whether this is a release build: `--release` on the command line or BESSER_DESKTOP_RELEASE=1. */
export function isReleaseBuild(argv, env) {
  return argv.includes('--release') || ON.includes(String(env.BESSER_DESKTOP_RELEASE ?? '').trim().toLowerCase());
}

/** The flags for a build: on only where the variable explicitly says so. */
export function resolveFeatureFlags(env) {
  const flags = {};
  for (const [flag, variable] of Object.entries(FEATURE_FLAGS)) {
    flags[flag] = ON.includes(String(env[variable] ?? '').trim().toLowerCase());
  }
  return flags;
}

/**
 * The development opt-in (`npm run dev:desktop` only): both engines on, unless the variable is
 * already set (an explicit 0 still turns one off).
 */
export function withDevEngines(env) {
  const out = { ...env };
  for (const variable of Object.values(FEATURE_FLAGS)) {
    if (String(out[variable] ?? '').trim() === '') out[variable] = '1';
  }
  return out;
}

/** One line for the build log: which assistant engines this build offers. */
export function describeFeatureFlags(flags, { release }) {
  const on = Object.entries(flags).filter(([, value]) => value).map(([flag]) => FEATURE_FLAGS[flag]);
  return (
    `${release ? 'release' : 'development'} build, assistant engines: API key` +
    (on.length ? `, CLI engines ENABLED by ${on.join(', ')}` : ' only (CLI engines off)')
  );
}
