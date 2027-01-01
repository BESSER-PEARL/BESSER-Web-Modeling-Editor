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
 * A sign-in is tied to the tab that started it: it keeps a random verifier and
 * sends only its hash; the OAuth callback brings back a one-time code, which the
 * backend exchanges for the session only with that verifier.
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
import { ApiError, GITHUB_SESSION_REJECTED_EVENT } from '../../api/api-client';
import { exchangeGitHubSignInCode, getGitHubAuthStatus, logOutOfGitHub } from '../../api/github';
import {
  expireGitHubSession,
  forgetGitHubSignIn,
  isGitHubSessionExpired,
  isGitHubSignInChange,
  readGitHubSession,
  readGitHubSessionTimestamp,
  readGitHubUsername,
  takeGitHubSignInVerifier,
  writeGitHubSession,
  writeGitHubSignInVerifier,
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

/** The text for a sign-in's `?error=` code. The code comes from the URL, so it is never shown. */
const signInErrorText = (error: string): string => {
  switch (error) {
    case 'access_denied':
      return i18n.t('github.toasts.signInCancelled');
    case 'invalid_state':
      return i18n.t('github.toasts.signInExpired');
    default:
      return i18n.t('github.toasts.authFailed');
  }
};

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

async function verifySession(session: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const response = await getGitHubAuthStatus(session, controller.signal);
    const data: { success?: boolean; username?: string } = await response.json();
    if (state.session !== session) return; // signed out or in again meanwhile
    if (data.success && data.username) {
      writeGitHubUsername(data.username);
      setState({ status: 'signed-in', username: data.username });
    } else {
      markGitHubSessionExpired();
    }
  } catch (error) {
    // The backend could not answer (e.g. restarting during a deploy): keep the
    // session; a GitHub call that gets a 401 marks it expired.
    console.warn('Could not verify the GitHub session; keeping it:', error);
    if (state.session === session) setState({ status: 'signed-in' });
  } finally {
    clearTimeout(timer);
  }
}

/** Exchange the OAuth callback's code for the session of the account that signed in. */
async function finishSignIn(code: string, verifier: string): Promise<void> {
  try {
    const { session_id: session, username } = await exchangeGitHubSignInCode(code, verifier);
    writeGitHubSession(session);
    writeGitHubUsername(username);
    setState({ status: 'signed-in', session, username });
    track('github_signed_in', { verified: true });
    toast.success(i18n.t('github.toasts.signedInAs', { username }));
  } catch (error) {
    const refused = error instanceof ApiError && error.status === 400;
    track('github_sign_in_failed', { reason: refused ? 'session_rejected' : 'request' });
    reportError(i18n.t(refused ? 'github.toasts.signInExpired' : 'github.toasts.authFailed'), { error });
    restoreStoredSignIn();
  }
}

/**
 * Read the sign-in once per page: the OAuth callback's one-time code, else the
 * stored session (verified with the backend). Later calls do nothing.
 */
export function startGitHubAuth(): void {
  if (started) return;
  started = true;
  window.addEventListener(GITHUB_SESSION_REJECTED_EVENT, markGitHubSessionExpired);
  window.addEventListener('storage', followOtherTab);

  // The callback puts its code in the fragment, which is never sent to a server
  // or logged by a proxy; an error comes back as a query parameter.
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const error = query.get('error');
  const code = fragment.get('github_code');
  // A session is only ever taken from the backend: one in the URL may be anyone's.
  const sessionInUrl = fragment.has('github_session') || query.has('github_session');

  if (error || code || sessionInUrl) {
    window.history.replaceState({}, document.title, window.location.pathname);
    const verifier = takeGitHubSignInVerifier();
    if (code && verifier && !error && !sessionInUrl) {
      setState({ status: 'checking', session: null, username: readGitHubUsername() });
      void finishSignIn(code, verifier);
      return;
    }
    track('github_sign_in_failed', { reason: error ? 'oauth_error' : 'invalid_callback' });
    reportError(error ? signInErrorText(error) : i18n.t('github.toasts.signInExpired'));
  }
  restoreStoredSignIn();
}

/** The sign-in this browser already had, verified with the backend. */
function restoreStoredSignIn(): void {
  const stored = readGitHubSession();
  const username = readGitHubUsername();
  // Signing out forgets the username. A username without a session is
  // "expired" when the session ended, else a sign-in from before sessions
  // were shared by tabs.
  if (!stored || !username) {
    setState({ status: !username ? 'signed-out' : isGitHubSessionExpired() ? 'expired' : 'not-in-tab', username });
    return;
  }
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
export async function signInWithGitHub(source?: unknown): Promise<void> {
  track('github_sign_in_started', { source: typeof source === 'string' ? source : 'unknown' });
  if (!crypto.subtle) {
    // Browsers offer it only over https and on localhost.
    track('github_sign_in_failed', { reason: 'request' });
    reportError(i18n.t('github.toasts.needsSecureConnection'));
    return;
  }
  setState({ redirecting: true });
  try {
    const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    writeGitHubSignInVerifier(verifier);
    window.location.href = `${BACKEND_URL}/github/auth/login?challenge=${challenge}`;
  } catch (error) {
    // No storage: the browser blocks it for this site.
    setState({ redirecting: false });
    track('github_sign_in_failed', { reason: 'request' });
    reportError(i18n.t('github.toasts.authFailed'), { error });
  }
}

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** End the session here and on the backend (which also revokes the GitHub token). */
export async function signOutOfGitHub(): Promise<void> {
  const { session } = state;
  forgetGitHubSignIn();
  setState(SIGNED_OUT);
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
