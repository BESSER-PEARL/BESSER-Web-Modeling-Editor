/**
 * A `?buml=` import that left for GitHub's sign-in (a private repository's
 * file) resumes from the link it saved once the callback brings the user back.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const importFromGitHub = vi.hoisted(() => vi.fn());

vi.mock('../../../features/import/useGitHubBumlImport', () => ({
  useGitHubBumlImport: () => ({ importFromGitHub, isLoading: false }),
}));
vi.mock('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams(), vi.fn()] }));
vi.mock('../../../shared/services/analytics/events', () => ({ track: vi.fn(), trackFailure: vi.fn() }));
vi.mock('../../../shared/services/analytics/interfaceChoice', () => ({ trackInterfaceChoice: vi.fn() }));

import { useProjectBootstrap } from '../useProjectBootstrap';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { readBumlImportIntent, writeBumlImportIntent } from '../../../shared/services/storage/githubStorage';

const LINK = 'https://github.com/ana/shop/blob/main/buml/domain_model.py';

const bootstrap = () =>
  renderHook(() =>
    useProjectBootstrap({ hasProject: false, loadProject: vi.fn(async () => undefined), pathname: '/' }),
  );

beforeEach(() => {
  importFromGitHub.mockReset();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.spyOn(ProjectStorageRepository, 'getLatestProjectId').mockReturnValue(null);
});

describe('useProjectBootstrap: ?buml= import', () => {
  it('resumes the saved link after the sign-in callback, clearing it first so it cannot loop', async () => {
    writeBumlImportIntent(LINK);
    importFromGitHub.mockImplementation(async () => {
      expect(readBumlImportIntent()).toBeNull();
      return new Promise(() => undefined); // still importing
    });

    const { result } = bootstrap();

    await waitFor(() => expect(importFromGitHub).toHaveBeenCalledWith(LINK, { resumed: true }));
    expect(readBumlImportIntent()).toBeNull();
    // The hub stays closed while the import runs.
    expect(result.current.showProjectHub).toBe(false);
  });

  it('imports ?buml= as a fresh link and removes it from the address bar', async () => {
    window.history.replaceState({}, '', `/?buml=${encodeURIComponent(LINK)}`);
    importFromGitHub.mockResolvedValue('imported');

    bootstrap();

    await waitFor(() => expect(importFromGitHub).toHaveBeenCalledWith(LINK, { resumed: false }));
    expect(window.location.search).toBe('');
  });

  it('opens the hub when the import failed and no project is open', async () => {
    writeBumlImportIntent(LINK);
    importFromGitHub.mockResolvedValue('failed');

    const { result } = bootstrap();

    await waitFor(() => expect(result.current.showProjectHub).toBe(true));
  });

  it('starts no import without a link', async () => {
    const { result } = bootstrap();

    await waitFor(() => expect(result.current.showProjectHub).toBe(true));
    expect(importFromGitHub).not.toHaveBeenCalled();
  });
});
