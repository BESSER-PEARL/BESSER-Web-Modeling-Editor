/**
 * Which engine answers the local assistant, and the environment that hands the choice to the
 * agent sidecar (the modeling agent's `llm/cli_engine.py` reads it) and, for Claude Code, to the
 * backend sidecar (code generation).
 *
 *   Settings › Assistant engine ─┬─ API key            → BESSER_DESKTOP_LLM_KEY (as before)
 *                                ├─ Claude Code (CLI)   → BESSER_LLM_PROVIDER=claude-code + the path found
 *                                └─ Codex (CLI)         → BESSER_LLM_PROVIDER=codex + the path found
 *
 * A CLI engine is offered only when this build's feature flag allows it (src/shared/features.ts).
 */
import path from 'node:path';

import { CLI_ENGINES, type AssistantEngine, type CliEngine, type DesktopSettings, type EngineStatus } from '../shared/contract';
import type { FeatureFlags } from '../shared/features';
import { ENGINE_INFO, detectEngine, type DetectOptions } from './cliEngines';

export const isCliEngine = (engine: AssistantEngine): engine is CliEngine => engine !== 'api-key';

export function engineAllowed(engine: AssistantEngine, features: FeatureFlags): boolean {
  if (engine === 'claude-code') return features.claudeCodeProvider;
  if (engine === 'codex') return features.codexProvider;
  return true;
}

export interface EngineChoice {
  engine: AssistantEngine;
  /** The detected CLI, for a CLI engine. */
  status?: EngineStatus;
  /** The user's model for that CLI; empty = its default. */
  model?: string;
  /** The CLI's configuration directory from Settings (CLAUDE_CONFIG_DIR / CODEX_HOME); empty = its own. */
  configDir?: string;
}

/** The variable each CLI reads its configuration directory from. */
export const CONFIG_DIR_VARIABLE: Record<CliEngine, string> = {
  'claude-code': 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME',
};

export const engineConfigDir = (
  settings: Partial<Pick<DesktopSettings, 'claudeConfigDir' | 'codexHome'>>,
  engine: CliEngine,
): string => ((engine === 'claude-code' ? settings.claudeConfigDir : settings.codexHome) ?? '').trim();

/** `{CLAUDE_CONFIG_DIR: dir}` / `{CODEX_HOME: dir}`, or nothing for an empty setting. */
export const configDirEnv = (engine: CliEngine, dir: string | undefined): Record<string, string> =>
  dir ? { [CONFIG_DIR_VARIABLE[engine]]: dir } : {};

/** The engine the settings ask for, if this build allows it; otherwise the API key. */
export function requestedEngine(settings: Pick<DesktopSettings, 'assistantEngine'>, features: FeatureFlags): AssistantEngine {
  return engineAllowed(settings.assistantEngine, features) ? settings.assistantEngine : 'api-key';
}

export const engineModel = (settings: Pick<DesktopSettings, 'claudeCodeModel' | 'codexModel'>, engine: CliEngine): string =>
  (engine === 'claude-code' ? settings.claudeCodeModel : settings.codexModel).trim();

/** Enable flags the agent needs per engine (it ignores an engine whose flag is not 1). */
export const AGENT_ENABLE_FLAG: Record<CliEngine, string> = {
  'claude-code': 'BESSER_ENABLE_CLAUDE_CODE_PROVIDER',
  codex: 'BESSER_ENABLE_CODEX_PROVIDER',
};

/** Agent variables this module owns: cleared from the app's environment before they are set. */
export const ENGINE_ENV_VARIABLES = [
  'BESSER_LLM_PROVIDER',
  'BESSER_LLM_MODEL',
  'BESSER_LLM_SMALL_MODEL',
  'BESSER_LLM_CLI_PATH',
  ...Object.values(AGENT_ENABLE_FLAG),
];

/**
 * Add a CLI engine to the agent's environment (`env` is modified). The CLI keeps the user's own
 * HOME / CLAUDE_CONFIG_DIR / CODEX_HOME (left as they are), finds `node` next to an npm-installed
 * CLI (its directory goes first on PATH), and gets the user's own shell API key for it, under a
 * name only the CLI receives (`BESSER_CLI_ENV_<NAME>`): the agent itself never sees it.
 */
