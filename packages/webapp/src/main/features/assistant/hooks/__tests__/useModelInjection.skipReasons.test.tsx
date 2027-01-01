/**
 * A skipped change was reported by its action name only ("skipped: modify_node"),
 * so the user could not tell what to fix or do by hand. The reply itself still
 * said "Applied 2 changes" with a line for each.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

vi.mock('../../../../app/store/workspaceSlice', () => ({
  updateDiagramModelThunk: Object.assign((payload: unknown) => ({ type: 'updateDiagramModel', payload }), {
    rejected: { match: () => false },
  }),
  bumpEditorRevision: () => ({ type: 'bumpEditorRevision' }),
}));

const applyBatch = async (modifications: unknown[], message = 'Done.'): Promise<string> => {
  const setMessages = vi.fn();
  const { result } = renderHook(() =>
    useModelInjection({
      dispatch: vi.fn((action: unknown) => ({ unwrap: () => Promise.resolve(action) })) as any,
      editor: null,
      modelingServiceRef: { current: null },
      currentModelRef: { current: { version: '4.0.0', id: 'm', title: '', type: 'ClassDiagram', nodes: [], edges: [], assessments: {} } },
      currentProjectRef: { current: null },
      currentDiagramTypeRef: { current: 'ClassDiagram' },
      switchDiagramRef: { current: () => Promise.resolve(true) },
      setMessages,
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  await act(async () => {
    await result.current.handleInjection({
      action: 'modify_model', diagramType: 'ClassDiagram', message, modifications,
    } as any);
  });
  return setMessages.mock.calls.flatMap(([update]) => (typeof update === 'function' ? update([]) : update))[0].content;
};
const addClass = { action: 'add_class', target: { className: 'Book' }, changes: {} };
const badEdit = { action: 'modify_attribute', target: { className: 'Ghost', attributeName: 'x' }, changes: { type: 'int' } };

beforeEach(() => vi.clearAllMocks());

it('names the reason of a skipped change', async () => {
  expect(await applyBatch([addClass, badEdit])).toBe(
    "Done.\n\nI made 1 of the 2 changes.\n\nNot done:\n- modify attribute: Class 'Ghost' not found in the model.",
  );
});

it('splits the list of the reply into what was done and what was not', async () => {
  const reply = 'Applied 2 changes:\n- Added class **Book**.\n- Updated attribute **Ghost.x**.\n\nAnything else?';
  expect(await applyBatch([addClass, badEdit], reply)).toBe(
    'I made 1 of the 2 changes.\n\nDone:\n- Added class **Book**.\n\n' +
      "Not done:\n- Updated attribute **Ghost.x**: Class 'Ghost' not found in the model.\n\nAnything else?",
  );
  const all = 'Applied 1 changes:\n- Added class **Book**.';
  expect(await applyBatch([addClass], all)).toBe(all);
});

it('names the reason when nothing could be applied', async () => {
  expect(await applyBatch([badEdit])).toContain("Class 'Ghost' not found in the model");
});
