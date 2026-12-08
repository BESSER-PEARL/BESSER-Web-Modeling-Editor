/**
 * A `?buml=` link to a private repository's file (#884): the public raw URL
 * answers 404, so the file is read through the backend with the user's GitHub
 * sign-in, or the user is sent to sign in first.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchRawGitHubFile: vi.fn(),
  fetchGitHubFile: vi.fn(),
  importProjectFromBUML: vi.fn(),
  loadProject: vi.fn(async () => undefined),
  reportError: vi.fn(),
  track: vi.fn(),
  signInWithGitHub: vi.fn(),
  showBumlConnectToast: vi.fn(),
  auth: { status: 'signed-out' as string, session: null as string | null },
}));

vi.mock('../../../shared/api/github', () => ({
  fetchRawGitHubFile: mocks.fetchRawGitHubFile,
  fetchGitHubFile: mocks.fetchGitHubFile,
}));
vi.mock('../../../shared/services/project-import/projectImport', () => ({
  importProjectFromBUML: mocks.importProjectFromBUML,
}));
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ loadProject: mocks.loadProject }) }));
vi.mock('../../../shared/services/errors/reportError', () => ({ reportError: mocks.reportError }));
vi.mock('../../../shared/services/analytics/events', () => ({
  track: mocks.track,
  errorProperties: () => ({}),
}));
vi.mock('../../../shared/services/github/githubAuth', () => ({
  getGitHubAuthState: () => ({ status: mocks.auth.status }),
  getGitHubSession: () => (mocks.auth.status === 'signed-in' ? mocks.auth.session : null),
  signInWithGitHub: mocks.signInWithGitHub,
  startGitHubAuth: () => undefined,
  subscribeGitHubAuth: () => () => undefined,
}));
vi.mock('../bumlConnectToast', () => ({ showBumlConnectToast: mocks.showBumlConnectToast }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-toastify', () => ({ toast: { loading: vi.fn(() => 'loading'), dismiss: vi.fn(), success: vi.fn() } }));

import { useGitHubBumlImport } from '../useGitHubBumlImport';
import { ApiError } from '../../../shared/api/api-client';
import { readBumlImportIntent } from '../../../shared/services/storage/githubStorage';

const LINK = 'https://github.com/ana/shop/blob/main/buml/domain_model.py';
const MODEL = 'domain_model = DomainModel(name="Shop")\n';

async function importLink(link = LINK, options?: { resumed?: boolean }) {
  const { result } = renderHook(() => useGitHubBumlImport());
  let outcome: string | undefined;
  await act(async () => {
    outcome = await result.current.importFromGitHub(link, options);
  });
  return outcome;
}

// jsdom's File has no text(), and Node's Response does not see it as a Blob
// (it reads "[object File]"): read it with jsdom's own FileReader.
const importedText = () =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(mocks.importProjectFromBUML.mock.calls[0][0] as File);
  });

beforeEach(() => {
  Object.values(mocks).forEach((mock) => typeof mock === 'function' && (mock as ReturnType<typeof vi.fn>).mockClear());
  mocks.fetchRawGitHubFile.mockReset();
  mocks.fetchGitHubFile.mockReset();
  mocks.importProjectFromBUML.mockReset();
  mocks.importProjectFromBUML.mockResolvedValue({ id: 'p1', name: 'Shop' });
  mocks.auth.status = 'signed-out';
  mocks.auth.session = null;
  sessionStorage.clear();
});

describe('useGitHubBumlImport', () => {
  it('reads a public file from the raw URL without asking the backend', async () => {
    mocks.fetchRawGitHubFile.mockResolvedValue(new Response(MODEL, { status: 200 }));

    expect(await importLink()).toBe('imported');

    expect(mocks.fetchRawGitHubFile).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/ana/shop/main/buml/domain_model.py',
    );
    expect(mocks.fetchGitHubFile).not.toHaveBeenCalled();
    expect(await importedText()).toBe(MODEL);
    expect(mocks.loadProject).toHaveBeenCalledWith('p1');
    expect(mocks.track).toHaveBeenCalledWith('project_created', {
      interface: 'model',
      via: 'url_import',
      file_read: 'raw',
    });
  });

  it('reads a private file through the backend with the session when the raw URL answers 404', async () => {
    mocks.fetchRawGitHubFile.mockResolvedValue(new Response('404: Not Found', { status: 404 }));
    mocks.auth.status = 'signed-in';
    mocks.auth.session = 'sess-1234567890';
    mocks.fetchGitHubFile.mockResolvedValue({ path: 'buml/domain_model.py', ref: 'main', content: MODEL });

    expect(await importLink()).toBe('imported');

    expect(mocks.fetchGitHubFile).toHaveBeenCalledWith('sess-1234567890', LINK);
    expect(await importedText()).toBe(MODEL);
    expect(mocks.reportError).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith('project_created', {
      interface: 'model',
      via: 'url_import',
      file_read: 'github_session',
    });
  });

  it('saves the link and starts the GitHub sign-in when this tab is not connected', async () => {
    mocks.fetchRawGitHubFile.mockResolvedValue(new Response('', { status: 404 }));
    mocks.auth.status = 'not-in-tab';

    expect(await importLink()).toBe('signing-in');

    expect(readBumlImportIntent()).toBe(LINK);
    expect(mocks.signInWithGitHub).toHaveBeenCalledWith('buml_import');
    expect(mocks.fetchGitHubFile).not.toHaveBeenCalled();
    expect(mocks.reportError).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith('project_creation_failed', {
      via: 'url_import',
      reason: 'needs_sign_in',
      http_status: 404,
    });
  });

  it('offers a Connect button instead when the user never signed in, or the sign-in just came back without a session', async () => {
    mocks.fetchRawGitHubFile.mockResolvedValue(new Response('', { status: 404 }));

    expect(await importLink()).toBe('failed');
    mocks.auth.status = 'expired';
    expect(await importLink(LINK, { resumed: true })).toBe('failed');

    expect(mocks.signInWithGitHub).not.toHaveBeenCalled();
    expect(mocks.showBumlConnectToast).toHaveBeenCalledTimes(2);
    // The button saves the link and starts the sign-in.
    (mocks.showBumlConnectToast.mock.calls[0][0] as () => void)();
    expect(readBumlImportIntent()).toBe(LINK);
    expect(mocks.signInWithGitHub).toHaveBeenCalledWith('buml_import');
  });

  it('reports "not found or no access" only when the backend cannot read the file either', async () => {
    mocks.fetchRawGitHubFile.mockResolvedValue(new Response('', { status: 404 }));
    mocks.auth.status = 'signed-in';
    mocks.auth.session = 'sess-1234567890';
    mocks.fetchGitHubFile.mockRejectedValue(
      new ApiError(404, 'File not found, or your GitHub account has no access to it.'),
    );

    expect(await importLink()).toBe('failed');

    expect(mocks.reportError).toHaveBeenCalledWith('github.toasts.fileNotFound');
    expect(mocks.importProjectFromBUML).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith('project_creation_failed', {
      via: 'url_import',
      reason: 'not_found',
      http_status: 404,
    });
  });
});
