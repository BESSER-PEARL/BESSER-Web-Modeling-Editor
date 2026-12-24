/**
 * A skipped change was reported by its action name only ("skipped: modify_node"),
 * so the user could not tell what to fix or do by hand.
 */
import { act, renderHook } from '@testing-library/react';
import { toast } from 'react-toastify';
import { beforeEach, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

vi.mock('../../../../app/store/workspaceSlice', () => ({
  updateDiagramModelThunk: Object.assign((payload: unknown) => ({ type: 'updateDiagramModel', payload }), {
    rejected: { match: () => false },
  }),
  bumpEditorRevision: () => ({ type: 'bumpEditorRevision' }),
}));

const applyBatch = async (modifications: unknown[]): Promise<string> => {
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
      action: 'modify_model', diagramType: 'ClassDiagram', message: 'Done.', modifications,
    } as any);
  });
  return setMessages.mock.calls.flatMap(([update]) => (typeof update === 'function' ? update([]) : update))[0].content;
};
const addClass = { action: 'add_class', target: { className: 'Book' }, changes: {} };
const badEdit = { action: 'modify_attribute', target: { className: 'Ghost', attributeName: 'x' }, changes: { type: 'int' } };

beforeEach(() => vi.clearAllMocks());

it('names the reason of a skipped change', async () => {
  await applyBatch([addClass, badEdit]);
  expect(toast.warning).toHaveBeenCalledWith(
    "Applied 1 of 2 requested changes; skipped: modify_attribute (Class 'Ghost' not found in the model).",
  );
});

it('names the reason when nothing could be applied', async () => {
  expect(await applyBatch([badEdit])).toContain("Class 'Ghost' not found in the model");
});
