import { act, renderHook } from '@testing-library/react';
import type { BesserEdge, InterfaceBinding } from '@besser/wme';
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

const nodeNames = (model: BESSERModel | undefined, type: string) =>
  (model?.nodes ?? []).filter((n) => n.type === type).map((n) => n.data.name);

const nameOf = (model: BESSERModel, id: string) => model.nodes.find((n) => n.id === id)?.data.name;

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

    const model = appliedModel()!;
    expect(model.type).toBe('ComponentDiagram');
    const ids = Object.fromEntries(model.nodes.map((n) => [n.data.name as string, n.id]));
    const edges = model.edges;
    expect(edges.map((edge) => [edge.type, edge.source, edge.target])).toEqual(
      expect.arrayContaining([
        ['ComponentRequiredInterface', ids.Planner, ids.Query],
        ['ComponentProvidedInterface', ids.Lookup, ids.Read],
        ['ComponentProvidedInterface', ids.Lookup, ids.Write],
      ]),
    );
    expect(edges.find((edge) => edge.data.stereotype === 'knows')?.data.interfaceBinding).toEqual({
      required: ids.Query,
      provided: ids.Read,
    });
    expect(edges.find((edge) => edge.data.stereotype === 'submits')).toMatchObject({
      source: ids.Planner,
      target: ids.Reviewer,
    });
    const plain = edges.find((edge) => edge.type === 'ComponentDependency' && edge.source === ids.Reviewer);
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
    const model = appliedModel()!;
    const [edge] = model.edges;
    expect(edge).toMatchObject({
      type: 'ComponentDependency',
      data: { stereotype: 'collaborates', collaborationDirection: 'directed' },
    });
    expect(nameOf(model, edge.source)).toBe('Peer A');
    expect(nameOf(model, edge.target)).toBe('Peer B');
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

    expect(nodeNames(appliedModel(), 'component').sort()).toEqual(['Knowledge search', 'Planner', 'Reviewer']);
    expect(appliedModel()?.edges).toEqual(current.edges);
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
    const model = new ComponentDiagramConverter().convertCompleteSystem(componentSpec);
    const existing = model.edges.find((edge: BesserEdge) => edge.data.interfaceBinding)!;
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

    const merged = appliedModel()!;
    expect(merged.edges.find((edge) => edge.id === existing.id)).toEqual(existing);
    const added = merged.edges.find((edge) => edge.data.interfaceBinding && edge.id !== existing.id)!;
    const { required, provided } = added.data.interfaceBinding as InterfaceBinding;
    const existingBinding = existing.data.interfaceBinding as InterfaceBinding;
    expect(required).not.toBe(existingBinding.required);
    expect(provided).not.toBe(existingBinding.provided);
    expect(nameOf(merged, required)).toBe('Query');
    expect(nameOf(merged, provided)).toBe('Read');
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
    expect(nodeNames(appliedModel(), 'deploymentNode')).toEqual(['Server']);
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

    expect(nodeNames(appliedModel(), 'deploymentNode').sort()).toEqual(['Database host', 'Server']);
  });
});
