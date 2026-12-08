/**
 * The Python runtime shipped with the app (scripts/bundle-python.mjs), and the command lines
 * that start the sidecars through the launcher (python/besser_sidecar.py).
 *
 * Pure functions over paths and a manifest, so they are unit-tested without the runtime.
 */
import fs from 'node:fs';
import path from 'node:path';

import { BACKEND_CLI_MODULE } from '../shared/defaults';
import { devOnlyEnv } from '../shared/devEnv';
import { applyEngineEnv, isCliEngine, type EngineChoice } from '../engines/engineChoice';
import { LOCAL_HOST } from './urls';
import { SECRETS_ON_STDIN_FLAG } from './stdinSecrets';

/** `runtime.json`, written by scripts/bundle-python.mjs. */
export interface RuntimeManifest {
  schema: number;
  platform: string;
  arch: string;
  python: { version: string };
  layout: {
    python: string;
    sites: { backend: string; agent: string | null };
    agentDir: string | null;
    nltkData: string | null;
  };
  besser?: { source?: string; ref?: string };
  agent?: { source?: string; ref?: string } | null;
}

export interface BundledRuntime {
  dir: string;
  python: string;
  pythonVersion: string;
  backendSite: string;
  agent: { site: string; dir: string; nltkData: string | null } | null;
}

export interface RuntimeLocation {
  isPackaged: boolean;
  /** `process.resourcesPath` of a packaged app. */
  resourcesPath: string;
  /** The desktop package directory in development (app.getAppPath()). */
  appRoot: string;
  platform: NodeJS.Platform;
  arch: string;
  env: NodeJS.ProcessEnv;
}

/** Where to look for the runtime, in order. */
export function runtimeDirCandidates(loc: RuntimeLocation): string[] {
  const dirs: string[] = [];
  const override = devOnlyEnv(loc.env, loc.isPackaged, 'BESSER_DESKTOP_RUNTIME_DIR');
  if (override) dirs.push(path.resolve(override));
  if (loc.isPackaged) dirs.push(path.join(loc.resourcesPath, 'runtime'));
  else dirs.push(path.join(loc.appRoot, 'build', 'python', `${loc.platform}-${loc.arch}`));
  return dirs;
}

/** The launcher script: shipped beside the runtime (`resources/sidecar`), or the source in development. */
export function launcherPath(loc: Pick<RuntimeLocation, 'isPackaged' | 'resourcesPath' | 'appRoot'>): string {
  return loc.isPackaged
    ? path.join(loc.resourcesPath, 'sidecar', 'besser_sidecar.py')
    : path.join(loc.appRoot, 'python', 'besser_sidecar.py');
}

type Exists = (p: string) => boolean;
type ReadText = (p: string) => string;

/** Read and check a runtime directory; null when it is missing or incomplete. */
export function loadBundledRuntime(
  dir: string,
  exists: Exists = fs.existsSync,
  read: ReadText = (p) => fs.readFileSync(p, 'utf8'),
): BundledRuntime | null {
  const manifestPath = path.join(dir, 'runtime.json');
  if (!exists(manifestPath)) return null;
  let manifest: RuntimeManifest;
  try {
    manifest = JSON.parse(read(manifestPath)) as RuntimeManifest;
  } catch {
    return null;
  }
  const layout = manifest?.layout;
  if (!layout?.python || !layout.sites?.backend) return null;
  const python = path.join(dir, layout.python);
  const backendSite = path.join(dir, layout.sites.backend);
  if (!exists(python) || !exists(backendSite)) return null;
  const agentSite = layout.sites.agent ? path.join(dir, layout.sites.agent) : null;
  const agentDir = layout.agentDir ? path.join(dir, layout.agentDir) : null;
  const agentOk = !!agentSite && !!agentDir && exists(agentSite) && exists(path.join(agentDir, 'modeling_agent.py'));
  return {
    dir,
    python,
    pythonVersion: manifest.python?.version ?? '?',
    backendSite,
    agent: agentOk
      ? { site: agentSite!, dir: agentDir!, nltkData: layout.nltkData ? path.join(dir, layout.nltkData) : null }
      : null,
  };
}

export function findBundledRuntime(loc: RuntimeLocation, exists?: Exists, read?: ReadText): BundledRuntime | null {
  for (const dir of runtimeDirCandidates(loc)) {
    const runtime = loadBundledRuntime(dir, exists, read);
    if (runtime) return runtime;
  }
  return null;
}

/** Flags for every bundled sidecar: isolated (no PYTHON* variables, no user site), unbuffered, UTF-8, no bytecode writes into the app. */
const BUNDLED_FLAGS = ['-I', '-u', '-X', 'utf8', '-B'];

export interface PythonCommand {
  command: string;
  prefixArgs: string[];
}

