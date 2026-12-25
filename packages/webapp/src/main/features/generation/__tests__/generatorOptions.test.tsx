/**
 * The options of a generator, from the Generate menu to the request and the project: the backend declares them, the
 * dialog shows them, the request carries them and the project keeps them. The store, the storage and the dialog are the
 * real ones.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProjectThunk, setGeneratorOptionsThunk, updateDiagramModelThunk, workspaceReducer } from '../../../app/store/workspaceSlice';
import { ApiError } from '../../../shared/api/api-client';
import { generateFromDiagram, listGeneratorOptions } from '../../../shared/api/generation';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { GeneratorConfigDialogs } from '../dialogs/GeneratorConfigDialogs';
import { useGeneratorExecution, type UseGeneratorExecutionReturn } from '../useGeneratorExecution';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), warn: vi.fn() } }));
vi.mock('../../../shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('../../../shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));
vi.mock('../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: vi.fn().mockResolvedValue({ isValid: true, errors: [], warnings: [] }),
}));
vi.mock('../../../shared/api/generation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/api/generation')>()),
  generateFromDiagram: vi.fn(),
  listGeneratorOptions: vi.fn(),
}));

const CLASS_MODEL = {
  version: '4.0.0', id: 'cd', title: 'Class Diagram', type: 'ClassDiagram', edges: [], assessments: {},
  nodes: [{ id: 'c1', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name: 'Book', attributes: [], methods: [] } }],
};

const text = (name: string, fallback: string) => ({
  name, label: name, description: `About ${name}`, type: 'string' as const, choices: [], suggestions: [],
  default: fallback, names: null, optional: false, needs: null,
});
const database = { ...text('sql_dialect', 'sqlite'), label: 'Database', choices: [{ value: 'sqlite', label: 'SQLite' }, { value: 'postgresql', label: 'PostgreSQL' }] };
const owner = { ...text('user_root', 'User'), label: 'Class of the signed-in user', names: 'class', optional: true };
const DECLARED = {
  generators: [
    { id: 'sql', label: 'SQL', options: [database] },
    { id: 'django', label: 'Django', options: [text('project_name', 'django_project'), text('app_name', 'core_app')] },
    { id: 'supabase', label: 'Supabase', options: [owner] },
    { id: 'python', label: 'Python', options: [] },
  ],
};

let hook: UseGeneratorExecutionReturn;

async function openEditor() {
  const store = configureStore({ reducer: { workspace: workspaceReducer }, middleware: (defaults) => defaults({ serializableCheck: false, immutableCheck: false }) });
  await store.dispatch(createProjectThunk({ name: 'My Shop', description: '', owner: 'Ada' })).unwrap();
  await store.dispatch(updateDiagramModelThunk({ model: CLASS_MODEL as never })).unwrap();
  const Harness = () => {
    hook = useGeneratorExecution({ model: CLASS_MODEL } as never);
    return <GeneratorConfigDialogs {...hook.configState} isGenerating={hook.isGenerating} isLocalEnvironment={false} />;
  };
  render(<Provider store={store}><MemoryRouter><Harness /></MemoryRouter></Provider>);
  const { id } = store.getState().workspace.project!;
  return {
    store,
    /** What the project keeps, in the store and in the storage. */
    kept: () => {
      const { generatorOptions } = store.getState().workspace.project!.settings;
      expect(ProjectStorageRepository.loadProject(id)!.settings.generatorOptions).toEqual(generatorOptions);
      return generatorOptions;
    },
  };
}
const choose = (generator: string) => act(() => hook.handleGenerateRequest(generator as never));
const pick = (value: string) => fireEvent.change(screen.getByRole('dialog').querySelector('select')!, { target: { value } });
const generate = async () => {
  const before = vi.mocked(generateFromDiagram).mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
  await waitFor(() => expect(vi.mocked(generateFromDiagram).mock.calls.length).toBe(before + 1));
  await waitFor(() => expect(hook.isGenerating).toBe(false));
};
const sent = () => vi.mocked(generateFromDiagram).mock.lastCall![0] as { generator: string; config?: unknown };

