/**
 * Agent -> editor contract fixes in the assistant modifiers (9.0.0):
 * relationship role vs label, package visibility, state named Final/Initial,
 * retired dependency kinds on removal, and modify_node eventKind.
 */
import { describe, expect, it } from 'vitest';

import { BPMNDiagramModifier } from '../modifiers/BPMNDiagramModifier';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import { ComponentDiagramModifier } from '../modifiers/ComponentDiagramModifier';
import { StateMachineModifier } from '../modifiers/StateMachineModifier';
import type { BESSERModel } from '../UMLModelingService';

const empty = (type: string): BESSERModel =>
  ({ version: '4.0.0', id: '', title: '', type, nodes: [], edges: [], assessments: {} }) as any;

describe('ClassDiagramModifier add_relationship name vs roleName', () => {
  const modifier = new ClassDiagramModifier();
  const twoClasses = () => {
    let model = empty('ClassDiagram');
    for (const name of ['A', 'B']) {
      model = modifier.applyModification(model, {
        action: 'add_class',
        target: { className: name },
        changes: { name },
      } as any);
    }
    return model;
  };
  const addRel = (changes: Record<string, unknown>) => {
    const result: any = modifier.applyModification(twoClasses(), {
      action: 'add_relationship',
      target: {},
      changes: { sourceClass: 'A', targetClass: 'B', ...changes },
    } as any);
    return result.edges[0].data;
  };

  it('keeps the label in name and the end in targetRole when both are sent', () => {
    const data = addRel({ name: 'worksIn', roleName: 'department' });
    expect(data.name).toBe('worksIn');
    expect(data.targetRole).toBe('department');
  });

  it('keeps using name as the target role when roleName is absent', () => {
    const data = addRel({ name: 'department' });
    expect(data.name).toBe('department');
    expect(data.targetRole).toBe('department');
  });
});

describe('ClassDiagramModifier package visibility', () => {
  const modifier = new ClassDiagramModifier();
  const methodNames = (model: any) =>
    model.nodes.find((n: any) => n.type === 'class').data.methods.map((m: any) => m.name);

  it('add_class writes ~ for a package method', () => {
    const result = modifier.applyModification(empty('ClassDiagram'), {
      action: 'add_class',
      target: { className: 'A' },
      changes: { name: 'A', methods: [{ name: 'run', returnType: 'str', visibility: 'package' }] },
    } as any);
    expect(methodNames(result)).toEqual(['~ run(): str']);
  });

  it('add_method and modify_method write ~ for a package method', () => {
    let model = modifier.applyModification(empty('ClassDiagram'), {
      action: 'add_class',
      target: { className: 'A' },
      changes: { name: 'A' },
    } as any);
    model = modifier.applyModification(model, {
      action: 'add_method',
      target: { className: 'A' },
      changes: { name: 'run', returnType: 'str', visibility: 'package' },
    } as any);
    expect(methodNames(model)).toEqual(['~ run(): str']);
    model = modifier.applyModification(model, {
      action: 'modify_method',
      target: { className: 'A', methodName: 'run' },
      changes: { visibility: 'package' },
    } as any);
    expect(methodNames(model)).toEqual(['~ run(): str']);
  });
});

describe('StateMachineModifier add_state', () => {
  const modifier = new StateMachineModifier();
  it('a state named Final without stateType stays a regular state', () => {
    const result: any = modifier.applyModification(empty('StateMachineDiagram'), {
      action: 'add_state',
      target: {},
      changes: { name: 'Final' },
    } as any);
    expect(result.nodes[0].type).toBe('State');
    expect(result.nodes[0].data.name).toBe('Final');
  });

  it('an explicit stateType still makes a pseudo-state', () => {
    const result: any = modifier.applyModification(empty('StateMachineDiagram'), {
      action: 'add_state',
      target: {},
      changes: { stateType: 'final' },
    } as any);
    expect(result.nodes[0].type).toBe('StateFinalNode');
  });
});

describe('ComponentDiagramModifier remove_dependency with retired kinds', () => {
  const modifier = new ComponentDiagramModifier();
  it('removes a dependency added with a retired token', () => {
    let model = empty('ComponentDiagram');
    for (const name of ['A', 'B']) {
      model = modifier.applyModification(model, {
        action: 'add_component',
        target: { elementName: name },
        changes: {},
      } as any);
    }
    const dep = { source: 'A', target: 'B', dependencyStereotype: 'delegates' };
    model = modifier.applyModification(model, { action: 'add_dependency', target: {}, changes: dep } as any);
    expect((model as any).edges).toHaveLength(1);
    model = modifier.applyModification(model, { action: 'remove_dependency', target: {}, changes: dep } as any);
    expect((model as any).edges).toHaveLength(0);
  });
});

describe('BPMNDiagramModifier modify_node eventKind', () => {
  const modifier = new BPMNDiagramModifier();
  it('retypes an event like add_event does', () => {
    let model = modifier.applyModification(empty('BPMNDiagram'), {
      action: 'add_event',
      target: { nodeName: 'Go' },
      changes: { eventKind: 'start' },
    } as any);
    model = modifier.applyModification(model, {
      action: 'modify_node',
      target: { nodeName: 'Go' },
      changes: { eventKind: 'end' },
    } as any);
    const nodes = (model as any).nodes;
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe('bpmnEndEvent');
    expect(nodes[0].data.name).toBe('Go');
  });

  it('ignores eventKind on a non-event node', () => {
    let model = modifier.applyModification(empty('BPMNDiagram'), {
      action: 'add_task',
      target: { nodeName: 'Work' },
      changes: {},
    } as any);
    model = modifier.applyModification(model, {
      action: 'modify_node',
      target: { nodeName: 'Work' },
      changes: { eventKind: 'end' },
    } as any);
    expect((model as any).nodes[0].type).toBe('bpmnTask');
  });
});
