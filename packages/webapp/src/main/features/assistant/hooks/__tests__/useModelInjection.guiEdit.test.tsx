/**
 * An edit of the GUI by the assistant: the editor gets what was sent with the request, to keep what the user did
 * meanwhile, and the reply offers to undo it.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';
import { rememberSentGui } from '../../services/guiEditor';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const gui = (title: string) => ({ pages: [{ id: 'p1', name: 'Home', title }], styles: [], assets: [], symbols: [], version: '1' });
const project = { diagrams: { GUINoCodeDiagram: [{ id: 'gui-1', model: gui('now') }] }, currentDiagramIndices: { GUINoCodeDiagram: 0 } };
const reply = { action: 'modify_model' as const, diagramType: 'GUINoCodeDiagram', message: 'Renamed it.', model: gui('reply'), changedPages: ['p1'], turnId: 't1' };

let loads: any[] = [];
let answer: Record<string, unknown> = {};
const editorOpen = (event: Event) => {
  loads.push((event as CustomEvent).detail);
  window.dispatchEvent(new CustomEvent('wme:assistant-load-gui-model-done', { detail: { ok: true, ...answer } }));
};

function render() {
  let messages: any[] = [];
  let meta: Record<string, any> = {};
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
      setMessageMeta: ((update: any) => { meta = update(meta); }) as never,
      setProgressMessage: vi.fn(),
    }),
  );
  return { result, messages: () => messages, chips: () => Object.values(meta).flatMap((m: any) => m.suggestedActions ?? []) };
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
  });

  it('gives the editor what was sent, and undoes the edit from the chip, once', async () => {
    const { result, messages, chips } = render();
    await act(() => result.current.handleInjection(reply));
    expect(loads[0]).toMatchObject({ base: gui('sent'), changedPages: ['p1'], model: gui('reply') });
    expect(chips()).toMatchObject([{ action: 'undo-gui' }]);

    await act(() => result.current.handleUndoGui());
    expect(loads[1]).toMatchObject({ model: gui('before'), base: gui('after'), source: 'user' });
    await act(() => result.current.handleUndoGui());
    expect(loads).toHaveLength(2);
    expect(messages().at(-1).content).toMatch(/no assistant change left/);
  });

  it('undoes two edits of one turn together', async () => {
    const { result } = render();
    await act(() => result.current.handleInjection(reply));
    answer = { undo: { model: gui('after'), base: gui('after both') } };
    await act(() => result.current.handleInjection({ ...reply, model: gui('second') }));
    expect(loads[1].base).toEqual(gui('reply'));
    await act(() => result.current.handleUndoGui());
    expect(loads[2]).toMatchObject({ model: gui('before'), base: gui('after both') });
  });

  it('says which page kept the version of the user', async () => {
    answer = { ...answer, keptPages: ['Home'] };
    const { result, messages } = render();
    await act(() => result.current.handleInjection(reply));
    expect(messages().map((m) => m.content).join()).toMatch(/Renamed it\.\s+Home keeps your own version/);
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
