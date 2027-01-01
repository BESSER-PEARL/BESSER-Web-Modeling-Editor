/**
 * An edit either does what it says or is reported as skipped.
 *
 * - Removing an attribute value from an object deleted the whole object and its links.
 * - Removing a link between two objects, renaming a BPMN lane or pool, and moving an
 *   element into another container changed nothing while the chat said it was done.
 */
import { describe, expect, it } from 'vitest';

import { AgentDiagramModifier } from '../modifiers/AgentDiagramModifier';
import { BPMNDiagramModifier } from '../modifiers/BPMNDiagramModifier';
import { ComponentDiagramModifier } from '../modifiers/ComponentDiagramModifier';
import { DeploymentDiagramModifier } from '../modifiers/DeploymentDiagramModifier';
import { ObjectDiagramModifier } from '../modifiers/ObjectDiagramModifier';
import { StateMachineModifier } from '../modifiers/StateMachineModifier';
import { UserDiagramModifier } from '../modifiers/UserDiagramModifier';

const node = (id: string, type: string, data: any, parentId?: string) => ({
  id, type, position: { x: 0, y: 0 }, width: 200, height: 100, data, ...(parentId && { parentId }),
});
const edge = (id: string, type: string, source: string, target: string, name = '') => ({ id, type, source, target, data: { name, points: [] } });
const model = (type: string, nodes: any[], edges: any[] = []): any => ({
  version: '4.0.0', id: 'm', title: '', type, nodes, edges, assessments: {},
});
const ids = (list: any[]) => list.map((x) => x.id);

describe.each([
  ['object', new ObjectDiagramModifier(), 'objectName', 'object', { source: 'sourceObject', target: 'targetObject' }, 'objectName', 'ObjectLink', 'ObjectDiagram'],
  ['profile', new UserDiagramModifier(), 'profileName', 'profile', { source: 'sourceProfile', target: 'targetProfile' }, 'UserModelName', 'UserModelLink', 'UserDiagram'],
] as const)('remove_element on an %s diagram', (_label, modifier, nameKey, _word, endpoint, nodeType, linkType, diagramType) => {
  const diagram = (extraEdges: any[] = []) =>
    model(diagramType, [
      node('o1', nodeType, { name: 'order1', attributes: [{ id: 'a1', name: 'note', value: 'x' }, { id: 'a2', name: 'total', value: '3' }] }),
      node('u1', nodeType, { name: 'user1', attributes: [] }),
      node('p1', nodeType, { name: 'product1', attributes: [] }),
    ], [edge('l1', linkType, 'o1', 'u1', 'placedBy'), ...extraEdges]);
  const remove = (m: any, target: any, changes: any = null): any =>
    modifier.applyModification(m, { action: 'remove_element', target, changes } as any);
  const link = (source: string, target: string) => ({ [endpoint.source]: source, [endpoint.target]: target });

  it('removes only the attribute that was named', () => {
    const result = remove(diagram(), { [nameKey]: 'order1', attributeName: 'note' });
    expect(ids(result.nodes)).toEqual(['o1', 'u1', 'p1']);
    expect(ids(result.nodes[0].data.attributes)).toEqual(['a2']);
    expect(ids(result.edges)).toEqual(['l1']);
  });

  it('refuses an attribute that is not there instead of deleting its owner', () => {
    expect(() => remove(diagram(), { [nameKey]: 'order1', attributeName: 'nope' })).toThrow(/nope/);
  });

  it('removes the link between the two named ends, in either direction', () => {
    for (const target of [link('order1', 'user1'), link('user1', 'order1')]) {
      const result = remove(diagram(), target);
      expect(ids(result.edges)).toEqual([]);
      expect(ids(result.nodes)).toEqual(['o1', 'u1', 'p1']);
    }
  });

  it('picks the link by its label when two connect the same ends', () => {
    const m = diagram([edge('l2', linkType, 'o1', 'u1', 'approvedBy')]);
    expect(ids(remove(m, link('order1', 'user1'), { relationshipType: 'approvedBy' }).edges)).toEqual(['l1']);
    expect(() => remove(m, link('order1', 'user1'))).toThrow(/placedBy, approvedBy/);
  });

  it('refuses a link that does not exist, and takes one whose end is already gone as removed', () => {
    expect(() => remove(diagram(), link('order1', 'product1'))).toThrow(/No link/);
    expect(ids(remove(diagram(), link('order1', 'ghost')).edges)).toEqual(['l1']);
  });

  it('still removes a whole box, and takes an unknown one as removed', () => {
    expect(ids(remove(diagram(), { [nameKey]: 'order1' }).nodes)).toEqual(['u1', 'p1']);
    expect(ids(remove(diagram(), { [nameKey]: 'ghost' }).nodes)).toEqual(['o1', 'u1', 'p1']);
  });

  it('refuses to rename a box that is not there', () => {
    expect(() =>
      modifier.applyModification(diagram(), { action: 'modify_object', target: { [nameKey]: 'ghost' }, changes: { name: 'x' } } as any),
    ).toThrow(/ghost/);
  });
});

