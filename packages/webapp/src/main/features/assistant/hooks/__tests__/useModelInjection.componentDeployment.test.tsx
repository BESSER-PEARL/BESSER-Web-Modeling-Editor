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

const elementNames = (model: { elements: Record<string, { type: string; name: string }> } | undefined, type: string) =>
  Object.values(model?.elements ?? {})
    .filter((el) => el.type === type)
    .map((el) => el.name);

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
    const ids = Object.fromEntries(Object.values(model.elements).map((el) => [el.name, el.id]));
    const relationships = Object.values(model.relationships);
    expect(relationships.map((rel) => [rel.type, rel.source.element, rel.target.element])).toEqual(
      expect.arrayContaining([
        ['ComponentInterfaceRequired', ids.Planner, ids.Query],
        ['ComponentInterfaceProvided', ids.Lookup, ids.Read],
        ['ComponentInterfaceProvided', ids.Lookup, ids.Write],
      ]),
    );
    expect(relationships.find((rel) => rel.stereotype === 'knows')?.interfaceBinding).toEqual({
      required: ids.Query,
      provided: ids.Read,
    });
    expect(relationships.find((rel) => rel.stereotype === 'submits')).toMatchObject({
      source: { element: ids.Planner },
      target: { element: ids.Reviewer },
    });
    const plain = relationships.find((rel) => rel.type === 'ComponentDependency' && rel.source.element === ids.Reviewer);
    expect(plain?.target.element).toBe(ids.Planner);
    expect(plain).not.toHaveProperty('stereotype');
  });

  it('preserves a directed collaboration in an injected Component spec', async () => {
    const { result, appliedModel } = renderInjection('ComponentDiagram', null);
    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'ComponentDiagram',
        systemSpec: {
          components: [{ id: 'a', name: 'Peer A' }, { id: 'b', name: 'Peer B' }],
          dependencies: [{ source: 'a', target: 'b', stereotype: 'collaborates', collaborationDirection: 'directed' }],
        },
      });
    });
    const model = appliedModel()!;
    const [edge] = Object.values(model.relationships);
    expect(edge).toMatchObject({
      type: 'ComponentDependency',
      stereotype: 'collaborates',
      collaborationDirection: 'directed',
    });
    expect(model.elements[edge.source.element].name).toBe('Peer A');
    expect(model.elements[edge.target.element].name).toBe('Peer B');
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

    expect(elementNames(appliedModel(), 'Component').sort()).toEqual(['Knowledge search', 'Planner', 'Reviewer']);
    expect(appliedModel()?.relationships).toEqual(current.relationships);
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
    const existing = Object.values(model.relationships).find((rel) => rel.interfaceBinding);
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
    expect(merged.relationships[existing.id]).toEqual(existing);
    const added = Object.values(merged.relationships).find((rel) => rel.interfaceBinding && rel.id !== existing.id);
    const { required, provided } = added.interfaceBinding;
    expect(required).not.toBe(existing.interfaceBinding.required);
    expect(provided).not.toBe(existing.interfaceBinding.provided);
    expect(merged.elements[required].name).toBe('Query');
    expect(merged.elements[provided].name).toBe('Read');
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
    expect(elementNames(appliedModel(), 'DeploymentNode')).toEqual(['Server']);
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

    expect(elementNames(appliedModel(), 'DeploymentNode').sort()).toEqual(['Database host', 'Server']);
  });
});
