/**
 * The Python launcher (python/besser_sidecar.py) with a real interpreter: it exits when the
 * app goes away and takes its secrets from stdin, not the environment. Skipped without python3.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const LAUNCHER = path.resolve(__dirname, '..', 'python', 'besser_sidecar.py');
const PYTHON = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['-c', 'import sys; assert sys.version_info >= (3, 9)']).status === 0);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const waitFor = async (check: () => boolean, timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return check();
};

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'besser-launcher-'));
}

describe.skipIf(!PYTHON)('besser_sidecar.py', () => {
  it('exits when its stdin closes (the app quit or died)', async () => {
    const dir = tmpDir();
    const script = path.join(dir, 'serve.py');
    fs.writeFileSync(script, 'import time\nprint("up", flush=True)\nwhile True: time.sleep(1)\n');
    const child = spawn(PYTHON!, ['-I', '-u', LAUNCHER, '--script', script], { stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    await new Promise<void>((resolve) => child.stdout!.once('data', () => resolve()));
    const exited = new Promise<string>((resolve) => child.once('exit', (code, signal) => resolve(`${code}/${signal}`)));
    const started = Date.now();
    child.stdin!.end();
    // POSIX: the launcher SIGTERMs its own process group (itself included); Windows: exit 0.
    expect(['0/null', 'null/SIGTERM']).toContain(await exited);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it.skipIf(process.platform === 'win32')('dies with a SIGKILLed parent, taking its process group along', async () => {
    const dir = tmpDir();
    const pidFile = path.join(dir, 'pids');
    const script = path.join(dir, 'serve.py');
    // The sidecar starts a grandchild, like uvicorn or the Spec-Driven Agent would.
    fs.writeFileSync(
      script,
      [
        'import os, subprocess, sys, time',
        'g = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])',
        `open(${JSON.stringify(pidFile)}, "w").write(f"{os.getpid()} {g.pid}")`,
        'while True: time.sleep(1)',
      ].join('\n'),
    );
    // A stand-in for Electron: spawns the sidecar like Sidecar.ts does (stdout/stderr piped to
    // it, so the launcher's own notice hits a dead pipe), then gets SIGKILLed.
    const parent = spawn(
      process.execPath,
      [
        '-e',
        `require('child_process').spawn(${JSON.stringify(PYTHON)}, ['-I', '-u', ${JSON.stringify(LAUNCHER)}, '--script', ${JSON.stringify(script)}], { stdio: ['pipe', 'pipe', 'pipe'], detached: true }); setInterval(() => {}, 1000);`,
      ],
      { stdio: 'ignore' },
    );
    expect(await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').includes(' '), 10_000)).toBe(true);
    const [sidecarPid, grandchildPid] = fs.readFileSync(pidFile, 'utf8').split(' ').map(Number);
    expect(alive(sidecarPid) && alive(grandchildPid)).toBe(true);
    parent.kill('SIGKILL');
    expect(await waitFor(() => !alive(sidecarPid) && !alive(grandchildPid), 5_000)).toBe(true);
  });

  it('reads the secrets from the first stdin line: in os.environ, not in the initial environment', async () => {
    const dir = tmpDir();
    const script = path.join(dir, 'agent.py');
    fs.writeFileSync(
      script,
      [
        'import json, os, sys',
        'initial = open("/proc/self/environ", "rb").read().decode() if os.path.exists("/proc/self/environ") else None',
        'print(json.dumps({"token": os.environ.get("BESSER_LOCAL_TOKEN"), "key": os.environ.get("BESSER_DESKTOP_LLM_KEY"),',
        '  "inInitial": None if initial is None else ("tok-123" in initial or "sk-secret" in initial)}), flush=True)',
        // The rest of stdin is still the parent-death pipe: the launcher's watchdog owns it.
        'import time; time.sleep(30)',
      ].join('\n'),
    );
    const child = spawn(PYTHON!, ['-I', '-u', LAUNCHER, '--secrets-on-stdin', '--script', script], {
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let out = '';
    const line = new Promise<string>((resolve) =>
      child.stdout!.on('data', (chunk: Buffer) => {
        out += chunk.toString();
        if (out.includes('\n')) resolve(out.split('\n')[0]);
      }),
    );
    child.stdin!.write(`${JSON.stringify({ BESSER_LOCAL_TOKEN: 'tok-123', BESSER_DESKTOP_LLM_KEY: 'sk-secret' })}\n`);
    const result = JSON.parse(await line);
    expect(result.token).toBe('tok-123');
    expect(result.key).toBe('sk-secret');
    if (process.platform === 'linux') expect(result.inInitial).toBe(false);
    // Still exits with the app after the start-up line.
    const exited = new Promise<string>((resolve) => child.once('exit', (code, signal) => resolve(`${code}/${signal}`)));
    child.stdin!.end();
    expect(['0/null', 'null/SIGTERM']).toContain(await exited);
  });

  it('exits when stdin closes before the start-up line, and refuses a malformed one', async () => {
    const dir = tmpDir();
    const script = path.join(dir, 'never.py');
    fs.writeFileSync(script, 'print("started")\n');
    const closed = spawnSync(PYTHON!, ['-I', LAUNCHER, '--no-watchdog', '--secrets-on-stdin', '--script', script], { input: '', encoding: 'utf8' });
    expect(closed.stdout).not.toContain('started');
    const bad = spawnSync(PYTHON!, ['-I', LAUNCHER, '--no-watchdog', '--secrets-on-stdin', '--script', script], {
      input: '["not", "an", "object"]\n',
      encoding: 'utf8',
    });
    expect(bad.status).not.toBe(0);
    expect(bad.stdout).not.toContain('started');
    expect(bad.stderr).toContain('JSON object of strings');
  });

  it('puts --path directories first, in order, and --site directories after the standard library', () => {
    const dir = tmpDir();
    const [first, second, siteDir] = ['src-a', 'src-b', 'site'].map((name) => path.join(dir, name));
    for (const d of [first, second, siteDir]) fs.mkdirSync(d);
    // A source module that shadows a standard-library name wins, as the agent's `src/` modules must.
    fs.writeFileSync(path.join(first, 'shadowtest_mod.py'), 'WHERE = "a"\n');
    fs.writeFileSync(path.join(second, 'shadowtest_mod.py'), 'WHERE = "b"\n');
    const script = path.join(dir, 'paths.py');
    fs.writeFileSync(
      script,
      ['import json, sys, shadowtest_mod', 'print(json.dumps({"path": sys.path, "where": shadowtest_mod.WHERE}))'].join('\n'),
    );
    const run = spawnSync(PYTHON!, ['-I', LAUNCHER, '--no-watchdog', '--site', siteDir, '--path', first, '--path', second, '--script', script], {
      input: '',
      encoding: 'utf8',
    });
    expect(run.status).toBe(0);
    const parsed = JSON.parse(run.stdout) as { path: string[]; where: string };
    expect(parsed.where).toBe('a');
    // Python < 3.11 has no -P, so -I still puts the launcher's own directory first there.
    const sysPath = parsed.path.filter((entry) => entry !== path.dirname(LAUNCHER));
    expect(sysPath.slice(0, 2)).toEqual([first, second]);
    expect(sysPath.indexOf(siteDir)).toBeGreaterThan(2);
    // The flag is gone with the classifier: an old command line is refused, not silently ignored.
    const old = spawnSync(PYTHON!, ['-I', LAUNCHER, '--no-watchdog', '--lexical-ic-fallback', '--script', script], { input: '', encoding: 'utf8' });
    expect(old.status).not.toBe(0);
  });
});
