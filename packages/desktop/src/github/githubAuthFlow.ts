/**
 * GitHub sign-in inside the desktop app (deliverables CONTRACTS §4): the pure part.
 *
 * The backend runs GitHub's OAuth web flow (`/github/auth/login` → github.com → its
 * `/github/auth/callback`, which redirects to its DEPLOYMENT_URL with
 * `#github_session=<id>&username=<login>`, or `?error=<code>`). In a browser that last redirect
 * lands on the web editor. The desktop app runs the same flow in a dedicated, unprivileged auth
 * window and catches that last redirect before it loads, so the session comes back to the app.
 * No backend change: the hosted backend's OAuth app and callback are used as they are.
 *
 * The local backend has no OAuth app of its own. A build can give it one (a GitHub OAuth App
 * with the loopback callback `http://127.0.0.1/besser_api/github/auth/callback`; GitHub accepts any
 * port on a loopback callback): see `localOAuthEnv` and packages/desktop/README.md, "GitHub sign-in".
 */
import type { GitHubSignInResult } from '../shared/contract';
import { APP_ORIGIN } from '../shared/contract';

export const GITHUB_ORIGIN = 'https://github.com';

/** Where the local backend's OAuth flow returns: caught by the auth window, never loaded. */
export const LOCAL_OAUTH_RETURN_URL = `${APP_ORIGIN}/github-signed-in`;

export interface GitHubOAuthApp {
  clientId: string;
  clientSecret: string;
}

/** The backend URL that starts the flow. */
export const githubLoginUrl = (backendUrl: string): string => `${backendUrl.replace(/\/+$/, '')}/github/auth/login`;

const SESSION_RE = /^[A-Za-z0-9_-]{10,200}$/;
const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const ERROR_RE = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * The result a URL the flow is about to load carries: the session (fragment), or the error
 * (query) the callback redirects with; null for every other URL (the flow goes on).
 */
export function parseCallbackUrl(url: string): GitHubSignInResult | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // The flow is still on GitHub (its own pages may carry an `error` parameter).
  if (parsed.origin === GITHUB_ORIGIN) return null;
  const fragment = new URLSearchParams(parsed.hash.slice(1));
  const session = fragment.get('github_session') ?? parsed.searchParams.get('github_session');
  if (session) {
    const username = fragment.get('username') ?? parsed.searchParams.get('username') ?? undefined;
    if (!SESSION_RE.test(session) || (username !== undefined && !USERNAME_RE.test(username))) {
      return { status: 'error', error: 'invalid_callback' };
    }
    return { status: 'signed-in', session, ...(username ? { username } : {}) };
  }
  const error = parsed.searchParams.get('error');
  if (error) return { status: 'error', error: ERROR_RE.test(error) ? error : 'oauth_error' };
  return null;
}

/**
 * Which pages the auth window may load: the backend (its login and callback) and https pages
 * (GitHub's sign-in, and an organisation's SSO it may hand over to). Nothing else: no file:,
 * no app:, no plain http except the backend itself.
 */
export function isAllowedAuthPage(url: string, backendUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  try {
    if (parsed.origin === new URL(backendUrl).origin) return true;
  } catch {
    return false;
  }
  return parsed.protocol === 'https:';
}

/**
 * The OAuth app a build gives its local backend: baked in at build time (scripts/build.mjs,
 * `BESSER_DESKTOP_GITHUB_CLIENT_ID` + `_SECRET`), or from the environment in an unpackaged run.
 */
export function resolveOAuthApp(
  baked: Partial<GitHubOAuthApp> | null | undefined,
  env: NodeJS.ProcessEnv,
  isPackaged: boolean,
): GitHubOAuthApp | null {
  const pick = (a?: string, b?: string) => (a?.trim() ? a.trim() : b?.trim() ? b.trim() : '');
  const clientId = pick(baked?.clientId, isPackaged ? undefined : env.BESSER_DESKTOP_GITHUB_CLIENT_ID);
  const clientSecret = pick(baked?.clientSecret, isPackaged ? undefined : env.BESSER_DESKTOP_GITHUB_CLIENT_SECRET);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** The local backend's OAuth environment: the loopback callback on its own port, back to the app. */
export function localOAuthEnv(app: GitHubOAuthApp | null, port: number): Record<string, string> {
  if (!app) return {};
  return {
    GITHUB_CLIENT_ID: app.clientId,
    GITHUB_CLIENT_SECRET: app.clientSecret,
    GITHUB_REDIRECT_URI: `http://127.0.0.1:${port}/besser_api/github/auth/callback`,
    DEPLOYMENT_URL: LOCAL_OAUTH_RETURN_URL,
  };
}

/** Whether sign-in can work against this backend; the reason when it cannot. */
export function signInAvailability(
  activeBackend: 'local' | 'hosted' | 'custom',
  localOAuth: boolean,
): { ok: true } | { ok: false; reason: 'local-backend-without-oauth-app' } {
  if (activeBackend === 'local' && !localOAuth) return { ok: false, reason: 'local-backend-without-oauth-app' };
  return { ok: true };
}
