/**
 * Two browser tabs show the same pages. The page editor kept the pages it was opened with, and its next save wrote them
 * all over what the other tab had saved.
 */
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../../../../app/store/store';
import { selectProject, syncProjectFromOtherTab, syncProjectFromStorage } from '../../../../app/store/workspaceSlice';
import { createDefaultProject, normalizeToGrapesJSProjectData, type BesserProject } from '../../../../shared/types/project';
import { GlobalConfirmProvider } from '../../../../shared/services/confirm/GlobalConfirmProvider';
import { globalAlert, setGlobalConfirmHandler, type GlobalConfirmOptions } from '../../../../shared/services/confirm/globalConfirm';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { hasUnsavedPageEdits, saveUnsavedPageEdits, UNSAVED_PAGE_EDITS_EVENT } from '../../../../shared/utils/unsavedPageEdits';
import { answerFlushRequest, answerUnsavedEdits, loadAssistantGui, saveToDiagram, setupProjectStorageIntegration, watchOtherTab, type LoadedGui } from '../GraphicalUIEditor';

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
/** A double-click into the text of the open page, as GrapesJS handles it. Typed text is only on the screen at first. */
async function startTyping(): Promise<(text: string) => void> {
  const text = editor.Pages.getSelected()!.getMainComponent().components().at(0) as any;
  const em = editor.getModel() as any;
  const view = new (editor.Components.getType('text')!.view as any)({ model: text, config: { ...em.Components.config, em } });
  text.view = view; // a headless editor draws nothing
  document.body.append(view.render().el);
  await view.onActive(new MouseEvent('dblclick'));
  expect(editor.getEditing()).toBe(text);
  return (typed) => view.el.append(typed);
}
const holds = (model: unknown) => ['Typed', 'Theirs', 'Newest'].filter((word) => JSON.stringify(model).includes(word)).join();
const storedWords = () => holds(read().diagrams.GUINoCodeDiagram[0].model);
const theirPage = (theirs: BesserProject) => { theirs.diagrams.GUINoCodeDiagram[0].model = gui('Books', 'Loans', 'Theirs') as never; };

