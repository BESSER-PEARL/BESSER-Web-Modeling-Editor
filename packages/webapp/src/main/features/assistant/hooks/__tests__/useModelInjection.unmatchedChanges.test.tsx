/**
 * Removing something the diagram does not hold (a misspelled name) changed nothing, and the chat
 * still said it was done, with no notice.
 *
 * A rename sent together with a new container was dropped with the refused move, and naming the
 * container the element is in was refused when the same request had renamed that container.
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

const node = (id: string, type: string, name: string, parentId?: string, data = {}) => ({
  id, type, position: { x: 0, y: 0 }, width: 200, height: 100, data: { name, ...data }, ...(parentId && { parentId }),
});
const edge = (id: string, type: string, source: string, target: string) => ({ id, type, source, target, data: { name: '', points: [] } });
const diagram = (type: string, nodes: unknown[], edges: unknown[] = []) => ({
  version: '4.0.0', id: 'm', title: '', type, nodes, edges, assessments: {},
});

/** Runs the command through the chat; `model` is undefined when nothing was written. */
const apply = async (model: any, command: { modifications?: unknown[]; modification?: unknown }) => {
  const dispatched: any[] = [];
  const setMessages = vi.fn();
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
      currentDiagramTypeRef: { current: model.type },
      switchDiagramRef: { current: () => Promise.resolve(true) },
      setMessages,
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  await act(async () => {
    await result.current.handleInjection({ action: 'modify_model', diagramType: model.type, message: 'Done.', ...command } as any);
  });
  return {
    model: dispatched.find((a) => a.type === 'updateDiagramModel')?.payload.model,
    message: setMessages.mock.calls.flatMap(([update]) => (typeof update === 'function' ? update([]) : update))[0].content as string,
    warnings: vi.mocked(toast.warning).mock.calls.map(([text]) => String(text)),
  };
};

beforeEach(() => vi.clearAllMocks());

const objects = () =>
  diagram('ObjectDiagram', [node('o', 'objectName', 'order1'), node('u', 'objectName', 'user1')], [edge('l', 'ObjectLink', 'o', 'u')]);
const unlink = (sourceObject: string, targetObject: string) =>
  ({ action: 'remove_element', target: { objectName: null, sourceObject, targetObject }, changes: null });
const removeObject = (objectName: string) => ({ action: 'remove_element', target: { objectName }, changes: null });
const renameObject = { action: 'modify_object', target: { objectName: 'user1' }, changes: { name: 'customer1' } };

const cases: Array<[string, any, unknown]> = [
  ['a link of an object', objects(), unlink('order1', 'ghost')],
  ['an object', objects(), removeObject('ghost')],
  ['a link of a user profile',
    diagram('UserDiagram', [node('a', 'UserModelName', 'Adult')]),
    { action: 'remove_element', target: { sourceProfile: 'Adult', targetProfile: 'ghost' }, changes: null }],
  ['a user profile', diagram('UserDiagram', [node('a', 'UserModelName', 'Adult')]), { action: 'remove_element', target: { profileName: 'ghost' }, changes: null }],
  ['a state', diagram('StateMachineDiagram', [node('s', 'State', 'Red')]), { action: 'remove_element', target: { stateName: 'ghost' }, changes: null }],
  ['a relationship',
    diagram('ClassDiagram', [node('b', 'class', 'Book')]),
    { action: 'remove_element', target: { sourceClass: 'Book', targetClass: 'ghost' }, changes: null }],
  ['a class', diagram('ClassDiagram', [node('b', 'class', 'Book')]), { action: 'remove_element', target: { className: 'ghost' }, changes: null }],
  ['a BPMN flow',
    diagram('BPMN', [node('t', 'bpmnTask', 'Check')]),
    { action: 'remove_flow', target: {}, changes: { source: 'Check', target: 'ghost' } }],
  ['a transition',
    diagram('StateMachineDiagram', [node('s', 'State', 'Red')]),
    { action: 'remove_transition', target: { sourceState: 'Red', targetState: 'ghost' }, changes: null }],
  ['an intent', diagram('AgentDiagram', [node('s', 'AgentState', 'idle')]), { action: 'remove_element', target: { intentName: 'ghost' }, changes: null }],
];

