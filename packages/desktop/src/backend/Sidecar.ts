/**
 * One supervised sidecar process (the BESSER backend or the modeling agent): spawn it, stream
 * its output to a log, poll its readiness check, restart it with backoff when it crashes or
 * never gets ready, and stop its whole process tree.
 *
 * The child's stdin is a pipe the app writes one start-up line to (the secrets, see
 * stdinSecrets.ts), then never again, and never closes while it wants the child alive. The sidecar launcher (python/besser_sidecar.py) exits when it reads end of
 * file, so the sidecar dies with the app even when the app is SIGKILLed.
 */
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';

import type { SidecarStatus } from '../shared/contract';
import type { RotatingLog } from '../logging/RotatingLog';
import { DEFAULT_BACKOFF, RestartTracker, type BackoffPolicy } from './backoff';
import { stopProcessTree } from './processTree';
import { secretsLine } from './stdinSecrets';

export interface LaunchSpec {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /**
   * Written as the first line of the child's stdin (stdinSecrets.ts): variables kept out of its
   * environment. Absent: nothing is written.
   */
  stdinSecrets?: Record<string, string>;
}

export type SpawnFn = (spec: LaunchSpec) => ChildProcess;

export interface SidecarOptions {
  name: string;
  log: RotatingLog;
  /** Built on every (re)start. */
  launch: () => LaunchSpec;
  /** Resolves true once the process serves requests. */
  ready: () => Promise<boolean>;
  port?: number;
  spawn?: SpawnFn;
  backoff?: BackoffPolicy;
  /** How long a start may take before it counts as a crash. */
  startTimeoutMs?: number;
  readyIntervalMs?: number;
  /** Shown while starting, e.g. "Starting the BESSER backend…". */
  startingMessage?: string;
  readyMessage?: string;
}

export interface SidecarEvents {
  status: [SidecarStatus];
  /** Crashed `maxRestarts` times in a row; it will not be restarted. */
  'gave-up': [string];
}

export const defaultSpawn: SpawnFn = (spec) => {
  fs.mkdirSync(spec.cwd, { recursive: true });
  return spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    env: spec.env,
    // Own process group on POSIX, so the whole tree can be signalled on quit.
    detached: process.platform !== 'win32',
    windowsHide: true,
    // stdin: the parent-death pipe (see the file comment).
    stdio: ['pipe', 'pipe', 'pipe'],
  });
};

export class Sidecar extends EventEmitter<SidecarEvents> {
  private child: ChildProcess | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private stopping = true;
  private generation = 0;
  private readonly tracker: RestartTracker;
  private status: SidecarStatus;
  private readyWaiters: Array<(ready: boolean) => void> = [];

  constructor(private readonly options: SidecarOptions) {
    super();
    this.tracker = new RestartTracker(options.backoff ?? DEFAULT_BACKOFF);
    this.status = { name: options.name, state: 'idle', port: options.port, restarts: 0 };
  }

  get name(): string {
    return this.options.name;
  }

  getStatus(): SidecarStatus {
    return { ...this.status };
  }

  /** Start (or start again after `stop()`); does not wait for readiness. */
  start(): void {
    this.stopping = false;
    this.tracker.reset();
    this.spawnChild();
  }

  /** Resolves true once ready; false on give-up, stop or timeout. */
  waitUntilReady(timeoutMs: number): Promise<boolean> {
    if (this.status.state === 'ready') return Promise.resolve(true);
    if (this.status.state === 'failed' || this.status.state === 'stopped' || this.status.state === 'idle') {
      return Promise.resolve(false);
    }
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
    const wasRunning = !this.stopping;
    this.stopping = true;
    this.generation += 1;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    this.child = null;
    if (child) {
      this.options.log.log('desktop', `Stopping ${this.options.name} (pid ${child.pid}).`);
      child.stdin?.end();
      await stopProcessTree(child);
    }
    if (wasRunning || child) this.setStatus({ state: 'stopped', pid: undefined, message: `${this.options.name} stopped.` });
    this.resolveWaiters(false);
  }

