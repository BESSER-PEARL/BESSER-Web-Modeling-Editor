import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  EngineDetector,
  applyBackendEngineEnv,
  applyEngineEnv,
  engineAllowed,
  requestedEngine,
} from '../src/engines/engineChoice';
import { agentEnv, type BundledRuntime } from '../src/backend/bundledRuntime';
import { assistantNotice } from '../src/backend/modes';
import type { EngineStatus } from '../src/shared/contract';
import { DEFAULT_FEATURES, describeEngines, FEATURES } from '../src/shared/features';
// @ts-expect-error -- plain ESM build script without type declarations
import { describeFeatureFlags, isReleaseBuild, resolveFeatureFlags, withDevEngines } from '../scripts/features.mjs';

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
};

describe('feature flags', () => {
  it('off in every build unless the variable explicitly turns an engine on', () => {
    expect(resolveFeatureFlags({})).toEqual({ claudeCodeProvider: false, codexProvider: false });
    expect(resolveFeatureFlags({ BESSER_ENABLE_CLAUDE_CODE_PROVIDER: '', BESSER_ENABLE_CODEX_PROVIDER: 'maybe' })).toEqual({
      claudeCodeProvider: false,
      codexProvider: false,
    });
    expect(resolveFeatureFlags({ BESSER_ENABLE_CODEX_PROVIDER: '1' })).toEqual({ claudeCodeProvider: false, codexProvider: true });
    expect(resolveFeatureFlags({ BESSER_ENABLE_CLAUDE_CODE_PROVIDER: ' Yes ' }).claudeCodeProvider).toBe(true);
    expect(resolveFeatureFlags({ BESSER_ENABLE_CLAUDE_CODE_PROVIDER: 'off' }).claudeCodeProvider).toBe(false);
    expect(isReleaseBuild(['node', 'build.mjs', '--release'], {})).toBe(true);
    expect(isReleaseBuild(['node', 'build.mjs'], { BESSER_DESKTOP_RELEASE: '1' })).toBe(true);
    expect(isReleaseBuild(['node', 'build.mjs'], {})).toBe(false);
  });

  it('only the dev launcher opts in, and an explicit 0 still wins there', () => {
    expect(resolveFeatureFlags(withDevEngines({}))).toEqual({ claudeCodeProvider: true, codexProvider: true });
    expect(resolveFeatureFlags(withDevEngines({ BESSER_ENABLE_CODEX_PROVIDER: '0' }))).toEqual({
      claudeCodeProvider: true,
      codexProvider: false,
    });
    const env = { PATH: '/usr/bin' };
    withDevEngines(env);
    expect(env).toEqual({ PATH: '/usr/bin' });
  });

  it('the dev launcher is the only script that opts in', () => {
    const scripts = path.join(__dirname, '..', 'scripts');
    const users = fs.readdirSync(scripts).filter((name) => /withDevEngines\(/.test(fs.readFileSync(path.join(scripts, name), 'utf8')));
    expect(users.sort()).toEqual(['dev.mjs', 'features.mjs']);
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    for (const script of Object.values<string>(pkg.scripts)) expect(script).not.toMatch(/BESSER_ENABLE_/);
  });

  it('every build says which engines it bakes in', () => {
    expect(describeFeatureFlags({ claudeCodeProvider: false, codexProvider: false }, { release: true })).toBe(
      'release build, assistant engines: API key only (CLI engines off)',
    );
    expect(describeFeatureFlags({ claudeCodeProvider: true, codexProvider: false }, { release: false })).toBe(
      'development build, assistant engines: API key, CLI engines ENABLED by BESSER_ENABLE_CLAUDE_CODE_PROVIDER',
    );
    expect(describeEngines({ claudeCodeProvider: false, codexProvider: false })).toBe(
      'Assistant engines in this build: API key only (CLI engines off).',
    );
    expect(describeEngines({ claudeCodeProvider: true, codexProvider: true })).toBe(
      'Assistant engines in this build: API key, Claude Code CLI, Codex CLI.',
    );
  });

  it('unbundled code (no baked flags) sees everything off', () => {
    expect(FEATURES).toEqual(DEFAULT_FEATURES);
    expect(DEFAULT_FEATURES).toEqual({ claudeCodeProvider: false, codexProvider: false });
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

describe('the backend environment for an engine (code generation)', () => {
  const base = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    ANTHROPIC_API_KEY: 'user-shell-key',
    CLAUDE_CONFIG_DIR: '/home/u/.claude-work',
  };

  it('Claude Code: the same variables the agent gets, so the backend offers the local engine', () => {
    const env: NodeJS.ProcessEnv = { ...base };
    applyBackendEngineEnv(
      env,
      base,
      { engine: 'claude-code', status: status(), model: 'my-model', configDir: '/home/u/.claude-alt' },
      'linux',
    );
    expect(env).toMatchObject({
      BESSER_LLM_PROVIDER: 'claude-code',
      BESSER_ENABLE_CLAUDE_CODE_PROVIDER: '1',
      BESSER_LLM_CLI_PATH: '/home/u/.local/bin/claude',
      BESSER_LLM_MODEL: 'my-model',
      PATH: '/home/u/.local/bin:/usr/bin',
      BESSER_CLI_ENV_ANTHROPIC_API_KEY: 'user-shell-key',
      BESSER_CLI_ENV_CLAUDE_CONFIG_DIR: '/home/u/.claude-alt',
      HOME: '/home/u',
    });
    expect(env.BESSER_ENABLE_CODEX_PROVIDER).toBeUndefined();
  });

  it('Codex: nothing, the backend has no Codex provider', () => {
    const env: NodeJS.ProcessEnv = { ...base };
    applyBackendEngineEnv(env, base, { engine: 'codex', status: status({ engine: 'codex', path: '/usr/local/bin/codex' }) }, 'linux');
    expect(env).toEqual(base);
  });

  it('API key, or no choice: inherited engine variables are cleared', () => {
    const inherited = {
      ...base,
      BESSER_LLM_PROVIDER: 'claude-code',
      BESSER_ENABLE_CLAUDE_CODE_PROVIDER: '1',
      BESSER_LLM_CLI_PATH: '/x/claude',
      BESSER_CLI_ENV_ANTHROPIC_API_KEY: 'k',
    };
    for (const choice of [{ engine: 'api-key' as const }, null]) {
      const env: NodeJS.ProcessEnv = { ...inherited };
      applyBackendEngineEnv(env, inherited, choice, 'linux');
      expect(env).toEqual(base);
    }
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

describe('the CLI configuration directory from Settings', () => {
  it('detects with it and hands it to the CLI only', async () => {
    const envs: NodeJS.ProcessEnv[] = [];
    const dirs = { claudeConfigDir: '/Users/u/.claude-work', codexHome: '' };
    const detector = new EngineDetector({
      features: { claudeCodeProvider: true, codexProvider: true },
      detect: { platform: 'darwin', env: { HOME: '/Users/u' }, home: '/Users/u' },
      configDirs: () => dirs,
      detectEngine: async (engine, options) => {
        envs.push(options.env);
        return status({ engine });
      },
    });
    await detector.refresh();
    expect(envs.find((e) => e.CLAUDE_CONFIG_DIR)?.CLAUDE_CONFIG_DIR).toBe('/Users/u/.claude-work');
    expect(envs.some((e) => 'CODEX_HOME' in e)).toBe(false);

    const choice = await detector.choose({ assistantEngine: 'claude-code', claudeCodeModel: '', codexModel: '', ...dirs });
    expect(choice.configDir).toBe('/Users/u/.claude-work');
    const env: NodeJS.ProcessEnv = { CLAUDE_CONFIG_DIR: '/from/the/app/env' };
    applyEngineEnv(env, env, choice, 'darwin');
    expect(env.BESSER_CLI_ENV_CLAUDE_CONFIG_DIR).toBe('/Users/u/.claude-work');
    // The agent's own variable is left as it was; the agent forwards the prefixed one to the CLI.
    expect(env.CLAUDE_CONFIG_DIR).toBe('/from/the/app/env');

    const codex = await detector.choose({ assistantEngine: 'codex', claudeCodeModel: '', codexModel: '', codexHome: '/h/.codex2', claudeConfigDir: '' });
    const env2: NodeJS.ProcessEnv = {};
    applyEngineEnv(env2, {}, codex, 'linux');
    expect(env2.BESSER_CLI_ENV_CODEX_HOME).toBe('/h/.codex2');
    expect(env2.BESSER_CLI_ENV_CLAUDE_CONFIG_DIR).toBeUndefined();
  });

  it('keeps only absolute paths in settings', async () => {
    const { normalizeSettings, DEFAULT_SETTINGS } = await import('../src/settings/settings');
    expect(normalizeSettings({ claudeConfigDir: ' /a/b ', codexHome: 'relative' })).toMatchObject({
      claudeConfigDir: '/a/b',
      codexHome: DEFAULT_SETTINGS.codexHome,
    });
    expect(normalizeSettings({ codexHome: 'C:\\Users\\u\\.codex' }).codexHome).toBe('C:\\Users\\u\\.codex');
  });
});
