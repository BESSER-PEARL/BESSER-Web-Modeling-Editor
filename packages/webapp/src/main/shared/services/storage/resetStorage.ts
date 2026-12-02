import { legacyUnprefixedLocalStorageKeys, localStoragePrefix, localStorageProjectPrefix } from '../../constants/constant';
import { isProject } from '../../types/project';
import { PROJECT_EXPORT_VERSION } from '../../utils/projectExportUtils';

/**
 * Delete every `besser_` localStorage key and the legacy unprefixed ones,
 * projects included. Only for the user's explicit "Reset and reload".
 */
export function clearAppLocalStorage(): void {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(localStoragePrefix)) keys.push(key);
  }
  keys.forEach((key) => localStorage.removeItem(key));
  legacyUnprefixedLocalStorageKeys.forEach((key) => localStorage.removeItem(key));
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
    if (!key?.startsWith(localStorageProjectPrefix)) continue;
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
