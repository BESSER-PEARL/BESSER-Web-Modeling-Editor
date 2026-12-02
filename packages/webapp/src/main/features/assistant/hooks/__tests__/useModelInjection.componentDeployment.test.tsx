import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BESSERModel, ModelModification, UMLModelingService } from '../../services';
import { useModelInjection } from '../useModelInjection';
import { ComponentDiagramConverter } from '../../services/converters/ComponentDiagramConverter';
import { DeploymentDiagramConverter } from '../../services/converters/DeploymentDiagramConverter';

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

interface TaggedAction {
  type: string;
  payload?: { model?: BESSERModel };
}

const renderInjection = (
  diagramType: string,
  currentModel: unknown,
  modelingService: Pick<UMLModelingService, 'injectToEditor'> | null = null,
) => {
  const dispatched: TaggedAction[] = [];
  const dispatch = vi.fn((action: TaggedAction) => {
    dispatched.push(action);
    return { unwrap: () => Promise.resolve(action) };
  });
  const setMessages = vi.fn();
  const { result } = renderHook(() =>
    useModelInjection({
      dispatch: dispatch as unknown as Parameters<typeof useModelInjection>[0]['dispatch'],
      editor: null,
      modelingServiceRef: { current: modelingService as UMLModelingService | null },
      currentModelRef: { current: currentModel },
      currentProjectRef: { current: null },
      currentDiagramTypeRef: { current: diagramType },
      switchDiagramRef: { current: () => Promise.resolve(true) },
      setMessages,
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  const appliedModel = () => dispatched.find((a) => a.type === 'updateDiagramModel')?.payload?.model;
  return { result, appliedModel, setMessages };
};

const nodeNames = (model: { nodes: Array<{ type: string; data: { name: string } }> } | undefined, type: string) =>
  (model?.nodes ?? []).filter((n) => n.type === type).map((n) => n.data.name);

const componentSpec = {
  subsystems: [{ id: 's1', name: 'Core' }],
  components: [
    { id: 'planner', name: 'Planner', owner: 's1', stereotype: 'solution' },
    { id: 'reviewer', name: 'Reviewer', stereotype: 'supervision' },
    { id: 'lookup', name: 'Lookup', stereotype: 'skill' },
  ],
  interfaces: [
    { id: 'query', name: 'Query', requiredBy: ['planner'] },
    { id: 'read', name: 'Read', providedBy: ['lookup'] },
    { id: 'write', name: 'Write', providedBy: ['lookup'] },
  ],
  dependencies: [
    {
      source: 'planner',
      target: 'lookup',
      stereotype: 'knows',
      interfaceBinding: { required: 'query', provided: 'read' },
    },
    { source: 'planner', target: 'reviewer', stereotype: 'submits' },
    { source: 'reviewer', target: 'planner' },
  ],
};

describe('useModelInjection for Component and Deployment diagrams', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('injects Component kinds and binds the generated interface IDs', async () => {
    const { result, appliedModel } = renderInjection('ComponentDiagram', null);
    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'ComponentDiagram',
        systemSpec: componentSpec,
      });
    });

    const model = appliedModel() as any;
    expect(model.type).toBe('ComponentDiagram');
    const ids = Object.fromEntries((model.nodes as any[]).map((n) => [n.data.name, n.id]));
    const edges = model.edges as any[];
    expect(edges.map((e) => [e.type, e.source, e.target])).toEqual(
      expect.arrayContaining([
        ['ComponentRequiredInterface', ids.Planner, ids.Query],
        ['ComponentProvidedInterface', ids.Lookup, ids.Read],
        ['ComponentProvidedInterface', ids.Lookup, ids.Write],
      ]),
    );
    expect(edges.find((e) => e.data.stereotype === 'knows')?.data.interfaceBinding).toEqual({
      required: ids.Query,
      provided: ids.Read,
    });
    expect(edges.find((e) => e.data.stereotype === 'submits')).toMatchObject({
      source: ids.Planner,
      target: ids.Reviewer,
    });
    const plain = edges.find((e) => e.type === 'ComponentDependency' && e.source === ids.Reviewer);
    expect(plain?.target).toBe(ids.Planner);
    expect(plain?.data).not.toHaveProperty('stereotype');
  });

  it('preserves a directed collaboration in an injected Component spec', async () => {
    const { result, appliedModel } = renderInjection('ComponentDiagram', null);
    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'ComponentDiagram',
        systemSpec: {
          components: [
            { id: 'a', name: 'Peer A' },
            { id: 'b', name: 'Peer B' },
          ],
          dependencies: [{ source: 'a', target: 'b', stereotype: 'collaborates', collaborationDirection: 'directed' }],
        },
      });
    });
    const model = appliedModel() as any;
    const [edge] = model.edges as any[];
    expect(edge).toMatchObject({
      type: 'ComponentDependency',
      data: { stereotype: 'collaborates', collaborationDirection: 'directed' },
    });
    const nodeName = (id: string) => (model.nodes as any[]).find((n) => n.id === id)?.data.name;
    expect(nodeName(edge.source)).toBe('Peer A');
    expect(nodeName(edge.target)).toBe('Peer B');
  });

  it('preserves bindings and their relationship IDs when editing a Component diagram', async () => {
    const current = new ComponentDiagramConverter().convertCompleteSystem(componentSpec);
    const { result, appliedModel } = renderInjection('ComponentDiagram', current);
    const modification: ModelModification = {
      action: 'modify_element',
      target: { elementName: 'Lookup' },
      changes: { name: 'Knowledge search' },
    };
    await act(async () => {
      await result.current.handleInjection({
        action: 'modify_model',
        message: 'Done.',
        diagramType: 'ComponentDiagram',
        modifications: [modification],
      });
    });

    expect(nodeNames(appliedModel() as any, 'component').sort()).toEqual(['Knowledge search', 'Planner', 'Reviewer']);
    expect((appliedModel() as any)?.edges).toEqual((current as any).edges);
  });

  it('reinjects an existing Component snapshot with the same relationship and interface IDs', async () => {
    const model = new ComponentDiagramConverter().convertCompleteSystem(componentSpec);
    const injectToEditor = vi.fn().mockResolvedValue(true);
    const { result } = renderInjection('ComponentDiagram', null, { injectToEditor });

    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'ComponentDiagram',
        model,
      });
    });

    expect(injectToEditor).toHaveBeenCalledWith({
      type: 'complete_system',
      replaceExisting: true,
      data: model,
      message: 'Done.',
    });
  });

  it('keeps both interface bindings when adding a generated Component model alongside the open one', async () => {
    const model = new ComponentDiagramConverter().convertCompleteSystem(componentSpec) as any;
    const existing = (model.edges as any[]).find((e) => e.data?.interfaceBinding);
    const { result, appliedModel } = renderInjection('ComponentDiagram', model);

    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'ComponentDiagram',
        systemSpec: componentSpec,
        replaceExisting: false,
      });
    });

    const merged = appliedModel() as any;
    const nodeName = (id: string) => (merged.nodes as any[]).find((n) => n.id === id)?.data.name;
    expect((merged.edges as any[]).find((e) => e.id === existing.id)).toEqual(existing);
    const added = (merged.edges as any[]).find((e) => e.data?.interfaceBinding && e.id !== existing.id);
    const { required, provided } = added.data.interfaceBinding;
    expect(required).not.toBe(existing.data.interfaceBinding.required);
    expect(provided).not.toBe(existing.data.interfaceBinding.provided);
    expect(nodeName(required)).toBe('Query');
    expect(nodeName(provided)).toBe('Read');
  });

  it('injects a complete Deployment diagram', async () => {
    const { result, appliedModel } = renderInjection('DeploymentDiagram', null);
    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'DeploymentDiagram',
        systemSpec: {
          nodes: [{ id: 'n1', name: 'Server', stereotype: 'node' }],
          artifacts: [{ id: 'a1', name: 'planner.jar', owner: 'n1' }],
          deployComponents: [],
          dependencies: [],
        },
      });
    });

    expect(appliedModel()?.type).toBe('DeploymentDiagram');
    expect(nodeNames(appliedModel() as any, 'deploymentNode')).toEqual(['Server']);
  });

  it('modifies a Deployment diagram', async () => {
    const current = new DeploymentDiagramConverter().convertCompleteSystem({
      nodes: [{ id: 'n1', name: 'Server', stereotype: 'node' }],
      artifacts: [],
      deployComponents: [],
      dependencies: [],
    });
    const { result, appliedModel } = renderInjection('DeploymentDiagram', current);
    const modification: ModelModification = {
      action: 'add_node',
      target: { elementName: 'Database host' },
      changes: {},
    };
    await act(async () => {
      await result.current.handleInjection({
        action: 'modify_model',
        message: 'Done.',
        diagramType: 'DeploymentDiagram',
        modifications: [modification],
      });
    });

    expect(nodeNames(appliedModel() as any, 'deploymentNode').sort()).toEqual(['Database host', 'Server']);
  });
});
