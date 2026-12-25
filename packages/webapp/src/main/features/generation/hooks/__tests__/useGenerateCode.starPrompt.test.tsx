import { act, renderHook } from '@testing-library/react';
import { toast } from 'react-toastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGenerateCode } from '../useGenerateCode';
import { generationCount } from '../../../../shared/services/generatedCode';
import { promptForGitHubStarOnce } from '../../../../shared/services/githubStarPrompt';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../../shared/types/project';
import type { BesserProject } from '../../../../shared/types/project';

/** These tests are about the plain endpoints: the project does not record traces (see the traceability test). */
const untraced = (project: BesserProject): BesserProject => ({ ...project, settings: { ...project.settings, traceabilityEnabled: false } });
import type { GenerationOptions, GenerationResult } from '../../types';

vi.mock('react-toastify', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock('../../../../shared/services/file-download/useFileDownload', () => ({
  useFileDownload: () => vi.fn(),
}));

vi.mock('../../../../shared/services/githubStarPrompt', () => ({
  promptForGitHubStarOnce: vi.fn(),
}));

const okResponse = () =>
  vi.fn().mockResolvedValue({
    ok: true,
    blob: vi.fn().mockResolvedValue(new Blob(['zip'])),
    headers: { get: () => 'attachment; filename="web_app.zip"' },
  });

const generate = async (opts?: GenerationOptions, generator = 'web_app'): Promise<GenerationResult> => {
  const { result } = renderHook(() => useGenerateCode());
  let outcome: GenerationResult | undefined;
  await act(async () => {
    outcome = await result.current(null, generator, 'Web App', {}, undefined, undefined, opts);
  });
  return outcome!;
};

describe('useGenerateCode GitHub star prompt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(untraced(createDefaultProject('My Project', '', '')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('asks for a star after a successful generation', async () => {
    vi.stubGlobal('fetch', okResponse());

    expect((await generate({}, 'docker_compose')).ok).toBe(true);
    expect(promptForGitHubStarOnce).toHaveBeenCalledTimes(1);
  });

  it('asks after a downloaded web app only once the message about its next step is closed', async () => {
    vi.stubGlobal('fetch', okResponse());

    expect((await generate()).ok).toBe(true);
    expect(promptForGitHubStarOnce).not.toHaveBeenCalled();

    const options = vi.mocked(toast.success).mock.calls[0][1];
    expect(options).toMatchObject({ autoClose: false });
    options!.onClose!({});
    expect(promptForGitHubStarOnce).toHaveBeenCalledTimes(1);
  });

  it('asks for a star when the download is deferred to the assistant card', async () => {
    vi.stubGlobal('fetch', okResponse());

    expect((await generate({ autoDownload: false })).ok).toBe(true);
    expect(promptForGitHubStarOnce).toHaveBeenCalledTimes(1);
  });

  it('counts what was generated, so that an undo in the chat can say that the code stays', async () => {
    const count = generationCount();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, json: vi.fn().mockResolvedValue({ detail: 'boom' }) }));
    await generate();
    expect(generationCount()).toBe(count);

    vi.stubGlobal('fetch', okResponse());
    await generate();
    expect(generationCount()).toBe(count + 1);
  });

  it('does not ask when the backend rejects the generation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: vi.fn().mockResolvedValue({ detail: 'boom' }) }),
    );

    expect((await generate()).ok).toBe(false);
    expect(promptForGitHubStarOnce).not.toHaveBeenCalled();
  });

  it('does not ask when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));

    expect((await generate()).ok).toBe(false);
    expect(promptForGitHubStarOnce).not.toHaveBeenCalled();
  });
});
