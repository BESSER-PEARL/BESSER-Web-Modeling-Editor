/**
 * Class-diagram cases develop's v3 modifier and converter handled, run on v4 models.
 */
import { describe, expect, it } from 'vitest';

import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

const row = (id: string, name: string, attributeType = 'str') => ({ id, name, attributeType, visibility: 'public' });

function model(): BESSERModel {
  const cls = (id: string, name: string, attributes: any[], methods: any[] = []) => ({
    id,
    type: 'class',
    position: { x: 0, y: 0 },
    width: 220,
    height: 120,
    data: { name, attributes, methods },
  });
  const edge = (id: string, source: string, target: string, name: string) => ({
    id,
    type: 'ClassBidirectional',
    source,
    target,
    sourceHandle: 'left',
    targetHandle: 'right',
    data: { name, sourceMultiplicity: '1', targetMultiplicity: '*', sourceRole: '', targetRole: name, points: [] },
  });
  return {
    version: '4.0.0',
    id: 'm',
    title: '',
    type: 'ClassDiagram',
    assessments: {},
    nodes: [
      cls(
        'c-user',
        'User',
        [row('a-first', 'firstName'), row('a-email', 'emailAddress')],
        [{ id: 'm-login', name: '+ loginUser(): bool', attributeType: 'bool' }],
      ),
      cls('c-order', 'Order', [row('a-total', 'total', 'float')]),
      cls('c-item', 'Item', []),
    ],
    edges: [edge('r-1', 'c-user', 'c-order', 'has'), edge('r-2', 'c-order', 'c-item', 'has')],
  } as unknown as BESSERModel;
}

const v4 = (m: BESSERModel) => m as unknown as { nodes: any[]; edges: any[] };
const node = (m: BESSERModel, id: string) => v4(m).nodes.find((n) => n.id === id);
const apply = (m: BESSERModel, mod: Record<string, unknown>) =>
  new ClassDiagramModifier().applyModification(m, mod as unknown as ModelModification);

describe('ClassDiagramModifier on v4: develop cases', () => {
  it('removes one relationship by name, not every relationship sharing it', () => {
    const result = apply(model(), { action: 'remove_element', target: { relationshipName: 'has' } });
    expect(v4(result).edges.map((e) => e.id)).toEqual(['r-2']);
  });

  it('removes a relationship by id without touching others of the same name', () => {
    const result = apply(model(), {
      action: 'remove_element',
      target: { relationshipId: 'r-2', relationshipName: 'has' },
    });
    expect(v4(result).edges.map((e) => e.id)).toEqual(['r-1']);
  });

  it('removes an attribute by id when the op carries no changes', () => {
    const result = apply(model(), { action: 'remove_element', target: { className: 'User', attributeId: 'a-first' } });
    expect(node(result, 'c-user').data.attributes.map((r: any) => r.id)).toEqual(['a-email']);
  });

  it('removes a method by id when the op carries no changes', () => {
    const result = apply(model(), { action: 'remove_element', target: { className: 'User', methodId: 'm-login' } });
    expect(node(result, 'c-user').data.methods).toEqual([]);
  });

  it('removes an attribute the agent names by part of its name', () => {
    const result = apply(model(), { action: 'remove_element', target: { className: 'User', attributeName: 'email' } });
    expect(node(result, 'c-user').data.attributes.map((r: any) => r.id)).toEqual(['a-first']);
  });

  it('removes a method the agent names by part of its name', () => {
    const result = apply(model(), { action: 'remove_element', target: { className: 'User', methodName: 'login' } });
    expect(node(result, 'c-user').data.methods).toEqual([]);
  });

  it('modifies an attribute by id when no className is given', () => {
    const result = apply(model(), {
      action: 'modify_attribute',
      target: { attributeId: 'a-total' },
      changes: { type: 'int' },
    });
    expect(node(result, 'c-order').data.attributes[0].attributeType).toBe('int');
  });

  it('modifies a method by id when no className is given', () => {
    const result = apply(model(), {
      action: 'modify_method',
      target: { methodId: 'm-login' },
      changes: { returnType: 'str' },
    });
    expect(node(result, 'c-user').data.methods[0].name).toBe('+ loginUser(): str');
  });

  it('promotes an attribute the agent names by part of its name', () => {
    const result = apply(model(), {
      action: 'promote_attribute',
      sourceClass: 'User',
      attribute: 'email',
      newClass: 'Email',
      newAttributes: [],
    });
    expect(node(result, 'c-user').data.attributes.map((r: any) => r.id)).toEqual(['a-first']);
  });

  it('add_class: an interface flag wins over abstract, enumeration over abstract', () => {
    let result = apply(model(), {
      action: 'add_class',
      target: {},
      changes: { className: 'Shape', isAbstract: true, isInterface: true },
    });
    expect(v4(result).nodes.find((n) => n.data.name === 'Shape').data.stereotype).toBe('Interface');
    result = apply(model(), {
      action: 'add_class',
      target: {},
      changes: { className: 'Status', isAbstract: true, isEnumeration: true },
    });
    expect(v4(result).nodes.find((n) => n.data.name === 'Status').data.stereotype).toBe('Enumeration');
  });
});

describe('ClassDiagramConverter on v4: develop cases', () => {
  it('an interface flag wins over abstract, enumeration over abstract', () => {
    const result = new ClassDiagramConverter().convertCompleteSystem({
      classes: [
        { className: 'Shape', isAbstract: true, isInterface: true, attributes: [] },
        { className: 'Status', isAbstract: true, isEnumeration: true, attributes: [] },
      ],
      relationships: [],
    }) as any;
    const stereotype = (name: string) => result.nodes.find((n: any) => n.data.name === name).data.stereotype;
    expect(stereotype('Shape')).toBe('Interface');
    expect(stereotype('Status')).toBe('Enumeration');
  });
});
