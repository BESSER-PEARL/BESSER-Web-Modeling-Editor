/**
 * The browser's GitHub sign-in, one store for the whole app.
 *
 * Every component that needs GitHub reads this store (through
 * `useGitHubAuth`), so signing in, signing out and a session the backend
 * rejects reach all of them at once, and other tabs follow through the
 * `storage` event. The session id and the username live in this origin's
 * `localStorage` (never in a URL the server logs), so the sign-in outlasts
 * the tab until the backend's one-day session ends.
 *
 * Status:
 * - `checking`: a stored session is being verified; do not start a sign-in yet.
 * - `signed-in`: the session works.
 * - `expired`: the backend rejected the session (401) or it is over a day old;
 *   the username is kept so the UI can offer "Reconnect". Storage remembers
 *   it, so a reload still says so.
 * - `not-in-tab`: a username without a session or an expiry mark, left by a
 *   sign-in from before sessions were shared by tabs. Nothing failed: the UI
 *   offers a plain Connect.
 * - `signed-out`.
 */
import { toast } from 'react-toastify';
import { reportError } from '../errors/reportError';
import { track } from '../analytics/events';
import i18n from '../../i18n';
import { BACKEND_URL } from '../../constants/constant';
import { GITHUB_SESSION_REJECTED_EVENT } from '../../api/api-client';
import { getGitHubAuthStatus, logOutOfGitHub } from '../../api/github';
import { getDesktopApi, type DesktopGitHubSignInResult } from '../../types/desktop';
import {
  expireGitHubSession,
  forgetGitHubSignIn,
  isGitHubSessionExpired,
  isGitHubSignInChange,
  readGitHubSession,
  readGitHubSessionTimestamp,
  readGitHubUsername,
  writeGitHubSession,
  writeGitHubUsername,
} from '../storage/githubStorage';

export type GitHubAuthStatus = 'checking' | 'signed-in' | 'expired' | 'not-in-tab' | 'signed-out';

export interface GitHubAuthState {
  status: GitHubAuthStatus;
  username: string | null;
  session: string | null;
  /** True between starting the OAuth redirect and leaving the page. */
  redirecting: boolean;
}

// The backend keeps sessions in memory for a day.
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const VERIFY_TIMEOUT_MS = 30_000;

const isValidSessionToken = (token: string) => /^[a-zA-Z0-9_-]{10,200}$/.test(token);
const isValidGitHubUsername = (name: string) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(name);

const SIGNED_OUT: GitHubAuthState = { status: 'signed-out', username: null, session: null, redirecting: false };

let state: GitHubAuthState = SIGNED_OUT;
let started = false;
const listeners = new Set<() => void>();

