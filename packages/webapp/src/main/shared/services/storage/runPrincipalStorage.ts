/**
 * The tab's run principal (see `shared/api/runPrincipal.ts`). It is a bearer
 * token for the tab's Spec-Driven runs, so it is kept for the tab's session in
 * sessionStorage, like the GitHub session id. Best effort: never throws.
 */
import { sessionStorageRunPrincipal } from '../../constants/constant';

// The principal sessionStorage refused to hold (blocked or full storage), kept
// for the page's life instead so the tab still sends it on its own runs.
let unstored: string | null = null;

export function readRunPrincipal(): string | null {
  try {
    return sessionStorage.getItem(sessionStorageRunPrincipal) ?? unstored;
  } catch {
    return unstored;
  }
}

export function writeRunPrincipal(principal: string): void {
  try {
    sessionStorage.setItem(sessionStorageRunPrincipal, principal);
    unstored = null;
  } catch {
    unstored = principal;
  }
}

/** Forget the principal (GitHub sign-out): the next run-creating call mints another. */
export function forgetRunPrincipal(): void {
  unstored = null;
  try {
    sessionStorage.removeItem(sessionStorageRunPrincipal);
  } catch {
    // Nothing stored.
  }
}
