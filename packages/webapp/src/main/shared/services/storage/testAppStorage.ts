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
import { localStorageTestAppPrefix, sessionStorageAppPreviewWidth } from '../../constants/constant';

/** What the running version is: the generator's web app, or the app a Spec-Driven Agent run wrote. */
export type TestAppSource = 'generator' | 'agent_run';

export interface StoredTestApp {
  name: string;
  key: string;
  url: string;
  source: TestAppSource;
}

const storageKey = (projectId: string): string => `${localStorageTestAppPrefix}${projectId}`;

export function getProjectTestApp(projectId: string): StoredTestApp | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(projectId)) ?? 'null');
    if (value && typeof value.name === 'string' && typeof value.key === 'string' && typeof value.url === 'string') {
      // Apps stored before agent runs could be deployed are the generator's.
      const source: TestAppSource = value.source === 'agent_run' ? 'agent_run' : 'generator';
      return { name: value.name, key: value.key, url: value.url, source };
    }
  } catch {
    /* unreadable: no app */
  }
  return null;
}

export function setProjectTestApp(projectId: string, app: StoredTestApp): void {
  localStorage.setItem(
    storageKey(projectId),
    JSON.stringify({ name: app.name, key: app.key, url: app.url, source: app.source }),
  );
}

export function clearProjectTestApp(projectId: string): void {
  localStorage.removeItem(storageKey(projectId));
}

/** The test-app panel's width the user chose in this tab, or null. */
export function readAppPreviewWidth(): number | null {
  try {
    const value = Number(sessionStorage.getItem(sessionStorageAppPreviewWidth));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeAppPreviewWidth(width: number): void {
  try {
    sessionStorage.setItem(sessionStorageAppPreviewWidth, String(Math.round(width)));
  } catch {
    // private mode or quota: the width is only kept for this page
  }
}
