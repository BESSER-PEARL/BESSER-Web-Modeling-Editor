/**
 * Values scoped to this browser tab (sessionStorage) that come from the page
 * URL or the page lifecycle. The demo and study values throw like `Storage`
 * does: their callers validate them and decide what a failure means.
 */
import {
  sessionStorageChunkReloaded,
  sessionStorageDemoToken,
  sessionStoragePilotParticipant,
} from '../../constants/constant';

export const readDemoToken = (): string | null => window.sessionStorage.getItem(sessionStorageDemoToken);

export const writeDemoToken = (token: string): void => window.sessionStorage.setItem(sessionStorageDemoToken, token);

export const readPilotParticipant = (): string | null =>
  window.sessionStorage.getItem(sessionStoragePilotParticipant);

export const writePilotParticipant = (label: string): void =>
  window.sessionStorage.setItem(sessionStoragePilotParticipant, label);

/**
 * True when a stale lazy chunk of `build` may reload the page: once per build
 * in this tab, recorded here. A tab kept open over several deploys reloads
 * after each, and a broken deploy, which serves the same build again, does not
 * loop. Without storage it is always true (once per page lifetime instead).
 */
export function claimChunkReload(build: string): boolean {
  try {
    if (sessionStorage.getItem(sessionStorageChunkReloaded) === build) return false;
    sessionStorage.setItem(sessionStorageChunkReloaded, build);
  } catch {
    // private mode
  }
  return true;
}
