import type { BesserProject } from '../../types/project';

/**
 * Approximate localStorage quota. Browsers count it in UTF-16 code units
 * (characters) of keys plus values; Chrome allows ~5.2M per origin.
 */
const QUOTA_LIMIT_CHARS = 5 * 1024 * 1024;

/** The same quota in bytes (2 per UTF-16 code unit), the unit the storage UI shows. */
export const QUOTA_LIMIT_BYTES = QUOTA_LIMIT_CHARS * 2;

/** Warning threshold: 80% of the quota. */
export const LOCAL_STORAGE_WARNING_CHARS = Math.floor(QUOTA_LIMIT_CHARS * 0.8);

/**
 * Fired on `window` when localStorage is nearly full. The app shell shows the
 * warning (with its "free up space" action), so this module stays free of UI.
 */
export const STORAGE_QUOTA_WARNING_EVENT = 'besser:storage-quota-warning';

export interface StorageQuotaWarningDetail {
  usageBytes: number;
  limitBytes: number;
}

/** Debounce flag to avoid spamming warnings on rapid saves. */
let warningShownAt = 0;
const WARNING_COOLDOWN_MS = 60_000; // Only show warning once per minute

/** Characters used by all localStorage entries (keys plus values), the unit the quota is counted in. */
export function getLocalStorageUsageChars(): number {
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) {
      total += key.length + (localStorage.getItem(key)?.length ?? 0);
    }
  }
  return total;
}

/** Bytes used by all localStorage entries (UTF-16: 2 bytes per character). */
export function getLocalStorageUsageBytes(): number {
  return getLocalStorageUsageChars() * 2;
}

/** True for the error a storage write throws when the quota is exhausted. */
export function isQuotaExceededError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22)
  );
}

const LARGE_IMAGES_CHARS = 1_000_000;

/** The GUI page with the most embedded pictures, when the pictures of the project are what fills the store. */
export function pageFullOfImages(project: BesserProject): string | undefined {
  const pages = (project.diagrams.GUINoCodeDiagram ?? []).flatMap((diagram) => (diagram.model as any)?.pages ?? []);
  const sizes = pages.map((page: any) => ({
    name: String(page.name || page.id),
    size: (JSON.stringify(page).match(/data:image\/[^"\\)]+/g) ?? []).join('').length,
  }));
  if (sizes.reduce((total, { size }) => total + size, 0) < LARGE_IMAGES_CHARS) return undefined;
  return sizes.sort((a, b) => b.size - a.size)[0].name;
}

/**
 * Check localStorage usage and announce `STORAGE_QUOTA_WARNING_EVENT` if usage
 * exceeds the warning threshold (80% of the quota).  Safe to call frequently --
 * it rate-limits the warning to at most once per minute.
 */
export function checkLocalStorageQuota(): void {
  try {
    const usage = getLocalStorageUsageChars();
    const now = Date.now();

    if (usage >= LOCAL_STORAGE_WARNING_CHARS && now - warningShownAt > WARNING_COOLDOWN_MS) {
      warningShownAt = now;
      const detail: StorageQuotaWarningDetail = { usageBytes: usage * 2, limitBytes: QUOTA_LIMIT_BYTES };
      window.dispatchEvent(new CustomEvent(STORAGE_QUOTA_WARNING_EVENT, { detail }));
    }
  } catch {
    // Silently ignore errors (e.g., in environments where localStorage is restricted)
  }
}