beforeEach(() => {
  localStorage.clear();
  vi.mocked(generateFromDiagram).mockReset().mockResolvedValue({ blob: new Blob(['code']), headers: new Headers() } as never);
  vi.mocked(listGeneratorOptions).mockReset().mockResolvedValue(DECLARED as never);
});
afterEach(cleanup);

describe('the options of a generator', () => {
  // First: an answer is kept for the whole session, a failure is not
  it('generates without the dialog, with what the project keeps, when the options cannot be loaded', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(listGeneratorOptions).mockRejectedValue(new TypeError('Failed to fetch'));
    const { store } = await openEditor();
    await act(() => store.dispatch(setGeneratorOptionsThunk({ generator: 'sql', options: { sql_dialect: 'postgresql' } })));
    await choose('sql');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent()).toMatchObject({ generator: 'sql', config: { sql_dialect: 'postgresql' } });
  });

  it('go into the request and stay with the project, also once they are the default again', async () => {
    const { kept } = await openEditor();
    await choose('sql');
    await generate();
    expect(sent().config).toBeUndefined();
    expect(kept()).toBeUndefined();

    await choose('sql');
    pick('postgresql');
    await generate();
    expect(sent().config).toEqual({ sql_dialect: 'postgresql' });
    expect(kept()).toEqual({ sql: { sql_dialect: 'postgresql' } });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await choose('sql');
    expect(screen.getByRole('combobox', { name: 'Database' })).toHaveTextContent('PostgreSQL');
    pick('sqlite');
    await generate();
    // Chosen on purpose: "SQLite" set by the user is kept, where nothing chosen is not
    expect(sent().config).toEqual({ sql_dialect: 'sqlite' });
    expect(kept()).toEqual({ sql: { sql_dialect: 'sqlite' } });

    await choose('sql');
    await generate();
    expect(kept()).toEqual({ sql: { sql_dialect: 'sqlite' } });
  });

  it('are not kept on Cancel', async () => {
    const { kept } = await openEditor();
    await choose('sql');
    pick('postgresql');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(kept()).toBeUndefined();
  });

  it('take the names of the project, and keep only another one', async () => {
    const { kept } = await openEditor();
    await choose('django');
    expect(screen.getByLabelText('project_name')).toHaveValue('my_shop');
    fireEvent.change(screen.getByLabelText('app_name'), { target: { value: ' books ' } });
    await generate();
    expect(sent().config).toEqual({ project_name: 'my_shop', app_name: 'books' });
    expect(kept()).toEqual({ django: { app_name: 'books' } });
  });

  it('stay open when the backend refuses a value', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await openEditor();
    vi.mocked(generateFromDiagram).mockRejectedValue(new ApiError(400, 'app_name: not a name'));
    await choose('django');
    await generate();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('forget a class the model does not have any more', async () => {
    const { store, kept } = await openEditor();
    await act(() => store.dispatch(setGeneratorOptionsThunk({ generator: 'supabase', options: { user_root: 'Reader' } })));
    await choose('supabase');
    expect(screen.getByRole('combobox', { name: 'Class of the signed-in user' })).toHaveTextContent('None');
    await generate();
    expect(sent().config).toBeUndefined();
    expect(kept()).toEqual({});
  });

  it('are asked for only where there are some', async () => {
    await openEditor();
    await choose('python');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent()).toMatchObject({ generator: 'python' });
  });

  it('go into a generation the assistant asks for, unless the chat states others', async () => {
    const { store } = await openEditor();
    await act(() => store.dispatch(setGeneratorOptionsThunk({ generator: 'sql', options: { sql_dialect: 'postgresql' } })));
    await act(() => hook.handleAssistantGenerate('sql', {}));
    expect(sent().config).toEqual({ sql_dialect: 'postgresql' });
    await act(() => hook.handleAssistantGenerate('sql', { dialect: 'mysql' }));
    expect(sent().config).toEqual({ dialect: 'mysql' });
  });
});
