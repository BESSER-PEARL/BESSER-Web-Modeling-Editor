/**
 * Members typed with a class or enumeration follow its new name.
 *
 * Renaming the enumeration Status to OrderStatus left Order.status typed
 * `Status`; the backend then refused the diagram ("Unknown type 'Status'").
 */
import { describe, expect, it } from 'vitest';

import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';

const cls = (name: string, data: any = {}) => ({
  id: `c-${name}`, type: 'class', position: { x: 0, y: 0 }, width: 220, height: 120,
  data: { name, attributes: [], methods: [], ...data },
});
const shop = (extra: any[] = []): any => ({
  version: '4.0.0', id: 'm', title: '', type: 'ClassDiagram', assessments: {}, edges: [],
  nodes: [
    cls('Order', {
      attributes: [
        { id: 'a1', name: 'status', attributeType: 'Status' },
        { id: 'a2', name: 'history', attributeType: 'list[Status]' },
        { id: 'a3', name: 'StatusNote', attributeType: 'StatusNote' },
      ],
      methods: [
        { id: 'm1', name: "+ move(Status: Status, note: str = 'to: Status'): Status", attributeType: 'Status' },
        { id: 'm2', name: 'peek', attributeType: 'Status', returnType: 'Status', parameters: [{ id: 'p', name: 'from', parameterType: 'Status' }] },
      ],
    }),
    cls('Status', { stereotype: 'Enumeration', attributes: [{ id: 'l', name: 'Status', attributeType: 'str' }] }),
    cls('StatusNote'),
    ...extra,
  ],
});
const apply = (model: any, mod: any): any => new ClassDiagramModifier().applyModification(model, mod);
const order = (model: any) => model.nodes.find((n: any) => n.data.name === 'Order').data;

describe('renaming a type', () => {
  const rename = (model: any) =>
    apply(model, { action: 'modify_class', target: { className: 'status' }, changes: { name: 'OrderStatus' } });

  it('renames it in attribute types, parameter types and return types only', () => {
    const result = rename(shop());
    const { attributes, methods } = order(result);
    expect(attributes.map((a: any) => a.attributeType)).toEqual(['OrderStatus', 'list[OrderStatus]', 'StatusNote']);
    expect(attributes.map((a: any) => a.name)).toEqual(['status', 'history', 'StatusNote']);
    expect(methods[0]).toMatchObject({
      name: "+ move(Status: OrderStatus, note: str = 'to: Status'): OrderStatus", attributeType: 'OrderStatus',
    });
    expect(methods[1]).toMatchObject({
      name: 'peek', attributeType: 'OrderStatus', returnType: 'OrderStatus', parameters: [{ id: 'p', name: 'from', parameterType: 'OrderStatus' }],
    });
    expect(result.nodes.find((n: any) => n.id === 'c-Status').data.attributes[0].name).toBe('Status');
  });

  it('leaves the members alone while another class still has the old name', () => {
    expect(order(rename(shop([{ ...cls('Status'), id: 'other' }]))).attributes[0].attributeType).toBe('Status');
  });
});

it('merging classes retypes the members typed with a merged one', () => {
  const result = apply(shop(), { action: 'merge_classes', classes: ['Status', 'StatusNote'], targetName: 'Progress' });
  expect(order(result).attributes.map((a: any) => a.attributeType)).toEqual(['Progress', 'list[Progress]', 'Progress']);
});

it('splitting a class retypes its members like its relationships, to the first new class', () => {
  const result = apply(shop(), {
    action: 'split_class', sourceClass: 'StatusNote', newClasses: [{ name: 'Note', attributes: [] }, { name: 'Author', attributes: [] }],
  });
  expect(order(result).attributes[2].attributeType).toBe('Note');
});
