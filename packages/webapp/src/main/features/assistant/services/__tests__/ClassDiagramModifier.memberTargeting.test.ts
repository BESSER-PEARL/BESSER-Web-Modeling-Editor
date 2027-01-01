/**
 * Which attribute or method row a chat edit lands on.
 *
 * The lookup took the first row that equalled OR contained the requested name,
 * so "remove name" on User[username, firstName, name] deleted `username`, and
 * "make id the identifier" on Order[paid, id] flagged `paid`. A row that did
 * not exist was skipped without an error, so the chat reported a success.
 */
import { describe, expect, it } from 'vitest';

import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';

const attribute = (name: string, attributeType = 'str') => ({ id: `a-${name}`, name, attributeType, visibility: 'public' });
const method = (name: string) => ({ id: `m-${name}`, name, attributeType: 'any', visibility: 'public' });

const model = (attributes: any[], methods: any[] = []): any => ({
  version: '4.0.0', id: 'm', title: '', type: 'ClassDiagram', assessments: {}, edges: [],
  nodes: [{ id: 'c', type: 'class', position: { x: 0, y: 0 }, width: 220, height: 120, data: { name: 'User', attributes, methods } }],
});
const apply = (m: any, mod: any): any => new ClassDiagramModifier().applyModification(m, mod);
const names = (m: any, list: 'attributes' | 'methods' = 'attributes') => m.nodes[0].data[list].map((r: any) => r.name);

describe('an attribute whose name is part of an earlier one', () => {
  const user = () => model([attribute('username'), attribute('firstName'), attribute('name')]);
  const order = () => model([attribute('paid', 'bool'), attribute('id', 'int')]);

  it('is the one removed', () => {
    const result = apply(user(), { action: 'remove_element', target: { className: 'User', attributeName: 'name' } });
    expect(names(result)).toEqual(['username', 'firstName']);
  });

  it('is the one flagged or renamed', () => {
    const target = { className: 'User', attributeName: 'id' };
    const flagged = apply(order(), { action: 'modify_attribute', target, changes: { isId: true } });
    expect(flagged.nodes[0].data.attributes.map((r: any) => Boolean(r.isId))).toEqual([false, true]);
    const renamed = apply(order(), { action: 'modify_attribute', target, changes: { name: 'orderId' } });
    expect(names(renamed)).toEqual(['paid', 'orderId']);
  });

  it('is the one promoted to a class', () => {
    const result = apply(user(), {
      action: 'promote_attribute', sourceClass: 'User', attribute: 'name', newClass: 'Name', newAttributes: [],
    });
    expect(names(result)).toEqual(['username', 'firstName']);
  });
});

describe('a method whose name is part of an earlier one', () => {
  const methods = () => model([], [method('+ resetAll(id: int): any'), method('+ reset(): any'), method('+ find(reset: str): any')]);

  it('is the one removed or modified', () => {
    const target = { className: 'User', methodName: 'reset' };
    expect(names(apply(methods(), { action: 'remove_element', target }), 'methods')).toEqual([
      '+ resetAll(id: int): any', '+ find(reset: str): any',
    ]);
    expect(names(apply(methods(), { action: 'modify_method', target, changes: { name: 'clear' } }), 'methods')[1]).toBe('+ clear(): any');
  });

  it('is not looked up in the parameters of another method', () => {
    const only = model([], [method('+ find(id: int): any')]);
    expect(() => apply(only, { action: 'remove_element', target: { className: 'User', methodName: 'id' } })).toThrow(/'id'/);
  });
});

describe('a name that matches no single row', () => {
  const user = () => model([attribute('homeEmail'), attribute('workEmail')], [method('+ sendAll(): any'), method('+ sendOne(): any')]);

  it.each([
    ['remove_element', { attributeName: 'email' }, undefined],
    ['modify_attribute', { attributeName: 'email' }, { type: 'int' }],
    ['remove_element', { methodName: 'send' }, undefined],
    ['modify_method', { methodName: 'send' }, { returnType: 'int' }],
    ['modify_attribute', { attributeName: 'phone' }, { name: 'email' }],
  ])('%s %o is refused instead of reported as done', (action, target, changes) => {
    expect(() => apply(user(), { action, target: { className: 'User', ...target }, changes })).toThrow();
  });

  it('an attribute of a class that is not there is refused too', () => {
    expect(() =>
      apply(user(), { action: 'modify_attribute', target: { className: 'Ghost', attributeName: 'x' }, changes: { type: 'int' } }),
    ).toThrow(/Ghost/);
  });

  it('promoting it creates no class', () => {
    expect(() =>
      apply(user(), { action: 'promote_attribute', sourceClass: 'User', attribute: 'phone', newClass: 'Phone', newAttributes: [] }),
    ).toThrow(/phone/);
  });
});