describe('removing what is not in the diagram', () => {
  it.each(cases)('is reported for %s', async (_label, model, modification) => {
    for (const command of [{ modifications: [modification] }, { modification }]) {
      const result = await apply(model, command);
      expect(result.model).toBeUndefined();
      expect(result.message).toMatch(/wasn't able to apply.*'ghost'/);
    }
  });

  it.each([
    ['a link of a user profile',
      diagram('UserDiagram', [node('a', 'UserModelName', 'Adult'), node('b', 'UserModelName', 'Skill')], [edge('l', 'UserModelLink', 'a', 'b')]),
      { action: 'remove_element', target: { sourceProfile: 'Adult', targetProfile: 'Skill' }, changes: null }],
    ['a relationship',
      diagram('ClassDiagram', [node('a', 'class', 'Book'), node('b', 'class', 'Loan')], [edge('l', 'ClassBidirectional', 'a', 'b')]),
      { action: 'remove_element', target: { sourceClass: 'Book', targetClass: 'Loan' }, changes: null }],
    ['a class',
      diagram('ClassDiagram', [node('a', 'class', 'Book'), node('b', 'class', 'Loan')], [edge('l', 'ClassBidirectional', 'a', 'b')]),
      { action: 'remove_element', target: { className: 'Loan' }, changes: null }],
    ['a BPMN flow',
      diagram('BPMN', [node('a', 'bpmnTask', 'Check'), node('b', 'bpmnTask', 'Ship')], [edge('l', 'BPMNSequenceFlow', 'a', 'b')]),
      { action: 'remove_flow', target: {}, changes: { source: 'Check', target: 'Ship' } }],
    ['a transition',
      diagram('StateMachineDiagram', [node('a', 'State', 'Red'), node('b', 'State', 'Green')], [edge('l', 'StateTransition', 'a', 'b')]),
      { action: 'remove_transition', target: { sourceState: 'Red', targetState: 'Green' }, changes: null }],
    ['an agent state',
      diagram('AgentDiagram', [node('a', 'AgentState', 'idle'), node('b', 'AgentState', 'help')], [edge('l', 'AgentStateTransition', 'a', 'b')]),
      { action: 'remove_element', target: { stateName: 'help' }, changes: null }],
  ])('is done without a notice when %s is there', async (_label, model, modification) => {
    for (const command of [{ modifications: [modification] }, { modification }]) {
      const result = await apply(model, command);
      expect(result.model.edges).toEqual([]);
      expect(result.message).toBe('Done.');
      expect(result.warnings).toEqual([]);
    }
  });

  it('is reported next to the changes that were applied', async () => {
    const result = await apply(objects(), { modifications: [renameObject, unlink('order1', 'ghost')] });
    expect(result.model.nodes[1].data.name).toBe('customer1');
    expect(result.warnings).toEqual([
      "Applied 1 of 2 requested changes; skipped: remove_element (nothing in the diagram matches 'order1', 'ghost').",
    ]);
  });

  it('is reported when an earlier change only renamed it', async () => {
    const result = await apply(objects(), { modifications: [renameObject, unlink('order1', 'user1')] });
    expect(result.model.edges).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
  });

  it.each([
    ['its link', [removeObject('user1'), unlink('order1', 'user1')]],
    ['itself', [removeObject('user1'), removeObject('user1')]],
    ['the same link', [unlink('order1', 'user1'), unlink('user1', 'order1')]],
  ])('is no failure when an earlier change already removed %s', async (_label, modifications) => {
    const result = await apply(objects(), { modifications });
    expect(result.model.edges).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.message).toBe('Done.');
  });

  it('is no failure for a constraint an earlier change already removed from its box', async () => {
    const expression = 'context Book inv has_title: self.title <> null\ncontext Book inv is_short: self.title.size() < 9';
    const remove = { action: 'remove_element', target: { constraintName: 'has_title' }, changes: null };
    const result = await apply(
      diagram('ClassDiagram', [node('b', 'class', 'Book'), node('c', 'ClassOCLConstraint', 'OCL', undefined, { expression })]),
      { modifications: [remove, remove] },
    );
    expect(result.model.nodes[1].data.expression).not.toContain('has_title');
    expect(result.warnings).toEqual([]);
  });
});

