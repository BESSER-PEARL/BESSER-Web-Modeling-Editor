/**
 * Runs the app's sidecars and decides which services the window talks to.
 *
 *   bundled runtime ─▶ backend sidecar  (python -I besser_sidecar.py --module …backend.cli, GET /health)
 *                   └▶ agent sidecar    (python -I besser_sidecar.py --script modeling_agent.py, GET /health)
 *   user Python     ─▶ backend sidecar  (as before; the assistant stays hosted)
 *   neither         ─▶ hosted backend (+ the reason)
 *
 * Each sidecar is a `Sidecar` (spawn, readiness, restart with backoff, process-tree stop). The
 * backend starts first, then the agent; they stop in reverse order. One crashing does not
 * touch the other. A backend that keeps crashing makes the app fall back to the hosted one
 * (`gave-up`); an agent that keeps crashing turns into a notice offering the hosted assistant.
 */
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  APP_ORIGIN,
  type AgentStatus,
  type AssistantMode,
  type BackendMode,
  type BackendStatus,
  type DesktopRuntime,
  type LlmKeyProvider,
} from '../shared/contract';
import { HOSTED_AGENT_WS_URL } from '../shared/defaults';
import type { RotatingLog } from '../logging/RotatingLog';
import type { BackoffPolicy } from './backoff';
import { pickFreePort } from './port';
import { coalesced } from './coalesce';
import {
  PROBE_SCRIPT,
  discoverPython,
  explainDiscoveryFailure,
  parseProbeOutput,
  pythonCandidates,
  type Probe,
} from './pythonDiscovery';
import { LOCAL_HOST, localCorsOrigins, localHealthUrl, resolveRuntime } from './urls';
import { Sidecar, type LaunchSpec, type SpawnFn } from './Sidecar';
import {
  agentArgs,
  agentConfigYaml,
  agentEnv,
  backendArgs,
  type BundledRuntime,
  type PythonCommand,
} from './bundledRuntime';
import { assistantNotice, resolvePlan } from './modes';
import { LOCAL_TOKEN_ENV, localTokenHeaders, withLocalToken } from './localToken';
import { isAgentReady } from './agentReadiness';
import { splitSecrets } from './stdinSecrets';
import { localOAuthEnv, type GitHubOAuthApp } from '../github/githubAuthFlow';
import { applyBackendEngineEnv, type EngineChoice } from '../engines/engineChoice';

export interface SidecarConfig {
  mode: BackendMode;
  assistantMode: AssistantMode;
  pythonPath: string;
  besserCheckoutPath: string;
  agentWsUrl: string;
}

export interface SidecarManagerOptions {
  /** Read on every prepare so Settings changes apply. */
  getConfig: () => SidecarConfig;
  /** The key for the local agent (read at every agent start); never logged. */
  getLlmKey: () => { provider: LlmKeyProvider; key: string } | null;
  /** The assistant engine for the local agent (detects a CLI engine); absent = the API key. */
  getEngine?: () => Promise<EngineChoice>;
  logs: { backend: RotatingLog; agent: RotatingLog };
  /** The backend's working directory (it writes generated output under it). */
  backendDir: string;
  /** The agent's working directory: config.yaml, vector store, caches. */
  agentDir: string;
  bundled: BundledRuntime | null;
  launcher: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  devServerUrl?: string;
  probe?: Probe;
  /** Replaces child_process.spawn for both sidecars (tests). */
  spawn?: SpawnFn;
  /**
   * Per-launch token for both sidecars (`BESSER_LOCAL_TOKEN`) and the app's own health checks;
   * see localToken.ts. Absent: the sidecars run without one (tests, older setups).
   */
  localToken?: string;
  /** The GitHub OAuth app the local backend signs in with (githubAuthFlow.ts); absent = none. */
  githubOAuthApp?: GitHubOAuthApp | null;
  backendReady?: (port: number) => Promise<boolean>;
  agentReady?: (port: number) => Promise<boolean>;
  backoff?: BackoffPolicy;
  backendStartTimeoutMs?: number;
  agentStartTimeoutMs?: number;
  readyIntervalMs?: number;
  preferredBackendPorts?: number[];
  preferredAgentPorts?: number[];
  timezone?: string;
}