describe('modify_node on a BPMN diagram', () => {
  const shop = () => model('BPMNDiagram', [
    node('pool', 'bpmnPool', { name: 'Shop' }),
    node('sales', 'bpmnSwimlane', { name: 'Sales' }, 'pool'),
    node('depot', 'bpmnSwimlane', { name: 'Warehouse' }, 'pool'),
    node('check', 'bpmnTask', { name: 'Check stock', taskType: 'default' }, 'sales'),
    node('ship', 'bpmnTask', { name: 'Ship' }, 'depot'),
  ], [edge('f1', 'BPMNSequenceFlow', 'check', 'ship')]);
  const apply = (action: string, target: any, changes: any): any =>
    new BPMNDiagramModifier().applyModification(shop(), { action, target, changes } as any);

  it.each([
    [{ nodeName: 'Sales' }, 1],
    [{ nodeId: 'sales' }, 1],
    [{ nodeName: 'Shop' }, 0],
  ])('renames the lane or pool %o', (target, index) => {
    expect(apply('modify_node', target, { name: 'Front Office' }).nodes[index].data.name).toBe('Front Office');
  });

  it('refuses a node that is not there', () => {
    expect(() => apply('modify_node', { nodeName: 'Ghost' }, { name: 'x' })).toThrow(/Ghost/);
  });

  it('refuses a move into another lane, and accepts the lane the task is in', () => {
    expect(() => apply('modify_node', { nodeName: 'Check stock' }, { owner: 'Warehouse' })).toThrow(/Warehouse/);
    const renamed = apply('modify_node', { nodeName: 'Check stock' }, { name: 'Check', owner: 'sales' });
    expect(renamed.nodes[3]).toMatchObject({ parentId: 'sales', data: { name: 'Check' } });
  });

  it('refuses to remove a flow between two nodes that have none', () => {
    expect(() => apply('remove_flow', {}, { source: 'Ship', target: 'Check stock' })).toThrow(/No flow/);
    expect(ids(apply('remove_flow', {}, { source: 'Ghost', target: 'Ship' }).edges)).toEqual(['f1']);
  });
});

describe('an edit whose target is missing or whose move is not supported', () => {
  it.each([
    ['component', new ComponentDiagramModifier(), 'ComponentDiagram', 'componentSubsystem', 'component'],
    ['deployment', new DeploymentDiagramModifier(), 'DeploymentDiagram', 'deploymentNode', 'deploymentArtifact'],
  ])('is refused on a %s diagram', (_label, modifier, type, container, child) => {
    const apply = (changes: any): any =>
      modifier.applyModification(
        model(type, [node('b', container, { name: 'Backend' }), node('f', container, { name: 'Frontend' }), node('db', child, { name: 'DB' }, 'f')]),
        { action: 'modify_element', target: { elementName: 'DB' }, changes } as any,
      );
    expect(() => apply({ owner: 'Backend' })).toThrow(/Backend/);
    expect(apply({ name: 'Store', owner: 'frontend' }).nodes[2].data.name).toBe('Store');
    expect(apply({ name: 'Store', owner: null }).nodes[2].data.name).toBe('Store');
  });

  it.each([
    ['modify_state', { stateName: 'ghost' }],
    ['modify_intent', { intentName: 'ghost' }],
  ])('is refused on an agent diagram (%s)', (action, target) => {
    expect(() =>
      new AgentDiagramModifier().applyModification(model('AgentDiagram', []), { action, target, changes: { name: 'x' } } as any),
    ).toThrow(/ghost/);
  });

  it('is refused for a transition between two states that have none', () => {
    const lamp = () => model('StateMachineDiagram', [node('r', 'State', { name: 'Red' }), node('g', 'State', { name: 'Green' })],
      [edge('t1', 'StateTransition', 'r', 'g')]);
    const remove = (sourceState: string, targetState: string): any =>
      new StateMachineModifier().applyModification(lamp(), { action: 'remove_transition', target: { sourceState, targetState }, changes: null } as any);
    expect(() => remove('Green', 'Red')).toThrow(/Green/);
    expect(ids(remove('Red', 'Green').edges)).toEqual([]);
    expect(ids(remove('Ghost', 'Green').edges)).toEqual(['t1']);
  });
});
