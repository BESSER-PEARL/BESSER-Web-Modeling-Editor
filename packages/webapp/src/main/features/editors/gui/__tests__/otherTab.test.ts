/**
 * Two browser tabs show the same pages. The page editor kept the pages it was opened with, and its next save wrote them
 * all over what the other tab had saved.
 */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../../../../app/store/store';
import { selectProject, syncProjectFromOtherTab, syncProjectFromStorage } from '../../../../app/store/workspaceSlice';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { setGlobalConfirmHandler, type GlobalConfirmOptions } from '../../../../shared/services/confirm/globalConfirm';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { loadAssistantGui, saveToDiagram, setupProjectStorageIntegration, watchOtherTab, type LoadedGui } from '../GraphicalUIEditor';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));

const page = (name: string) =>
  ({ id: name, name, frames: [{ component: { type: 'wrapper', components: [{ tagName: 'p', type: 'text', content: name }] } }] });
const gui = (...names: string[]) => ({ pages: names.map(page), styles: [], assets: [], symbols: [], version: '1' });

let project: BesserProject;
let editor: Editor;
let otherTab: ReturnType<typeof watchOtherTab>;
let stopSync: () => void;
const loaded: LoadedGui = {};
const cancelSave = vi.fn();
const setSaveStatus = vi.fn();
const asked: GlobalConfirmOptions[] = [];
let answer: (keepsThis: boolean) => void;

const names = (model: any): string => model.pages.map((one: any) => one.name).join();
const read = () => ProjectStorageRepository.loadProject(project.id)!;
const stored = () => names(read().diagrams.GUINoCodeDiagram[0].model);
const shown = () => editor.Pages.getAll().map((one) => one.getName()).join();
const raw = () => localStorage.getItem(`besser_project_${project.id}`);
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 5));
const add = (name: string) => editor.Pages.add({ id: name, name });

/** The other tab stores a change; `arrive` is its `storage` event reaching this tab. */
function change(edit: (theirs: BesserProject) => void) {
  const theirs = read();
  edit(theirs);
  localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(theirs));
  return { arrive: () => syncProjectFromOtherTab(read())(store.dispatch, store.getState) };
}
const theirPage = (theirs: BesserProject) => { theirs.diagrams.GUINoCodeDiagram[0].model = gui('Books', 'Loans', 'Theirs') as never; };

beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  asked.length = 0;
  setGlobalConfirmHandler((options) => {
    asked.push(options);
    return new Promise<boolean>((resolve) => { answer = resolve; });
  });
  project = createDefaultProject('P', '', 'me');
  project.currentDiagramType = 'GUINoCodeDiagram';
  project.diagrams.GUINoCodeDiagram[0].model = gui('Books', 'Loans') as never;
  ProjectStorageRepository.saveProject(project);
  store.dispatch(syncProjectFromStorage(read()));
  // As `useStorageSync` does
  stopSync = ProjectStorageRepository.onProjectChange(() => store.dispatch(syncProjectFromStorage(read())));
  editor = grapesjs.init({ headless: true, storageManager: { type: 'remote', autoload: false, autosave: false } });
  setupProjectStorageIntegration(editor, setSaveStatus, { current: null }, { current: null });
  const target = { projectId: project.id, diagramType: 'GUINoCodeDiagram' as const, diagramId: project.diagrams.GUINoCodeDiagram[0].id };
  otherTab = watchOtherTab(editor, store, target, loaded, { cancelSave, setSaveStatus });
  await editor.load();
  otherTab.saved(editor.getProjectData() as never);
  await editor.store(); // the editor's own form of the pages
  await nextTask(); // GrapesJS drops a save right after another one
});
afterEach(() => {
  stopSync();
  editor.destroy();
  setGlobalConfirmHandler(null);
});

