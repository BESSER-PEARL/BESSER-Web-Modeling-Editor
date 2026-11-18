import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Windows: the `taskkill` command for a process tree (`/T`), forced (`/F`) for SIGKILL. A
 * backstop: the sidecar launcher already sits in a kill-on-close Job object
 * (python/besser_sidecar.py), so its whole tree dies the moment it exits.
 */
export function windowsTreeKill(pid: number, signal: NodeJS.Signals): { command: string; args: string[] } {
  const args = ['/pid', String(pid), '/T'];
  if (signal === 'SIGKILL') args.push('/F');
  return { command: 'taskkill', args };
}

/**
 * Kill a process and everything it started. On POSIX the backend is spawned `detached`, so it
 * leads its own process group and `kill(-pid)` reaches uvicorn's children too; on Windows
 * `taskkill /T` walks the tree (and the launcher's Job object takes the rest).
 */
export function killProcessTree(pid: number, signal: NodeJS.Signals = 'SIGTERM', platform = process.platform): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (platform === 'win32') {
    const { command, args } = windowsTreeKill(pid, signal);
    try {
      spawn(command, args, { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined);
    } catch {
      // already gone
    }
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // already gone
    }
  }
}

/** Resolves once `child` has exited, or after `timeoutMs` (false). */
export function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once('exit', onExit);
  });
}

/** Ask politely, then force: SIGTERM the tree, wait, then SIGKILL (taskkill /F) it. */
export async function stopProcessTree(child: ChildProcess, graceMs = 4_000): Promise<void> {
  const pid = child.pid;
  if (pid === undefined) return;
  killProcessTree(pid, 'SIGTERM');
  if (await waitForExit(child, graceMs)) return;
  killProcessTree(pid, 'SIGKILL');
  await waitForExit(child, 2_000);
}
