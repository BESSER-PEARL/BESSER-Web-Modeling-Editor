/** Pure URL resolution: which backend and agent the renderer talks to. */
import type { BackendMode, DesktopRuntime } from '../shared/contract';
import { APP_ORIGIN } from '../shared/contract';
import { BACKEND_API_PREFIX, BACKEND_HEALTH_PATH, HOSTED_AGENT_WS_URL, HOSTED_BACKEND_URL } from '../shared/defaults';

export const LOCAL_HOST = '127.0.0.1';

export const localBackendUrl = (port: number): string => `http://${LOCAL_HOST}:${port}${BACKEND_API_PREFIX}`;
export const localHealthUrl = (port: number): string => `http://${LOCAL_HOST}:${port}${BACKEND_HEALTH_PATH}`;

const parse = (value: string | undefined): URL | null => {
  if (!value) return null;
  try {
    return new URL(value.trim());
  } catch {
    return null;
  }
};

/** An http(s) URL without a trailing slash, or null. */
export function normalizeHttpUrl(value: string | undefined): string | null {
  const url = parse(value);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null;
  return url.toString().replace(/\/+$/, '');
}

/** A ws(s) URL without a trailing slash, or null. */
export function normalizeWsUrl(value: string | undefined): string | null {
  const url = parse(value);
  if (!url || (url.protocol !== 'ws:' && url.protocol !== 'wss:')) return null;
  return url.toString().replace(/\/+$/, '');
}

export interface ResolveRuntimeInput {
  mode: BackendMode;
  /** Port of a local backend that was (or is being) started; absent when none could be. */
  localPort?: number;
  /** Why no local backend could be started (shown in the banner). */
  localUnavailableReason?: string;
  /** `agentWsUrl` setting. */
  agentWsSetting?: string;
  /** `BESSER_DESKTOP_BACKEND_URL`: points the app at an already-running backend (dev). */
  envBackendUrl?: string;
  /** `BESSER_DESKTOP_AGENT_WS_URL`. */
  envAgentWsUrl?: string;
}

export function resolveAgentWsUrl(input: Pick<ResolveRuntimeInput, 'agentWsSetting' | 'envAgentWsUrl'>): string {
  return normalizeWsUrl(input.agentWsSetting) ?? normalizeWsUrl(input.envAgentWsUrl) ?? HOSTED_AGENT_WS_URL;
}

export function resolveRuntime(input: ResolveRuntimeInput): DesktopRuntime {
  const agentWsUrl = resolveAgentWsUrl(input);
  const custom = normalizeHttpUrl(input.envBackendUrl);
  if (custom) return { backendUrl: custom, agentWsUrl, activeBackend: 'custom' };
  if (input.mode === 'hosted') return { backendUrl: HOSTED_BACKEND_URL, agentWsUrl, activeBackend: 'hosted' };
  if (input.localPort) return { backendUrl: localBackendUrl(input.localPort), agentWsUrl, activeBackend: 'local' };
  return {
    backendUrl: HOSTED_BACKEND_URL,
    agentWsUrl,
    activeBackend: 'hosted',
    fallbackReason: input.localUnavailableReason ?? 'The local backend is not available.',
  };
}

/**
 * Origins the local backend accepts (its `CORS_ORIGINS`, which replaces the backend's own
 * defaults): the app's origin only, plus the Vite dev server's in development. Nothing else in
 * a browser (the hosted editor, another project's dev server on :8080/:5173) may call it.
 * The packaged app passes no dev server URL.
 */
export function localCorsOrigins(devServerUrl?: string): string {
  const origins = new Set<string>([APP_ORIGIN]);
  const dev = parse(devServerUrl);
  if (dev && (dev.protocol === 'http:' || dev.protocol === 'https:')) origins.add(dev.origin);
  return [...origins].join(',');
}

/** `https://host/x` → [`https://host`, `wss://host`]; CSP lists the schemes separately. */
export function httpAndSocketOrigins(url: string | undefined): string[] {
  const parsed = parse(url);
  if (!parsed) return [];
  const origin = parsed.origin;
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return [origin, origin.replace(/^http/, 'ws')];
  if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') return [origin, origin.replace(/^ws/, 'http')];
  return [];
}