const setState = (next: Partial<GitHubAuthState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

export const getGitHubAuthState = (): GitHubAuthState => state;

/** The session id for `X-GitHub-Session`, or null when not signed in. */
export const getGitHubSession = (): string | null => (state.status === 'signed-in' ? state.session : null);

export function subscribeGitHubAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The session the backend or GitHub refused: keep the username, ask to reconnect. */
export function markGitHubSessionExpired(): void {
  if (state.status !== 'signed-in' && state.status !== 'checking') return;
  // Another tab may already hold a newer session: use it rather than wipe it.
  const stored = readGitHubSession();
  if (stored && stored !== state.session) {
    setState({ status: 'signed-in', session: stored });
    return;
  }
  track('github_session_expired', { reason: 'rejected' });
  // The session ended: keep saying "expired" after a reload.
  expireGitHubSession();
  setState({ status: 'expired', session: null });
}

/** Another tab signed in, out, or saw the session expire: follow it. */
function followOtherTab(event: StorageEvent): void {
  if (!isGitHubSignInChange(event)) return;
  const session = readGitHubSession();
  const username = readGitHubUsername();
  if (session && username) {
    if (session !== state.session || state.status !== 'signed-in') setState({ status: 'signed-in', session, username });
  } else if (!session && !username) {
    if (state.status !== 'signed-out') setState({ ...SIGNED_OUT, redirecting: state.redirecting });
  } else if (!session) {
    setState({ status: isGitHubSessionExpired() ? 'expired' : 'not-in-tab', session: null, username });
  }
}

/** `fromCallback`: the session just came back from the OAuth callback, so this verifies a sign-in. */
async function verifySession(session: string, fromCallback = false): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const response = await getGitHubAuthStatus(session, controller.signal);
    const data: { success?: boolean; username?: string } = await response.json();
    if (state.session !== session) return; // signed out or in again meanwhile
    if (data.success && data.username) {
      writeGitHubUsername(data.username);
      setState({ status: 'signed-in', username: data.username });
      if (fromCallback) track('github_signed_in', { verified: true });
    } else if (fromCallback) {
      track('github_sign_in_failed', { reason: 'session_rejected' });
      expireGitHubSession();
      setState({ status: 'expired', session: null });
    } else {
      markGitHubSessionExpired();
    }
  } catch (error) {
    // The backend could not answer (e.g. restarting during a deploy): keep the
    // session; a GitHub call that gets a 401 marks it expired.
    console.warn('Could not verify the GitHub session; keeping it:', error);
    if (fromCallback) track('github_signed_in', { verified: false });
    if (state.session === session) setState({ status: 'signed-in' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Take the result of an OAuth sign-in: the web callback's URL, or the desktop app's auth
 * window. True when it holds a usable session.
 */
function acceptSignIn(result: { session?: string | null; username?: string | null; error?: string | null }): boolean {
  setState({ redirecting: false });
  if (result.error) {
    track('github_sign_in_failed', { reason: 'oauth_error' });
    reportError(i18n.t('github.toasts.authFailed', { error: result.error }));
    return false;
  }
  const session = result.session;
  const username = result.username ?? null;
  if (!session) return false;
  if (!isValidSessionToken(session) || (username !== null && !isValidGitHubUsername(username))) {
    console.warn('Invalid GitHub sign-in callback rejected');
    track('github_sign_in_failed', { reason: 'invalid_callback' });
    return false;
  }
  writeGitHubSession(session);
  if (username) {
    writeGitHubUsername(username);
    setState({ status: 'signed-in', session, username });
    track('github_signed_in', { verified: false });
    toast.success(i18n.t('github.toasts.signedInAs', { username }));
  } else {
    // A callback without the username: the backend names the account.
    setState({ status: 'checking', session, username: readGitHubUsername() });
    void verifySession(session, true);
  }
  return true;
}

/** The desktop app's auth window answered (see packages/desktop `githubAuthFlow.ts`). */
function acceptDesktopSignIn(result: DesktopGitHubSignInResult): void {
  switch (result.status) {
    case 'signed-in':
      acceptSignIn({ session: result.session, username: result.username ?? null });
      return;
    case 'error':
      acceptSignIn({ error: result.error });
      return;
    case 'cancelled':
      setState({ redirecting: false });
      track('github_sign_in_failed', { reason: 'cancelled' });
      return;
    case 'unavailable':
      setState({ redirecting: false });
      track('github_sign_in_failed', { reason: 'unavailable' });
      reportError(i18n.t('github.toasts.desktopSignInUnavailable'), {
        toastId: 'github-desktop-sign-in-unavailable',
        autoClose: false,
      });
      return;
  }
}

/**
 * Read the sign-in once per page: the OAuth callback's URL fragment, else the
 * stored session (verified with the backend). Later calls do nothing.
 */
export function startGitHubAuth(): void {
  if (started) return;
  started = true;
  window.addEventListener(GITHUB_SESSION_REJECTED_EVENT, markGitHubSessionExpired);
  window.addEventListener('storage', followOtherTab);

  // The callback puts the session in the fragment (never sent to a server or
  // logged by a proxy); an error comes back as a query parameter. For one
  // release a backend may still send `?github_session=&username=`: accepted
  // too, and removed from the address bar at once like the fragment.
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const sessionFromUrl = fragment.get('github_session') ?? query.get('github_session');
  const usernameFromUrl = fragment.get('username') ?? query.get('username');
  const error = query.get('error');
  const cleanUrl = () => window.history.replaceState({}, document.title, window.location.pathname);

  if (error) {
    cleanUrl();
    acceptSignIn({ error });
  } else if (sessionFromUrl) {
    cleanUrl();
    if (acceptSignIn({ session: sessionFromUrl, username: usernameFromUrl })) return;
  }

  const stored = readGitHubSession();
  const username = readGitHubUsername();
  // Signing out forgets the username. A username without a session is
  // "expired" when the session ended, else a sign-in from before sessions
  // were shared by tabs.
  if (!stored) {
    if (username) setState({ status: isGitHubSessionExpired() ? 'expired' : 'not-in-tab', username });
    return;
  }
  if (!username) return;
  const age = Date.now() - readGitHubSessionTimestamp();
  if (age > SESSION_MAX_AGE_MS) {
    track('github_session_expired', { reason: 'age' });
    expireGitHubSession();
    setState({ status: 'expired', username });
    return;
  }
  setState({ status: 'checking', session: stored, username });
  void verifySession(stored);
}

/**
 * Leave for GitHub's sign-in page; the callback brings the session back.
 * `source` names the button that started it; anything else (e.g. a click
 * event, when passed straight to `onClick`) counts as `unknown`.
 */
export function signInWithGitHub(source?: unknown): void {
  track('github_sign_in_started', { source: typeof source === 'string' ? source : 'unknown' });
  setState({ redirecting: true });
  const desktop = getDesktopApi();
  if (desktop?.signInWithGitHub) {
    // The desktop app: the OAuth flow runs in its auth window and the session comes back here,
    // instead of the callback landing on the web editor.
    desktop.signInWithGitHub().then(acceptDesktopSignIn, (error: unknown) => {
      setState({ redirecting: false });
      reportError(i18n.t('github.toasts.authFailed', { error: 'desktop' }), { error });
    });
    return;
  }
  window.location.href = `${BACKEND_URL}/github/auth/login`;
}

/** End the session here and on the backend (which also revokes the GitHub token). */
export async function signOutOfGitHub(): Promise<void> {
  const { session } = state;
  forgetGitHubSignIn();
  setState(SIGNED_OUT);
  // The desktop app's auth window keeps GitHub's own cookies: without this, the next sign-in
  // would reuse the account just signed out of, without asking.
  getDesktopApi()
    ?.signOutOfGitHub?.()
    .catch((error: unknown) => console.warn('The desktop app could not forget the GitHub sign-in:', error));
  if (session) track('github_signed_out', {});
  if (!session) return;
  try {
    await logOutOfGitHub(session);
  } catch (error) {
    console.error('Failed to sign out of GitHub:', error);
  }
}

/** Tests only: start signed in with `session`, as after a verified sign-in. */
export function signInToGitHubForTests(session: string, username = 'octocat'): void {
  started = true;
  setState({ status: 'signed-in', session, username, redirecting: false });
}

/** Tests only: forget the page's sign-in so the next `startGitHubAuth` reads storage again. */
export function resetGitHubAuthForTests(): void {
  window.removeEventListener(GITHUB_SESSION_REJECTED_EVENT, markGitHubSessionExpired);
  window.removeEventListener('storage', followOtherTab);
  started = false;
  state = SIGNED_OUT;
  listeners.forEach((listener) => listener());
}
