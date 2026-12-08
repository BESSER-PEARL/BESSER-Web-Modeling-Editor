import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { SidecarManager, type SidecarManagerOptions } from '../src/backend/SidecarManager';
import type { LaunchSpec } from '../src/backend/Sidecar';
import type { BundledRuntime } from '../src/backend/bundledRuntime';
import type { EngineChoice } from '../src/engines/engineChoice';
import { LOCAL_AGENT_NEEDS_KEY } from '../src/backend/modes';
import { RotatingLog } from '../src/logging/RotatingLog';
import type { BackendStatus, DesktopRuntime } from '../src/shared/contract';
import { HOSTED_AGENT_WS_URL, HOSTED_BACKEND_URL } from '../src/shared/defaults';

/**
 * Stand-ins for the two Python sidecars: the backend answers /health like uvicorn, the agent
 * accepts TCP like BAF's WebSocket server. FAKE_CRASH=<role> makes that one exit at once.
 */
const FAKE_SIDECAR = `
const http = require('http');
const [role, port] = [process.argv[1], Number(process.argv[2])];
if (process.env.FAKE_CRASH === role) { console.error(role + ' boom'); process.exit(3); }
// Like the launcher's --secrets-on-stdin: the first stdin line is a JSON object of variables.
const withSecrets = (start) => {
  if (process.argv[3] !== 'secrets') return start();
  let buffered = '';
  const onData = (chunk) => {
    buffered += chunk;
    const end = buffered.indexOf('\\n');
    if (end < 0) return;
    process.stdin.off('data', onData);
    Object.assign(process.env, JSON.parse(buffered.slice(0, end)));
    start();
  };
  process.stdin.on('data', onData);
};
withSecrets(() => {
const token = process.env.BESSER_LOCAL_TOKEN;
const server = http.createServer((req, res) => {
  // Like a backend that implements the local token: 401 without the header.
  if (token && req.headers['x-besser-local-token'] !== token) { res.statusCode = 401; res.end('{"detail":"missing or invalid local token"}'); return; }
  if (role === 'backend' && req.url === '/health') { res.setHeader('content-type', 'application/json'); res.end('{"status":"ok"}'); return; }
  res.statusCode = 404; res.end();
});
server.listen(port, '127.0.0.1', () => console.log(role + ' listening on ' + port + ' cors=' + process.env.CORS_ORIGINS));
});
process.stdin.on('end', () => process.exit(0));
process.stdin.resume();
`;

const BUNDLED: BundledRuntime = {
  dir: '/rt',
  python: '/rt/python/bin/python3',
  pythonVersion: '3.11.14',
  backendSite: '/rt/sites/backend',
  agent: { site: '/rt/sites/agent', dir: '/rt/agent', nltkData: '/rt/nltk_data' },
};

interface Spawned {
  role: 'backend' | 'agent';
  spec: LaunchSpec;
  pid: number;
}

