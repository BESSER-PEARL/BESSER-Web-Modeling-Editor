/**
 * Pure security policy: which URLs a window may navigate to, which open in the system
 * browser, and the Content-Security-Policy for the packaged webapp.
 */
import type { DesktopRuntime } from '../shared/contract';
import { APP_ORIGIN } from '../shared/contract';
import { httpAndSocketOrigins } from '../backend/urls';

const parse = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/** `new URL('app://besser/x').origin` is "null" for non-special schemes; compare by hand. */
export function originOf(value: string): string | null {
  const url = parse(value);
  if (!url) return null;
  if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'ws:' || url.protocol === 'wss:') {
    return url.origin;
  }
  return url.host ? `${url.protocol}//${url.host}` : null;
}

/** In-window navigation is allowed only within the app's own origin(s). */
export function isInternalUrl(value: string, allowedOrigins: string[]): boolean {
  const origin = originOf(value);
  return origin !== null && allowedOrigins.includes(origin);
}

/** Only web and mail links go to the OS; never file:, javascript:, custom schemes, etc. */
export function isSafeExternalUrl(value: string): boolean {
  const url = parse(value);
  return !!url && (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:');
}

/** GrapesJS loads its icon font from here by default (mirrors packages/server/src/main/security-headers.ts). */
const GRAPESJS_ICONS = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/4.7.0/';
const GTAG_SCRIPTS = 'https://www.googletagmanager.com/gtag/';

/**
 * The webapp's CSP for the `app://` origin. Mirrors the Express server's policy
 * (`packages/server/src/main/security-headers.ts`): no inline script, so the BYOK key in
 * sessionStorage stays out of reach of injected markup. The backend and agent origins come
 * from the runtime, since they change with the backend mode.
 */
export function buildWebappCsp(runtime: Pick<DesktopRuntime, 'backendUrl' | 'agentWsUrl'>): string {
  const isLocal = /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(runtime.backendUrl);
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'wasm-unsafe-eval'", GTAG_SCRIPTS],
    // Fonts are self-hosted (@fontsource in the webapp's index.tsx); only GrapesJS's icon font is not.
    'style-src': ["'self'", "'unsafe-inline'", GRAPESJS_ICONS],
    'font-src': ["'self'", 'data:', GRAPESJS_ICONS],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'connect-src': [
      "'self'",
      'https://raw.githubusercontent.com',
      'https://*.google-analytics.com',
      'https://*.analytics.google.com',
      'https://*.googletagmanager.com',
      ...httpAndSocketOrigins(runtime.backendUrl),
      ...httpAndSocketOrigins(runtime.agentWsUrl),
      ...(isLocal ? ['http://127.0.0.1:*', 'ws://127.0.0.1:*', 'http://localhost:*', 'ws://localhost:*'] : []),
    ],
    'media-src': ["'self'", 'blob:', 'data:', 'https:'],
    'worker-src': ["'self'", 'blob:'],
    'frame-src': ["'self'", 'https:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${[...new Set(values)].join(' ')}`)
    .join('; ');
}

/** CSP for the desktop's own pages (settings, about, splash): nothing but themselves. */
export const DESKTOP_PAGES_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Origins a main window may navigate within. */
export function allowedMainOrigins(devServerUrl?: string): string[] {
  const origins = [APP_ORIGIN];
  if (devServerUrl) {
    const dev = originOf(devServerUrl);
    if (dev) origins.push(dev);
  }
  return origins;
}
