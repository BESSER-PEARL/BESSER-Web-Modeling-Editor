/**
 * The desktop app's per-launch local token (deliverables CONTRACTS §1).
 *
 * The desktop app runs the BESSER backend and the modeling agent on 127.0.0.1 and gives the
 * editor a random token through its preload (`window.besserDesktop.runtime.localToken`). Every
 * request to that local backend carries it as the `X-BESSER-Local-Token` header and the local
 * agent's WebSocket as the `token` query parameter. Nothing else ever gets it: not the hosted
 * services, not a custom backend, not GitHub. In a browser there is no runtime and every helper
 * here is a no-op.
 */
import { getDesktopApi } from '../types/desktop';

export const LOCAL_TOKEN_HEADER = 'X-BESSER-Local-Token';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const parse = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** `http(s)://h:p` and `ws(s)://h:p` of a loopback URL, or [] for anything else. */
const loopbackOrigins = (url: string | undefined): string[] => {
  const parsed = url ? parse(url) : null;
  if (!parsed || !LOOPBACK_HOSTS.has(parsed.hostname)) return [];
  const rest = parsed.host;
  if (parsed.protocol === 'http:' || parsed.protocol === 'ws:') return [`http://${rest}`, `ws://${rest}`];
  if (parsed.protocol === 'https:' || parsed.protocol === 'wss:') return [`https://${rest}`, `wss://${rest}`];
  return [];
};

/** The token when `url` points at this launch's local backend or agent, else null. */
export function localTokenFor(url: string): string | null {
  const runtime = getDesktopApi()?.runtime;
  const token = runtime?.localToken;
  if (!runtime || !token) return null;
  const target = parse(url);
  if (!target) return null;
  const origins = [
    ...(runtime.activeBackend === 'local' ? loopbackOrigins(runtime.backendUrl) : []),
    ...(runtime.activeAgent === 'local' ? loopbackOrigins(runtime.agentWsUrl) : []),
  ];
  return origins.includes(target.origin) ? token : null;
}

/** `{ 'X-BESSER-Local-Token': token }` for a local backend URL, else `{}`. */
export function localTokenHeaders(url: string): Record<string, string> {
  const token = localTokenFor(url);
  return token ? { [LOCAL_TOKEN_HEADER]: token } : {};
}

/** The WebSocket URL with `token=` added when it is this launch's local agent or backend. */
export function withLocalTokenParam(wsUrl: string): string {
  const token = localTokenFor(wsUrl);
  if (!token) return wsUrl;
  const url = new URL(wsUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

/**
 * `headers` with the token added when `url` is a local sidecar; `headers` itself (possibly
 * undefined) otherwise, so requests to any other host are sent exactly as before.
 */
export function withLocalTokenHeaders(url: string, headers?: HeadersInit): HeadersInit | undefined {
  const token = localTokenFor(url);
  if (!token) return headers;
  const merged = new Headers(headers);
  merged.set(LOCAL_TOKEN_HEADER, token);
  return Object.fromEntries(merged.entries());
}
