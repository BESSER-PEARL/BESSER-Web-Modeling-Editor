/**
 * Live report: an assistant-created diagram could not be undone (Ctrl+Z was
 * disabled right after the create), and the first create on an empty class
 * diagram zoomed to ~220% with half the result under the assistant panel.
 * Both came from the create path: it wrote the model to storage and re-created
 * the editor (fresh undo history), whose post-mount auto-layout then fitted
 * the view without a zoom cap, after the panel-aware fit.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const layoutModel = vi.hoisted(() => vi.fn(async (model: any, _options?: any) => ({ ...model, laidOut: true })));
vi.mock('@besser/wme', async (importOriginal) => ({ ...(await importOriginal<object>()), layoutModel }));
vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

import { useModelInjection } from '../useModelInjection';
import { bumpEditorRevision } from '../../../../app/store/workspaceSlice';

const systemSpec = {
  systemName: 'Library',
  classes: [
    { className: 'Book', attributes: [{ name: 'title', type: 'str' }], methods: [] },
    { className: 'Author', attributes: [{ name: 'name', type: 'str' }], methods: [] },
  ],
  relationships: [],
};

const project = {
  id: 'p',
  currentDiagramIndices: { ClassDiagram: 0 },
  diagrams: { ClassDiagram: [{ id: 'cd-1' }, { id: 'cd-2' }] },
};

const liveEditor = () => ({
  applyModel: vi.fn(),
  fitViewInto: vi.fn(async (_area: unknown, _options?: unknown) => true),
  fitView: vi.fn(async () => true),
});

function setup(editor: any, diagramType = 'ClassDiagram') {
  const dispatch: any = vi.fn(() => ({ unwrap: () => Promise.resolve() }));
  const injectToEditor = vi.fn().mockResolvedValue(true);
  const options = {
    dispatch,
    modelingServiceRef: { current: { injectToEditor } } as any,
    currentModelRef: { current: { version: '4.0.0', type: diagramType, nodes: [], edges: [] } } as any,
    currentProjectRef: { current: project } as any,
    currentDiagramTypeRef: { current: diagramType } as any,
    switchDiagramRef: { current: vi.fn().mockResolvedValue(true) } as any,
    setMessages: vi.fn(),
    setMessageMeta: vi.fn(),
    setProgressMessage: vi.fn(),
  };
  const hook = renderHook((props: { editor: any }) => useModelInjection({ ...options, editor: props.editor }), {
    initialProps: { editor },
  });
  const bumped = () => dispatch.mock.calls.some(([action]: any[]) => action?.type === bumpEditorRevision.type);
  return { hook, dispatch, injectToEditor, bumped };
}

afterEach(() => {
  vi.useRealTimers();
  layoutModel.mockReset();
  layoutModel.mockImplementation(async (model: any) => ({ ...model, laidOut: true }));
  document.body.innerHTML = '';
});

describe('assistant create on the diagram on the canvas', () => {
  it('is applied in place as one undoable step, laid out, without re-creating the editor', async () => {
    vi.useFakeTimers();
    const editor = liveEditor();
    const { hook, injectToEditor, bumped } = setup(editor);

    await act(async () => {
      await hook.result.current.handleInjection({
        action: 'inject_complete_system',
        diagramType: 'ClassDiagram',
        systemSpec,
      } as any);
    });

    expect(injectToEditor).toHaveBeenCalledTimes(1);
    const [update] = injectToEditor.mock.calls[0];
    expect(update.type).toBe('modification');
    expect(update.data.laidOut).toBe(true);
    expect(update.data.nodes.map((n: any) => n.data?.name).sort()).toEqual(['Author', 'Book']);
    expect(bumped()).toBe(false);

    // The fit around the assistant panel is the only viewport move, capped at 100%.
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(editor.fitViewInto).toHaveBeenCalledTimes(1);
    expect(editor.fitViewInto.mock.calls[0][1]).toEqual(expect.objectContaining({ maxZoom: 1 }));
  });
});

describe('who places the elements of a generated diagram', () => {
  const create = async (diagramType: string, spec: object) => {
    const { hook } = setup(liveEditor());
    await act(async () => {
      await hook.result.current.handleInjection({
        action: 'inject_complete_system',
        diagramType,
        systemSpec: spec,
        createNewTab: true,
      } as any);
    });
  };

  // The modeling agent sends no positions.
  it.each([
    ['ClassDiagram', undefined, systemSpec],
    ['ObjectDiagram', undefined, { objects: [{ objectName: 'b1', className: 'Book', attributes: [] }], links: [] }],
    ['StateMachineDiagram', 'vertical', { states: [{ stateName: 'Open' }, { stateName: 'Closed' }], transitions: [] }],
    ['AgentDiagram', 'vertical', { states: [{ stateName: 'Idle', replies: ['Hi'] }], intents: [], transitions: [] }],
    ['UserDiagram', undefined, { profiles: [{ name: 'Reader', model: {} }] }],
  ])('the editor arranges a %s (%s)', async (type, strategy, spec) => {
    await create(type, spec);
    expect(layoutModel).toHaveBeenCalledTimes(1);
    expect(layoutModel.mock.calls[0][0].type).toBe(type);
    expect(layoutModel.mock.calls[0][1]?.strategy).toBe(strategy);
  });

  // The canvas beside the open assistant panel: 500 x 800.
  const layoutSizes = (sizes: Record<string, { width: number; height: number }>) => {
    const canvas = document.createElement('div');
    canvas.className = 'react-flow';
    canvas.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 800, width: 500, height: 800 }) as DOMRect;
    document.body.appendChild(canvas);
    layoutModel.mockImplementation(async (model: any, options?: any) => ({
      ...model,
      arranged: options?.strategy,
      nodes: [{ ...model.nodes[0], position: { x: 0, y: 0 }, ...sizes[options?.strategy] }],
    }));
  };
  const flow = { states: [{ stateName: 'Idle', replies: ['Hi'] }], intents: [], transitions: [] };
  const arrangedFlow = async () => {
    const editor = liveEditor();
    const { hook, injectToEditor } = setup(editor, 'AgentDiagram');
    await act(async () => {
      await hook.result.current.handleInjection({ action: 'inject_complete_system', diagramType: 'AgentDiagram', systemSpec: flow } as any);
    });
    return injectToEditor.mock.calls[0][0].data.arranged;
  };

  it('a flow too wide top to bottom runs left to right', async () => {
    layoutSizes({ vertical: { width: 1300, height: 350 }, horizontal: { width: 850, height: 500 } });
    expect(await arrangedFlow()).toBe('horizontal');
  });

  it('a flow too wide left to right runs top to bottom', async () => {
    layoutSizes({ vertical: { width: 400, height: 1100 }, horizontal: { width: 1450, height: 300 } });
    expect(await arrangedFlow()).toBe('vertical');
  });

  it('a converter that places its elements itself is left alone', async () => {
    await create('DeploymentDiagram', { nodes: [{ name: 'Server' }], relationships: [] });
    expect(layoutModel).not.toHaveBeenCalled();
  });
});

describe('assistant create on another tab', () => {
  it('re-creates the editor and fits the new one, not the one it replaces', async () => {
    // The tab switch waits two animation frames; only timeouts are faked.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const oldEditor = liveEditor();
    const { hook, injectToEditor, bumped } = setup(oldEditor);

    await act(async () => {
      await hook.result.current.handleInjection({
        action: 'inject_complete_system',
        diagramType: 'ClassDiagram',
        diagramId: 'cd-2',
        systemSpec,
      } as any);
    });

    expect(injectToEditor).not.toHaveBeenCalled();
    expect(bumped()).toBe(true);
    expect(layoutModel).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(oldEditor.fitViewInto).not.toHaveBeenCalled();

    const newEditor = liveEditor();
    hook.rerender({ editor: newEditor });
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(newEditor.fitViewInto).toHaveBeenCalledTimes(1);
    expect(oldEditor.fitViewInto).not.toHaveBeenCalled();
  });
});
