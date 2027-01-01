/**
 * Editing one part of a method keeps the rest of its signature.
 *
 * The signature was split at its first ':', which belongs to a parameter:
 * renaming `+ addItem(sku: str, qty: int): bool` gave `+ addProduct(sku): str, qty`,
 * which the backend refuses, and a new return type dropped `qty`. A row the
 * converter wrote (return type in `attributeType`) or the inspector saved
 * (`parameters` and `returnType` fields) lost its types the same way.
 */
import { describe, expect, it } from 'vitest';

import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';

const modifier = new ClassDiagramModifier();
const cart = (methods: any[]): any => ({
  version: '4.0.0', id: 'm', title: '', type: 'ClassDiagram', assessments: {}, edges: [],
  nodes: [{ id: 'c', type: 'class', position: { x: 0, y: 0 }, width: 220, height: 120, data: { name: 'Cart', attributes: [], methods } }],
});
const modify = (model: any, methodName: string, changes: any): any =>
  (modifier.applyModification(model, { action: 'modify_method', target: { className: 'Cart', methodName }, changes } as any) as any)
    .nodes[0].data.methods[0];

describe('a method added by add_method', () => {
  const added = () => modifier.applyModification(cart([]), {
    action: 'add_method', target: { className: 'Cart' },
    changes: { name: 'addItem', returnType: 'bool', visibility: 'private', parameters: [{ name: 'sku', type: 'str' }, { name: 'qty', type: 'int' }] },
  } as any);

  it.each([
    [{ name: 'addProduct' }, '- addProduct(sku: str, qty: int): bool', 'bool', 'private'],
    [{ returnType: 'int' }, '- addItem(sku: str, qty: int): int', 'int', 'private'],
    [{ code: 'return True' }, '- addItem(sku: str, qty: int): bool', 'bool', 'private'],
    [{ visibility: 'public' }, '+ addItem(sku: str, qty: int): bool', 'bool', 'public'],
    [{ parameters: [{ name: 'sku', type: 'string' }] }, '- addItem(sku: str): bool', 'bool', 'private'],
  ])('%o', (changes, name, attributeType, visibility) => {
    expect(modify(added(), 'addItem', changes)).toMatchObject({ name, attributeType, visibility });
  });
});

describe('a method of a generated diagram', () => {
  const generated = () => new ClassDiagramConverter().convertCompleteSystem({
    classes: [{ className: 'Cart', attributes: [], methods: [
      { name: 'has', returnType: 'bool', visibility: 'protected', parameters: [{ name: 'sku', type: 'str' }, { name: 'size', type: 'int' }] },
    ] }],
    relationships: [],
  }) as any;

  it.each([
    [{ name: 'contains' }, '# contains(sku: str, size: int): bool'],
    [{ returnType: 'int' }, '# has(sku: str, size: int): int'],
    [{ code: 'return True' }, '# has(sku: str, size: int): bool'],
  ])('%o', (changes, name) => {
    expect(modify(generated(), 'has', changes).name).toBe(name);
  });
});

it('keeps a default value that holds a comma, a colon and a parenthesis', () => {
  const row = { id: 'm', name: "+ say(text: str = 'a, b: (c)'): str", attributeType: 'str' };
  expect(modify(cart([row]), 'say', { name: 'tell' }).name).toBe("+ tell(text: str = 'a, b: (c)'): str");
});

describe('a method the inspector saved', () => {
  const saved = () => cart([{
    id: 'm', name: 'addItem', visibility: 'private', attributeType: 'bool', returnType: 'bool',
    parameters: [{ id: 'p1', name: 'sku', parameterType: 'str', defaultValue: 'x' }, { id: 'p2', name: 'qty', parameterType: 'int' }],
  }]);

  it('is renamed without losing its fields', () => {
    expect(modify(saved(), 'addItem', { name: 'addProduct' })).toEqual({ ...saved().nodes[0].data.methods[0], name: 'addProduct' });
  });

  it('gets a new return type and visibility in the fields the backend reads', () => {
    expect(modify(saved(), 'addItem', { returnType: 'integer', visibility: 'public' })).toEqual({
      ...saved().nodes[0].data.methods[0], returnType: 'int', attributeType: 'int', visibility: 'public',
    });
  });

  it('gets new parameters as fields, a kept one with its id and default', () => {
    const row = modify(saved(), 'addItem', { parameters: [{ name: 'sku', type: 'string' }, { name: 'note', type: 'str' }] });
    expect(row.name).toBe('addItem');
    expect(row.parameters).toEqual([
      { id: 'p1', name: 'sku', parameterType: 'str', defaultValue: 'x' },
      { id: expect.any(String), name: 'note', parameterType: 'str' },
    ]);
  });
});