describe('an edit that also names a container', () => {
  const shop = () =>
    diagram('BPMN', [
      node('p', 'bpmnPool', 'Shop'),
      node('l1', 'bpmnSwimlane', 'Sales', 'p'),
      node('l2', 'bpmnSwimlane', 'Stock', 'p'),
      node('t', 'bpmnTask', 'Check', 'l1'),
    ]);
  const boxes = (type: string, container: string, child: string) =>
    diagram(type, [node('p', container, 'Shop'), node('l1', container, 'Sales'), node('l2', container, 'Stock'), node('t', child, 'Check', 'l1')]);
  const editTask = (changes: unknown) => ({ action: 'modify_node', target: { nodeName: 'Check' }, changes });
  const editElement = (changes: unknown) => ({ action: 'modify_element', target: { elementName: 'Check' }, changes });
  const renameLane = { action: 'modify_swimlane', target: { swimlaneName: 'Sales' }, changes: { name: 'Front' } };

  it.each([
    ['BPMN', shop(), editTask],
    ['component', boxes('ComponentDiagram', 'componentSubsystem', 'component'), editElement],
    ['deployment', boxes('DeploymentDiagram', 'deploymentNode', 'deploymentArtifact'), editElement],
  ])('keeps the rename and reports only the move on a %s diagram', async (_label, model, edit) => {
    const modification = edit({ name: 'Verify', owner: 'Stock', stereotype: null });
    for (const command of [{ modifications: [modification] }, { modification }]) {
      vi.clearAllMocks();
      const result = await apply(model, command);
      expect(result.model.nodes[3]).toMatchObject({ parentId: 'l1', data: { name: 'Verify' } });
      expect(result.message).toBe('Done.');
      expect(result.warnings).toEqual([
        `Applied 1 of 2 requested changes; skipped: ${modification.action} ` +
          "('Check' cannot be moved into 'Stock' from the chat; drag it there on the canvas).",
      ]);
    }
  });

  it.each([
    ['the move is all it asks', { owner: 'Stock' }],
    ['the rest is what the element already has', { name: 'Check', owner: 'Stock' }],
  ])('is refused when %s', async (_label, changes) => {
    const result = await apply(shop(), { modifications: [editTask(changes)] });
    expect(result.model).toBeUndefined();
    expect(result.message).toMatch(/wasn't able to apply.*cannot be moved into 'Stock'/);
  });

  it('accepts the old name of its own lane when the lane was renamed in the same request', async () => {
    const result = await apply(shop(), { modifications: [renameLane, editTask({ name: 'Verify', owner: 'Sales' })] });
    expect(result.model.nodes.map((n: any) => n.data.name)).toEqual(['Shop', 'Front', 'Stock', 'Verify']);
    expect(result.warnings).toEqual([]);
  });

  it('gives one reason for an element that is not there', async () => {
    const result = await apply(shop(), {
      modification: { action: 'modify_node', target: { nodeName: 'Ghost' }, changes: { name: 'x', owner: 'Stock' } },
    });
    expect(result.message).toContain("wasn't able to apply that change \u2014 Node 'Ghost' not found in the model.");
  });

  it('does not add an element whose container does not exist', async () => {
    const result = await apply(shop(), {
      modification: { action: 'add_task', target: { nodeName: 'Pack' }, changes: { owner: 'Ghost' } },
    });
    expect(result.model).toBeUndefined();
    expect(result.message).toContain("Lane or pool 'Ghost' not found");
  });
});
