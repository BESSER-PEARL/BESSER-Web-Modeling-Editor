/**
 * The local BESSER backend sidecar: discover a Python with BESSER, pick a port, spawn
 * `python -m besser.utilities.web_modeling_editor.backend.cli`, poll `/health`, stream its
 * output to a rotating log, restart it with backoff when it crashes, and stop its whole
 * process tree on quit. When no usable Python exists (or it keeps crashing) the app runs on
 * the hosted backend instead and says why.
 */
import { EventEmitter } from 'node:events';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';

import type { BackendMode, BackendStatus, DesktopRuntime } from '../shared/contract';
import { BACKEND_CLI_MODULE } from '../shared/defaults';
import type { RotatingLog } from '../logging/RotatingLog';
import { DEFAULT_BACKOFF, RestartTracker, type BackoffPolicy } from './backoff';
import { pickFreePort } from './port';
import {
  PROBE_SCRIPT,
  discoverPython,
  explainDiscoveryFailure,
  parseProbeOutput,
  pythonCandidates,
  type Probe,
  type PythonCandidate,
} from './pythonDiscovery';
import { LOCAL_HOST, localCorsOrigins, localHealthUrl, resolveRuntime } from './urls';
import { stopProcessTree } from './processTree';

export interface BackendManagerOptions {
  /** Read on every (re)start so Settings changes apply. */
  getConfig: () => {
    mode: BackendMode;
    pythonPath: string;
    besserCheckoutPath: string;
    agentWsUrl: string;
  };
  log: RotatingLog;
  /** Working directory for the backend (it writes generated output under it). */
  workDir: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  devServerUrl?: string;
  probe?: Probe;
  /** Builds the process for a candidate and port; replaced in tests. */
  spawnBackend?: (candidate: PythonCandidate, port: number, env: NodeJS.ProcessEnv) => ChildProcess;
  healthCheck?: (port: number) => Promise<boolean>;
  backoff?: BackoffPolicy;
  /** How long a start may take before it counts as a crash. */
  startTimeoutMs?: number;
  healthIntervalMs?: number;
  preferredPorts?: number[];
}

export interface BackendManagerEvents {
  status: [BackendStatus];
  /** The local backend gave up after repeated crashes; the app should switch to hosted. */
  'gave-up': [string];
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

export const defaultHealthCheck = async (port: number): Promise<boolean> => {
  try {
    const response = await fetch(localHealthUrl(port), { signal: AbortSignal.timeout(2_000) });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => null)) as { status?: string } | null;
    return body?.status === 'ok';
  } catch {
    return false;
  }
};

