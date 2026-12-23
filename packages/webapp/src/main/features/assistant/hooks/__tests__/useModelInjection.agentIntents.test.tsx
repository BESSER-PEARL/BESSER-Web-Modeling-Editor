/**
 * Renaming or removing an intent by chat left its transitions pointing at the old
 * name. The backend refuses such an agent ("references intent 'order_status' which
 * is not defined"), and no repair round runs for agent diagrams.
 */
import { act, renderHook } from '@testing-library/react';
import { toast } from 'react-toastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

vi.mock('../../../../app/store/workspaceSlice', () => ({
  updateDiagramModelThunk: Object.assign((payload: unknown) => ({ type: 'updateDiagramModel', payload }), {
    rejected: { match: () => false },
  }),
  bumpEditorRevision: () => ({ type: 'bumpEditorRevision' }),
}));

const state = (id: string) => ({ id, type: 'AgentState', position: { x: 0, y: 0 }, width: 200, height: 80, data: { name: id, bodies: [] } });
const onIntent = (id: string, data: Record<string, unknown>) => ({
  id, type: 'AgentStateTransition', source: 'idle', target: 'status', data,
});
const intent = (id: string, name: string) => ({ id, name, type: 'AgentIntent', bodies: [] });
const bot = (extraIntents: Record<string, unknown> = {}) => ({
  version: '4.0.0', id: 'bot', title: '', type: 'AgentDiagram', assessments: {},
  nodes: [state('idle'), state('status')],
  components: { i1: intent('i1', 'order_status'), i2: intent('i2', 'greet'), ...extraIntents },
  edges: [
    onIntent('t1', { transitionType: 'predefined', predefined: { predefinedType: 'when_intent_matched', intentName: 'order_status' } }),
    onIntent('t2', { transitionType: 'predefined', predefined: { predefinedType: 'when_intent_matched', intentName: 'greet' } }),
    onIntent('t3', { condition: 'when_intent_matched', conditionValue: 'order_status' }),
    onIntent('t4', { transitionType: 'predefined', predefined: { predefinedType: 'auto' } }),
  ],
});

const applyBatch = async (model: any, modifications: unknown[]): Promise<any> => {
  const dispatched: any[] = [];
  const { result } = renderHook(() =>
    useModelInjection({
      dispatch: vi.fn((action: unknown) => {
        dispatched.push(action);
        return { unwrap: () => Promise.resolve(action) };
      }) as any,
      editor: null,
      modelingServiceRef: { current: null },
      currentModelRef: { current: model },
      currentProjectRef: { current: null },
      currentDiagramTypeRef: { current: 'AgentDiagram' },
      switchDiagramRef: { current: () => Promise.resolve(true) },
      setMessages: vi.fn(),
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  await act(async () => {
    await result.current.handleInjection({
      action: 'modify_model', diagramType: 'AgentDiagram', message: 'Done.', modifications,
    } as any);
  });
  return dispatched.find((a) => a.type === 'updateDiagramModel')?.payload.model;
};
const edgeIds = (model: any) => model.edges.map((e: any) => e.id);
const rename = { action: 'modify_intent', target: { intentName: 'order_status' }, changes: { name: 'track_order' } };
const remove = { action: 'remove_element', target: { intentName: 'order_status' }, changes: null };

describe('chat edits of an intent that transitions use', () => {
  beforeEach(() => vi.clearAllMocks());

  it('a rename follows into its transitions', async () => {
    const { edges } = await applyBatch(bot(), [rename]);
    expect(edges[0].data.predefined.intentName).toBe('track_order');
    expect(edges[1].data.predefined.intentName).toBe('greet');
    expect(edges[2].data.conditionValue).toBe('track_order');
  });

  it('a rename leaves the transitions alone while another intent has the old name', async () => {
    const { edges } = await applyBatch(bot({ i3: intent('i3', 'order_status') }), [rename]);
    expect(edges[0].data.predefined.intentName).toBe('order_status');
  });

  it('a removal takes its transitions along and names them', async () => {
    expect(edgeIds(await applyBatch(bot(), [remove]))).toEqual(['t2', 't4']);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('idle → status (order_status)'));
  });

  it('an intent replaced in one batch keeps its transitions', async () => {
    const result = await applyBatch(bot(), [
      remove, { action: 'add_intent', target: { intentName: 'order_status' }, changes: { trainingPhrases: ['where is it'] } },
    ]);
    expect(edgeIds(result)).toEqual(['t1', 't2', 't3', 't4']);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('an intent and its transition removed in one batch are not reported as skipped', async () => {
    const model = bot();
    model.edges = [model.edges[0]];
    const result = await applyBatch(model, [
      remove, { action: 'remove_transition', target: { sourceStateName: 'idle', targetStateName: 'status' }, changes: null },
    ]);
    expect(edgeIds(result)).toEqual([]);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('an edit of a diagram that has no model yet still applies', async () => {
    const result = await applyBatch(undefined, [{ action: 'add_state', target: { stateName: 'idle' }, changes: {} }]);
    expect(result.nodes).toHaveLength(1);
  });
});