export function applyEngineEnv(
  env: NodeJS.ProcessEnv,
  base: NodeJS.ProcessEnv,
  choice: EngineChoice | null | undefined,
  platform: NodeJS.Platform = process.platform,
): void {
  for (const name of ENGINE_ENV_VARIABLES) delete env[name];
  for (const name of Object.keys(env)) if (name.startsWith('BESSER_CLI_ENV_')) delete env[name];
  if (!choice || !isCliEngine(choice.engine)) return;
  const engine = choice.engine;
  const info = ENGINE_INFO[engine];
  env.BESSER_LLM_PROVIDER = engine;
  env[AGENT_ENABLE_FLAG[engine]] = '1';
  if (choice.model) env.BESSER_LLM_MODEL = choice.model;
  const executable = choice.status?.path;
  if (executable) {
    env.BESSER_LLM_CLI_PATH = executable;
    const p = platform === 'win32' ? path.win32 : path.posix;
    const pathKey = platform === 'win32' && env.Path !== undefined && env.PATH === undefined ? 'Path' : 'PATH';
    const sep = platform === 'win32' ? ';' : ':';
    const current = env[pathKey] ?? '';
    const dir = p.dirname(executable);
    if (!current.split(sep).includes(dir)) env[pathKey] = current ? `${dir}${sep}${current}` : dir;
  }
  for (const name of info.forwardedKeys) {
    if (base[name]) env[`BESSER_CLI_ENV_${name}`] = base[name];
  }
  // The configuration directory from Settings reaches the CLI only (the agent forwards
  // BESSER_CLI_ENV_<NAME> to the CLI as <NAME>); the agent's own environment is unchanged.
  for (const [name, value] of Object.entries(configDirEnv(engine, choice.configDir))) env[`BESSER_CLI_ENV_${name}`] = value;
  // The agent's caches are redirected into the app's data folder; the CLI keeps the user's.
  if (base.XDG_CACHE_HOME) env.BESSER_CLI_ENV_XDG_CACHE_HOME = base.XDG_CACHE_HOME;
  else if (platform === 'linux' && base.HOME) env.BESSER_CLI_ENV_XDG_CACHE_HOME = path.posix.join(base.HOME, '.cache');
}

/** The engines the backend's Spec-Driven Agent can run on (BESSER has no Codex provider). */
export const BACKEND_ENGINES: readonly CliEngine[] = ['claude-code'];

/**
 * The same engine environment for the backend sidecar, so code generation runs on the CLI too
 * (BESSER's `spec_driven_agent/providers/cli_client.py`). Only for an engine the backend has;
 * otherwise the engine variables inherited from the app's environment are cleared.
 */
export function applyBackendEngineEnv(
  env: NodeJS.ProcessEnv,
  base: NodeJS.ProcessEnv,
  choice: EngineChoice | null | undefined,
  platform: NodeJS.Platform = process.platform,
): void {
  const supported = choice && isCliEngine(choice.engine) && BACKEND_ENGINES.includes(choice.engine);
  applyEngineEnv(env, base, supported ? choice : null, platform);
}

export interface EngineDetectorOptions {
  features: FeatureFlags;
  /** Settings' configuration directories, read at every detection (the status command needs them). */
  configDirs?: () => Pick<DesktopSettings, 'claudeConfigDir' | 'codexHome'>;
  detect: Omit<DetectOptions, 'enabled'>;
  /** Replaces `detectEngine` (tests). */
  detectEngine?: typeof detectEngine;
  log?: (message: string) => void;
}

/** Detects the CLI engines on demand and remembers the last result for Settings. */
export class EngineDetector {
  private last = new Map<CliEngine, EngineStatus>();

  constructor(private readonly options: EngineDetectorOptions) {}

  private async detectOne(engine: CliEngine): Promise<EngineStatus> {
    const detect = this.options.detectEngine ?? detectEngine;
    const dirs = this.options.configDirs?.();
    const env = dirs ? { ...this.options.detect.env, ...configDirEnv(engine, engineConfigDir(dirs, engine)) } : this.options.detect.env;
    const status = await detect(engine, { ...this.options.detect, env, enabled: engineAllowed(engine, this.options.features) });
    this.last.set(engine, status);
    if (status.state !== 'disabled') {
      this.options.log?.(`${status.label}: ${status.state}${status.path ? ` (${status.path})` : ''}${status.version ? ` ${status.version}` : ''}`);
    }
    return status;
  }

  /** The engines this build offers, freshly detected. */
  async refresh(): Promise<EngineStatus[]> {
    const offered = CLI_ENGINES.filter((engine) => engineAllowed(engine, this.options.features));
    return Promise.all(offered.map((engine) => this.detectOne(engine)));
  }

  /** The last detection of each offered engine (detecting the ones never checked). */
  async statuses(): Promise<EngineStatus[]> {
    const offered = CLI_ENGINES.filter((engine) => engineAllowed(engine, this.options.features));
    return Promise.all(offered.map((engine) => this.last.get(engine) ?? this.detectOne(engine)));
  }

  /** The engine for the next agent start, with the CLI detected afresh. */
  async choose(
    settings: Pick<DesktopSettings, 'assistantEngine' | 'claudeCodeModel' | 'codexModel'> &
      Partial<Pick<DesktopSettings, 'claudeConfigDir' | 'codexHome'>>,
  ): Promise<EngineChoice> {
    const engine = requestedEngine(settings, this.options.features);
    if (!isCliEngine(engine)) return { engine };
    const configDir = engineConfigDir(settings, engine);
    return {
      engine,
      status: await this.detectOne(engine),
      model: engineModel(settings, engine),
      ...(configDir ? { configDir } : {}),
    };
  }
}