const defaultSpawn = (candidate: PythonCandidate, port: number, env: NodeJS.ProcessEnv, cwd: string): ChildProcess =>
  spawn(
    candidate.command,
    [
      ...candidate.prefixArgs,
      '-m',
      BACKEND_CLI_MODULE,
      '--host',
      LOCAL_HOST,
      '--port',
      String(port),
      '--log-level',
      'info',
    ],
    {
      cwd,
      env,
      // Own process group on POSIX, so the whole tree can be signalled on quit.
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

export class BackendManager extends EventEmitter<BackendManagerEvents> {
  private child: ChildProcess | null = null;
  private candidate: PythonCandidate | null = null;
  private port: number | undefined;
  private restartTimer: NodeJS.Timeout | null = null;
  private stopping = false;
  private readonly tracker: RestartTracker;
  private status: BackendStatus;
  private readyWaiters: Array<(ready: boolean) => void> = [];
  private generation = 0;

  constructor(private readonly options: BackendManagerOptions) {
    super();
    this.tracker = new RestartTracker(options.backoff ?? DEFAULT_BACKOFF);
    this.status = { state: 'idle', activeBackend: 'hosted', backendUrl: '', restarts: 0 };
  }

  getStatus(): BackendStatus {
    return { ...this.status };
  }

  /**
   * Decide which backend the window uses and, for local, start it (without waiting for it to
   * be healthy; use `waitUntilReady`). Safe to call again after `stop()`.
   */
  async prepare(): Promise<DesktopRuntime> {
    const env = this.options.env ?? process.env;
    const config = this.options.getConfig();
    const base = {
      mode: config.mode,
      agentWsSetting: config.agentWsUrl,
      envBackendUrl: env.BESSER_DESKTOP_BACKEND_URL,
      envAgentWsUrl: env.BESSER_DESKTOP_AGENT_WS_URL,
    };

    const direct = resolveRuntime(base);
    if (direct.activeBackend === 'custom' || config.mode === 'hosted') {
      const message =
        direct.activeBackend === 'custom'
          ? `Using the backend at ${direct.backendUrl} (BESSER_DESKTOP_BACKEND_URL).`
          : 'Using the hosted BESSER backend (Settings > Backend mode).';
      this.options.log.log('desktop', message);
      this.setStatus({
        state: 'hosted',
        activeBackend: direct.activeBackend,
        backendUrl: direct.backendUrl,
        message,
        fallbackReason: undefined,
        pythonPath: undefined,
        port: undefined,
        pid: undefined,
      });
      return direct;
    }

    this.setStatus({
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
      this.options.log.log(
        'discovery',
        `${who} (${attempt.candidate.source}): ${attempt.result.ok ? `ok, besser ${attempt.result.version ?? '?'}` : `${attempt.result.reason}${attempt.result.error ? ` - ${attempt.result.error}` : ''}`}`,
      );
    }

    if (!discovery.found) {
      const reason = explainDiscoveryFailure(discovery);
      const runtime = resolveRuntime({ ...base, localUnavailableReason: reason });
      this.setStatus({
        state: 'hosted',
        activeBackend: 'hosted',
        backendUrl: runtime.backendUrl,
        fallbackReason: reason,
        message: reason,
      });
      return runtime;
    }

    this.candidate = {
      ...discovery.found.candidate,
      // Use the absolute path Python reports, so PATH changes cannot swap interpreters on restart.
      command: discovery.found.result.executable || discovery.found.candidate.command,
      prefixArgs: discovery.found.result.executable ? [] : discovery.found.candidate.prefixArgs,
    };
    this.port = await pickFreePort({ host: LOCAL_HOST, preferred: this.options.preferredPorts ?? [] });
    const runtime = resolveRuntime({ ...base, localPort: this.port });
    this.status = {
      ...this.status,
      pythonPath: this.candidate.command,
      besserVersion: discovery.found.result.version ?? undefined,
      port: this.port,
    };
    this.stopping = false;
    this.tracker.reset();
    this.spawnChild(runtime.backendUrl);
    return runtime;
  }

  /** Resolves true once the local backend answers its health check, false on give-up/timeout. */
  waitUntilReady(timeoutMs: number): Promise<boolean> {
    if (this.status.state === 'ready') return Promise.resolve(true);
    if (this.status.activeBackend !== 'local' || this.status.state === 'failed') return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(false), timeoutMs);
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        this.readyWaiters = this.readyWaiters.filter((w) => w !== finish);
        resolve(ready);
      };
      this.readyWaiters.push(finish);
    });
  }

  /** Stop the process tree and do not restart it. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.generation += 1;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    this.child = null;
    if (child) {
      this.options.log.log('desktop', `Stopping the backend (pid ${child.pid}).`);
      await stopProcessTree(child);
    }
    if (this.status.activeBackend === 'local')
      this.setStatus({ state: 'stopped', pid: undefined, message: 'Backend stopped.' });
    this.resolveWaiters(false);
  }

  /** Stop, then run `prepare()` again (Settings > Restart backend). */
  async restart(): Promise<DesktopRuntime> {
    await this.stop();
    return this.prepare();
  }

  private spawnChild(backendUrl: string): void {
    const candidate = this.candidate;
    const port = this.port;
    if (!candidate || port === undefined) return;
    const generation = ++this.generation;
    const baseEnv = this.options.env ?? process.env;
    const env: NodeJS.ProcessEnv = {
      ...baseEnv,
      PYTHONUNBUFFERED: '1',
      PYTHONIOENCODING: 'utf-8',
      CORS_ORIGINS: localCorsOrigins(this.options.devServerUrl),
    };
    fs.mkdirSync(this.options.workDir, { recursive: true });
    this.setStatus({
      state: this.tracker.restarts > 0 ? 'restarting' : 'starting',
      activeBackend: 'local',
      backendUrl,
      message: `Starting the local backend on port ${port}…`,
      fallbackReason: undefined,
    });
    this.options.log.log('desktop', `Starting: ${candidate.command} -m ${BACKEND_CLI_MODULE} --port ${port}`);

    let child: ChildProcess;
    try {
      child = this.options.spawnBackend
        ? this.options.spawnBackend(candidate, port, env)
        : defaultSpawn(candidate, port, env, this.options.workDir);
    } catch (error) {
      this.options.log.log('desktop', `Spawn failed: ${error instanceof Error ? error.message : String(error)}`);
      this.onCrash(backendUrl, generation);
      return;
    }
    this.child = child;
    this.tracker.started();
    this.setStatus({ pid: child.pid });

    child.stdout?.on('data', (chunk: Buffer) => this.options.log.log('backend', chunk.toString('utf8')));
    child.stderr?.on('data', (chunk: Buffer) => this.options.log.log('backend', chunk.toString('utf8')));
    child.on('error', (error) => this.options.log.log('desktop', `Backend process error: ${error.message}`));
    child.on('exit', (code, signal) => {
      this.options.log.log('desktop', `Backend exited (code ${code}, signal ${signal}).`);
      if (this.child === child) this.child = null;
      if (this.stopping || generation !== this.generation) return;
      this.onCrash(backendUrl, generation);
    });

    void this.pollHealth(port, generation);
  }

  private async pollHealth(port: number, generation: number): Promise<void> {
    const check = this.options.healthCheck ?? defaultHealthCheck;
    const interval = this.options.healthIntervalMs ?? 400;
    const deadline = Date.now() + (this.options.startTimeoutMs ?? 90_000);
    while (generation === this.generation && !this.stopping && this.child) {
      if (await check(port)) {
        if (generation !== this.generation) return;
        this.options.log.log('desktop', `Backend healthy on port ${port}.`);
        this.setStatus({ state: 'ready', message: `Local backend running on port ${port}.` });
        this.resolveWaiters(true);
        return;
      }
      if (Date.now() > deadline) {
        this.options.log.log('desktop', 'Backend did not become healthy in time; restarting it.');
        const child = this.child;
        this.generation += 1;
        this.child = null;
        if (child) await stopProcessTree(child);
        this.onCrash(this.status.backendUrl, this.generation);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
  }

  private onCrash(backendUrl: string, generation: number): void {
    if (generation !== this.generation || this.stopping) return;
    const decision = this.tracker.crashed();
    if (!decision.restart) {
      const reason = `The local backend crashed ${decision.attempts} times in a row; see the backend log in the logs folder.`;
      this.options.log.log('desktop', reason);
      this.setStatus({
        state: 'failed',
        pid: undefined,
        message: reason,
        fallbackReason: reason,
        restarts: decision.attempts,
      });
      this.resolveWaiters(false);
      this.emit('gave-up', reason);
      return;
    }
    this.options.log.log('desktop', `Restarting in ${decision.delayMs} ms (attempt ${decision.attempt}).`);
    this.setStatus({
      state: 'restarting',
      pid: undefined,
      restarts: decision.attempt,
      message: `The local backend stopped; restarting in ${Math.round(decision.delayMs / 1000)} s…`,
    });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping && generation === this.generation) this.spawnChild(backendUrl);
    }, decision.delayMs);
  }

  private resolveWaiters(ready: boolean): void {
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    for (const waiter of waiters) waiter(ready);
  }

  private setStatus(patch: Partial<BackendStatus>): void {
    this.status = { ...this.status, ...patch, restarts: patch.restarts ?? this.tracker.restarts };
    this.emit('status', this.getStatus());
  }
}
