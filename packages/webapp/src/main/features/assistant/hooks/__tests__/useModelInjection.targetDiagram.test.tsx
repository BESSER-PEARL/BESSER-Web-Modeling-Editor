import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';

vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() },
}));

vi.mock('../../../../app/store/workspaceSlice', () => ({
  updateDiagramModelThunk: Object.assign((payload: unknown) => ({ type: 'updateDiagramModel', payload }), {
    rejected: { match: () => false },
  }),
  switchDiagramIndexThunk: (payload: unknown) => ({ type: 'switchDiagramIndex', payload }),
  addDiagramThunk: (payload: unknown) => ({ type: 'addDiagram', payload }),
  bumpEditorRevision: () => ({ type: 'bumpEditorRevision' }),
}));

const bookSelling = {
  action: 'inject_complete_system' as const,
  message: 'Built the Book Selling Process.',
  diagramType: 'BPMN',
  systemSpec: {
    nodes: [
      { id: 'start', type: 'start', name: 'Customer arrives' },
      { id: 'pay', type: 'task', name: 'Take payment' },
    ],
    flows: [{ source: 'start', target: 'pay' }],
  },
};

/** The open diagram is `openType`; `landsOn` is where the switch ends up. */
const renderFromClassDiagram = (landsOn: string, openType = 'ClassDiagram') => {
  const dispatched: Array<{ type: string; payload?: { model?: { type: string } } }> = [];
  const dispatch = vi.fn((action: (typeof dispatched)[number]) => {
    dispatched.push(action);
    return { unwrap: () => Promise.resolve(action) };
  });
  const currentDiagramTypeRef = { current: openType as string | undefined };
  const setMessages = vi.fn();
  const { result } = renderHook(() =>
    useModelInjection({
      dispatch: dispatch as unknown as Parameters<typeof useModelInjection>[0]['dispatch'],
      editor: null,
      modelingServiceRef: { current: null },
      currentModelRef: { current: { version: '4.0.0', type: 'ClassDiagram', nodes: [], edges: [] } },
      currentProjectRef: { current: null },
      currentDiagramTypeRef,
      switchDiagramRef: {
        current: async () => {
          currentDiagramTypeRef.current = landsOn;
          return true;
        },
      },
      setMessages,
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  const written = () => dispatched.filter((a) => a.type === 'updateDiagramModel');
  return { result, written, setMessages };
};

describe('useModelInjection target diagram', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('writes a generated BPMN model once the BPMN diagram is open', async () => {
    const { result, written } = renderFromClassDiagram('BPMN');
    await act(async () => {
      await result.current.handleInjection(bookSelling);
    });
    expect(written()).toHaveLength(1);
    expect(written()[0].payload?.model?.type).toBe('BPMNDiagram');
  });

  // Issue #653: the switch ended on the class diagram and the BPMN model replaced it.
  it('does not overwrite the open diagram when the switch lands elsewhere', async () => {
    const { result, written, setMessages } = renderFromClassDiagram('ClassDiagram');
    await act(async () => {
      await result.current.handleInjection(bookSelling);
    });
    expect(written()).toHaveLength(0);
    const added = setMessages.mock.calls.map(([update]) => (typeof update === 'function' ? update([]) : update)).flat();
    expect(added.some((m: { isError?: boolean }) => m.isError)).toBe(true);
  });

  it('never writes into an open Knowledge Graph, which it has no converter or modifier for', async () => {
    const { result, written, setMessages } = renderFromClassDiagram('KnowledgeGraphDiagram', 'KnowledgeGraphDiagram');
    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Here is your model.',
        model: { type: 'ClassDiagram', elements: {}, relationships: {} },
      } as unknown as Parameters<typeof result.current.handleInjection>[0]);
    });
    expect(written()).toHaveLength(0);
    const added = setMessages.mock.calls.map(([update]) => (typeof update === 'function' ? update([]) : update)).flat();
    expect(added.some((m: { isError?: boolean }) => m.isError)).toBe(true);
  });

  it('still builds another diagram the user asks for while a Knowledge Graph is open', async () => {
    const { result, written } = renderFromClassDiagram('BPMN', 'KnowledgeGraphDiagram');
    await act(async () => {
      await result.current.handleInjection(bookSelling);
    });
    expect(written()).toHaveLength(1);
    expect(written()[0].payload?.model?.type).toBe('BPMNDiagram');
  });

  /** Two class tabs, the first one open; `switchFails` makes the tab switch reject. */
  const renderWithClassTabs = (tabIds: string[], switchFails = false) => {
    const dispatched: Array<{ type: string; payload?: any }> = [];
    const project = {
      currentDiagramIndices: { ClassDiagram: 0 },
      diagrams: { ClassDiagram: tabIds.map((id) => ({ id, title: id })) },
    };
    const setMessages = vi.fn();
    const { result } = renderHook(() =>
      useModelInjection({
        dispatch: vi.fn((action: (typeof dispatched)[number]) => {
          dispatched.push(action);
          const isSwitch = action.type === 'switchDiagramIndex';
          if (isSwitch && !switchFails) project.currentDiagramIndices.ClassDiagram = action.payload.index;
          return { unwrap: () => (isSwitch && switchFails ? Promise.reject(new Error('storage')) : Promise.resolve(action)) };
        }) as unknown as Parameters<typeof useModelInjection>[0]['dispatch'],
        editor: null,
        modelingServiceRef: { current: null },
        currentModelRef: { current: { version: '4.0.0', type: 'ClassDiagram', nodes: [], edges: [] } },
        currentProjectRef: { current: project as any },
        currentDiagramTypeRef: { current: 'ClassDiagram' },
        switchDiagramRef: { current: () => Promise.resolve(true) },
        setMessages,
        setMessageMeta: vi.fn(),
        setProgressMessage: vi.fn(),
      }),
    );
    const addGenre = () =>
      act(async () => {
        await result.current.handleInjection({
          action: 'modify_model', diagramType: 'ClassDiagram', diagramId: 'tab-2', message: 'Added Genre.',
          modifications: [{ action: 'add_class', target: { className: 'Genre' }, changes: {} }],
        } as any);
      });
    const written = () => dispatched.filter((a) => a.type === 'updateDiagramModel');
    const shown = () =>
      setMessages.mock.calls.flatMap(([update]) => (typeof update === 'function' ? update([]) : update)) as Array<{
        isError?: boolean; content: string;
      }>;
    return { addGenre, written, shown };
  };

  it('writes an edit into the tab it was made for', async () => {
    const { addGenre, written } = renderWithClassTabs(['tab-1', 'tab-2']);
    await addGenre();
    expect(written()).toHaveLength(1);
  });

  // The edit landed in whichever tab was open, with the normal success reply.
  it('changes nothing when the tab or project the edit was made for is gone', async () => {
    const { addGenre, written, shown } = renderWithClassTabs(['tab-1']);
    await addGenre();
    expect(written()).toHaveLength(0);
    expect(shown()).toHaveLength(1);
    expect(shown()[0].isError).toBe(true);
    expect(shown()[0].content).toContain('no longer open');
    expect(shown()[0].content).not.toContain('rephrasing');
  });

  it('changes nothing when the tab cannot be opened', async () => {
    const { addGenre, written, shown } = renderWithClassTabs(['tab-1', 'tab-2'], true);
    await addGenre();
    expect(written()).toHaveLength(0);
    expect(shown()[0].isError).toBe(true);
  });
});
