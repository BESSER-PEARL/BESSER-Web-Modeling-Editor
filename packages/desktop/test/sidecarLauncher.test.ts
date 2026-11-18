/**
 * The Python launcher (python/besser_sidecar.py) with a real interpreter: it exits when the
 * app goes away, never passes the key on, and hands it to the agent. Skipped without python3.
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

  it('removes the key from the environment and makes it the default BYOK key of the agent', async () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'src', 'llm'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'llm', '__init__.py'), '');
    fs.writeFileSync(
      path.join(dir, 'src', 'llm', 'byok.py'),
      'def set_current(provider, api_key, model=None, base_url=None):\n    return (provider, api_key, model, base_url)\n',
    );
    const script = path.join(dir, 'agent.py');
    fs.writeFileSync(
      script,
      [
        'import json, os, subprocess, sys',
        'from llm import byok',
        'child_env = subprocess.run([sys.executable, "-c", "import os; print(os.environ.get(\'BESSER_DESKTOP_LLM_KEY\', \'\'))"], capture_output=True, text=True).stdout.strip()',
        'print(json.dumps({"env": os.environ.get("BESSER_DESKTOP_LLM_KEY"), "child": child_env,',
        '  "default": byok.set_current("", "", "m", None), "own": byok.set_current("openai", "sk-own", None, "http://x")}))',
      ].join('\n'),
    );
    const result = spawnSync(PYTHON!, ['-I', LAUNCHER, '--no-watchdog', '--path', path.join(dir, 'src'), '--agent-key', '--script', script], {
      env: { ...process.env, BESSER_DESKTOP_LLM_KEY: 'sk-ant-secret', BESSER_DESKTOP_LLM_PROVIDER: 'anthropic' },
      encoding: 'utf8',
    });
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      env: null,
      child: '',
      default: ['anthropic', 'sk-ant-secret', 'm', null],
      own: ['openai', 'sk-own', null, 'http://x'],
    });
  });
});
