/** A `?template=<id>` link opens that example as a new project, with no dialog. */
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const openTemplateAsProject = vi.hoisted(() => vi.fn());
const info = vi.hoisted(() => vi.fn());
const reportError = vi.hoisted(() => vi.fn());

vi.mock('../../../features/project/openTemplateAsProject', () => ({ openTemplateAsProject }));
vi.mock('../../../features/import/useGitHubBumlImport', () => ({
  useGitHubBumlImport: () => ({ importFromGitHub: vi.fn(), isLoading: false }),
}));
vi.mock('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams(), vi.fn()] }));
vi.mock('react-toastify', () => ({ toast: { info } }));
vi.mock('../../../shared/services/errors/reportError', () => ({ reportError, notifyError: () => vi.fn() }));
vi.mock('../../../shared/services/analytics/events', () => ({ track: vi.fn(), trackFailure: vi.fn() }));
vi.mock('../../../shared/services/analytics/interfaceChoice', () => ({ trackInterfaceChoice: vi.fn() }));

import { useProjectBootstrap } from '../useProjectBootstrap';
import { SoftwarePatternType } from '../../../features/project/create-diagram-from-template-modal/software-pattern/software-pattern-types';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';

const visit = (search: string) => {
  window.history.replaceState({}, '', `/${search}`);
  const shown: boolean[] = [];
  const loadProject = vi.fn(async (_id: string) => undefined);
  const view = renderHook(
    ({ hasProject }) => {
      const hub = useProjectBootstrap({ hasProject, loadProject, pathname: '/' });
      shown.push(hub.showProjectHub);
      return hub;
    },
    { initialProps: { hasProject: false } },
  );
  return { ...view, loadProject, shown };
};

const latestProject = (id: string | null) => vi.spyOn(ProjectStorageRepository, 'getLatestProjectId').mockReturnValue(id);

beforeEach(() => {
  [openTemplateAsProject, info, reportError].forEach((mock) => mock.mockReset());
  sessionStorage.clear();
  latestProject(null);
});

describe('useProjectBootstrap: ?template= link', () => {
  it('opens the example without ever showing the first screen, and drops the parameter only', async () => {
    const { rerender, loadProject, shown } = visit('?template=library-full-stack&lang=en');
    await waitFor(() => expect(openTemplateAsProject).toHaveBeenCalledWith(SoftwarePatternType.LIBRARY_FULL_STACK, loadProject));
    rerender({ hasProject: true });
    await waitFor(() => expect(window.location.search).toBe('?lang=en'));
    expect(shown).not.toContain(true);
    expect(info).not.toHaveBeenCalled();
  });

  it('opens the example, not the latest project, for someone who has one', async () => {
    latestProject('mine');
    const { loadProject } = visit('?template=museum-agent-and-gui');
    await waitFor(() => expect(openTemplateAsProject).toHaveBeenCalledTimes(1));
    expect(loadProject).not.toHaveBeenCalled();
  });

  it('shows the first screen and a message for an unknown id', async () => {
    const { result } = visit('?template=nope');
    await waitFor(() => expect(result.current.showProjectHub).toBe(true));
    expect(info).toHaveBeenCalledWith('That example does not exist.');
    expect(openTemplateAsProject).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });

  it('opens the latest project after an unknown id, for someone who has one', async () => {
    latestProject('mine');
    const { result, loadProject } = visit('?template=nope');
    await waitFor(() => expect(loadProject).toHaveBeenCalledWith('mine'));
    expect(info).toHaveBeenCalledTimes(1);
    expect(result.current.showProjectHub).toBe(false);
  });

  it('shows the first screen and the error when the example cannot be opened', async () => {
    openTemplateAsProject.mockRejectedValue(new Error('storage is full'));
    const { result } = visit('?template=library-full-stack');
    await waitFor(() => expect(result.current.showProjectHub).toBe(true));
    expect(reportError.mock.calls[0][0].props).toEqual({ message: 'The template could not be loaded. Try again.', details: 'storage is full' });
  });
});
