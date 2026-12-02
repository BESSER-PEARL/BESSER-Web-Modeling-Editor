import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { ErrorBoundary } from '../AppErrorBoundary';
import { downloadFile } from '../../../utils/download';
import { ProjectStorageRepository } from '../../../services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../types/project';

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
