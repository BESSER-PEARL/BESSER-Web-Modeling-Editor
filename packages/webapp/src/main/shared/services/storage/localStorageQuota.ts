/**
 * Approximate localStorage quota. Browsers count it in UTF-16 code units
 * (characters) of keys plus values; Chrome allows ~5.2M per origin.
 */
export const QUOTA_LIMIT_CHARS = 5 * 1024 * 1024;

/** Warning threshold: 80% of the quota. */
export const LOCAL_STORAGE_WARNING_CHARS = Math.floor(QUOTA_LIMIT_CHARS * 0.8);

/**
 * Fired on `window` when localStorage is nearly full. The app shell shows the
 * warning (with its "free up space" action), so this module stays free of UI.
 */
export const STORAGE_QUOTA_WARNING_EVENT = 'besser:storage-quota-warning';

/** Usage and quota in characters (UTF-16 code units), the unit browsers count the quota in. */
export interface StorageQuotaWarningDetail {
  usageChars: number;
  limitChars: number;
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

/** True for the error a storage write throws when the quota is exhausted. */
export function isQuotaExceededError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22)
  );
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
      const detail: StorageQuotaWarningDetail = { usageChars: usage, limitChars: QUOTA_LIMIT_CHARS };
      window.dispatchEvent(new CustomEvent(STORAGE_QUOTA_WARNING_EVENT, { detail }));
    }
  } catch {
    // Silently ignore errors (e.g., in environments where localStorage is restricted)
  }
}
