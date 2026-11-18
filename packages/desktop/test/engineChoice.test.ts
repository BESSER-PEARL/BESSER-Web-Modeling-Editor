import { describe, expect, it } from 'vitest';

import { EngineDetector, applyEngineEnv, engineAllowed, requestedEngine } from '../src/engines/engineChoice';
import { agentEnv, type BundledRuntime } from '../src/backend/bundledRuntime';
import { assistantNotice } from '../src/backend/modes';
import type { EngineStatus } from '../src/shared/contract';
import { DEVELOPMENT_FEATURES, FEATURES } from '../src/shared/features';
// @ts-expect-error -- plain ESM build script without type declarations
import { isReleaseBuild, resolveFeatureFlags } from '../scripts/features.mjs';

const status = (patch: Partial<EngineStatus> = {}): EngineStatus => ({
  engine: 'claude-code',
  label: 'Claude Code (your installed CLI)',
  state: 'ready',
  path: '/home/u/.local/bin/claude',
  message: 'ok',
  signInCommand: 'claude auth login',
  checkedAt: '1970-01-01T00:00:00.000Z',
  ...patch,
});

const RUNTIME: BundledRuntime = {
  dir: '/rt',
  python: '/rt/python/bin/python3',
  pythonVersion: '3.11.14',
  backendSite: '/rt/sites/backend',
  agent: { site: '/rt/sites/agent', dir: '/rt/agent', nltkData: null },
  tensorflow: false,
};

describe('feature flags', () => {
  it('on for development builds, off for release builds, an explicit value wins', () => {
    expect(resolveFeatureFlags({}, { release: false })).toEqual({ claudeCodeProvider: true, codexProvider: true });
    expect(resolveFeatureFlags({}, { release: true })).toEqual({ claudeCodeProvider: false, codexProvider: false });
    expect(resolveFeatureFlags({ BESSER_ENABLE_CODEX_PROVIDER: '1' }, { release: true })).toEqual({
      claudeCodeProvider: false,
      codexProvider: true,
    });
    expect(resolveFeatureFlags({ BESSER_ENABLE_CLAUDE_CODE_PROVIDER: 'off' }, { release: false }).claudeCodeProvider).toBe(false);
    expect(isReleaseBuild(['node', 'build.mjs', '--release'], {})).toBe(true);
    expect(isReleaseBuild(['node', 'build.mjs'], { BESSER_DESKTOP_RELEASE: '1' })).toBe(true);
    expect(isReleaseBuild(['node', 'build.mjs'], {})).toBe(false);
  });

  it('unbundled code sees the development defaults', () => {
    expect(FEATURES).toEqual(DEVELOPMENT_FEATURES);
  });

  it('an engine the build does not offer falls back to the API key', () => {
    const off = { claudeCodeProvider: false, codexProvider: true };
    expect(engineAllowed('claude-code', off)).toBe(false);
    expect(requestedEngine({ assistantEngine: 'claude-code' }, off)).toBe('api-key');
    expect(requestedEngine({ assistantEngine: 'codex' }, off)).toBe('codex');
  });
});

