/**
 * Per-browser preferences in localStorage: the default interface, the one-time
 * GitHub star prompt, the analytics consent, the What's new version last seen,
 * the user-model validation records and whether the assistant chat follows new messages.
 * Best effort: never throws.
 */
import {
  localStorageAnalyticsConsent,
  localStorageAssistantAutoScroll,
  localStorageGitHubStarPrompted,
  localStorageLatestProject,
  localStoragePreferredInterface,
  localStorageLabChatWidth,
  localStorageUserModelValidation,
  localStorageWhatsNewSeen,
} from '../../constants/constant';
import type { InterfaceMode } from '../../types/project';

/** The interface saved with "Remember my choice", or null. */
export function readPreferredInterface(): InterfaceMode | null {
  try {
    const value = localStorage.getItem(localStoragePreferredInterface);
    return value === 'model' || value === 'agent' ? value : null;
  } catch {
    return null;
  }
}

/** Save the default interface, or forget it with null. */
export function writePreferredInterface(mode: InterfaceMode | null): void {
  try {
    if (mode) {
      localStorage.setItem(localStoragePreferredInterface, mode);
    } else {
      localStorage.removeItem(localStoragePreferredInterface);
    }
  } catch {
    // private mode or quota: non-fatal
  }
}

/** Record that the star prompt must not appear again. */
export function markGitHubStarPrompted(): void {
  try {
    localStorage.setItem(localStorageGitHubStarPrompted, 'true');
  } catch {
    // nothing to remember
  }
}

/**
 * True the first time in this browser, and records it before returning, so a
 * storage that rejects the write never shows the prompt.
 */
export function claimGitHubStarPrompt(): boolean {
  try {
    if (localStorage.getItem(localStorageGitHubStarPrompted)) return false;
    localStorage.setItem(localStorageGitHubStarPrompted, 'true');
    return true;
  } catch {
    return false;
  }
}

export interface StoredAnalyticsConsent {
  status: 'pending' | 'accepted' | 'declined';
  timestamp: string;
  version: string;
}

/** The stored consent record, or null when none or unreadable. */
export function readAnalyticsConsent(): StoredAnalyticsConsent | null {
  try {
    const stored = localStorage.getItem(localStorageAnalyticsConsent);
    return stored ? (JSON.parse(stored) as StoredAnalyticsConsent) : null;
  } catch {
    return null;
  }
}

/** Returns false when the record could not be stored. */
export function writeAnalyticsConsent(consent: StoredAnalyticsConsent): boolean {
  try {
    localStorage.setItem(localStorageAnalyticsConsent, JSON.stringify(consent));
    return true;
  } catch {
    return false;
  }
}

export interface WhatsNewState {
  /** The version the user last saw, or null when never recorded. */
  seen: string | null;
  /** Whether this browser already holds a project. */
  hasProject: boolean;
}

/** Null when storage is unreadable. */
export function readWhatsNewState(storage?: Storage): WhatsNewState | null {
  try {
    const store = storage ?? localStorage;
    return {
      seen: store.getItem(localStorageWhatsNewSeen),
      hasProject: store.getItem(localStorageLatestProject) !== null,
    };
  } catch {
    return null;
  }
}

/** A failed write is ignored: the dot comes back next load. */
export function writeWhatsNewSeen(version: string, storage?: Storage): void {
  try {
    (storage ?? localStorage).setItem(localStorageWhatsNewSeen, version);
  } catch {
    // storage unavailable
  }
}

/** BESSER Lab build: the width (px) the user gave the docked conversation, or null. */
export function readLabChatWidth(): number | null {
  try {
    const value = Number(localStorage.getItem(localStorageLabChatWidth));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Remember the docked conversation's width (px). */
export function writeLabChatWidth(width: number): void {
  try {
    localStorage.setItem(localStorageLabChatWidth, String(Math.round(width)));
  } catch {
    // private mode or quota: non-fatal
  }
}

/** The stored user-model validation records, keyed by diagram id; {} when none or unreadable. */
export function readUserModelValidationRecords(): Record<string, unknown> {
  try {
    const parsed = JSON.parse(localStorage.getItem(localStorageUserModelValidation) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeUserModelValidationRecords(records: Record<string, unknown>): void {
  try {
    localStorage.setItem(localStorageUserModelValidation, JSON.stringify(records));
  } catch {
    // Storage full or unavailable: the records stay in memory for this tab.
  }
}

/** Whether the assistant chat scrolls to new messages; on unless turned off. */
export function readAssistantAutoScroll(): boolean {
  try {
    return localStorage.getItem(localStorageAssistantAutoScroll) !== '0';
  } catch {
    return true;
  }
}

export function writeAssistantAutoScroll(on: boolean): void {
  try {
    localStorage.setItem(localStorageAssistantAutoScroll, on ? '1' : '0');
  } catch {
    // the choice lasts this page only
  }
}