const managers: SidecarManager[] = [];
afterEach(async () => {
  await Promise.all(managers.splice(0).map((m) => m.stop()));
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function makeManager(
  overrides: Partial<SidecarManagerOptions> = {},
  config: Partial<ReturnType<SidecarManagerOptions['getConfig']>> = {},
  env: NodeJS.ProcessEnv = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besser-sidecars-'));
  const logs = {
    backend: new RotatingLog(path.join(dir, 'backend.log')),
    agent: new RotatingLog(path.join(dir, 'agent.log')),
  };
  const spawned: Spawned[] = [];
  const exitOrder: string[] = [];
  const statuses: BackendStatus[] = [];
  const manager = new SidecarManager({
    getConfig: () => ({
      mode: 'auto',
      assistantMode: 'auto',
      pythonPath: '/fake/python',
      besserCheckoutPath: '',
      agentWsUrl: '',
      ...config,
    }),
    getLlmKey: () => null,
    logs,
    backendDir: path.join(dir, 'backend'),
    agentDir: path.join(dir, 'agent'),
    bundled: BUNDLED,
    launcher: '/app/python/besser_sidecar.py',
    env: { ...process.env, ...env },
    probe: async (c) =>
      c.command === '/fake/python'
        ? { ok: true, version: '9.9.9', executable: '/fake/python' }
        : { ok: false, reason: 'not-runnable' },
    spawn: (spec) => {
      const role = spec.args.includes('--script') ? 'agent' : 'backend';
      const port =
        role === 'backend'
          ? Number(spec.args[spec.args.indexOf('--port') + 1])
          : Number(/port: (\d+)/.exec(fs.readFileSync(path.join(spec.cwd, 'config.yaml'), 'utf8'))![1]);
      fs.mkdirSync(spec.cwd, { recursive: true });
      const child = spawn(process.execPath, ['-e', FAKE_SIDECAR, role, String(port), spec.stdinSecrets ? 'secrets' : ''], {
        env: { ...spec.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      spawned.push({ role, spec, pid: child.pid! });
      child.once('exit', () => exitOrder.push(role));
      return child;
    },
    backoff: { initialDelayMs: 20, factor: 2, maxDelayMs: 100, maxRestarts: 2, stableAfterMs: 60_000 },
    readyIntervalMs: 50,
    ...overrides,
  });
  manager.on('status', (s) => statuses.push(s));
  managers.push(manager);
  return { manager, statuses, spawned, dir, exitOrder };
}

describe('SidecarManager, bundled runtime', () => {
  it('starts the backend then the agent, wires them together, and stops them in reverse order', async () => {
    const key = { provider: 'anthropic' as const, key: 'sk-test-secret' };
    const { manager, spawned, dir, exitOrder } = makeManager({ getLlmKey: () => key });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({ activeBackend: 'local', activeAgent: 'local' });
    expect(runtime.backendUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/besser_api$/);
    expect(runtime.agentWsUrl).toMatch(/^ws:\/\/127\.0\.0\.1:\d+$/);
    expect(runtime.assistantNotice).toBeUndefined();
    expect(spawned.map((s) => s.role)).toEqual(['backend', 'agent']);

    expect(await manager.waitUntilReady(10_000)).toBe(true);
    expect(await manager.waitForAgent(10_000)).toBe(true);
    const status = manager.getStatus();
    expect(status).toMatchObject({ state: 'ready', runtime: 'bundled', activeBackend: 'local' });
    expect(status.agent).toMatchObject({ activeAgent: 'local', keyConfigured: true, keyProvider: 'anthropic' });
    expect(status.agent?.sidecar?.state).toBe('ready');

    // The bundled interpreter, isolated, through the launcher.
    const [backend, agent] = spawned;
    expect(backend.spec.command).toBe(BUNDLED.python);
    expect(backend.spec.args.slice(0, 6)).toEqual(['-I', '-u', '-X', 'utf8', '-B', '/app/python/besser_sidecar.py']);
    expect(backend.spec.args).toEqual(expect.arrayContaining(['--site', BUNDLED.backendSite]));
    expect(backend.spec.env.CORS_ORIGINS).toBe('app://besser');
    expect(agent.spec.args).toEqual(expect.arrayContaining(['--secrets-on-stdin']));
    // The agent reaches the local backend; its key travels on the launcher's stdin, never in its
    // environment (review finding S5).
    expect(agent.spec.env.BESSER_BACKEND_URL).toBe(runtime.backendUrl.replace(/\/besser_api$/, ''));
    expect(agent.spec.env.BESSER_DESKTOP_LLM_KEY).toBeUndefined();
    expect(agent.spec.stdinSecrets).toMatchObject({ BESSER_DESKTOP_LLM_KEY: 'sk-test-secret', BESSER_DESKTOP_LLM_PROVIDER: 'anthropic' });
    expect(JSON.stringify(agent.spec.env)).not.toContain('sk-test-secret');
    expect(agent.spec.env.NLTK_DATA).toBe('/rt/nltk_data');
    expect(agent.spec.cwd).toBe(path.join(dir, 'agent'));
    const config = fs.readFileSync(path.join(dir, 'agent', 'config.yaml'), 'utf8');
    expect(config).toContain('"app://besser"');
    expect(config).not.toContain('sk-test-secret');
    for (const file of ['backend.log', 'agent.log']) {
      expect(fs.readFileSync(path.join(dir, file), 'utf8')).not.toContain('sk-test-secret');
    }

    await manager.stop();
    expect(exitOrder).toEqual(['agent', 'backend']);
    for (const { pid } of spawned) expect(alive(pid)).toBe(false);
    expect(manager.getStatus().state).toBe('stopped');
  });

  it('gives both sidecars the per-launch token, checks health with it, and puts it in the runtime', async () => {
    const token = 'a'.repeat(64);
    const { manager, spawned } = makeManager({ localToken: token });
    const runtime = await manager.prepare();
    expect(runtime.localToken).toBe(token);
    // The fake backend answers /health with 401 without the header: ready means the check sent it.
    expect(await manager.waitUntilReady(10_000)).toBe(true);
    const [backend, agent] = spawned;
    // On stdin, not in the environment; the fake sidecars answer only with it, so it arrived.
    expect(backend.spec.env.BESSER_LOCAL_TOKEN).toBeUndefined();
    expect(agent.spec.env.BESSER_LOCAL_TOKEN).toBeUndefined();
    expect(backend.spec.stdinSecrets).toEqual({ BESSER_LOCAL_TOKEN: token });
    expect(agent.spec.stdinSecrets).toEqual({ BESSER_LOCAL_TOKEN: token });
    expect(await manager.waitForAgent(10_000)).toBe(true);
    expect(backend.spec.args.join(' ')).not.toContain(token);
    expect(agent.spec.args.join(' ')).not.toContain(token);
  });

  it("gives the backend the Settings OpenAI key on its stdin, for its personalization features", async () => {
    const { manager, spawned } = makeManager({ getLlmKey: () => ({ provider: 'openai', key: 'sk-openai-for-backend' }) }, {}, { OPENAI_API_KEY: 'sk-from-shell' });
    await manager.prepare();
    expect(await manager.waitUntilReady(10_000)).toBe(true);
    const [backend, agent] = spawned;
    expect(backend.spec.stdinSecrets?.OPENAI_API_KEY).toBe('sk-openai-for-backend');
    expect(JSON.stringify(backend.spec.env)).not.toContain('sk-openai-for-backend');
    expect(backend.spec.env.OPENAI_API_KEY).toBeUndefined();
    // The agent still gets it its own way (BESSER_DESKTOP_LLM_KEY), never as OPENAI_API_KEY.
    expect(agent.spec.stdinSecrets?.OPENAI_API_KEY).toBeUndefined();
    expect(agent.spec.stdinSecrets?.BESSER_DESKTOP_LLM_KEY).toBe('sk-openai-for-backend');
  });

  it("keeps another provider's key from the backend; a shell OpenAI key moves to its stdin", async () => {
    const { manager, spawned } = makeManager({ getLlmKey: () => ({ provider: 'anthropic', key: 'sk-ant-not-for-backend' }) }, {}, { OPENAI_API_KEY: 'sk-from-shell' });
    await manager.prepare();
    const [backend] = spawned;
    expect(JSON.stringify(backend.spec)).not.toContain('sk-ant-not-for-backend');
    expect(backend.spec.env.OPENAI_API_KEY).toBeUndefined();
    expect(backend.spec.stdinSecrets?.OPENAI_API_KEY).toBe('sk-from-shell');
  });

  it('puts no token in a runtime that uses no local sidecar', async () => {
    const { manager } = makeManager({ localToken: 'b'.repeat(64) }, { mode: 'hosted', assistantMode: 'hosted' });
    const runtime = await manager.prepare();
    expect(runtime.activeBackend).toBe('hosted');
    expect(runtime.localToken).toBeUndefined();
  });

  it('starts the agent without a key and says it needs one', async () => {
    const { manager } = makeManager();
    const runtime = await manager.prepare();
    expect(runtime.activeAgent).toBe('local');
    expect(runtime.assistantNotice).toBe(LOCAL_AGENT_NEEDS_KEY);
    expect(runtime.canUseHostedAssistant).toBe(true);
    expect(await manager.waitForAgent(10_000)).toBe(true);
    expect(manager.getStatus().agent).toMatchObject({ keyConfigured: false, notice: LOCAL_AGENT_NEEDS_KEY });
  });

  it('runs the agent on a CLI engine: no key needed, the engine in its environment, and a sign-in notice', async () => {
    const engineStatus = {
      engine: 'claude-code' as const,
      label: 'Claude Code (your installed CLI)',
      state: 'needs-sign-in' as const,
      path: '/home/u/.local/bin/claude',
      message: 'not signed in',
      signInCommand: 'claude auth login',
      checkedAt: '',
    };
    const { manager, spawned } = makeManager({
      getLlmKey: () => ({ provider: 'openai', key: 'sk-not-for-the-cli' }),
      getEngine: async () => ({ engine: 'claude-code', status: engineStatus, model: '' }),
    });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({
      activeAgent: 'local',
      assistantEngine: 'claude-code',
      canUseHostedAssistant: true,
    });
    expect(runtime.assistantNotice).toContain('`claude auth login`');
    expect(manager.getStatus().agent).toMatchObject({ engine: 'claude-code' });
    const agent = spawned.find((s) => s.role === 'agent')!;
    expect(agent.spec.env).toMatchObject({
      BESSER_LLM_PROVIDER: 'claude-code',
      BESSER_ENABLE_CLAUDE_CODE_PROVIDER: '1',
      BESSER_LLM_CLI_PATH: '/home/u/.local/bin/claude',
    });
    expect(agent.spec.env.BESSER_DESKTOP_LLM_KEY).toBeUndefined();
    expect(agent.spec.stdinSecrets?.BESSER_DESKTOP_LLM_KEY).toBeUndefined();
    expect(await manager.waitForAgent(10_000)).toBe(true);
  });

  it('runs code generation on Claude Code: the backend gets the engine too, and a restart applies a new choice', async () => {
    const claude = {
      engine: 'claude-code' as const,
      label: 'Claude Code (your installed CLI)',
      state: 'ready' as const,
      path: '/home/u/.local/bin/claude',
      message: 'ok',
      signInCommand: 'claude auth login',
      checkedAt: '',
    };
    let choice: EngineChoice = { engine: 'claude-code', status: claude, model: 'my-model' };
    const { manager, spawned } = makeManager(
      { getEngine: async () => choice },
      {},
      { ANTHROPIC_API_KEY: 'user-shell-key', BESSER_LLM_PROVIDER: 'stale', BESSER_ENABLE_CODEX_PROVIDER: '1' },
    );
    await manager.prepare();
    const backend = spawned.find((s) => s.role === 'backend')!;
    expect(backend.spec.env).toMatchObject({
      BESSER_LLM_PROVIDER: 'claude-code',
      BESSER_ENABLE_CLAUDE_CODE_PROVIDER: '1',
      BESSER_LLM_CLI_PATH: '/home/u/.local/bin/claude',
      BESSER_LLM_MODEL: 'my-model',
    });
    expect(backend.spec.env.PATH?.split(path.delimiter)[0]).toBe('/home/u/.local/bin');
    expect(backend.spec.env.BESSER_ENABLE_CODEX_PROVIDER).toBeUndefined();
    // The forwarded shell key goes on stdin, never in the environment.
    expect(backend.spec.env.BESSER_CLI_ENV_ANTHROPIC_API_KEY).toBeUndefined();
    expect(backend.spec.stdinSecrets?.BESSER_CLI_ENV_ANTHROPIC_API_KEY).toBe('user-shell-key');
    expect(await manager.waitUntilReady(10_000)).toBe(true);

    // Settings › Assistant engine → Codex: the restart starts a backend without any engine.
    choice = { engine: 'codex', status: { ...claude, engine: 'codex', path: '/usr/local/bin/codex' }, model: '' };
    await manager.restart();
    const restarted = spawned.filter((s) => s.role === 'backend').at(-1)!;
    expect(restarted).not.toBe(backend);
    for (const name of ['BESSER_LLM_PROVIDER', 'BESSER_ENABLE_CLAUDE_CODE_PROVIDER', 'BESSER_ENABLE_CODEX_PROVIDER', 'BESSER_LLM_CLI_PATH']) {
      expect(restarted.spec.env[name]).toBeUndefined();
    }
    expect(restarted.spec.stdinSecrets?.BESSER_CLI_ENV_ANTHROPIC_API_KEY).toBeUndefined();
    // The agent still runs on Codex.
    expect(spawned.filter((s) => s.role === 'agent').at(-1)!.spec.env.BESSER_LLM_PROVIDER).toBe('codex');
  });

  it('keeps the backend up when the agent keeps crashing, then offers the hosted assistant', async () => {
    const { manager, spawned } = makeManager({}, {}, { FAKE_CRASH: 'agent' });
    const changed = new Promise<DesktopRuntime>((resolve) => manager.once('runtime-changed', resolve));
    let backendGaveUp = false;
    manager.on('gave-up', () => (backendGaveUp = true));
    await manager.prepare();
    const runtime = await changed;
    expect(runtime.assistantNotice).toMatch(/local assistant stopped: agent crashed 2 times/);
    expect(runtime.canUseHostedAssistant).toBe(true);
    expect(await manager.waitUntilReady(10_000)).toBe(true);
    expect(manager.getStatus().agent?.sidecar?.state).toBe('failed');
    expect(spawned.filter((s) => s.role === 'agent').length).toBe(3);
    expect(spawned.filter((s) => s.role === 'backend').length).toBe(1);
    expect(backendGaveUp).toBe(false);
  });

  it('reports a backend that keeps crashing (the app falls back) and leaves the agent running', async () => {
    const { manager, statuses } = makeManager({}, {}, { FAKE_CRASH: 'backend' });
    const gaveUp = new Promise<string>((resolve) => manager.once('gave-up', resolve));
    await manager.prepare();
    expect(await gaveUp).toMatch(/backend crashed 2 times/);
    expect(manager.getStatus().state).toBe('failed');
    expect(statuses.filter((s) => s.state === 'restarting').length).toBeGreaterThanOrEqual(2);
    expect(await manager.waitForAgent(10_000)).toBe(true);
  });

  it('uses the hosted assistant when asked, and keeps the backend local', async () => {
    const { manager, spawned } = makeManager({}, { assistantMode: 'hosted' });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({ activeBackend: 'local', activeAgent: 'hosted', agentWsUrl: HOSTED_AGENT_WS_URL });
    expect(runtime.assistantNotice).toBeUndefined();
    expect(spawned.map((s) => s.role)).toEqual(['backend']);
  });

  it('a custom agent URL wins over the bundled agent', async () => {
    const { manager, spawned } = makeManager({}, { agentWsUrl: 'ws://localhost:8765' });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({ activeAgent: 'custom', agentWsUrl: 'ws://localhost:8765' });
    expect(spawned.map((s) => s.role)).toEqual(['backend']);
  });
});

describe('SidecarManager, overlapping restarts', () => {
  const settle = async (pids: number[]) => {
    const deadline = Date.now() + 3_000;
    while (pids.some(alive) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  };

  it('two restarts at once leave one backend and one agent, and stop() ends every process', async () => {
    const { manager, spawned } = makeManager();
    await manager.prepare();
    const first = manager.restart();
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all([first, manager.restart(), manager.restart()]);
    // The first restart runs; the two that arrive while it runs share one more restart.
    expect(spawned.map((s) => s.role)).toEqual(['backend', 'agent', 'backend', 'agent', 'backend', 'agent']);
    const [backend, agent] = spawned.slice(-2);
    expect(manager.getStatus().pid).toBe(backend.pid);
    expect(manager.getStatus().agent?.sidecar?.pid).toBe(agent.pid);
    const earlier = spawned.slice(0, -2).map((s) => s.pid);
    await settle(earlier);
    expect(earlier.filter(alive)).toEqual([]);

    await manager.stop();
    await settle(spawned.map((s) => s.pid));
    expect(spawned.filter((s) => alive(s.pid)).map((s) => `${s.role}:${s.pid}`)).toEqual([]);
  }, 20_000);

  it('overlapping stop-then-prepare sequences (as the app restarts) do not leak a pair', async () => {
    const { manager, spawned } = makeManager();
    await manager.prepare();
    const restartLikeTheApp = async () => {
      await manager.stop();
      await manager.prepare();
    };
    await Promise.all([restartLikeTheApp(), restartLikeTheApp()]);
    await manager.stop();
    await settle(spawned.map((s) => s.pid));
    expect(spawned.filter((s) => alive(s.pid)).map((s) => `${s.role}:${s.pid}`)).toEqual([]);
  }, 20_000);
});

describe('SidecarManager, without a bundled runtime', () => {
  it('runs the backend from the user Python through the launcher; the assistant stays hosted', async () => {
    const { manager, spawned } = makeManager({ bundled: null });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({ activeBackend: 'local', activeAgent: 'hosted' });
    expect(await manager.waitUntilReady(10_000)).toBe(true);
    expect(manager.getStatus()).toMatchObject({
      runtime: 'python',
      besserVersion: '9.9.9',
      pythonPath: '/fake/python',
    });
    expect(spawned).toHaveLength(1);
    expect(spawned[0].spec.args.slice(0, 4)).toEqual(['-u', '/app/python/besser_sidecar.py', '--secrets-on-stdin', '--module']);
  });

  it('falls back to hosted with a reason when no Python has BESSER', async () => {
    const { manager } = makeManager({ bundled: null, probe: async () => ({ ok: false, reason: 'besser-missing' }) });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({ activeBackend: 'hosted', backendUrl: HOSTED_BACKEND_URL });
    expect(runtime.fallbackReason).toMatch(/BESSER is not installed/);
    expect(manager.getStatus()).toMatchObject({ state: 'hosted', fallbackReason: runtime.fallbackReason });
  });

  it('skips discovery in hosted mode', async () => {
    let probed = false;
    const { manager, spawned } = makeManager(
      {
        bundled: null,
        probe: async () => ((probed = true), { ok: true }),
      },
      { mode: 'hosted' },
    );
    const runtime = await manager.prepare();
    expect(runtime.fallbackReason).toBeUndefined();
    expect(probed).toBe(false);
    expect(spawned).toHaveLength(0);
  });

  it('bundled mode without a runtime falls back to hosted and says why', async () => {
    const { manager } = makeManager({ bundled: null }, { mode: 'bundled' });
    const runtime = await manager.prepare();
    expect(runtime.activeBackend).toBe('hosted');
    expect(runtime.fallbackReason).toMatch(/no bundled Python runtime/);
  });
});
