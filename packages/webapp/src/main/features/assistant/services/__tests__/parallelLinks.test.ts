/**
 * Several links between the same two elements: a change reaches the one it names, or none.
 *
 * With `approve` and `reject` both from Review to Done, a change that named only the two states
 * was applied to the first of them (or, for a removed transition, to both).
 */
import { describe, expect, it } from 'vitest';

import { AgentDiagramModifier } from '../modifiers/AgentDiagramModifier';
import { BPMNDiagramModifier } from '../modifiers/BPMNDiagramModifier';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import { ComponentDiagramModifier } from '../modifiers/ComponentDiagramModifier';
import { DeploymentDiagramModifier } from '../modifiers/DeploymentDiagramModifier';
import { ObjectDiagramModifier } from '../modifiers/ObjectDiagramModifier';
import { StateMachineModifier } from '../modifiers/StateMachineModifier';
import { applyChange } from '../modifiers/applyChange';

const on = (intentName: string) => ({
  transitionType: 'predefined', predefined: { predefinedType: 'when_intent_matched', intentName },
});

const diagram = (type: string, nodeType: string, edgeType: string, first: any, second: any): any => ({
  version: '4.0.0', id: 'm', title: '', type, assessments: {},
  nodes: ['Review', 'Done'].map((name) => ({
    id: name.toLowerCase(), type: nodeType, position: { x: 0, y: 0 }, width: 100, height: 80,
    data: { name, attributes: [], methods: [], bodies: [], stereotype: 'solution' },
  })),
  edges: [['e1', first], ['e2', second]].map(([id, data]) => ({
    id, type: edgeType, source: 'review', target: 'done', data: { points: [], ...data },
  })),
});

const states = { sourceState: 'Review', targetState: 'Done' };
const agentStates = { sourceStateName: 'Review', targetStateName: 'Done' };
const classes = { sourceClass: 'Review', targetClass: 'Done' };
const ends = { source: 'Review', target: 'Done' };
const named = { first: { name: 'approve' }, second: { name: 'reject' } };

/** `by.name` is what an agent that has no id for the link sends. */
const CASES = [
  { label: 'state machine, modify', modifier: new StateMachineModifier(), action: 'modify_transition',
    model: diagram('StateMachineDiagram', 'State', 'StateTransition', named.first, named.second),
    target: states, changes: { guard: 'ok' }, id: 'transitionId', name: { target: { transitionName: 'Reject' } } },
  { label: 'state machine, remove', modifier: new StateMachineModifier(), action: 'remove_transition',
    model: diagram('StateMachineDiagram', 'State', 'StateTransition', named.first, named.second),
    target: states, changes: null, id: 'transitionId', name: { target: { transitionName: 'reject' } } },
  { label: 'agent diagram, remove', modifier: new AgentDiagramModifier(), action: 'remove_transition',
    model: diagram('AgentDiagram', 'AgentState', 'AgentStateTransition', on('approve'), on('reject')),
    target: agentStates, changes: null, id: 'transitionId', name: { target: { transitionName: 'reject' } } },
  { label: 'class diagram, modify', modifier: new ClassDiagramModifier(), action: 'modify_relationship',
    model: diagram('ClassDiagram', 'class', 'ClassBidirectional', named.first, named.second),
    target: classes, changes: { targetMultiplicity: '0..1' }, id: 'relationshipId', name: { target: { relationshipName: 'reject' } } },
  { label: 'class diagram, remove', modifier: new ClassDiagramModifier(), action: 'remove_element',
    model: diagram('ClassDiagram', 'class', 'ClassBidirectional', named.first, named.second),
    target: classes, changes: null, id: 'relationshipId', name: { target: { relationshipName: 'reject' } } },
  { label: 'BPMN, remove', modifier: new BPMNDiagramModifier(), action: 'remove_flow',
    model: diagram('BPMN', 'bpmnTask', 'BPMNSequenceFlow', named.first, named.second),
    target: {}, changes: ends, id: 'flowId', name: { changes: { label: 'reject' } } },
  { label: 'deployment, remove', modifier: new DeploymentDiagramModifier(), action: 'remove_dependency',
    model: diagram('DeploymentDiagram', 'deploymentNode', 'DeploymentDependency', named.first, named.second),
    target: {}, changes: ends, id: 'relationshipId', name: { changes: { label: 'reject' } } },
  { label: 'component, remove', modifier: new ComponentDiagramModifier(), action: 'remove_dependency',
    model: diagram('ComponentDiagram', 'component', 'ComponentDependency', { stereotype: 'supervises' }, { stereotype: 'collaborates' }),
    target: {}, changes: ends, id: 'relationshipId', name: { changes: { dependencyStereotype: 'collaborates' } },
    existing: ['supervises', 'collaborates'] },
] as any[];

