// Development launcher: build main + preloads, wait for the webapp's Vite dev server, then
// start Electron pointed at it. Used by `npm run dev:desktop` at the repository root, which
// runs the webapp dev server alongside.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { withDevEngines } from './features.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devServerUrl = process.env.BESSER_DESKTOP_DEV_SERVER_URL || 'http://localhost:8080';
const { hostname, port } = new URL(devServerUrl);

const run = (cmd, args, env = process.env) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: root, stdio: 'inherit', env });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))));
  });

const waitForPort = async (host, p, timeoutMs = 120_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const open = await new Promise((resolve) => {
      const socket = net.connect({ host, port: Number(p) }, () => {
        socket.end();
        resolve(true);
      });
      socket.on('error', () => resolve(false));
    });
    if (open) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${host}:${p}`);
};

// The development opt-in for the CLI assistant engines (off in every other build; features.mjs).
await run(process.execPath, [path.join(root, 'scripts/build.mjs')], withDevEngines(process.env));
console.log(`Waiting for the webapp dev server at ${devServerUrl}…`);
await waitForPort(hostname === 'localhost' ? '127.0.0.1' : hostname, port || '80');

const electron = createRequire(import.meta.url)('electron');
const env = { ...process.env, BESSER_DESKTOP_DEV_SERVER_URL: devServerUrl };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['.', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit', env });
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