describe('the agent environment for an engine', () => {
  it('a CLI engine: provider, its feature flag, the path, the model, the CLI dir on PATH; no key', () => {
    const base = {
      PATH: '/usr/bin',
      HOME: '/home/u',
      CLAUDE_CONFIG_DIR: '/home/u/.claude-work',
      ANTHROPIC_API_KEY: 'user-shell-key',
      OPENAI_API_KEY: 'other',
    };
    const env = agentEnv({
      base,
      runtime: RUNTIME,
      dataDir: '/data/agent',
      key: { provider: 'openai', key: 'sk-settings' },
      engine: { engine: 'claude-code', status: status(), model: 'my-model' },
      platform: 'linux',
    });
    expect(env).toMatchObject({
      BESSER_LLM_PROVIDER: 'claude-code',
      BESSER_ENABLE_CLAUDE_CODE_PROVIDER: '1',
      BESSER_LLM_CLI_PATH: '/home/u/.local/bin/claude',
      BESSER_LLM_MODEL: 'my-model',
      PATH: '/home/u/.local/bin:/usr/bin',
      // The user's own config stays where they put it.
      HOME: '/home/u',
      CLAUDE_CONFIG_DIR: '/home/u/.claude-work',
      // Their shell key reaches only the CLI; the agent itself never sees it.
      BESSER_CLI_ENV_ANTHROPIC_API_KEY: 'user-shell-key',
      BESSER_CLI_ENV_XDG_CACHE_HOME: '/home/u/.cache',
    });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.BESSER_CLI_ENV_OPENAI_API_KEY).toBeUndefined();
    expect(env.BESSER_ENABLE_CODEX_PROVIDER).toBeUndefined();
    expect(env.BESSER_DESKTOP_LLM_KEY).toBeUndefined();
  });

  it('the API key engine: as before, and stale engine variables are cleared', () => {
    const env = agentEnv({
      base: { BESSER_LLM_PROVIDER: 'codex', BESSER_ENABLE_CODEX_PROVIDER: '1', BESSER_CLI_ENV_X: 'y' },
      runtime: RUNTIME,
      dataDir: '/d',
      key: { provider: 'openai', key: 'sk-1' },
      engine: { engine: 'api-key' },
    });
    expect(env).toMatchObject({ BESSER_DESKTOP_LLM_KEY: 'sk-1' });
    expect(env.BESSER_LLM_PROVIDER).toBeUndefined();
    expect(env.BESSER_ENABLE_CODEX_PROVIDER).toBeUndefined();
    expect(env.BESSER_CLI_ENV_X).toBeUndefined();
  });

  it('Windows: the Path variable, ; separators and no XDG default', () => {
    const env: NodeJS.ProcessEnv = { Path: 'C:\\Windows' };
    applyEngineEnv(
      env,
      { Path: 'C:\\Windows' },
      { engine: 'codex', status: status({ engine: 'codex', path: 'C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd' }) },
      'win32',
    );
    expect(env.Path).toBe('C:\\Users\\u\\AppData\\Roaming\\npm;C:\\Windows');
    expect(env.BESSER_LLM_PROVIDER).toBe('codex');
    expect(env.BESSER_ENABLE_CODEX_PROVIDER).toBe('1');
    expect(env.BESSER_CLI_ENV_XDG_CACHE_HOME).toBeUndefined();
  });
});

describe('assistant notice per engine', () => {
  it('a ready CLI needs no key and shows no notice', () => {
    expect(assistantNotice({ agent: 'bundled', keyConfigured: false, engine: status() })).toEqual({});
  });
  it('not signed in: the command to run', () => {
    const notice = assistantNotice({ agent: 'bundled', keyConfigured: false, engine: status({ state: 'needs-sign-in' }) });
    expect(notice.assistantNotice).toContain('`claude auth login`');
    expect(notice.canUseHostedAssistant).toBe(true);
  });
  it('not installed', () => {
    const notice = assistantNotice({ agent: 'bundled', keyConfigured: true, engine: status({ state: 'not-installed' }) });
    expect(notice.assistantNotice).toMatch(/not found on this computer/);
  });
});

describe('EngineDetector', () => {
  it('detects only what the build offers and remembers it', async () => {
    const seen: string[] = [];
    const detector = new EngineDetector({
      features: { claudeCodeProvider: true, codexProvider: false },
      detect: { platform: 'linux', env: {}, home: '/h' },
      detectEngine: async (engine, options) => {
        seen.push(`${engine}:${options.enabled}`);
        return status({ engine });
      },
    });
    expect((await detector.statuses()).map((s) => s.engine)).toEqual(['claude-code']);
    await detector.statuses();
    expect(seen).toEqual(['claude-code:true']);
    await detector.refresh();
    expect(seen).toHaveLength(2);
    expect(await detector.choose({ assistantEngine: 'codex', claudeCodeModel: '', codexModel: 'm' })).toEqual({ engine: 'api-key' });
    expect(await detector.choose({ assistantEngine: 'claude-code', claudeCodeModel: ' x ', codexModel: '' })).toMatchObject({
      engine: 'claude-code',
      model: 'x',
      status: { engine: 'claude-code' },
    });
  });
});