describe('pages saved in another browser tab', () => {
  it('come into the open editor, on the same page, and the next save keeps them', async () => {
    editor.Pages.select('Loans');
    await change(theirPage).arrive();
    await otherTab.settle();
    expect([shown(), editor.Pages.getSelected()?.getName()]).toEqual(['Books,Loans,Theirs', 'Loans']);
    expect(editor.UndoManager.hasUndo()).toBe(false);
    expect(cancelSave).toHaveBeenCalled();

    add('Mine');
    await editor.store();
    expect(stored()).toBe('Books,Loans,Theirs,Mine');
    expect(asked).toEqual([]);
  });

  it('are not saved back only because they were shown, so two tabs do not answer each other for ever', async () => {
    await change(theirPage).arrive();
    await otherTab.settle();
    const written = raw();
    await nextTask();
    await editor.store();
    expect(raw()).toBe(written);
    expect(setSaveStatus).toHaveBeenLastCalledWith('saved');
  });

  it.each([
    ['keeps this version', true, 'Books,Loans,Mine'],
    ['loads the other version', false, 'Books,Loans,Theirs'],
  ])('are asked about when an edit here is not saved yet: the user %s', async (_label, keepsThis, expected) => {
    add('Mine');
    await change(theirPage).arrive();
    const settled = otherTab.settle();
    await nextTask();
    await editor.store();
    saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    expect([asked.length, stored()]).toEqual([1, 'Books,Loans,Theirs']);

    answer(keepsThis);
    await settled;
    expect([stored(), shown()]).toEqual([expected, expected]);
    await nextTask();
    add('Next');
    await editor.store();
    expect([stored(), asked.length]).toEqual([`${expected},Next`, 1]);
  });

  it('are asked about when the save comes before the news of the other tab', async () => {
    add('Mine');
    const news = change(theirPage);
    await editor.store();
    expect([asked.length, stored()]).toEqual([1, 'Books,Loans,Theirs']);
    await news.arrive();
    const settled = otherTab.settle();
    expect(asked).toHaveLength(1);
    answer(false);
    await settled;
    expect(shown()).toBe('Books,Loans,Theirs');
  });

  it('are not overwritten when the editor is left because the other tab also opened another diagram', async () => {
    const leave = () => {
      otherTab.close();
      saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    };
    add('Mine');
    await change((theirs) => { theirPage(theirs); theirs.currentDiagramType = 'ClassDiagram'; }).arrive();
    leave();
    expect([asked.length, stored()]).toEqual([1, 'Books,Loans,Theirs']);
    answer(true);
    await nextTask();
    expect(stored()).toBe('Books,Loans,Mine');
    expect(selectProject(store.getState())?.currentDiagramType).toBe('ClassDiagram');
  });

  it('stay when the assistant changes the pages here before their news arrive', async () => {
    const base = editor.getProjectData();
    change(theirPage);
    editor.getModel().set('ready', true); // a headless editor never says so
    await loadAssistantGui(editor, { base, model: { ...base, pages: [...base.pages, page('Answer')] } } as never, loaded);
    expect(stored().split(',').sort()).toEqual(['Answer', 'Books', 'Loans', 'Theirs']);
    expect(asked).toEqual([]);
  });

  it('are nothing to ask about when the other tab changed something else', async () => {
    add('Mine');
    await change((theirs) => { theirs.name = 'Renamed'; }).arrive();
    expect(otherTab.settle()).toBeUndefined();
    await editor.store();
    expect([stored(), read().name, asked.length]).toEqual(['Books,Loans,Mine', 'Renamed', 0]);
  });

  it('are taken over when the other tab emptied them, and the ones that come next too', async () => {
    await change((theirs) => { theirs.diagrams.GUINoCodeDiagram[0].model = gui() as never; }).arrive();
    await otherTab.settle();
    await nextTask();
    await editor.store();
    await change(theirPage).arrive();
    await otherTab.settle();
    expect([shown(), stored(), asked.length]).toEqual(['Books,Loans,Theirs', 'Books,Loans,Theirs', 0]);
  });

  it('that cannot be built leave the stored ones alone', async () => {
    editor.Components.addType('broken', { model: { init() { throw new Error('cannot be built'); } } });
    await change((theirs) => {
      theirPage(theirs);
      (theirs.diagrams.GUINoCodeDiagram[0].model as any).pages[2].frames[0].component.components[0].type = 'broken';
    }).arrive();
    await otherTab.settle();
    await editor.store();
    expect(stored()).toBe('Books,Loans,Theirs');
    expect(setSaveStatus).toHaveBeenLastCalledWith('error');
  });
});