  private spawnChild(): void {
    const generation = ++this.generation;
    let spec: LaunchSpec;
    let child: ChildProcess;
    this.setStatus({
      state: this.tracker.restarts > 0 ? 'restarting' : 'starting',
      message: this.options.startingMessage ?? `Starting ${this.options.name}…`,
    });
    try {
      spec = this.options.launch();
      this.options.log.log('desktop', `Starting ${this.options.name}: ${spec.command} ${spec.args.join(' ')}`);
      child = (this.options.spawn ?? defaultSpawn)(spec);
    } catch (error) {
      this.options.log.log('desktop', `Spawn failed: ${error instanceof Error ? error.message : String(error)}`);
      this.onCrash(generation);
      return;
    }
    this.child = child;
    this.tracker.started();
    this.setStatus({ pid: child.pid });

    // One start-up line at most, then never written to: closing it (or our death) tells the
    // launcher to exit.
    child.stdin?.on('error', () => undefined);
    if (spec.stdinSecrets) child.stdin?.write(secretsLine(spec.stdinSecrets));
    child.stdout?.on('data', (chunk: Buffer) => this.options.log.log(this.options.name, chunk.toString('utf8')));
    child.stderr?.on('data', (chunk: Buffer) => this.options.log.log(this.options.name, chunk.toString('utf8')));
    child.on('error', (error) => this.options.log.log('desktop', `${this.options.name} process error: ${error.message}`));
    child.on('exit', (code, signal) => {
      this.options.log.log('desktop', `${this.options.name} exited (code ${code}, signal ${signal}).`);
      if (this.child === child) this.child = null;
      if (this.stopping || generation !== this.generation) return;
      this.onCrash(generation);
    });

    void this.pollReady(generation);
  }

  private async pollReady(generation: number): Promise<void> {
    const interval = this.options.readyIntervalMs ?? 400;
    const deadline = Date.now() + (this.options.startTimeoutMs ?? 90_000);
    while (generation === this.generation && !this.stopping && this.child) {
      if (await this.options.ready()) {
        if (generation !== this.generation || this.stopping) return;
        this.options.log.log('desktop', `${this.options.name} is ready.`);
        this.setStatus({ state: 'ready', message: this.options.readyMessage ?? `${this.options.name} is running.` });
        this.resolveWaiters(true);
        return;
      }
      if (Date.now() > deadline) {
        this.options.log.log('desktop', `${this.options.name} did not get ready in time; restarting it.`);
        const child = this.child;
        this.generation += 1;
        this.child = null;
        if (child) await stopProcessTree(child);
        this.onCrash(this.generation);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
  }

  private onCrash(generation: number): void {
    if (generation !== this.generation || this.stopping) return;
    const decision = this.tracker.crashed();
    if (!decision.restart) {
      const reason = `${this.options.name} crashed ${decision.attempts} times in a row; see ${this.options.name}.log in the logs folder.`;
      this.options.log.log('desktop', reason);
      this.stopping = true;
      this.setStatus({ state: 'failed', pid: undefined, message: reason, restarts: decision.attempts });
      this.resolveWaiters(false);
      this.emit('gave-up', reason);
      return;
    }
    this.options.log.log('desktop', `Restarting ${this.options.name} in ${decision.delayMs} ms (attempt ${decision.attempt}).`);
    this.setStatus({
      state: 'restarting',
      pid: undefined,
      restarts: decision.attempt,
      message: `${this.options.name} stopped; restarting in ${Math.max(1, Math.round(decision.delayMs / 1000))} s…`,
    });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping && generation === this.generation) this.spawnChild();
    }, decision.delayMs);
  }

  private resolveWaiters(ready: boolean): void {
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    for (const waiter of waiters) waiter(ready);
  }

  private setStatus(patch: Partial<SidecarStatus>): void {
    this.status = { ...this.status, ...patch, restarts: patch.restarts ?? this.tracker.restarts };
    this.emit('status', this.getStatus());
  }
}
