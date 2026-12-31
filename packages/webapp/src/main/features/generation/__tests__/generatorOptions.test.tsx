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
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProjectThunk, setGeneratorOptionsThunk, updateDiagramModelThunk, workspaceReducer } from '../../../app/store/workspaceSlice';
import { ApiError } from '../../../shared/api/api-client';
import { generateFromDiagram, listGeneratorOptions } from '../../../shared/api/generation';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { GeneratorConfigDialogs } from '../dialogs/GeneratorConfigDialogs';
import { chatConfig } from '../generatorOptions';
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
const flag = (name: string) => ({ ...text(name, ''), type: 'boolean' as const, default: false });
const list = (name: string, choices: string[], more = {}) => ({
  ...text(name, ''), type: 'array' as const, choices: choices.map((value) => ({ value, label: value })), default: choices, ...more,
});
const ROUTES = ['bulk', 'paginated', 'links'];
const DECLARED = {
  generators: [
    { id: 'sql', label: 'SQL', options: [database] },
    { id: 'django', label: 'Django', options: [text('project_name', 'django_project'), text('app_name', 'core_app')] },
    { id: 'supabase', label: 'Supabase', options: [owner] },
    { id: 'python', label: 'Python', options: [] },
    { id: 'spring', label: 'Spring', options: [{ ...list('extra_routes', ['auto', 'none', ...ROUTES]), default: ROUTES }] }, // as an older backend: neither alone nor more
    { id: 'backend', label: 'Backend', options: [
      flag('accounts'), flag('list_search'), flag('tests'), flag('docker'), list('http_methods', ['GET', 'POST', 'PUT', 'DELETE']),
      { ...list('extra_routes', ['auto', 'none', ...ROUTES], { alone: ['auto', 'none'] }), default: ROUTES, more: true },
      { ...list('components', []), default: null, more: true }, { ...flag('launcher'), default: true, more: true },
    ] },
    { id: 'web_app', label: 'Web app', options: [flag('tests'), { ...list('components', []), default: null, more: true }] },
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

  it('chosen in the dialog go into a generation of the chat, whatever else the assistant sends', async () => {
    await openEditor();
    await choose('backend');
    ['accounts', 'list_search', 'tests'].forEach((name) => fireEvent.click(screen.getByLabelText(name)));
    await generate();
    await act(() => hook.handleAssistantGenerate('backend', { framework: 'django' }, 'generate the backend'));
    expect(sent().config).toEqual({ accounts: true, list_search: true, tests: true, framework: 'django' });
  });

  it('are not sent from the chat with a class the model does not have any more', async () => {
    const { store } = await openEditor();
    const keep = (user_root: string) => act(() => store.dispatch(setGeneratorOptionsThunk({ generator: 'supabase', options: { user_root } })));
    await keep('Reader');
    await act(() => hook.handleAssistantGenerate('supabase', {}, 'generate supabase'));
    expect(sent().config).toEqual({});
    await keep('Book');
    await act(() => hook.handleAssistantGenerate('supabase', {}, 'generate supabase'));
    expect(sent().config).toEqual({ user_root: 'Book' });
  });

  it('take the names of the project in the chat too, when the assistant sends none', async () => {
    await openEditor();
    await act(() => hook.handleAssistantGenerate('django', {}, 'generate django'));
    expect(sent().config).toMatchObject({ project_name: 'my_shop' });
  });
});