/** The page editor as the component opens it. */
async function openEditor() {
  editor = grapesjs.init({ headless: true, storageManager: { type: 'remote', autoload: false, autosave: false } });
  setupProjectStorageIntegration(editor, setSaveStatus, { current: null }, { current: null });
  const target = { projectId: project.id, diagramType: 'GUINoCodeDiagram' as const, diagramId: project.diagrams.GUINoCodeDiagram[0].id };
  otherTab = watchOtherTab(editor, store, target, loaded, { cancelSave, setSaveStatus });
  await editor.load();
  otherTab.saved(normalizeToGrapesJSProjectData(editor.getProjectData()));
}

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
  await openEditor();
  await editor.store(); // the editor's own form of the pages
  await nextTask(); // GrapesJS drops a save right after another one
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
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

  const dismissals: [string, () => unknown][] = [
    ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
    ['a click outside', () => fireEvent.pointerDown(document.body)],
    ['a newer dialog', () => {
      act(() => { void globalAlert({ title: 'Newer' }); });
      fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    }],
  ];
  it.each(dismissals.flatMap(([how, dismiss]) => [
    [how, dismiss, 'Keep this version', 'Books,Loans,Mine'] as const,
    [how, dismiss, 'Load the other version', 'Books,Loans,Theirs'] as const,
  ]))('stay asked about after %s, until a button is clicked', async (_how, dismiss, button, expected) => {
    render(createElement(GlobalConfirmProvider));
    add('Mine');
    await change(theirPage).arrive();
    act(() => { void otherTab.settle(); });
    await act(nextTask);
    await act(nextTask); // the dialog listens for clicks outside one task after it is drawn
    dismiss();
    await act(nextTask);
    await editor.store();
    expect([stored(), shown()]).toEqual(['Books,Loans,Theirs', 'Books,Loans,Mine']);

    fireEvent.click(screen.getByRole('button', { name: button }));
    await act(nextTask);
    expect([stored(), shown()]).toEqual([expected, expected]);
  });

  it.each([
    ['this version', true, 'Books,Loans,Mine'],
    ['the other version', false, 'Books,Loans,Theirs'],
  ])('are shown by the editor opened while the user was asked, once %s is picked', async (_label, keepsThis, expected) => {
    add('Mine');
    await change(theirPage).arrive();
    void otherTab.settle();
    await nextTask();
    otherTab.close(); // the other tab opened another diagram and came back
    editor.destroy();
    await openEditor();
    expect(shown()).toBe('Books,Loans,Theirs');
    void saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    expect([asked.length, stored()]).toEqual([1, 'Books,Loans,Theirs']);

    answer(keepsThis);
    await nextTask();
    await otherTab.settle(); // as the component does when the other tab changed the pages
    expect([stored(), shown()]).toEqual([expected, expected]);
    await nextTask();
    add('Next');
    await editor.store();
    expect([stored(), asked.length]).toEqual([`${expected},Next`, 1]);
  });

  it('are asked about before the assistant changes them, for as long as the user takes', async () => {
    const base = editor.getProjectData();
    editor.getModel().set('ready', true); // a headless editor never says so
    add('Mine');
    change(theirPage);
    const onAsk = vi.fn();
    const done = loadAssistantGui(editor, { base, model: { ...base, pages: [...base.pages, page('Answer')] }, onAsk } as never, loaded);
    await nextTask();
    expect([asked.length, onAsk.mock.calls.length, stored()]).toEqual([1, 1, 'Books,Loans,Theirs']);
    answer(true);
    await done;
    expect(stored().split(',').sort()).toEqual(['Answer', 'Books', 'Loans', 'Mine']);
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

describe('text being typed while another browser tab saves the pages', () => {
  const save = () => saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);

  it.each([
    ['keeps this version', true, 'Typed'],
    ['loads the other version', false, 'Theirs'],
  ])('is asked about: the user %s', async (_label, keepsThis, expected) => {
    (await startTyping())(' Typed');
    await change(theirPage).arrive();
    const settled = otherTab.settle();
    await nextTask();
    expect([asked.length, storedWords()]).toEqual([1, 'Theirs']);

    answer(keepsThis);
    await settled;
    expect([storedWords(), holds(editor.getProjectData())]).toEqual([expected, expected]);
    await nextTask();
    await editor.store();
    expect([storedWords(), asked.length]).toEqual([expected, 1]);
  });

  it('is asked about in a field of a panel too, which hands its text over when it is left', async () => {
    const panel = document.body.appendChild(document.createElement('div'));
    const field = panel.appendChild(document.createElement('input'));
    vi.spyOn(editor, 'getContainer').mockReturnValue(panel);
    field.onblur = () => editor.Pages.get('Books')!.getMainComponent().components().at(0).addAttributes({ title: field.value });
    field.focus();
    field.value = 'Typed';
    await change(theirPage).arrive();
    const settled = otherTab.settle();
    await nextTask();
    expect(asked).toHaveLength(1);
    answer(true);
    await settled;
    expect(storedWords()).toBe('Typed');
  });

  it('is nothing to ask about when nothing was typed', async () => {
    await startTyping();
    await change(theirPage).arrive();
    await otherTab.settle();
    expect([asked.length, shown(), editor.getEditing()]).toEqual([0, 'Books,Loans,Theirs', undefined]);
  });

  it('goes on when the other tab saved the same pages, written another way', async () => {
    const type = await startTyping();
    await change((theirs) => {
      const { pages, ...rest } = theirs.diagrams.GUINoCodeDiagram[0].model as any;
      theirs.diagrams.GUINoCodeDiagram[0].model = { ...rest, pages } as never;
    }).arrive();
    expect(otherTab.settle()).toBeUndefined();
    type(' Typed');
    await (editor.getEditing()!.view as any).disableEditing();
    await editor.store();
    expect([asked.length, storedWords()]).toEqual([0, 'Typed']);
  });

  it('is asked about once when the other tab saves again and a save comes in between', async () => {
    (await startTyping())(' Typed');
    await change(theirPage).arrive();
    const settled = otherTab.settle();
    const joined = [save(), otherTab.settle()]; // the editing has not ended yet
    await nextTask();
    await change((theirs) => { theirs.diagrams.GUINoCodeDiagram[0].model = gui('Books', 'Newest') as never; }).arrive();
    joined.push(otherTab.settle(), save());
    await editor.store();
    expect([asked.length, storedWords(), joined.every((one) => one === settled)]).toEqual([1, 'Newest', true]);

    answer(false);
    await settled;
    expect([asked.length, shown(), otherTab.settle()]).toEqual([1, 'Books,Newest', undefined]);
  });

  it.each([[true, 'Typed'], [false, 'Theirs']])('is asked about when the editor is closed meanwhile (keep: %s)', async (keepsThis, expected) => {
    (await startTyping())(' Typed');
    await change(theirPage).arrive();
    otherTab.close();
    const settled = save();
    editor.Pages.getAll().slice().forEach((one) => editor.Pages.remove(one)); // as destroying it does
    expect([asked.length, storedWords()]).toEqual([1, 'Theirs']);
    answer(keepsThis);
    await settled;
    expect(storedWords()).toBe(expected);
  });

  it('holds back the answer to a generation or a message until the user has chosen', async () => {
    const answers: unknown[] = [];
    const onDone = (event: Event) => answers.push((event as CustomEvent).detail);
    window.addEventListener('wme:flush-gui-for-generation-done', onDone);
    const request: { waitFor?: Promise<void> } = {};
    (await startTyping())(' Typed');
    await change(theirPage).arrive();
    const answered = answerFlushRequest(new CustomEvent('flush', { detail: request }), save);
    await nextTask();
    expect([asked.length, answers, request.waitFor]).toEqual([1, [], expect.any(Promise)]);

    answer(true);
    await answered;
    expect([answers, storedWords()]).toEqual([[{ ok: true }], 'Typed']);

    void answerFlushRequest(new CustomEvent('flush'), save); // nothing to wait for: answered at once
    expect(answers).toHaveLength(2);
    window.removeEventListener('wme:flush-gui-for-generation-done', onDone);
  });
});

describe('an edit that is not saved yet when another version is about to take the place of the project', () => {
  const onAsked = (event: Event) =>
    answerUnsavedEdits(editor, event, () => saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id));
  beforeEach(() => window.addEventListener(UNSAVED_PAGE_EDITS_EVENT, onAsked));
  afterEach(() => window.removeEventListener(UNSAVED_PAGE_EDITS_EVENT, onAsked));

  it('is told, and saved when asked to', async () => {
    add('Mine');
    expect([hasUnsavedPageEdits(), stored()]).toEqual([true, 'Books,Loans']);
    await saveUnsavedPageEdits();
    expect([hasUnsavedPageEdits(), stored()]).toEqual([false, 'Books,Loans,Mine']);
  });

  it('can be text that is still being typed, which goes on when it is only asked about', async () => {
    const type = await startTyping();
    const canvas = document.body.appendChild(document.createElement('input')); // has the focus while text is typed
    vi.spyOn(editor, 'getContainer').mockReturnValue(document.body);
    canvas.focus();
    expect(hasUnsavedPageEdits()).toBe(false);
    type(' Typed');
    expect([hasUnsavedPageEdits(), storedWords(), !!editor.getEditing()]).toEqual([true, '', true]);
    expect(document.activeElement).toBe(canvas);
    await saveUnsavedPageEdits();
    expect(storedWords()).toBe('Typed');
  });

  it('can be in a field of a panel, which hands its text over when it is left', () => {
    const panel = document.body.appendChild(document.createElement('div'));
    const field = panel.appendChild(document.createElement('input'));
    vi.spyOn(editor, 'getContainer').mockReturnValue(panel);
    field.onblur = () => editor.Pages.get('Books')!.getMainComponent().components().at(0).addAttributes({ title: 'Typed' });
    field.focus();
    expect(hasUnsavedPageEdits()).toBe(true);
  });

  it('is none, and nothing is written, when nothing was edited', async () => {
    const before = raw();
    await saveUnsavedPageEdits();
    expect([hasUnsavedPageEdits(), raw()]).toEqual([false, before]);
  });

  it('waits for the answer when another browser tab changed the pages too', async () => {
    add('Mine');
    await change(theirPage).arrive();
    const saved = saveUnsavedPageEdits();
    await nextTask();
    expect(asked).toHaveLength(1);
    answer(true);
    await saved;
    expect(stored()).toBe('Books,Loans,Mine');
  });
});
