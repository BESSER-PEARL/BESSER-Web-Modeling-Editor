/**
 * What the user sees when a generation request fails: the server's `detail`
 * for 400/422/500, the status otherwise, and the time-out message when the
 * request outlives its time limit (now `apiClient`'s `TimeoutError`).
 */
import { act, renderHook } from '@testing-library/react';
import { toast } from 'react-toastify';
import type { UMLModel } from '@besser/wme';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGenerateCode } from '../useGenerateCode';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { getGitHubAuthState, markGitHubSessionExpired, resetGitHubAuthForTests, signInToGitHubForTests } from '../../../../shared/services/github/githubAuth';
import { createDefaultProject } from '../../../../shared/types/project';
import type { BesserProject } from '../../../../shared/types/project';

/** These tests are about the plain endpoints: the project does not record traces (see the traceability test). */
const untraced = (project: BesserProject): BesserProject => ({ ...project, settings: { ...project.settings, traceabilityEnabled: false } });
import type { GenerationResult } from '../../types';
import { ApiError, GITHUB_SESSION_REJECTED_EVENT } from '../../../../shared/api/api-client';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../../../shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('../../../../shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));

/** Render the hook first (outside `act`), then return a call that starts a web-app generation. */
const renderGenerate = () => {
  const project = createDefaultProject('P', '', '');
  const { result } = renderHook(() => useGenerateCode());
  return (generatorType = 'web_app'): Promise<GenerationResult> => result.current(null, generatorType, 'Web App', {}, undefined, project.diagrams.ClassDiagram[0].model as UMLModel);
};

const generate = async (generatorType?: string): Promise<GenerationResult> => {
  const start = renderGenerate();
  let outcome: GenerationResult | undefined;
  await act(async () => {
    outcome = await start(generatorType);
  });
  return outcome!;
};

const errorResponse = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('useGenerateCode failures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(untraced(createDefaultProject('P', '', '')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows the server's detail for a 400", async () => {
    vi.stubGlobal('fetch', errorResponse(400, { detail: 'No class diagram in the project' }));
    const outcome = await generate();
    expect(outcome).toEqual({ ok: false, error: 'No class diagram in the project', cause: expect.any(ApiError) });
    expect(vi.mocked(toast.error).mock.calls[0][0]).toBe('No class diagram in the project');
  });

  it("shows a FastAPI 422 list readably, not as the bare status", async () => {
    vi.stubGlobal('fetch', errorResponse(422, { detail: [{ loc: ['body', 'settings'], msg: 'Field required' }] }));
    const outcome = await generate();
    expect(outcome).toEqual({ ok: false, error: 'settings: Field required', cause: expect.any(ApiError) });
  });

  it('explains a server without GitHub sign-in (403), not the bare status', async () => {
    vi.stubGlobal('fetch', errorResponse(403, { detail: 'Set BESSER_SERVER_AI_ALLOW_ANONYMOUS=true.' }));
    const outcome = await generate();
    expect(outcome).toMatchObject({ ok: false, error: expect.stringContaining('BESSER_SERVER_AI_ALLOW_ANONYMOUS') });
    expect(outcome).toMatchObject({ error: expect.not.stringContaining('HTTP error') });
  });

  it('reports unavailable read-aloud audio (409) without a toast, so the caller can offer to go on without it', async () => {
    vi.stubGlobal('fetch', errorResponse(409, { detail: 'No OpenAI API key is configured' }));
    const outcome = await generate();
    expect(outcome).toEqual({
      ok: false,
      error: 'No OpenAI API key is configured',
      reason: 'read_aloud_audio_unavailable',
      cause: expect.any(ApiError),
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    [401, JSON.stringify({ detail: 'Sign in with GitHub to use this AI feature.' }), /Sign in to GitHub/],
    [413, 'Request too large', /too large/],
    [429, JSON.stringify({ detail: 'Rate limit exceeded.' }), /limit for AI requests/],
  ])('explains a refused AI request (%i)', async (status, body, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));
    const outcome = await generate();
    expect(outcome).toEqual({ ok: false, error: expect.stringMatching(message), cause: expect.any(ApiError) });
    expect(vi.mocked(toast.error).mock.calls).toEqual([[expect.stringMatching(message)]]);
  });

  it.each(['python', 'sql', 'django'])('does not speak of AI when %s, which uses none, is refused for too many requests', async (generatorType) => {
    vi.stubGlobal('fetch', errorResponse(429, { detail: 'Rate limit exceeded.' }));
    expect(await generate(generatorType)).toMatchObject({ ok: false, cause: expect.objectContaining({ status: 429 }) });
    const [[content], ...others] = vi.mocked(toast.error).mock.calls;
    expect(content).toMatchObject({ props: { message: 'There are too many requests right now. Wait a minute, then try again.' } });
    expect(others).toEqual([]);
  });

  it('says the GitHub session expired when the backend refuses it, once also for a traced generation', async () => {
    vi.mocked(ProjectStorageRepository.getCurrentProject).mockReturnValue(createDefaultProject('P', '', ''));
    window.addEventListener(GITHUB_SESSION_REJECTED_EVENT, markGitHubSessionExpired);
    signInToGitHubForTests('session-0123456789');
    const fetchMock = errorResponse(401, { detail: 'GitHub session expired.' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const outcome = await generate();
      expect(outcome).toEqual({ ok: false, error: expect.stringMatching(/session expired/), cause: expect.any(ApiError) });
      expect(getGitHubAuthState().status).toBe('expired');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      resetGitHubAuthForTests();
    }
  });

  it('shows the status when another status fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502, statusText: 'Bad Gateway' })));
    const outcome = await generate();
    // The caught error rides along (never shown) so analytics can report its status.
    expect(outcome).toEqual({ ok: false, error: 'HTTP error! status: 502', cause: expect.any(ApiError) });
    expect((outcome as { cause: ApiError }).cause.status).toBe(502);
  });

  it('reports a time-out after five minutes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))),
      ),
    );
    const start = renderGenerate();
    let outcome: GenerationResult | undefined;
    await act(async () => {
      const pending = start().then((result) => {
        outcome = result;
      });
      await vi.advanceTimersByTimeAsync(300_000);
      await pending;
    });
    expect(outcome).toEqual({
      ok: false,
      error: 'Request timed out',
      cause: expect.objectContaining({ name: 'TimeoutError' }),
    });
    expect(vi.mocked(toast.error).mock.calls[0][0]).toBe('Request timed out. Please try again.');
  });
});