/** The backend, from the bundled runtime or the user's Python (which has BESSER in its own site). */
export function backendArgs(options: {
  python: PythonCommand;
  launcher: string;
  port: number;
  /** The bundled runtime's backend site directory; absent for the user's Python. */
  site?: string;
}): { command: string; args: string[] } {
  const flags = options.site ? BUNDLED_FLAGS : ['-u'];
  return {
    command: options.python.command,
    args: [
      ...options.python.prefixArgs,
      ...flags,
      options.launcher,
      SECRETS_ON_STDIN_FLAG,
      ...(options.site ? ['--site', options.site] : []),
      '--module',
      BACKEND_CLI_MODULE,
      '--',
      '--host',
      LOCAL_HOST,
      '--port',
      String(options.port),
      '--log-level',
      'info',
    ],
  };
}

export function agentArgs(runtime: BundledRuntime, launcher: string): { command: string; args: string[] } {
  if (!runtime.agent) throw new Error('This runtime has no modeling agent.');
  return {
    command: runtime.python,
    args: [
      ...BUNDLED_FLAGS,
      launcher,
      SECRETS_ON_STDIN_FLAG,
      '--site',
      runtime.agent.site,
      '--path',
      path.join(runtime.agent.dir, 'src'),
      '--script',
      path.join(runtime.agent.dir, 'modeling_agent.py'),
    ],
  };
}

/** Variables that must not reach a sidecar from the app's own environment. */
const STRIPPED_AGENT_ENV = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'MISTRAL_API_KEY', 'NEBIUS_API_KEY'];

export function agentEnv(options: {
  base: NodeJS.ProcessEnv;
  runtime: BundledRuntime;
  dataDir: string;
  backendBaseUrl?: string;
  key: { provider: string; key: string } | null;
  /** The assistant engine; a CLI engine replaces the key (see engines/engineChoice.ts). */
  engine?: EngineChoice | null;
  platform?: NodeJS.Platform;
  /** The per-launch local token (localToken.ts); an agent that knows it requires it on the WebSocket. */
  localToken?: string;
}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...options.base };
  delete env.BESSER_LOCAL_TOKEN;
  if (options.localToken) env.BESSER_LOCAL_TOKEN = options.localToken;
  for (const name of STRIPPED_AGENT_ENV) delete env[name];
  delete env.BESSER_DESKTOP_LLM_KEY;
  delete env.BESSER_DESKTOP_LLM_PROVIDER;
  const cache = path.join(options.dataDir, 'cache');
  Object.assign(env, {
    PYTHONIOENCODING: 'utf-8',
    TF_CPP_MIN_LOG_LEVEL: '3',
    ANONYMIZED_TELEMETRY: 'False',
    CHROMA_TELEMETRY_ENABLED: 'False',
    XDG_CACHE_HOME: cache,
    HF_HOME: path.join(cache, 'huggingface'),
    TIKTOKEN_CACHE_DIR: path.join(cache, 'tiktoken'),
    // A single local user: let the assistant's "local" provider reach an OpenAI-compatible
    // server on this machine (Ollama, LM Studio...).
    BESSER_AGENT_ALLOW_CUSTOM_BASE_URL: '1',
    // The agent's chat caps guard a shared server key; here an OpenAI key from Settings is the
    // agent's "server key" but the user's own, so 0 turns the caps off.
    BESSER_AGENT_CHAT_CAP_WINDOW_SECONDS: '0',
  });
  if (options.runtime.agent?.nltkData) env.NLTK_DATA = options.runtime.agent.nltkData;
  if (options.backendBaseUrl) env.BESSER_BACKEND_URL = options.backendBaseUrl;
  applyEngineEnv(env, options.base, options.engine, options.platform);
  if (options.key && !(options.engine && isCliEngine(options.engine.engine))) {
    env.BESSER_DESKTOP_LLM_PROVIDER = options.key.provider;
    env.BESSER_DESKTOP_LLM_KEY = options.key.key;
  }
  return env;
}

const yamlString = (value: string) => JSON.stringify(value);

/**
 * The agent's `config.yaml` (BAF reads it from the working directory). It never holds a key:
 * the agent sets the desktop's OpenAI key on itself after loading this file (its
 * `app/desktop_key.py`, from `BESSER_DESKTOP_LLM_KEY`, which the launcher reads from stdin).
 */
export function agentConfigYaml(options: { port: number; origins: string[]; timezone?: string }): string {
  return [
    '# Written by the BESSER desktop app at every start; edits are overwritten.',
    'agent:',
    '  check_transitions_delay: 5',
    'nlp:',
    '  language: en',
    '  region: US',
    `  timezone: ${yamlString(options.timezone || 'UTC')}`,
    '  pre_processing: True',
    '  intent_threshold: 0.55',
    '  openai:',
    '    api_key: ""',
    'platforms:',
    '  websocket:',
    `    host: ${LOCAL_HOST}`,
    `    port: ${options.port}`,
    '    origins:',
    ...options.origins.map((origin) => `      - ${yamlString(origin)}`),
    '',
  ].join('\n');
}
