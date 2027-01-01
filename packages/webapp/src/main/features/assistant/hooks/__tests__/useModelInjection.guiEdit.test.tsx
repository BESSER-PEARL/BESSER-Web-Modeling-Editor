/**
 * An edit of the GUI by the assistant: the editor gets what was sent with the request, to keep what the user did
 * meanwhile, and the reply offers to undo it.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';
import { rememberSentGui } from '../../services/guiEditor';
import { clearUndoStack } from '../../services/undoStack';
import { useUndoGuiChip } from '../useUndoGuiChip';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const gui = (title: string) => ({ pages: [{ id: 'p1', name: 'Home', title }], styles: [], assets: [], symbols: [], version: '1' });
const project = { diagrams: { GUINoCodeDiagram: [{ id: 'gui-1', title: 'My pages', model: gui('now') }] }, currentDiagramIndices: { GUINoCodeDiagram: 0 } };
const reply = { action: 'modify_model' as const, diagramType: 'GUINoCodeDiagram', message: 'Renamed it.', model: gui('reply'), changedPages: ['p1'], turnId: 't1' };

const state = { workspace: { project, activeDiagramType: 'GUINoCodeDiagram' } };
vi.mock('../../../../app/store/hooks', () => ({ useAppSelector: (select: (from: unknown) => unknown) => select(state) }));

let loads: any[] = [];
let answer: Record<string, unknown> = {};
const editorOpen = (event: Event) => {
  loads.push((event as CustomEvent).detail);
  window.dispatchEvent(new CustomEvent('wme:assistant-load-gui-model-done', { detail: { ok: true, ...answer } }));
};

function render() {
  let messages: any[] = [];
  const { result } = renderHook(() =>
    useModelInjection({
      dispatch: vi.fn(() => ({ unwrap: () => Promise.resolve() })) as never,
      editor: null,
      modelingServiceRef: { current: null },
      currentModelRef: { current: null },
      currentProjectRef: { current: project as never },
      currentDiagramTypeRef: { current: 'GUINoCodeDiagram' },
      switchDiagramRef: { current: async () => true },
      setMessages: ((update: any) => { messages = update(messages); }) as never,
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  /** The undo chip under a message, by default the last one. */
  const chips = (messageId = messages.filter((m) => !m.isProgress).at(-1)?.id) =>
    renderHook(() => useUndoGuiChip(messageId)).result.current.map((chip) => chip.label);
  return { result, messages: () => messages, chips };
}

