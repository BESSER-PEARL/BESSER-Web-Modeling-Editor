import {
  legacyUnprefixedLocalStorageKeys,
  localStorageLatestProject,
  localStoragePrefix,
  localStorageProjectPrefix,
  localStorageProjectsList,
  localStorageResetRecoveryCopy,
} from '../../constants/constant';
import { isProject } from '../../types/project';
import { PROJECT_EXPORT_VERSION } from '../../utils/projectExportUtils';

/**
 * Delete every `besser_` localStorage key and the legacy unprefixed ones,
 * projects included. Only for the user's explicit "Reset and reload".
 */
export function clearAppLocalStorage(): void {
  appLocalStorageKeys().forEach((key) => localStorage.removeItem(key));
}

function appLocalStorageKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(localStoragePrefix)) keys.push(key);
  }
  return [...keys, ...legacyUnprefixedLocalStorageKeys];
}

type StoredEntries = Record<string, string>;

/** `base` overwritten by `incoming`, except the projects list, which keeps the projects of both. */
function mergeEntries(base: StoredEntries, incoming: StoredEntries): StoredEntries {
  const list = (entries: StoredEntries): string[] => {
    try {
      const ids = JSON.parse(entries[localStorageProjectsList] ?? '[]');
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  };
  const merged = { ...base, ...incoming };
  const ids = [...new Set([...list(base), ...list(incoming)])];
  if (ids.length) merged[localStorageProjectsList] = JSON.stringify(ids);
  return merged;
}

function readResetRecoveryCopy(): StoredEntries {
  return JSON.parse(localStorage.getItem(localStorageResetRecoveryCopy) ?? '{}');
}

/**
 * The crash screen's reset: copies every key it removes to the recovery key first (merged with a copy an
 * earlier reset left), then clears them. Returns false and removes nothing when the copy cannot be written,
 * e.g. storage is full; `withoutCopy` then resets anyway, for a user who downloaded the backup.
 */
export function resetAppLocalStorage(withoutCopy = false): boolean {
  if (!withoutCopy) {
    try {
      const removed: StoredEntries = {};
      for (const key of appLocalStorageKeys()) {
        const value = localStorage.getItem(key);
        if (value !== null) removed[key] = value;
      }
      const copy = localStorage.getItem(localStorageResetRecoveryCopy)
        ? mergeEntries(readResetRecoveryCopy(), removed)
        : removed;
      localStorage.setItem(localStorageResetRecoveryCopy, JSON.stringify(copy));
    } catch (error) {
      console.warn('[resetStorage] No safety copy:', error);
      return false;
    }
  }
  clearAppLocalStorage();
  return true;
}

export function hasResetRecoveryCopy(): boolean {
  try {
    return localStorage.getItem(localStorageResetRecoveryCopy) !== null;
  } catch {
    return false;
  }
}

/**
 * Write the safety copy back, keeping projects made since the reset; the copy is deleted only once every key
 * is written. False when it could not be restored (the copy stays, to try again).
 */
export function restoreResetRecoveryCopy(): boolean {
  try {
    const current: StoredEntries = {};
    const list = localStorage.getItem(localStorageProjectsList);
    if (list !== null) current[localStorageProjectsList] = list;
    const restored = mergeEntries(current, readResetRecoveryCopy());
    Object.entries(restored).forEach(([key, value]) => localStorage.setItem(key, value));
    localStorage.removeItem(localStorageResetRecoveryCopy);
    return true;
  } catch (error) {
    console.warn('[resetStorage] Restore failed:', error);
    return false;
  }
}

export function deleteResetRecoveryCopy(): void {
  localStorage.removeItem(localStorageResetRecoveryCopy);
}

export function hasLatestProject(): boolean {
  try {
    return localStorage.getItem(localStorageLatestProject) !== null;
  } catch {
    return false;
  }
}

/** The next load opens no project and shows the project hub; every project is kept. */
export function forgetLatestProject(): void {
  localStorage.removeItem(localStorageLatestProject);
}

export const PROJECTS_BACKUP_KIND = 'besser-projects-backup';

/** Every stored project as an export envelope the editor's Import accepts. */
export interface ProjectsBackup {
  kind: typeof PROJECTS_BACKUP_KIND;
  exportedAt: string;
  version: string;
  projects: { project: unknown; exportedAt: string; version: string }[];
  /** Stored projects that are not valid JSON or not a project, kept as stored so nothing is lost. */
  unreadable: Record<string, string>;
}

/** The crash screen's backup: read straight from localStorage, without the app. */
export function buildProjectsBackup(): ProjectsBackup {
  const exportedAt = new Date().toISOString();
  const backup: ProjectsBackup = {
    kind: PROJECTS_BACKUP_KIND,
    exportedAt,
    version: PROJECT_EXPORT_VERSION,
    projects: [],
    unreadable: {},
  };
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    // The `_v3backup` copies are pre-migration snapshots of projects stored under their own key.
    if (!key?.startsWith(localStorageProjectPrefix) || key.endsWith('_v3backup')) continue;
    const raw = localStorage.getItem(key) ?? '';
    let project: unknown;
    try {
      project = JSON.parse(raw);
    } catch {
      project = undefined;
    }
    if (isProject(project)) backup.projects.push({ project, exportedAt, version: PROJECT_EXPORT_VERSION });
    else backup.unreadable[key] = raw;
  }
  return backup;
}
