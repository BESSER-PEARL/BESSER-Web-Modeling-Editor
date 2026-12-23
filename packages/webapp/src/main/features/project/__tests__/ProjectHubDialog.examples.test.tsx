/** An example on the first screen opens as a project with one click, and the hub closes. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const openTemplateAsProject = vi.hoisted(() => vi.fn());
const reportError = vi.hoisted(() => vi.fn());
const loadProject = vi.hoisted(() => vi.fn());

vi.mock('../openTemplateAsProject', () => ({ openTemplateAsProject }));
vi.mock('../../../shared/services/errors/reportError', () => ({ reportError, notifyError: () => vi.fn() }));
vi.mock('../../../app/hooks/useProject', () => ({
  useProject: () => ({ currentProject: null, createProject: vi.fn(), loadProject, deleteProject: vi.fn() }),
}));
vi.mock('../../../shared/hooks/useGitHubAuth', () => ({
  useGitHubAuth: () => ({ isAuthenticated: false, githubSession: null, login: vi.fn() }),
}));
vi.mock('../../import/useImportDiagram', () => ({ useImportDiagramToProject: () => vi.fn() }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => vi.fn() }));

import { ProjectHubDialog } from '../ProjectHubDialog';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  openTemplateAsProject.mockReset();
  reportError.mockReset();
});

it('opens the example and closes the hub', async () => {
  const onOpenChange = vi.fn();
  render(<ProjectHubDialog open onOpenChange={onOpenChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Library app' }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(openTemplateAsProject).toHaveBeenCalledWith('Library (Full Stack)', loadProject);
});

it('stays on the first screen and says so when the example cannot be opened', async () => {
  openTemplateAsProject.mockRejectedValue(new Error('storage is full'));
  const onOpenChange = vi.fn();
  render(<ProjectHubDialog open onOpenChange={onOpenChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Library app' }));
  await waitFor(() => expect(reportError).toHaveBeenCalledTimes(1));
  expect(reportError.mock.calls[0][0].props).toEqual({ message: 'The template could not be loaded. Try again.', details: 'storage is full' });
  expect(onOpenChange).not.toHaveBeenCalled();
  expect((screen.getByRole('button', { name: 'Library app' }) as HTMLButtonElement).disabled).toBe(false);
});