export interface SidecarManagerEvents {
  status: [BackendStatus];
  /** The local backend gave up after repeated crashes; the app should switch to hosted. */
  'gave-up': [string];
  /** The runtime changed in a way the window must reload for (agent gave up). */
  'runtime-changed': [DesktopRuntime];
}

const PROBE_TIMEOUT_MS = 30_000;

/** Run the probe script with a candidate interpreter. */
export const execProbe: Probe = (candidate) =>
  new Promise((resolve) => {
    execFile(
      candidate.command,
      [...candidate.prefixArgs, '-c', PROBE_SCRIPT],
      { timeout: PROBE_TIMEOUT_MS, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } },
      (error, stdout, stderr) => {
        if (error && !stdout) {
          resolve({ ok: false, reason: 'not-runnable', error: (stderr || error.message).slice(0, 500) });
          return;
        }
        resolve(parseProbeOutput(String(stdout)));
      },
    );
  });

export const defaultHealthCheck = async (port: number, token?: string): Promise<boolean> => {
  try {
    const response = await fetch(localHealthUrl(port), {
      headers: localTokenHeaders(token),
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => null)) as { status?: string } | null;
    return body?.status === 'ok';
  } catch {
    return false;
  }
};

export const localAgentWsUrl = (port: number) => `ws://${LOCAL_HOST}:${port}`;