describe('useModelInjection of a GUI edit', () => {
  beforeEach(() => {
    loads = [];
    answer = { undo: { model: gui('before'), base: gui('after') } };
    (window as any).__WME_GUI_EDITOR_READY__ = true;
    window.addEventListener('wme:assistant-load-gui-model', editorOpen);
    rememberSentGui('t1', { diagramId: 'gui-1', model: gui('sent') as never });
  });
  afterEach(() => {
    window.removeEventListener('wme:assistant-load-gui-model', editorOpen);
    delete (window as any).__WME_GUI_EDITOR_READY__;
    clearUndoStack();
  });

  it('gives the editor what was sent, and offers to undo the edit until it is undone', async () => {
    const { result, messages, chips } = render();
    expect(chips()).toEqual([]);
    await act(() => result.current.handleInjection(reply));
    expect(loads[0]).toMatchObject({ base: gui('sent'), changedPages: ['p1'], model: gui('reply') });
    expect(chips()).toEqual(['Undo this change']);
    // A refusal or a question after it: the edit can still be undone.
    expect(chips('a later message')).toEqual(["Undo the assistant's last change"]);

    await act(() => result.current.handleUndoGui());
    expect(loads[1]).toMatchObject({ model: gui('before'), base: gui('after'), source: 'user' });
    expect(messages().at(-1).content).toBe('Undone in **My pages**:\n\n> Renamed it.');
    expect(chips()).toEqual([]);
    await act(() => result.current.handleUndoGui());
    expect(loads).toHaveLength(2);
  });

  it('undoes one edit after the other', async () => {
    const { result, chips } = render();
    await act(() => result.current.handleInjection(reply));
    answer = { undo: { model: gui('after'), base: gui('after two') } };
    await act(() => result.current.handleInjection({ ...reply, turnId: 't2' }));
    await act(() => result.current.handleUndoGui());
    expect(loads[2]).toMatchObject({ model: gui('after'), base: gui('after two') });
    expect(chips()).toEqual(["Undo the assistant's last change"]);
    await act(() => result.current.handleUndoGui());
    expect(loads[3]).toMatchObject({ model: gui('before'), base: gui('after') });
    expect(chips()).toEqual([]);
  });

  it('says what an undo left alone, and offers it again', async () => {
    const { result, messages, chips } = render();
    await act(() => result.current.handleInjection(reply));
    answer = { keptPages: ['Home'] };
    await act(() => result.current.handleUndoGui());
    expect(messages().at(-1).content).toBe('Nothing was undone in **My pages**, because you changed Home since:\n\n> Renamed it.');
    answer = { keptPages: ['Home'], undo: { model: gui('a'), base: gui('b') } };
    await act(() => result.current.handleUndoGui());
    expect(messages().at(-1).content).toBe('Undone in **My pages**, except Home, which you changed since:\n\n> Renamed it.');
    answer = { ok: false, error: 'broken' };
    await act(() => result.current.handleUndoGui());
    expect(messages().at(-1).content).toMatch(/^I could not undo this in \*\*My pages\*\*/);
    expect(chips()).toHaveLength(1);
    answer = {};
    await act(() => result.current.handleUndoGui());
    expect(messages().at(-1).content).toMatch(/nothing to undo/);
    expect(chips()).toEqual([]);
  });

  // One merged undo took what the user did between the two edits for a part of them, and removed it.
  it('undoes two edits of one turn together, one after the other', async () => {
    const { result, messages, chips } = render();
    await act(() => result.current.handleInjection(reply));
    answer = { undo: { model: gui('after'), base: gui('after both') } };
    await act(() => result.current.handleInjection({ ...reply, model: gui('second') }));
    expect(loads[1].base).toEqual(gui('reply'));
    await act(() => result.current.handleUndoGui());
    expect(loads.slice(2)).toMatchObject([
      { model: gui('after'), base: gui('after both') },
      { model: gui('before'), base: gui('after') },
    ]);
    expect(messages().filter((m) => /Undone/.test(m.content))).toHaveLength(1);
    expect(chips()).toEqual([]);
  });

  it('says which page kept the version of the user', async () => {
    answer = { ...answer, keptPages: ['Home'] };
    const { result, messages } = render();
    await act(() => result.current.handleInjection(reply));
    expect(messages().map((m) => m.content).join()).toMatch(/Renamed it\.\s+Home keeps your own version/);
  });

  it('does not take what was sent for the GUI of another project', async () => {
    rememberSentGui('t2', { diagramId: 'gui-of-another-project', model: gui('other') as never });
    const { result } = render();
    await act(() => result.current.handleInjection({ ...reply, turnId: undefined }));
    expect(loads[0].base).toEqual(gui('sent'));
  });

  it('says which pages have other versions that stay as they were', async () => {
    answer = { ...answer, otherVersions: ['Home'] };
    const { result, messages } = render();
    await act(() => result.current.handleInjection(reply));
    expect(messages().map((m) => m.content).join()).toMatch(/Renamed it\.\s+Only the open version of Home changed/);
  });

  it('waits for an editor that is still opening', async () => {
    (window as any).__WME_GUI_EDITOR_READY__ = false;
    const { result } = render();
    await act(async () => {
      const done = result.current.handleInjection(reply);
      setTimeout(() => {
        (window as any).__WME_GUI_EDITOR_READY__ = true;
        window.dispatchEvent(new CustomEvent('wme:gui-editor-ready'));
      }, 50);
      await done;
    });
    expect(loads).toHaveLength(1);
  });
});
