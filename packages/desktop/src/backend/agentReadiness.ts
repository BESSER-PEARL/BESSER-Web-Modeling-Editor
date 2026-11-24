/**
 * When the local modeling agent counts as ready. `SidecarManager` calls `isAgentReady` and
 * nothing else knows how readiness is decided.
 *
 * The agent's documented signal (modeling-agent `src/app/handshake.py`, deliverables
 * completion/AGENT-HANDOFF.md): its WebSocket port answers `GET /health` with
 * `200 {"status": "ok", ...}` once BAF has finished starting, `503 {"status": "starting"}` before,
 * and `401` without the per-launch local token (sent here as `X-BESSER-Local-Token`).
 *
 * An older agent (a runtime built before that change) has no `/health`: its WebSocket server
 * answers a plain GET with an upgrade error. For it, a TCP accept is the signal, as before (BAF
 * opens the socket only after it has loaded, and an agent older than 8.2.0 after training its
 * intent classifiers).
 */
import net from 'node:net';

import { LOCAL_HOST } from './urls';
import { localTokenHeaders } from './localToken';

export const agentAcceptsConnections = (port: number, host = LOCAL_HOST): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(1_500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

export async function isAgentReady(
  port: number,
  token: string | undefined,
  deps: { fetch?: FetchLike; tcp?: (port: number) => Promise<boolean> } = {},
): Promise<boolean> {
  const doFetch: FetchLike = deps.fetch ?? (fetch as unknown as FetchLike);
  const tcp = deps.tcp ?? agentAcceptsConnections;
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await doFetch(`http://${LOCAL_HOST}:${port}/health`, {
      headers: localTokenHeaders(token),
      signal: AbortSignal.timeout(2_000),
    });
  } catch {
    // Not listening yet (refused), or an old server that dropped the plain GET.
    return tcp(port);
  }
  if (response.status === 200) {
    const body = (await response.json().catch(() => null)) as { status?: unknown } | null;
    // 200 from something else than the agent's health route: trust the socket.
    return body && typeof body === 'object' && 'status' in body ? body.status === 'ok' : tcp(port);
  }
  // Starting, or refusing our token: not ready.
  if (response.status === 503 || response.status === 401) return false;
  // An agent without /health (426/400 upgrade errors, 404): the socket accepted us.
  return tcp(port);
}
