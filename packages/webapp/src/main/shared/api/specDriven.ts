/**
 * Spec-Driven Agent calls (BESSER `routers/spec_driven_router.py`) other than
 * the run stream itself, which `streamSse` (./sseClient) carries. Raw `fetch`
 * stays for the two calls the stream transport and page unload need: the
 * events page (the stream's polling fallback reads the status and body of a
 * failure into an `SseHttpError`) and the fire-and-forget cancel.
 */
import { apiClient, type ApiRequestOptions } from './api-client';
import { localTokenHeaders, withLocalTokenHeaders } from './localServiceAuth';
import { cancelSpecDrivenUrl, finishSpecDrivenUrl, specDrivenRunEventsJsonUrl } from '../constants/constant';
import type { components } from './generated/besser-openapi';

export type SpecDrivenConfigResponse = components['schemas']['SpecDrivenConfigResponse'];
export type SmartPreviewResponse = components['schemas']['SmartPreviewResponse'];
export type SpecDrivenRunModelResponse = components['schemas']['RunModelResponse'];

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
) => apiClient.post<SmartPreviewResponse>('/spec-driven/preview', body, options);

/** `GET /spec-driven/runs/{id}/events.json`: one page of a run's durable event log. */
export const getSpecDrivenRunEventsPage = (
  runId: string,
  afterSequence: number,
  signal: AbortSignal,
): Promise<Response> => {
  const url = specDrivenRunEventsJsonUrl(runId, afterSequence);
  return fetch(url, { signal, headers: { Accept: 'application/json', ...localTokenHeaders(url) } });
};

/** `GET /spec-driven/download/{id}`: the run's generated output and its headers (`Content-Type`). */
export const downloadSpecDrivenOutput = (runId: string) =>
  apiClient.getBlob(`/spec-driven/download/${runId}`, { timeout: DOWNLOAD_TIMEOUT_MS });

/** `GET /spec-driven/download/{id}/model`: the project model the run's model sync changed; 404 when none or expired. */
export const fetchSpecDrivenRunModel = (runId: string) =>
  apiClient.get<SpecDrivenRunModelResponse>(`/spec-driven/download/${encodeURIComponent(runId)}/model`, {
    timeout: RUN_MODEL_TIMEOUT_MS,
  });

/**
 * `POST /spec-driven/cancel/{id}`, fire-and-forget; never throws or rejects.
 * Resolves to whether the cancel was handed off (a 2xx, or the beacon queued).
 * `beacon` uses `navigator.sendBeacon` for the page-unload path (a normal fetch
 * is killed when the document is torn down); otherwise a keepalive fetch.
 */
export function cancelSpecDrivenRun(runId: string, { beacon = false }: { beacon?: boolean } = {}): Promise<boolean> {
  const url = cancelSpecDrivenUrl(runId);
  try {
    const headers = withLocalTokenHeaders(url);
    // A beacon cannot carry a header: the desktop app's local backend gets a keepalive fetch.
    if (beacon && !headers && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      return Promise.resolve(navigator.sendBeacon(url));
    }
    return fetch(url, { method: 'POST', keepalive: true, ...(headers ? { headers } : {}) }).then(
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
  const url = finishSpecDrivenUrl(runId);
  // The desktop app's local backend needs its token; the web build sends no extra header.
  const headers = withLocalTokenHeaders(url);
  return fetch(url, { method: 'POST', ...(headers ? { headers } : {}) }).then(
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
