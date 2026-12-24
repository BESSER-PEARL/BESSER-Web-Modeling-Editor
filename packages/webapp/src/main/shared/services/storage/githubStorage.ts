/**
 * What the browser keeps for GitHub: the sign-in (session id and username in
 * localStorage, shared by the browser's tabs) and the intents that survive the
 * OAuth redirect. The sign-in functions throw like `Storage` does (githubAuth
 * decides); the intent functions are best effort and never throw.
 */
import {
  localStorageGitHubPushedExportPrefix,
  localStorageGitHubSession,
  localStorageGitHubSessionExpired,
  localStorageGitHubSessionTimestamp,
  localStorageGitHubUsername,
  sessionStorageBumlImportIntent,
  sessionStorageContinueFromGithubIntent,
  sessionStorageGitHubSignInVerifier,
  sessionStorageSpecDrivenPushIntent,
} from '../../constants/constant';
import { forgetRunPrincipal } from './runPrincipalStorage';

/* ---- Sign-in ---- */

const SIGN_IN_KEYS: readonly string[] = [localStorageGitHubSession, localStorageGitHubSessionExpired, localStorageGitHubUsername];

/** A `storage` event (another tab's write) that changes the sign-in; a null key is a `clear()`. */
export const isGitHubSignInChange = (event: StorageEvent): boolean =>
  event.storageArea === localStorage && (event.key === null || SIGN_IN_KEYS.includes(event.key));

export const readGitHubSession = (): string | null => localStorage.getItem(localStorageGitHubSession);

/** Epoch ms the stored session was received, 0 when unknown. */
export const readGitHubSessionTimestamp = (): number =>
  parseInt(localStorage.getItem(localStorageGitHubSessionTimestamp) || '0', 10);

/** Store a new session for the browser; it is no longer "expired". */
export function writeGitHubSession(session: string): void {
  localStorage.setItem(localStorageGitHubSession, session);
  localStorage.setItem(localStorageGitHubSessionTimestamp, String(Date.now()));
  localStorage.removeItem(localStorageGitHubSessionExpired);
}

export function clearGitHubSession(): void {
  localStorage.removeItem(localStorageGitHubSession);
  localStorage.removeItem(localStorageGitHubSessionTimestamp);
}

/** Drop the session and remember that it expired. */
export function expireGitHubSession(): void {
  clearGitHubSession();
  localStorage.setItem(localStorageGitHubSessionExpired, '1');
}

export const isGitHubSessionExpired = (): boolean => !!localStorage.getItem(localStorageGitHubSessionExpired);

export const readGitHubUsername = (): string | null => localStorage.getItem(localStorageGitHubUsername);

export const writeGitHubUsername = (username: string): void =>
  localStorage.setItem(localStorageGitHubUsername, username);

/**
 * Sign-out: forget the session, the expired mark, the username and the run
 * principal (a signed-in user's principal owns all of that user's runs, from
 * any session, so it must not outlive the sign-in in this tab).
 */
export function forgetGitHubSignIn(): void {
  clearGitHubSession();
  localStorage.removeItem(localStorageGitHubSessionExpired);
  localStorage.removeItem(localStorageGitHubUsername);
  forgetRunPrincipal();
}

/** Keep the sign-in's verifier in this tab, where the OAuth redirect returns. */
export const writeGitHubSignInVerifier = (verifier: string): void =>
  sessionStorage.setItem(sessionStorageGitHubSignInVerifier, verifier);

/** The verifier of the sign-in this tab started, or null; it is forgotten, so it serves once. */
export function takeGitHubSignInVerifier(): string | null {
  const verifier = sessionStorage.getItem(sessionStorageGitHubSignInVerifier);
  sessionStorage.removeItem(sessionStorageGitHubSignInVerifier);
  return verifier;
}

/* ---- "Continue from GitHub" (Project Hub) intent ---- */

/** The stored intent that opens the repo picker; any other value is a JSON resume point. */
export const CONTINUE_FROM_GITHUB_REPO_PICKER = '1';

/** The stored intent: `CONTINUE_FROM_GITHUB_REPO_PICKER`, or a JSON resume point. */
export function readContinueFromGithubIntent(): string | null {
  try {
    return sessionStorage.getItem(sessionStorageContinueFromGithubIntent);
  } catch {
    return null;
  }
}

export function writeContinueFromGithubIntent(value = CONTINUE_FROM_GITHUB_REPO_PICKER): void {
  try {
    sessionStorage.setItem(sessionStorageContinueFromGithubIntent, value);
  } catch {
    // sign-in still proceeds; the hub opens at its default step
  }
}

export function clearContinueFromGithubIntent(): void {
  try {
    sessionStorage.removeItem(sessionStorageContinueFromGithubIntent);
  } catch {
    // ignore
  }
}

/* ---- `?buml=` import intent ---- */

/** The `?buml=` link to import after the GitHub sign-in returns, or null. */
export function readBumlImportIntent(): string | null {
  try {
    return sessionStorage.getItem(sessionStorageBumlImportIntent);
  } catch {
    return null;
  }
}

export function writeBumlImportIntent(url: string): void {
  try {
    sessionStorage.setItem(sessionStorageBumlImportIntent, url);
  } catch {
    // sign-in still proceeds; the user opens the link again
  }
}

export function clearBumlImportIntent(): void {
  try {
    sessionStorage.removeItem(sessionStorageBumlImportIntent);
  } catch {
    // ignore
  }
}

/* ---- Spec-Driven "Push to GitHub" intent ---- */

export interface SpecDrivenPushIntent {
  runId?: string;
  projectId?: string;
}

export function writeSpecDrivenPushIntent(intent: { runId: string; projectId: string }): void {
  try {
    sessionStorage.setItem(sessionStorageSpecDrivenPushIntent, JSON.stringify(intent));
  } catch {
    // the login still proceeds
  }
}

/** The stored intent, or null when none, unreadable or not JSON. */
export function readSpecDrivenPushIntent(): SpecDrivenPushIntent | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(sessionStorageSpecDrivenPushIntent);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearSpecDrivenPushIntent(): void {
  try {
    sessionStorage.removeItem(sessionStorageSpecDrivenPushIntent);
  } catch {
    // ignore
  }
}

/* ---- Project file of the last push ---- */

/** The fingerprint of the last project file built for a push of this project, and its `exportedAt`. */
export interface PushedExportStamp {
  fingerprint: string;
  exportedAt: string;
}

export function readPushedExportStamp(projectId: string): PushedExportStamp | null {
  try {
    const value = JSON.parse(localStorage.getItem(`${localStorageGitHubPushedExportPrefix}${projectId}`) || 'null');
    return typeof value?.fingerprint === 'string' && typeof value?.exportedAt === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function writePushedExportStamp(projectId: string, stamp: PushedExportStamp): void {
  try {
    localStorage.setItem(`${localStorageGitHubPushedExportPrefix}${projectId}`, JSON.stringify(stamp));
  } catch {
    // Best effort: without it the next push only restamps exportedAt.
  }
}
