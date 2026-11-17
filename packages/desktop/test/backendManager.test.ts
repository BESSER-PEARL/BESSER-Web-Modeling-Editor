import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { BackendManager, type BackendManagerOptions } from '../src/backend/BackendManager';
import { RotatingLog } from '../src/logging/RotatingLog';
import type { BackendStatus } from '../src/shared/contract';
import { HOSTED_BACKEND_URL } from '../src/shared/defaults';

/** A stand-in for the Python backend: answers /health like uvicorn would. */
const FAKE_BACKEND = `
const http = require('http');
const port = Number(process.argv[1]);
if (process.env.FAKE_MODE === 'crash') { console.error('boom'); process.exit(3); }
http.createServer((req, res) => {
  if (req.url === '/health') { res.setHeader('content-type', 'application/json'); res.end('{"status":"ok"}'); return; }
  res.statusCode = 404; res.end();
}).listen(port, '127.0.0.1', () => console.log('Uvicorn running on ' + port + ' cors=' + process.env.CORS_ORIGINS));
`;

const managers: BackendManager[] = [];
afterEach(async () => {
  await Promise.all(managers.splice(0).map((m) => m.stop()));
});

function makeManager(overrides: Partial<BackendManagerOptions> = {}, env: NodeJS.ProcessEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besser-backend-'));
  const log = new RotatingLog(path.join(dir, 'backend.log'));
  const statuses: BackendStatus[] = [];
  const manager = new BackendManager({
    getConfig: () => ({ mode: 'auto', pythonPath: '/fake/python', besserCheckoutPath: '', agentWsUrl: '' }),
    log,
    workDir: path.join(dir, 'work'),
    env: { ...process.env, ...env },
    probe: async (c) =>
      c.command === '/fake/python'
        ? { ok: true, version: '9.9.9', executable: '/fake/python' }
        : { ok: false, reason: 'not-runnable' },
    spawnBackend: (_candidate, port, childEnv) =>
      spawn(process.execPath, ['-e', FAKE_BACKEND, String(port)], {
        env: { ...childEnv, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      }),
    backoff: { initialDelayMs: 20, factor: 2, maxDelayMs: 100, maxRestarts: 2, stableAfterMs: 60_000 },
    healthIntervalMs: 50,
    ...overrides,
  });
  manager.on('status', (s) => statuses.push(s));
  managers.push(manager);
  return { manager, statuses, logFile: path.join(dir, 'backend.log') };
}

describe('BackendManager', () => {
  it('starts the local backend, reports ready, logs its output, and stops it', async () => {
    const { manager, statuses, logFile } = makeManager();
    const runtime = await manager.prepare();
    expect(runtime.activeBackend).toBe('local');
    expect(runtime.backendUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/besser_api$/);
    expect(await manager.waitUntilReady(10_000)).toBe(true);
    const status = manager.getStatus();
    expect(status).toMatchObject({ state: 'ready', besserVersion: '9.9.9', pythonPath: '/fake/python' });
    expect(statuses.map((s) => s.state)).toEqual(expect.arrayContaining(['discovering', 'starting', 'ready']));
    await new Promise((r) => setTimeout(r, 100));
    const logText = fs.readFileSync(logFile, 'utf8');
    expect(logText).toContain('Uvicorn running');
    expect(logText).toContain('app://besser');

    const pid = status.pid!;
    await manager.stop();
    expect(manager.getStatus().state).toBe('stopped');
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it('falls back to hosted with a reason when no Python has BESSER', async () => {
    const { manager } = makeManager({ probe: async () => ({ ok: false, reason: 'besser-missing' }) });
    const runtime = await manager.prepare();
    expect(runtime).toMatchObject({ activeBackend: 'hosted', backendUrl: HOSTED_BACKEND_URL });
    expect(runtime.fallbackReason).toMatch(/BESSER is not installed/);
    expect(manager.getStatus()).toMatchObject({ state: 'hosted', fallbackReason: runtime.fallbackReason });
  });

  it('skips discovery in hosted mode', async () => {
    let probed = false;
    const { manager } = makeManager({
      getConfig: () => ({ mode: 'hosted', pythonPath: '', besserCheckoutPath: '', agentWsUrl: '' }),
      probe: async () => ((probed = true), { ok: true }),
    });
    const runtime = await manager.prepare();
    expect(runtime.fallbackReason).toBeUndefined();
    expect(probed).toBe(false);
  });

  it('restarts a crashing backend with backoff, then gives up', async () => {
    const { manager, statuses } = makeManager({}, { FAKE_MODE: 'crash' });
    const gaveUp = new Promise<string>((resolve) => manager.once('gave-up', resolve));
    await manager.prepare();
    expect(await gaveUp).toMatch(/crashed 2 times/);
    expect(manager.getStatus().state).toBe('failed');
    expect(statuses.filter((s) => s.state === 'restarting').length).toBeGreaterThanOrEqual(2);
    expect(await manager.waitUntilReady(100)).toBe(false);
  });
});
