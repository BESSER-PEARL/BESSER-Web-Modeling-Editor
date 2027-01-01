import type { ReactNode } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';

import { useGenerateDockerCompose } from '../useGenerateDockerCompose';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { useAppSelector } from '../../../../app/store/hooks';
import { selectProject } from '../../../../app/store/workspaceSlice';
import { createDefaultProject } from '../../../../shared/types/project';
import type { BesserProject } from '../../../../shared/types/project';

/** These tests are about the plain endpoints: the project does not record traces (see the traceability test). */
const untraced = (project: BesserProject): BesserProject => ({ ...project, settings: { ...project.settings, traceabilityEnabled: false } });
import { track } from '../../../../shared/services/analytics/events';

const mockDownloadFile = vi.fn();

vi.mock('react-toastify', () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('../../../../shared/services/file-download/useFileDownload', () => ({
  useFileDownload: () => mockDownloadFile,
}));

vi.mock('../../../../app/store/hooks', () => ({
  useAppSelector: vi.fn(),
}));

vi.mock('../../../../shared/services/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/services/analytics/events')>()),
  track: vi.fn(),
}));

const errorResponse = (status: number, detail: string) =>
  vi.fn().mockResolvedValue({ ok: false, status, json: vi.fn().mockResolvedValue({ detail }) });

const generate = async () => {
  const { result } = renderHook(() => useGenerateDockerCompose());
  await act(async () => {
    await result.current.generate();
  });
};

/** The one error toast: its message, and the technical text folded under "Details". */
const failure = () => {
  expect(toast.error).toHaveBeenCalledTimes(1);
  const { container } = render(<>{vi.mocked(toast.error).mock.calls[0][0] as ReactNode}</>);
  const details = container.querySelector('details')!;
  expect(details).not.toHaveAttribute('open');
  const technical = details.querySelector('p')!.textContent;
  details.remove();
  return { message: container.textContent, technical };
};

describe('useGenerateDockerCompose', () => {
  const project = untraced(createDefaultProject('My Project', '', ''));

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
    vi.mocked(useAppSelector).mockImplementation(((selector: unknown) =>
      selector === selectProject ? project : project.diagrams.DeploymentDiagram[0]) as typeof useAppSelector);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('posts the project to the shared generation endpoint with the docker_compose generator', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: vi.fn().mockResolvedValue(new Blob(['zip'])),
      headers: { get: () => 'attachment; filename="docker_compose.zip"' },
    });
    vi.stubGlobal('fetch', fetchMock);

    await generate();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/generate-output-from-project$/);
    const body = JSON.parse(String(init.body));
    expect(body.name).toBe('My_Project');
    expect(body.settings).toMatchObject({ generator: 'docker_compose', config: {} });
    expect(mockDownloadFile).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'docker_compose.zip' }),
    );
    // The empty Deployment diagram links no agent.
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('No agent is linked'));
  });

  it('sends one request for ten clicks, and can start again afterwards', async () => {
    const fetchMock = errorResponse(500, 'boom');
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useGenerateDockerCompose());

    await act(async () => { await Promise.all(Array.from({ length: 10 }, () => result.current.generate())); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(false);

    await act(async () => { await result.current.generate(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('names the gateway with an invalid governance policy, with the reason under Details', async () => {
    const detail = "Invalid Governance DSL on merging gateway 'gw1': Unexpected token at line 3";
    vi.stubGlobal('fetch', errorResponse(422, detail));

    await generate();

    expect(failure()).toEqual({
      message: 'The governance policy on gateway “gw1” is not valid. Open Details to see why, then try again.',
      technical: detail,
    });
  });

  it('explains a missing Deployment diagram', async () => {
    vi.stubGlobal('fetch', errorResponse(400, 'DeploymentDiagram is required for the Docker Compose generator'));

    await generate();

    expect(toast.error).toHaveBeenCalledWith(
      'No Deployment diagram content found — add at least one element before generating.',
    );
  });

  it.each([
    [400, /^The server could not use this model or its options\. Open Details to see what to change, then try again\.$/],
    [422, /^The server could not use this model or its options\. Open Details to see what to change, then try again\.$/],
    [500, /^Something went wrong on the server\. Try again\./],
  ])('says in plain words what to do on any other %i, with the server text under Details', async (status, plain) => {
    const raw = "'NoneType' object has no attribute 'name'";
    vi.stubGlobal('fetch', errorResponse(status, raw));

    await generate();

    expect(failure()).toEqual({ message: expect.stringMatching(plain), technical: raw });
  });
});

describe('useGenerateDockerCompose analytics', () => {
  const project = untraced(createDefaultProject('Acme Secret', '', ''));
  const sent = (event: string) => vi.mocked(track).mock.calls.filter(([name]) => name === event).map(([, props]) => props);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
    vi.mocked(useAppSelector).mockImplementation(((selector: unknown) =>
      selector === selectProject ? project : project.diagrams.DeploymentDiagram[0]) as typeof useAppSelector);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reports a generated Docker Compose as generator_used', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      blob: vi.fn().mockResolvedValue(new Blob(['zip'])),
      headers: { get: () => 'attachment; filename="docker_compose.zip"' },
    }));

    await generate();

    expect(sent('generator_used')).toEqual([
      expect.objectContaining({ generator_type: 'docker_compose', source: 'menu', duration_ms: expect.any(Number) }),
    ]);
    expect(sent('generator_failed')).toHaveLength(0);
  });

  it('reports a rejected Docker Compose as generator_failed with its status, never the detail', async () => {
    vi.stubGlobal('fetch', errorResponse(422, "Invalid Governance DSL on merging gateway 'Acme gateway': bad"));

    await generate();

    expect(sent('generator_failed')).toEqual([
      expect.objectContaining({ generator_type: 'docker_compose', reason: 'request', http_status: 422 }),
    ]);
    expect(JSON.stringify(vi.mocked(track).mock.calls)).not.toMatch(/acme/i);
  });
});
