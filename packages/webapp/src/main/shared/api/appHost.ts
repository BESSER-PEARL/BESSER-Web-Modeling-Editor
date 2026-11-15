/**
 * Test links (BESSER `routers/app_host_router.py`): the project's web app
 * deployed to the BESSER app host. The backend names the app and answers with
 * its `key`; every later call proves the app with that key in the `X-App-Key`
 * header, never in the URL. Whether the server offers test links is
 * `isAppHostAvailable` in `github.ts` (the shared capabilities call).
 */
import { apiClient } from './api-client';
import type { components } from './generated/besser-openapi';

export type TestAppDeploy = components['schemas']['AppHostDeployResponse'];
export type TestAppStatus = components['schemas']['AppHostStatusResponse'];

const APPS = '/app-host/apps';
/** A deploy generates the web app before it uploads it, as `/generate-output-from-project` does. */
const DEPLOY_TIMEOUT_MS = 300_000;

const appPath = (name: string) => `${APPS}/${encodeURIComponent(name)}`;
const withKey = (key: string) => ({ headers: { 'X-App-Key': key } });

/** `POST /app-host/apps`: deploy the project (backend `ProjectInput`) as a new test app. */
export const createTestApp = (project: unknown) =>
  apiClient.post<TestAppDeploy>(APPS, project, { timeout: DEPLOY_TIMEOUT_MS });

/** `PUT /app-host/apps/{name}`: replace the app with the project's current web app; data stays if the backend is unchanged. */
export const redeployTestApp = (name: string, key: string, project: unknown) =>
  apiClient.request<TestAppDeploy>(appPath(name), {
    ...withKey(key),
    method: 'PUT',
    body: JSON.stringify(project),
    timeout: DEPLOY_TIMEOUT_MS,
  });

/**
 * `POST /app-host/apps/from-run/{run_id}`: deploy the app a finished Spec-Driven Agent run wrote as a new test app.
 * Its `warnings` (and those of the PUT below) say, for the user, what may not work behind the test link.
 */
export const createTestAppFromRun = (runId: string) =>
  apiClient.request<TestAppDeploy>(`${APPS}/from-run/${encodeURIComponent(runId)}`, {
    method: 'POST',
    timeout: DEPLOY_TIMEOUT_MS,
  });

/** `PUT /app-host/apps/{name}/from-run/{run_id}`: replace the app with the one the run wrote. */
export const redeployTestAppFromRun = (name: string, key: string, runId: string) =>
  apiClient.request<TestAppDeploy>(`${appPath(name)}/from-run/${encodeURIComponent(runId)}`, {
    ...withKey(key),
    method: 'PUT',
    timeout: DEPLOY_TIMEOUT_MS,
  });

/** `GET /app-host/apps/{name}`: `deploying`, `ready`, `failed` or `not_found` (expired or removed). */
export const getTestAppStatus = (name: string, key: string) =>
  apiClient.get<TestAppStatus>(appPath(name), withKey(key));

/** `DELETE /app-host/apps/{name}`. */
export const removeTestApp = (name: string, key: string) =>
  apiClient.request<void>(appPath(name), { ...withKey(key), method: 'DELETE' });
