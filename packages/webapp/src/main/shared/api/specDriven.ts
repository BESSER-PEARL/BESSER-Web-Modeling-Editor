/**
 * Spec-Driven Agent calls (BESSER `routers/spec_driven_router.py`) other than
 * the run stream itself, which `streamSse` (./sseClient) carries. Raw `fetch`
 * stays for the calls the stream transport and page unload need: the events
 * page (the stream's polling fallback reads the status and body of a failure
 * into an `SseHttpError`), the fire-and-forget cancel and the finish. Every
 * call on a run sends the tab's run principal (./runPrincipal).
 */
import { apiClient, type ApiRequestOptions } from './api-client';
import { runPrincipalHeaders } from './runPrincipal';
import { cancelSpecDrivenUrl, finishSpecDrivenUrl, specDrivenRunEventsJsonUrl } from '../constants/constant';
import type { components } from './generated/besser-openapi';

export type SpecDrivenConfigResponse = components['schemas']['SpecDrivenConfigResponse'];
export type SmartPreviewResponse = components['schemas']['SmartPreviewResponse'];
export type SpecDrivenRunModelResponse = components['schemas']['RunModelResponse'];
export type PlannedDiagram = components['schemas']['PlannedDiagramResponse'];

const CONFIG_TIMEOUT_MS = 30_000;
/** A finished run's output can be a large zip. */
const DOWNLOAD_TIMEOUT_MS = 300_000;
/** A whole project's model. */
const RUN_MODEL_TIMEOUT_MS = 60_000;

/** `GET /spec-driven/config`: models, caps and features the server offers. */
export const fetchSpecDrivenConfig = () =>
  apiClient.get<SpecDrivenConfigResponse>('/spec-driven/config', { timeout: CONFIG_TIMEOUT_MS });

/** `POST /spec-driven/preview`: how the project's model relates to a base run's (no LLM call). */
export const previewSpecDrivenRun = (
  body: { project: unknown; instructions: string; mode: 'modify'; base_run_id: string },
  options: Pick<ApiRequestOptions, 'signal' | 'timeout'>,
) => apiClient.post<SmartPreviewResponse>('/spec-driven/preview', body, { ...options, headers: runPrincipalHeaders() });

/** `GET /spec-driven/runs/{id}/events.json`: one page of a run's durable event log. */
export const getSpecDrivenRunEventsPage = (runId: string, afterSequence: number, signal: AbortSignal): Promise<Response> =>
  fetch(specDrivenRunEventsJsonUrl(runId, afterSequence), {
    signal,
    headers: { Accept: 'application/json', ...runPrincipalHeaders() },
  });

/** `GET /spec-driven/download/{id}`: the run's generated output and its headers (`Content-Type`). */
export const downloadSpecDrivenOutput = (runId: string) =>
  apiClient.getBlob(`/spec-driven/download/${runId}`, { timeout: DOWNLOAD_TIMEOUT_MS, headers: runPrincipalHeaders() });

/** `GET /spec-driven/download/{id}/model`: the project model the run's model sync changed; 404 when none or expired. */
export const fetchSpecDrivenRunModel = (runId: string) =>
  apiClient.get<SpecDrivenRunModelResponse>(`/spec-driven/download/${encodeURIComponent(runId)}/model`, {
    timeout: RUN_MODEL_TIMEOUT_MS,
    headers: runPrincipalHeaders(),
  });

/** `GET /spec-driven/download/{id}/architecture`: the Component diagram the run planned; 404 when none or expired. */
export const fetchSpecDrivenRunArchitecture = (runId: string) =>
  apiClient.get<components['schemas']['RunArchitectureResponse']>(
    `/spec-driven/download/${encodeURIComponent(runId)}/architecture`,
    { timeout: RUN_MODEL_TIMEOUT_MS, headers: runPrincipalHeaders() },
  );

/**
 * `POST /spec-driven/cancel/{id}`, fire-and-forget; never throws or rejects.
 * Resolves to whether the server took the cancel (a 2xx). A keepalive fetch,
 * which outlives the page on unload too; `navigator.sendBeacon` cannot send
 * the run principal header.
 */
export function cancelSpecDrivenRun(runId: string): Promise<boolean> {
  try {
    return fetch(cancelSpecDrivenUrl(runId), { method: 'POST', keepalive: true, headers: runPrincipalHeaders() }).then(
      async (response) => {
        if (!response.ok) return false;
        // `not_found` means the run had already ended: nothing was stopped.
        const body = await Promise.resolve()
          .then(() => response.json() as Promise<{ status?: string } | null>)
          .catch(() => null);
        if (body?.status === 'cancelled') acceptedCancelRunIds.add(runId);
        return true;
      },
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}

const acceptedCancelRunIds = new Set<string>();

/**
 * `POST /spec-driven/finish/{id}`: ask a live run to stop working and run its final checks
 * on what it has. Never throws; resolves to whether the server found the run live.
 */
export function finishSpecDrivenRun(runId: string): Promise<boolean> {
  return fetch(finishSpecDrivenUrl(runId), { method: 'POST', headers: runPrincipalHeaders() }).then(
    async (response) => {
      if (!response.ok) return false;
      const body = await Promise.resolve()
        .then(() => response.json() as Promise<{ status?: string } | null>)
        .catch(() => null);
      return body?.status === 'finishing';
    },
    () => false,
  );
}

/** Whether the server stopped `runId` on this tab's request (it was still running). */
export function wasSpecDrivenRunCancelAccepted(runId: string): boolean {
  return acceptedCancelRunIds.has(runId);
}