describe('the options of an app', () => {
  // By label: a query by role takes a second here on a busy machine
  const box = (name: string) => screen.getByLabelText(name);
  const click = (...names: string[]) => names.forEach((name) => fireEvent.click(box(name)));
  const ticked = (names: string[]) => names.filter((name) => (box(name) as HTMLInputElement).checked);
  const routes = () => ticked(['auto', 'none', ...ROUTES]);
  const fold = () => screen.getByText('More options');
  const openWith = async (kept?: Record<string, unknown>) => {
    const editor = await openEditor();
    if (kept) await act(() => editor.store.dispatch(setGeneratorOptionsThunk({ generator: 'backend', options: kept })));
    await choose('backend');
    return editor;
  };

  it('folds the rarely needed ones until they are asked for', async () => {
    await openWith();
    expect(fold()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText('docker')).toBeInTheDocument();
    expect(screen.queryByLabelText('components')).not.toBeInTheDocument();
    fireEvent.click(fold());
    expect(screen.getByLabelText('components')).toBeInTheDocument();
    fireEvent.click(fold());
    expect(screen.queryByLabelText('components')).not.toBeInTheDocument();
    await generate();
    expect(sent().config).toBeUndefined();
  });

  it('unfolds them with the keyboard, and Enter there generates nothing', async () => {
    await openWith();
    const user = userEvent.setup();
    while (document.activeElement !== fold()) await user.tab();
    await user.keyboard('{Enter}');
    expect(fold()).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(box('auto')).toHaveFocus();
    await user.keyboard(' ');
    expect(routes()).toEqual(['auto']);
    expect(generateFromDiagram).not.toHaveBeenCalled();
  });

  it('shows a folded one at once when the project changed it', async () => {
    await openWith({ components: ['FormBlock', 'TableBlock'] });
    expect(fold()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('components')).toHaveValue('FormBlock, TableBlock');
  });

  it('shows it in the web app too, opened again after the project changed', async () => {
    const { store } = await openEditor();
    // Not in act: the checklist is on the screen before its options are, as in the app
    const openChecklist = async () => {
      hook.handleGenerateRequest('web_app');
      await waitFor(() => expect(fold()).toBeInTheDocument(), { timeout: 20_000 });
    };
    await openChecklist();
    expect(fold()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(() => store.dispatch(setGeneratorOptionsThunk({ generator: 'web_app', options: { components: ['FormBlock'] } })));
    await openChecklist();
    await waitFor(() => expect(screen.getByLabelText('components')).toHaveValue('FormBlock'));
    expect(fold()).toHaveAttribute('aria-expanded', 'true');
  }, 30_000);

  it('a value that stands by itself clears the others, a route clears it, and one always stays', async () => {
    await openWith();
    fireEvent.click(fold());
    expect(routes()).toEqual(ROUTES);
    click('auto');
    expect(routes()).toEqual(['auto']);
    expect(box('auto')).toBeDisabled();
    click('none');
    expect(routes()).toEqual(['none']);
    click('links', 'bulk');
    expect(routes()).toEqual(['bulk', 'links']);
    click('links');
    expect(box('bulk')).toBeDisabled();
    await generate();
    expect(sent().config).toEqual({ extra_routes: ['bulk'] });
  });

  it('of an older backend, which sends neither alone nor more, are all on the screen and sent as chosen', async () => {
    await openEditor();
    await choose('spring');
    expect(screen.queryByText('More options')).not.toBeInTheDocument();
    click('auto');
    expect(routes()).toEqual(['auto', ...ROUTES]);
    await generate();
    expect(sent().config).toMatchObject({ extra_routes: ['auto', ...ROUTES] });
  });

  it('drops the routes whose methods are off, and does not offer them', async () => {
    await openWith({ extra_routes: ['bulk', 'paginated'] });
    click('POST', 'DELETE');
    expect(routes()).toEqual(['paginated']);
    expect(box('bulk')).toBeDisabled();
    expect(screen.getByText(/needs an HTTP method that is off/)).toBeInTheDocument();
    click('GET');
    expect(routes()).toEqual(['none']);
    await generate();
    expect(sent().config).toEqual({ http_methods: ['PUT'], extra_routes: ['none'] });
  });

  it('keeps the launcher on with the Docker files, and shows it', async () => {
    await openWith();
    fireEvent.click(fold());
    click('launcher', 'docker');
    expect(ticked(['launcher', 'docker'])).toEqual(['launcher', 'docker']);
    click('launcher');
    expect(ticked(['launcher', 'docker'])).toEqual([]);
    fireEvent.click(fold());
    click('docker');
    expect(fold()).toHaveAttribute('aria-expanded', 'true');
    expect(box('launcher')).toBeChecked();
  });

  it('sends the names typed for a list as a list, and nothing for none', async () => {
    const { kept } = await openWith();
    fireEvent.click(fold());
    fireEvent.change(screen.getByLabelText('components'), { target: { value: ' FormBlock, TableBlock,, FormBlock,' } });
    await generate();
    expect(sent().config).toEqual({ components: ['FormBlock', 'TableBlock'] });
    await choose('backend');
    fireEvent.change(screen.getByLabelText('components'), { target: { value: ' , ' } });
    await generate();
    expect(sent().config).toBeUndefined();
    expect(kept()).toEqual({});
  });

  it('counts a value kept under the old name of an option, in the dialog and in the chat', async () => {
    const { kept } = await openWith({ docker_image: true });
    await act(() => hook.handleAssistantGenerate('backend', {}, 'generate the backend'));
    expect(sent().config).toEqual({ docker: true });
    await act(() => hook.handleAssistantGenerate('backend', { docker_image: false }, 'without docker'));
    expect(sent().config).toEqual({ docker_image: false });
    expect(box('docker')).toBeChecked();
    await generate();
    expect(sent().config).toEqual({ docker: true });
    await choose('backend');
    click('docker');
    await generate();
    expect(kept()).toEqual({ backend: { docker: false } });
  });
});

describe('a kept option and the config of the assistant', () => {
  const names = { project_name: 'my_shop', app_name: 'class_diagram' };
  // What the assistant sends for every Django request, whether the user said so or not
  const usual = { project_name: 'my__shop', app_name: 'core_app', containerization: true };
  const kept = { app_name: 'books', containerization: false };

  it.each([
    ['generate django', usual, { ...usual, ...kept }],
    ['generate django with Docker', usual, { ...usual, app_name: 'books' }],
    ['generate django, app name: core_app', usual, { ...usual, containerization: false }],
    ['generate django, the app is called shop', { app_name: 'shop' }, { ...names, app_name: 'shop', containerization: false }],
  ])('"%s"', (message, sentByAssistant, config) => {
    expect(chatConfig(names, kept, sentByAssistant, message)).toEqual(config);
  });

  it.each([
    [{ containerization: false }, { containerization: true }, 'add a Container class\ngenerate django for the container port'],
    [{ sql_dialect: 'postgresql' }, { dialect: 'sqlite' }, 'the default status is open\ngenerate sql'],
    [{ mode: 'smart_data' }, { mode: 'regular' }, 'by default an order is open\ngenerate json schema'],
  ])('%o stays when the words of the model only look like another value', (own, sentByAssistant, message) => {
    expect(chatConfig({}, own, sentByAssistant, message)).toEqual(own);
  });

  it.each(['default', 'use defaults', 'generate sql with the default database'])('"%s" is SQLite', (message) => {
    expect(chatConfig({}, { sql_dialect: 'postgresql' }, { dialect: 'sqlite' }, message)).toEqual({ dialect: 'sqlite' });
  });

  it('"without Docker" wins over a kept Docker', () => {
    expect(chatConfig(names, { containerization: true }, { ...usual, containerization: false }, 'django without docker'))
      .toMatchObject({ containerization: false });
  });

  it.each([
    ['generate sql', { sql_dialect: 'postgresql' }],
    ['generate sql for SQLite', { dialect: 'sqlite' }],
  ])('"%s", where the assistant has another name for the option', (message, config) => {
    expect(chatConfig({}, { sql_dialect: 'postgresql' }, { dialect: 'sqlite' }, message)).toEqual(config);
  });
});
