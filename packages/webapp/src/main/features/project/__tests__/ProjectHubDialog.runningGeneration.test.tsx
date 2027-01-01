/** The user keeps a working generation: nothing of another project may be stored or opened. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  keepsRun: true,
  dispatch: vi.fn(),
  createProject: vi.fn(),
  loadProject: vi.fn(),
  deleteProject: vi.fn(),
  importProject: vi.fn(),
  openTemplateAsProject: vi.fn(),
  open: { id: 'open-project', name: 'Library' },
}));
vi.mock('../openTemplateAsProject', () => ({ openTemplateAsProject: mocks.openTemplateAsProject }));
vi.mock('../../../app/hooks/useProject', () => ({
  useProject: () => ({
    currentProject: mocks.open,
    createProject: mocks.createProject,
    loadProject: mocks.loadProject,
    deleteProject: mocks.deleteProject,
  }),
}));
vi.mock('../../../shared/hooks/useGitHubAuth', () => ({
  useGitHubAuth: () => ({ isAuthenticated: false, username: null, githubSession: null, login: vi.fn() }),
}));
vi.mock('../../import/useImportDiagram', () => ({ useImportDiagramToProject: () => vi.fn() }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => mocks.dispatch }));
vi.mock('../../../shared/services/project-import/projectImport', () => ({ importProject: mocks.importProject }));

import { ProjectHubDialog } from '../ProjectHubDialog';

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.dispatch.mockImplementation(async () => mocks.keepsRun);
  mocks.createProject.mockResolvedValue({ id: 'new', name: 'Shop' });
  mocks.importProject.mockResolvedValue({ id: 'new', name: 'Shop' });
});
afterEach(cleanup);

const createFromForm = () => {
  render(<ProjectHubDialog open onOpenChange={() => {}} initialStep="create" />);
  // Asked on the first way in only: the choice is remembered.
  const modelIt = screen.queryByRole('button', { name: /Model it/ });
  if (modelIt) fireEvent.click(modelIt);
  const name = document.getElementById('project-name') as HTMLInputElement;
  fireEvent.change(name, { target: { value: 'Shop' } });
  fireEvent.submit(name.form as HTMLFormElement);
};
const importFile = () => {
  render(<ProjectHubDialog open onOpenChange={() => {}} initialStep="import" />);
  const input = document.querySelector('input[type="file"][accept=".json,.py"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['{}'], 'shop.json', { type: 'application/json' })] } });
};

it.each([
  ['creating a project', createFromForm, mocks.createProject],
  ['importing a file', importFile, mocks.importProject],
])('%s asks first and does nothing when the run is kept', async (_label, action, effect) => {
  mocks.keepsRun = true;
  action();
  await waitFor(() => expect(mocks.dispatch).toHaveBeenCalled());
  await act(async () => {});
  expect(effect).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeTruthy();

  cleanup();
  mocks.keepsRun = false;
  action();
  await waitFor(() => expect(effect).toHaveBeenCalledTimes(1));
});
