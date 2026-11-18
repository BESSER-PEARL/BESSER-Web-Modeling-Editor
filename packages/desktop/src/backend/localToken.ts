/**
 * The per-launch local token (deliverables CONTRACTS §1, review finding S1).
 *
 * The local backend and agent listen on 127.0.0.1, where any process of any user on the machine
 * can reach them. The app creates a random token at every launch and hands it to:
 *   - both sidecars, in `BESSER_LOCAL_TOKEN` (a service that knows the variable then refuses
 *     requests without it; an older one ignores it and works as before);
 *   - its own health checks, as the `X-BESSER-Local-Token` header;
 *   - the editor window only, through the sandboxed preload (`runtime.localToken`), which adds it
 *     to its local backend requests (header) and to the local agent's WebSocket (`token=`).
 * The Settings/About pages never get it, and it is never written to disk or to a log.
 */
import { randomBytes } from 'node:crypto';

import type { DesktopRuntime } from '../shared/contract';

export const LOCAL_TOKEN_ENV = 'BESSER_LOCAL_TOKEN';
export const LOCAL_TOKEN_HEADER = 'X-BESSER-Local-Token';

/** 32 random bytes as hex (64 characters). */
export function createLocalToken(): string {
  return randomBytes(32).toString('hex');
}

/** True when the runtime uses a sidecar of this launch, i.e. when the token means something. */
export function usesLocalSidecar(runtime: Pick<DesktopRuntime, 'activeBackend' | 'activeAgent'>): boolean {
  return runtime.activeBackend === 'local' || runtime.activeAgent === 'local';
}

/** The runtime with the token only when a local sidecar needs it. */
export function withLocalToken(runtime: DesktopRuntime, token: string | undefined): DesktopRuntime {
  const { localToken: _drop, ...rest } = runtime;
  return token && usesLocalSidecar(runtime) ? { ...rest, localToken: token } : rest;
}

/** The runtime as anything but the editor window may see it: never the token. */
export function withoutLocalToken<T extends DesktopRuntime>(runtime: T): Omit<T, 'localToken'> {
  const { localToken: _drop, ...rest } = runtime;
  return rest;
}

/** Headers for a request of the app itself to a local sidecar. */
export function localTokenHeaders(token: string | undefined): Record<string, string> {
  return token ? { [LOCAL_TOKEN_HEADER]: token } : {};
}
