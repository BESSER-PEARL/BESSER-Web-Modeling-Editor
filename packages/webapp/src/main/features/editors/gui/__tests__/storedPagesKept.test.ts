/**
 * A page editor that does not hold the stored pages never saves: before it has loaded them it is empty, and after a
 * load that failed it holds a part of them. Opening the "Web Application" dialog in such an editor deleted every page.
 */
import grapesjs, { type Editor } from 'grapesjs';
import { toast } from 'react-toastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import i18n from '../../../../shared/i18n';
import { storeRepoModelAsProject } from '../../../../shared/services/project-import/projectImport';
import { autoGenerateGUIFromClassDiagram, giveWayToReplacedProject, loadAssistantGui, saveToDiagram, setupProjectStorageIntegration } from '../GraphicalUIEditor';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: async () => ({ isValid: true, errors: [], warnings: [] }),
}));

const page = (name: string, component: object = { tagName: 'p', type: 'text', content: name }) =>
  ({ id: name, name, frames: [{ component: { type: 'wrapper', components: [component] } }] });
const gui = (...pages: unknown[]) => ({ pages, styles: [], assets: [], symbols: [], version: '1' });

let project: BesserProject;
let editor: Editor;
const setSaveStatus = vi.fn();
const storedPages = () => (ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model as any).pages
  .map((stored: any) => stored?.name);
const nextTask = () => new Promise((resolve) => setTimeout(resolve));

/** The page editor of a project with these pages, before it has loaded them. */
function open(...pages: unknown[]): void {
  project = createDefaultProject('P', '', 'me');
  project.currentDiagramType = 'GUINoCodeDiagram';
  project.diagrams.GUINoCodeDiagram[0].model = gui(...pages) as never;
  ProjectStorageRepository.saveProject(project);
  editor = grapesjs.init({ headless: true, storageManager: { type: 'remote', autoload: false, autosave: false } });
  editor.Components.addType('broken', { model: { init() { throw new Error('cannot be built'); } } });
  setupProjectStorageIntegration(editor, setSaveStatus, { current: null }, { current: null });
}
const save = () => saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(() => editor.destroy());

describe('a page editor that has not loaded the stored pages yet', () => {
  beforeEach(() => open(page('Books'), page('Loans')));

  // The store request of a generation or of a chat message can come in the step the editor says it is ready
  it('saves nothing when it is asked to', async () => {
    expect(save).toThrow();
    await editor.store();
    expect(storedPages()).toEqual(['Books', 'Loans']);
    expect(setSaveStatus).toHaveBeenLastCalledWith('error');
  });

  it('saves once it has loaded them', async () => {
    await editor.load();
    editor.Pages.add({ id: 'Authors', name: 'Authors' });
    await editor.store();
    expect(storedPages()).toEqual(['Books', 'Loans', 'Authors']);
    expect(setSaveStatus).toHaveBeenLastCalledWith('saved');
    editor.Pages.remove('Authors');
    save();
    expect(storedPages()).toEqual(['Books', 'Loans']);
    await nextTask();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('gets the answer of the assistant only once it is ready', async () => {
    let isDone = false;
    const load = loadAssistantGui(editor, { model: gui(page('Books'), page('Reviews')) } as never, {}).then(() => { isDone = true; });
    await nextTask();
    expect([isDone, editor.Pages.getAll().length]).toEqual([false, 1]);
    await editor.load();
    editor.getModel().set('ready', true); // a headless editor never says so
    editor.trigger('load');
    await load;
    expect(editor.Pages.getAll().map((one) => one.getName())).toEqual(['Books', 'Reviews']);
  });

  it('gets the screens of the classes only once it is ready', async () => {
    let isDone = false;
    const build = autoGenerateGUIFromClassDiagram(editor, { onlyMissing: true }).then(() => { isDone = true; }, () => { isDone = true; });
    await nextTask();
    expect([isDone, editor.Pages.getAll().length]).toEqual([false, 1]);
    editor.destroy();
    await build;
    expect(storedPages()).toEqual(['Books', 'Loans']);
  });
});

describe('a page editor that could not load the stored pages', () => {
  it.each([
    ['a part cannot be built', [page('Books'), page('Loans', { type: 'broken' })]],
    ['an entry of the pages is empty', [null, page('Books')]],
  ])('says so and saves nothing when %s', async (_name, pages) => {
    open(...pages);
    await editor.load().catch(() => undefined);
    await nextTask();
    expect(toast.error).toHaveBeenCalledWith(i18n.t('editors.gui.pagesNotOpened'), { autoClose: false, toastId: 'gui-pages-not-opened' });
    expect(setSaveStatus).toHaveBeenLastCalledWith('error');

    editor.Pages.getAll().forEach((one) => one.getMainComponent()?.append('<p>typed</p>'));
    await editor.store();
    expect(save).toThrow();
    expect(ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model).toEqual(gui(...pages));
  });

  // The answer is merged with what the editor holds, which is a part of the pages
  it('saves nothing after an answer of the assistant either', async () => {
    const pages = [page('Books'), page('Loans', { type: 'broken' })];
    open(...pages);
    await editor.load().catch(() => undefined);
    await nextTask();
    editor.getModel().set('ready', true); // a headless editor never says so
    const answer = { model: gui(page('Books'), page('Reviews')), base: gui(...pages) };
    await expect(loadAssistantGui(editor, answer as never, {})).rejects.toThrow(i18n.t('editors.gui.pagesNotOpened'));
    await editor.store();
    expect(save).toThrow();
    expect(ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model).toEqual(gui(...pages));
  });
});

describe('a version of the repository that takes the place of the project', () => {
  it('is not overwritten by the page editor that is open, which opens its pages again', async () => {
    open(page('Books'), page('Loans'));
    const version = structuredClone(project);
    await editor.load();
    const reopen = vi.fn();
    const stop = giveWayToReplacedProject(editor, project.id, reopen);
    editor.Pages.add({ id: 'Authors', name: 'Authors' });
    await editor.store();
    expect(storedPages()).toEqual(['Books', 'Loans', 'Authors']);

    // Another project, opened from its repository meanwhile
    storeRepoModelAsProject({ ...structuredClone(version), name: 'Other' }, 'other');
    ProjectStorageRepository.setLatestProjectId(project.id);
    expect(reopen).not.toHaveBeenCalled();
    save();

    storeRepoModelAsProject(version, project.id);
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(save).toThrow();
    await editor.store();
    expect(storedPages()).toEqual(['Books', 'Loans']);
    stop();
  });
});

describe('an answer of the assistant that cannot be built', () => {
  it('leaves the pages in the editor and in the project, and the next edit is saved', async () => {
    open(page('Books'), page('Loans'));
    await editor.load();
    editor.getModel().set('ready', true); // a headless editor never says so
    const answer = { model: gui(page('Books'), page('Loans', { type: 'broken' })) };
    await expect(loadAssistantGui(editor, answer as never, {})).rejects.toThrow('cannot be built');
    expect(editor.Pages.getAll().map((one) => one.getName())).toEqual(['Books', 'Loans']);
    expect(editor.UndoManager.hasUndo()).toBe(false);
    editor.Pages.add({ id: 'Authors', name: 'Authors' });
    await editor.store();
    expect(storedPages()).toEqual(['Books', 'Loans', 'Authors']);
  });
});
