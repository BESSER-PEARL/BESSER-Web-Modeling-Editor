import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { ErrorBoundary } from '../AppErrorBoundary';
import { downloadFile } from '../../../utils/download';
import { ProjectStorageRepository } from '../../../services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../types/project';
import { localStorageResetRecoveryCopy } from '../../../constants/constant';

vi.mock('../../../utils/download', () => ({ downloadFile: vi.fn() }));

const Crash = (): never => {
  throw new Error('stored data crashes the editor');
};

const renderCrashScreen = () =>
  render(
    <ErrorBoundary>
      <Crash />
    </ErrorBoundary>,
  );

const reload = vi.fn();

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(downloadFile).mockClear();
  reload.mockClear();
});

describe('crash screen: backup', () => {
  it('downloads every stored project, the unreadable one raw', () => {
    ProjectStorageRepository.saveProject(createDefaultProject('Shop', '', 'me'));
    localStorage.setItem('besser_project_broken', 'not json');
    renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Download a backup of my projects' }));

    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [content, filename] = vi.mocked(downloadFile).mock.calls[0];
    const backup = JSON.parse(content as string);
    expect(backup.projects.map((entry: { project: { name: string } }) => entry.project.name)).toEqual(['Shop']);
    expect(backup.unreadable).toEqual({ besser_project_broken: 'not json' });
    expect(filename).toMatch(/^besser-projects-backup-.*\.json$/);
  });

  it('says so when the backup cannot be read, instead of crashing the crash screen', () => {
    renderCrashScreen();
    vi.spyOn(localStorage, 'key').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    localStorage.setItem('besser_project_x', '{}');

    fireEvent.click(screen.getByRole('button', { name: 'Download a backup of my projects' }));

    expect(downloadFile).not.toHaveBeenCalled();
    expect(screen.getByText(/backup could not be made/i)).toBeInTheDocument();
  });
});

describe('crash screen: reset', () => {
  const storeProject = () => ProjectStorageRepository.saveProject(createDefaultProject('Shop', '', 'me'));

  it('does not delete anything on the first click; it asks first, saying what goes and offering the backup', () => {
    storeProject();
    renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));

    expect(ProjectStorageRepository.getAllProjects().map((p) => p.name)).toEqual(['Shop']);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(/deletes every project stored in this browser/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Download a backup of my projects' })).not.toHaveLength(0);
  });

  it('keeps the projects when the user cancels', () => {
    storeProject();
    renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Delete local data and reload' })).not.toBeInTheDocument();
  });

  it('deletes and reloads only after the explicit confirmation', () => {
    storeProject();
    renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete local data and reload' }));

    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('crash screen: safety copy', () => {
  const storeProject = () => ProjectStorageRepository.saveProject(createDefaultProject('Shop', '', 'me'));
  const resetThroughTheCrashScreen = () => {
    const view = renderCrashScreen();
    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete local data and reload' }));
    view.unmount();
  };
  const nextLoad = (children = <p>editor</p>) => render(<ErrorBoundary>{children}</ErrorBoundary>);

  it('offers on the next load to restore what the reset removed, and restores it', () => {
    storeProject();
    resetThroughTheCrashScreen();
    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(0);

    nextLoad();
    expect(screen.getByText('editor')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore my data' }));

    expect(ProjectStorageRepository.getAllProjects().map((p) => p.name)).toEqual(['Shop']);
    expect(localStorage.getItem(localStorageResetRecoveryCopy)).toBeNull();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('offers the restore on the crash screen too, when the editor still crashes after the reset', () => {
    storeProject();
    resetThroughTheCrashScreen();

    renderCrashScreen();

    expect(screen.getByRole('button', { name: 'Restore my data' })).toBeInTheDocument();
  });

  it('deletes the safety copy only after a confirmation', () => {
    storeProject();
    resetThroughTheCrashScreen();
    nextLoad();

    fireEvent.click(screen.getByRole('button', { name: 'Delete the safety copy' }));
    expect(localStorage.getItem(localStorageResetRecoveryCopy)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(localStorage.getItem(localStorageResetRecoveryCopy)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Delete the safety copy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete the copy for good' }));
    expect(localStorage.getItem(localStorageResetRecoveryCopy)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restore my data' })).not.toBeInTheDocument();
  });

  it('when there is no room for the copy, says so and resets only after the backup was downloaded', () => {
    storeProject();
    const realSetItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === localStorageResetRecoveryCopy) throw new DOMException('full', 'QuotaExceededError');
      realSetItem(key, value);
    });
    renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete local data and reload' }));

    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(/could not keep a safety copy/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete local data and reload' })).toBeDisabled();

    const [download] = screen.getAllByRole('button', { name: 'Download a backup of my projects' }).slice(-1);
    fireEvent.click(download);
    fireEvent.click(screen.getByRole('button', { name: 'Delete local data and reload' }));

    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('crash screen: open without the last project', () => {
  it('reloads with no project open and keeps every project for the project hub', () => {
    ProjectStorageRepository.saveProject(createDefaultProject('Fine', '', 'me'));
    ProjectStorageRepository.saveProject(createDefaultProject('Crashes the editor', '', 'me'));
    renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Open without loading the last project' }));

    expect(ProjectStorageRepository.getCurrentProject()).toBeNull();
    expect(
      ProjectStorageRepository.getAllProjects()
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Crashes the editor', 'Fine']);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is not offered when no project was open', () => {
    renderCrashScreen();
    expect(screen.queryByRole('button', { name: 'Open without loading the last project' })).not.toBeInTheDocument();
  });
});

it('offers to open without the last project when the project was opened after the page loaded', () => {
  let crash = false;
  const MaybeCrash = () => {
    if (crash) throw new Error('crash');
    return <p>editor</p>;
  };
  const view = render(
    <ErrorBoundary>
      <MaybeCrash />
    </ErrorBoundary>,
  );
  ProjectStorageRepository.saveProject(createDefaultProject('Opened later', '', 'me'));
  crash = true;
  view.rerender(
    <ErrorBoundary>
      <MaybeCrash />
    </ErrorBoundary>,
  );

  expect(screen.getByRole('button', { name: 'Open without loading the last project' })).toBeInTheDocument();
});

describe('crash screen: damaged or full storage', () => {
  const damaged = {
    besser_projects: '{{ not a list',
    besser_project_a: 'garbage',
    besser_latest_project: 'a',
    besser_agentConfigs: '[not json',
  };

  it('backs up, resets and restores storage that does not parse, byte for byte', () => {
    Object.entries(damaged).forEach(([key, value]) => localStorage.setItem(key, value));
    const view = renderCrashScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Download a backup of my projects' }));
    expect(JSON.parse(vi.mocked(downloadFile).mock.calls[0][0] as string).unreadable).toEqual({
      besser_project_a: 'garbage',
    });

    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete local data and reload' }));
    Object.keys(damaged).forEach((key) => expect(localStorage.getItem(key)).toBeNull());
    view.unmount();

    renderCrashScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Restore my data' }));
    Object.entries(damaged).forEach(([key, value]) => expect(localStorage.getItem(key)).toBe(value));
  });

  it('says so when the restore does not fit, and keeps the copy', () => {
    ProjectStorageRepository.saveProject(createDefaultProject('Shop', '', 'me'));
    const view = renderCrashScreen();
    fireEvent.click(screen.getByRole('button', { name: /reset local data/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete local data and reload' }));
    view.unmount();
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    renderCrashScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Restore my data' }));

    expect(screen.getByText(/could not be restored/i)).toBeInTheDocument();
    expect(localStorage.getItem(localStorageResetRecoveryCopy)).not.toBeNull();
  });
});