describe.each(CASES)('$label', ({ modifier, action, model, target, changes, id, name, existing = ['approve', 'reject'] }) => {
  const apply = (by: any = {}, on: any = model) =>
    applyChange(modifier, on, on, {
      action, target: { ...target, ...by.target }, changes: changes || by.changes ? { ...changes, ...by.changes } : null,
    } as any);
  const edge = (m: any, edgeId: string) => m.edges.find((e: any) => e.id === edgeId);

  it.each([
    ['its id', { target: { [id]: 'e2' } }],
    ['its name', name],
  ])('changes only the one given by %s', (_by, by) => {
    const { model: after, applied } = apply(by);
    expect(applied).toBe(true);
    expect(edge(after, 'e1')).toEqual(edge(model, 'e1'));
    expect(edge(after, 'e2')).not.toEqual(edge(model, 'e2'));
  });

  it('changes neither when it is not said which one, and lists them', () => {
    const { model: after, applied, skipped } = apply();
    expect(applied).toBe(false);
    expect(after).toEqual(model);
    for (const label of existing) expect(skipped).toContain(label);
  });

  it('needs no more than the two ends when there is one', () => {
    const single = { ...model, edges: [model.edges[1]] };
    const { model: after, applied } = apply({}, single);
    expect(applied).toBe(true);
    expect(edge(after, 'e2')).not.toEqual(edge(model, 'e2'));
  });

  it('changes no other link when the one with its id is gone', () => {
    const left = { ...model, edges: [model.edges[0]] };
    const by = { ...name, target: { ...name.target, [id]: 'e2' } };
    const { model: after, applied } = apply(by, left);
    expect(applied).toBe(false);
    expect(after).toEqual(left);
  });

  it('removes one link when the same removal comes twice', () => {
    if (!action.startsWith('remove')) return;
    const change = { action, target: { ...target, ...name.target, [id]: 'e2' }, changes: { ...changes, ...name.changes } } as any;
    const once = applyChange(modifier, model, model, change);
    const twice = applyChange(modifier, model, once.model, change);
    expect(twice.applied).toBe(true);
    expect((twice.model as any).edges.map((e: any) => e.id)).toEqual(['e1']);
  });
});

describe('the closest spelling wins', () => {
  const pick = (first: any, second: any, transitionName: string) => {
    const model = diagram('StateMachineDiagram', 'State', 'StateTransition', first, second);
    const { model: after } = applyChange(new StateMachineModifier(), model, model, {
      action: 'remove_transition', target: { ...states, transitionName }, changes: null } as any);
    return (after as any).edges.map((e: any) => e.id);
  };

  it.each([
    [{ name: 'approve' }, { name: 'approve', guard: 'x' }, 'approve', 'e2'],
    [{ name: 'approve' }, { name: 'approve', guard: 'x' }, 'Approve [x]', 'e1'],
    [{ name: 'Approve' }, { name: 'approve' }, 'approve', 'e1'],
  ])('%j beside %j, "%s"', (first, second, wanted, left) => {
    expect(pick(first, second, wanted)).toEqual([left]);
  });
});

describe('the only link, called by another name', () => {
  const remove = (modifier: any, model: any, change: any) => {
    const single = { ...model, edges: [model.edges[0]] };
    return applyChange(modifier, single, single, { target: {}, ...change });
  };
  const objects = diagram('ObjectDiagram', 'objectName', 'ObjectLink', { name: 'likes' }, {});
  const link = { action: 'remove_element', target: { sourceObject: 'Review', targetObject: 'Done' } };
  const flow = (label: string) => ({ action: 'remove_flow', changes: { ...ends, label } });

  it.each([
    ['object link', new ObjectDiagramModifier(), objects, { ...link, changes: { relationshipType: 'knows' } }],
    ['BPMN flow', new BPMNDiagramModifier(), diagram('BPMN', 'bpmnTask', 'BPMNSequenceFlow', named.first, {}), flow('reject')],
  ])('keeps a named %s', (_kind, modifier, model, change) => {
    expect(remove(modifier, model, change).applied).toBe(false);
  });

  it.each(['Likes', 'association', 'Link'])('takes the only object link for "%s"', (relationshipType) => {
    expect(remove(new ObjectDiagramModifier(), objects, { ...link, changes: { relationshipType } }).applied).toBe(true);
  });

  it('takes one without a name', () => {
    expect(remove(new BPMNDiagramModifier(), diagram('BPMN', 'bpmnTask', 'BPMNSequenceFlow', {}, {}), flow('yes')).applied).toBe(true);
  });
});

it('sends links that look the same to the canvas', () => {
  const model = diagram('BPMN', 'bpmnTask', 'BPMNSequenceFlow', {}, {});
  const { skipped } = applyChange(new BPMNDiagramModifier(), model, model, { action: 'remove_flow', target: {}, changes: ends } as any);
  expect(skipped).toContain('canvas');
  expect(skipped).not.toContain('(no name), (no name)');
});

describe('a name that no link between the two states has', () => {
  it('changes none, not even the only one', () => {
    const model = CASES[1].model;
    const single = { ...model, edges: [model.edges[0]] };
    const change = { action: 'remove_transition', target: { ...states, transitionName: 'cancel' }, changes: null } as any;
    const { model: after, skipped } = applyChange(new StateMachineModifier(), single, single, change);
    expect(after).toEqual(single);
    expect(skipped).toContain('cancel');
    expect(skipped).toContain('approve');
  });
});

it('tells two transitions on the same event apart by their guard', () => {
  const model = diagram('StateMachineDiagram', 'State', 'StateTransition',
    { name: 'approve', guard: 'amount < 10' }, { name: 'approve', guard: 'amount >= 10' });
  const change = (transitionName: string) =>
    applyChange(new StateMachineModifier(), model, model, {
      action: 'remove_transition', target: { ...states, transitionName }, changes: null } as any);
  expect(change('approve').skipped).toContain('approve [amount >= 10]');
  expect((change('approve [amount >= 10]').model as any).edges.map((e: any) => e.id)).toEqual(['e1']);
});