export class SidecarManager extends EventEmitter<SidecarManagerEvents> {
  private backend: Sidecar | null = null;
  private agent: Sidecar | null = null;
  private status: BackendStatus;
  private agentStatus: AgentStatus;
  private runtime: DesktopRuntime = resolveRuntime({ mode: 'hosted' });
  private engine: EngineChoice = { engine: 'api-key' };
  /** prepare() and stop() run one at a time, in call order (see `exclusive`). */
  private lifecycle: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: SidecarManagerOptions) {
    super();
    this.status = { state: 'idle', activeBackend: 'hosted', backendUrl: '', restarts: 0 };
    this.agentStatus = { activeAgent: 'hosted', wsUrl: HOSTED_AGENT_WS_URL, keyConfigured: false };
  }

  getStatus(): BackendStatus {
    return { ...this.status, agent: { ...this.agentStatus, sidecar: this.agent?.getStatus() } };
  }

  getRuntime(): DesktopRuntime {
    return { ...this.runtime };
  }

  /**
   * Decide the backend and agent and start the local sidecars (without waiting for them;
   * see `waitUntilReady` and `waitForAgent`). Stops the sidecars of an earlier `prepare()` first,
   * and never overlaps another `prepare()` or `stop()`, so two calls cannot leave two pairs.
   */
  prepare(): Promise<DesktopRuntime> {
    return this.exclusive(async () => {
      if (this.backend || this.agent) await this.stopSidecars();
      return this.prepareNow();
    });
  }

  private async prepareNow(): Promise<DesktopRuntime> {
    const env = this.options.env ?? process.env;
    const config = this.options.getConfig();
    const bundled = this.options.bundled;
    const plan = resolvePlan({
      backendMode: config.mode,
      assistantMode: config.assistantMode,
      bundled: { available: !!bundled, hasAgent: !!bundled?.agent },
      envBackendUrl: env.BESSER_DESKTOP_BACKEND_URL,
      agentWsSetting: config.agentWsUrl,
      envAgentWsUrl: env.BESSER_DESKTOP_AGENT_WS_URL,
    });
    const base = {
      mode: config.mode,
      envBackendUrl: env.BESSER_DESKTOP_BACKEND_URL,
    };
    // One detection per start, before the backend: a local backend runs code generation on it
    // (Claude Code only), the bundled agent the assistant.
    const runsLocally = plan.backend.kind === 'bundled' || plan.backend.kind === 'python' || plan.agent.kind === 'bundled';
    this.engine =
      runsLocally && this.options.getEngine ? await this.options.getEngine() : { engine: 'api-key' };
    if (this.engine.status) {
      this.options.logs.agent.log('desktop', `Assistant engine: ${this.engine.status.label} - ${this.engine.status.state}`);
    }

    // --- backend -----------------------------------------------------------------------
    let runtime: DesktopRuntime;
    if (plan.backend.kind === 'custom' || (plan.backend.kind === 'hosted' && !plan.backend.reason)) {
      runtime = resolveRuntime(base);
      const message =
        plan.backend.kind === 'custom'
          ? `Using the backend at ${runtime.backendUrl} (BESSER_DESKTOP_BACKEND_URL).`
          : 'Using the hosted BESSER backend (Settings > Backend).';
      this.options.logs.backend.log('desktop', message);
      this.setBackendStatus({
        state: 'hosted',
        activeBackend: runtime.activeBackend,
        backendUrl: runtime.backendUrl,
        runtime: undefined,
        message,
        fallbackReason: undefined,
        pythonPath: undefined,
        port: undefined,
        pid: undefined,
      });
    } else if (plan.backend.kind === 'hosted') {
      runtime = this.hostedFallback(base, plan.backend.reason!);
    } else if (plan.backend.kind === 'bundled' && bundled) {
      const port = await pickFreePort({ host: LOCAL_HOST, preferred: this.options.preferredBackendPorts ?? [] });
      runtime = resolveRuntime({ ...base, mode: 'local', localPort: port });
      this.startBackend({ command: bundled.python, prefixArgs: [] }, port, runtime.backendUrl, {
        site: bundled.backendSite,
        runtime: 'bundled',
        version: `bundled Python ${bundled.pythonVersion}`,
      });
    } else {
      runtime = await this.prepareUserPython(base, config);
    }

    // --- agent -------------------------------------------------------------------------
    const key = this.options.getLlmKey();
    const keyInfo = { keyConfigured: !!key, keyProvider: key?.provider };
    if (plan.agent.kind === 'bundled' && bundled?.agent) {
      const engine = this.engine;
      const port = await pickFreePort({ host: LOCAL_HOST, preferred: this.options.preferredAgentPorts ?? [] });
      const wsUrl = localAgentWsUrl(port);
      runtime = {
        ...runtime,
        agentWsUrl: wsUrl,
        activeAgent: 'local',
        assistantEngine: engine.engine,
        ...assistantNotice({ agent: 'bundled', keyConfigured: !!key, engine: engine.status }),
      };
      this.agentStatus = {
        activeAgent: 'local',
        wsUrl,
        ...keyInfo,
        engine: engine.engine,
        notice: runtime.assistantNotice,
        noticeText: runtime.assistantNoticeText,
      };
      this.startAgent(bundled, port, runtime);
    } else {
      const wsUrl = plan.agent.kind === 'custom' ? plan.agent.url : HOSTED_AGENT_WS_URL;
      runtime = { ...runtime, agentWsUrl: wsUrl, activeAgent: plan.agent.kind === 'custom' ? 'custom' : 'hosted' };
      this.agentStatus = { activeAgent: runtime.activeAgent!, wsUrl, ...keyInfo };
    }
    this.runtime = withLocalToken(runtime, this.options.localToken);
    this.emitStatus();
    return this.getRuntime();
  }

  /** Resolves true once the local backend is healthy; false when there is none or it gave up. */
  waitUntilReady(timeoutMs: number): Promise<boolean> {
    return this.backend ? this.backend.waitUntilReady(timeoutMs) : Promise.resolve(false);
  }

  /** Resolves true once the local agent accepts connections. */
  waitForAgent(timeoutMs: number): Promise<boolean> {
    return this.agent ? this.agent.waitUntilReady(timeoutMs) : Promise.resolve(false);
  }

  /** Stop every sidecar (agent first, then the backend) and do not restart them. */
  stop(): Promise<void> {
    return this.exclusive(() => this.stopSidecars());
  }

  /**
   * Stop, then `prepare()` again (Settings > Restart). One restart at a time: a request while one
   * runs restarts once more after it, and the requests that arrive meanwhile share that one.
   */
  readonly restart: () => Promise<DesktopRuntime> = coalesced(() =>
    this.exclusive(async () => {
      await this.stopSidecars();
      return this.prepareNow();
    }),
  );

  // --- internals ---------------------------------------------------------------------------

  /** Runs `task` after every earlier prepare/stop/restart has settled. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.lifecycle.then(task, task);
    this.lifecycle = run.catch(() => undefined);
    return run;
  }

  private async stopSidecars(): Promise<void> {
    const agent = this.agent;
    const backend = this.backend;
    if (agent) await agent.stop();
    if (backend) await backend.stop();
    this.agent = null;
    this.backend = null;
    if (this.status.activeBackend === 'local' && backend) {
      this.setBackendStatus({ state: 'stopped', pid: undefined, message: 'Backend stopped.' });
    } else {
      this.emitStatus();
    }
  }

  private hostedFallback(base: { mode: BackendMode; envBackendUrl?: string }, reason: string): DesktopRuntime {
    const runtime = resolveRuntime({ ...base, mode: 'auto', localUnavailableReason: reason });
    this.options.logs.backend.log('desktop', `Using the hosted backend: ${reason}`);
    this.setBackendStatus({
      state: 'hosted',
      activeBackend: 'hosted',
      backendUrl: runtime.backendUrl,
      runtime: undefined,
      fallbackReason: reason,
      message: reason,
      port: undefined,
      pid: undefined,
    });
    return runtime;
  }

  private async prepareUserPython(
    base: { mode: BackendMode; envBackendUrl?: string },
    config: SidecarConfig,
  ): Promise<DesktopRuntime> {
    const env = this.options.env ?? process.env;
    this.setBackendStatus({
      state: 'discovering',
      activeBackend: 'local',
      backendUrl: '',
      message: 'Looking for Python with BESSER…',
    });
    const candidates = pythonCandidates({
      settingPath: config.pythonPath,
      envPath: env.BESSER_PYTHON,
      checkoutPath: config.besserCheckoutPath,
      platform: this.options.platform ?? process.platform,
    });
    const discovery = await discoverPython(candidates, this.options.probe ?? execProbe);
    for (const attempt of discovery.attempts) {
      const who = [attempt.candidate.command, ...attempt.candidate.prefixArgs].join(' ');
      this.options.logs.backend.log(
        'discovery',
        `${who} (${attempt.candidate.source}): ${attempt.result.ok ? `ok, besser ${attempt.result.version ?? '?'}` : `${attempt.result.reason}${attempt.result.error ? ` - ${attempt.result.error}` : ''}`}`,
      );
    }
    if (!discovery.found) {
      const reason = explainDiscoveryFailure(discovery);
      return this.hostedFallback(base, reason);
    }
    const python: PythonCommand = {
      // The absolute path Python reports, so PATH changes cannot swap interpreters on restart.
      command: discovery.found.result.executable || discovery.found.candidate.command,
      prefixArgs: discovery.found.result.executable ? [] : discovery.found.candidate.prefixArgs,
    };
    const port = await pickFreePort({ host: LOCAL_HOST, preferred: this.options.preferredBackendPorts ?? [] });
    const runtime = resolveRuntime({ ...base, mode: 'local', localPort: port });
    this.startBackend(python, port, runtime.backendUrl, {
      runtime: 'python',
      version: discovery.found.result.version ?? undefined,
    });
    return runtime;
  }

  private startBackend(
    python: PythonCommand,
    port: number,
    backendUrl: string,
    extra: { site?: string; runtime: 'bundled' | 'python'; version?: string },
  ): void {
    const env: NodeJS.ProcessEnv = {
      ...(this.options.env ?? process.env),
      PYTHONUNBUFFERED: '1',
      PYTHONIOENCODING: 'utf-8',
      CORS_ORIGINS: localCorsOrigins(this.options.devServerUrl),
    };
    // A backend that knows the variable refuses requests without the token; an older one ignores it.
    if (this.options.localToken) env[LOCAL_TOKEN_ENV] = this.options.localToken;
    else delete env[LOCAL_TOKEN_ENV];
    // GitHub sign-in against the local backend: the loopback callback on its own port.
    Object.assign(env, localOAuthEnv(this.options.githubOAuthApp ?? null, port));
    // The backend's personalization features (agent replies, GUI text, GUI read-aloud audio) call
    // OpenAI with the server's own OPENAI_API_KEY, which the editor never sends. In the app that is
    // the user's OpenAI key from Settings; without one, a key in the shell the app inherited stays.
    const key = this.options.getLlmKey();
    if (key?.provider === 'openai') env.OPENAI_API_KEY = key.key;
    // Code generation on the user's installed Claude Code (engines/engineChoice.ts); any other
    // choice clears the engine variables the app inherited.
    applyBackendEngineEnv(env, this.options.env ?? process.env, this.engine, this.options.platform);
    // The token goes on the launcher's stdin, not in its environment (stdinSecrets.ts).
    const { env: publicEnv, secrets } = splitSecrets(env);
    const launch = (): LaunchSpec => ({
      ...backendArgs({ python, launcher: this.options.launcher, port, site: extra.site }),
      cwd: this.options.backendDir,
      env: publicEnv,
      stdinSecrets: secrets,
    });
    const check = this.options.backendReady ?? ((p: number) => defaultHealthCheck(p, this.options.localToken));
    const sidecar = new Sidecar({
      name: 'backend',
      log: this.options.logs.backend,
      launch,
      ready: () => check(port),
      port,
      spawn: this.options.spawn,
      backoff: this.options.backoff,
      startTimeoutMs: this.options.backendStartTimeoutMs ?? 90_000,
      readyIntervalMs: this.options.readyIntervalMs,
      startingMessage: `Starting the BESSER backend (${extra.runtime === 'bundled' ? 'bundled' : 'your Python'}) on port ${port}…`,
      readyMessage: `Local backend running on port ${port}.`,
    });
    this.backend = sidecar;
    this.status = {
      ...this.status,
      activeBackend: 'local',
      backendUrl,
      runtime: extra.runtime,
      pythonPath: python.command,
      besserVersion: extra.version,
      port,
      restarts: 0,
      fallbackReason: undefined,
    };
    sidecar.on('status', (s) => {
      const state = s.state === 'idle' ? 'starting' : s.state;
      this.setBackendStatus({ state, pid: s.pid, message: s.message, restarts: s.restarts });
    });
    sidecar.on('gave-up', (reason) => {
      this.setBackendStatus({ fallbackReason: reason });
      this.emit('gave-up', reason);
    });
    sidecar.start();
  }

  private startAgent(bundled: BundledRuntime, port: number, runtime: DesktopRuntime): void {
    const dataDir = this.options.agentDir;
    const origins = [APP_ORIGIN];
    if (this.options.devServerUrl) {
      try {
        origins.push(new URL(this.options.devServerUrl).origin);
      } catch {
        // ignore a malformed dev server URL
      }
    }
    const backendBase = runtime.activeBackend === 'local' ? runtime.backendUrl.replace(/\/besser_api$/, '') : undefined;
    const launch = (): LaunchSpec => {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(
        path.join(dataDir, 'config.yaml'),
        agentConfigYaml({ port, origins, timezone: this.options.timezone }),
        'utf8',
      );
      // Token, key and forwarded CLI keys go on the launcher's stdin (stdinSecrets.ts).
      const { env, secrets } = splitSecrets(
        agentEnv({
          base: this.options.env ?? process.env,
          runtime: bundled,
          dataDir,
          backendBaseUrl: backendBase,
          key: this.options.getLlmKey(),
          engine: this.engine,
          platform: this.options.platform,
          localToken: this.options.localToken,
        }),
      );
      return { ...agentArgs(bundled, this.options.launcher), cwd: dataDir, env, stdinSecrets: secrets };
    };
    const check = this.options.agentReady ?? ((p: number) => isAgentReady(p, this.options.localToken));
    const sidecar = new Sidecar({
      name: 'agent',
      log: this.options.logs.agent,
      launch,
      ready: () => check(port),
      port,
      spawn: this.options.spawn,
      backoff: this.options.backoff,
      startTimeoutMs: this.options.agentStartTimeoutMs ?? 180_000,
      readyIntervalMs: this.options.readyIntervalMs,
      startingMessage: `Starting the modeling assistant on port ${port}…`,
      readyMessage: `Local modeling assistant running on port ${port}.`,
    });
    this.agent = sidecar;
    sidecar.on('status', () => this.emitStatus());
    sidecar.on('gave-up', (reason) => {
      const notice = assistantNotice({
        agent: 'bundled',
        keyConfigured: this.agentStatus.keyConfigured,
        agentFailed: reason,
        engine: this.engine.status,
      });
      this.agentStatus = { ...this.agentStatus, notice: notice.assistantNotice, noticeText: notice.assistantNoticeText };
      this.runtime = { ...this.runtime, ...notice };
      this.emitStatus();
      this.emit('runtime-changed', this.getRuntime());
    });
    sidecar.start();
  }

  private setBackendStatus(patch: Partial<BackendStatus>): void {
    this.status = { ...this.status, ...patch, restarts: patch.restarts ?? this.status.restarts };
    this.emitStatus();
  }

  private emitStatus(): void {
    this.emit('status', this.getStatus());
  }
}
