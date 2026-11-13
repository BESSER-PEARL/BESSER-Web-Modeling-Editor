/**
 * The one test app a project has on the app host (`shared/api/appHost.ts`).
 *
 * Kept beside the project, like its GitHub link, not in it: the project object
 * is what a JSON export, a GitHub save and a generation request serialize, and
 * the app's `key` must reach none of them. It is in `localStorage`, not
 * `sessionStorage`, because the app outlives the tab by days: without its name
 * and key a project could neither replace nor remove it. The key controls only
 * that throwaway app.
 */
import { localStorageTestAppPrefix } from '../../constants/constant';

export interface StoredTestApp {
  name: string;
  key: string;
  url: string;
}

const storageKey = (projectId: string): string => `${localStorageTestAppPrefix}${projectId}`;

export function getProjectTestApp(projectId: string): StoredTestApp | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(projectId)) ?? 'null');
    if (value && typeof value.name === 'string' && typeof value.key === 'string' && typeof value.url === 'string') {
      return { name: value.name, key: value.key, url: value.url };
    }
  } catch {
    /* unreadable: no app */
  }
  return null;
}

export function setProjectTestApp(projectId: string, app: StoredTestApp): void {
  localStorage.setItem(storageKey(projectId), JSON.stringify({ name: app.name, key: app.key, url: app.url }));
}

export function clearProjectTestApp(projectId: string): void {
  localStorage.removeItem(storageKey(projectId));
}
