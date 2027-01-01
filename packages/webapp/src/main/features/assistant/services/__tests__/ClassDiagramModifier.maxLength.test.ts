/**
 * Optional maximum length (`maxLength`) of str attributes written by the
 * assistant: the converter and the modifier copy it and keep it only where the
 * metamodel allows one (str, a whole number of at least 1).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';
import { applyMaxLength, dropUnfittingLength, patchMaxLength, readLength } from '../shared/maxLength';
import type { LengthRow } from '../shared/maxLength';
import { parseMaxLength } from '@besser/wme';

type Row = Record<string, unknown> & { id: string; name: string };

function personModel(rows: Row[]): BESSERModel {
  return {
    version: '4.0.0',
    id: 'people',
    title: 'People',
    type: 'ClassDiagram',
    nodes: [{
      id: 'c-person',
      type: 'class',
      position: { x: 0, y: 0 },
      width: 220,
      height: 120,
      measured: { width: 220, height: 120 },
      data: { name: 'Person', attributes: rows, methods: [] },
    }],
    edges: [],
    assessments: {},
  } as unknown as BESSERModel;
}

const rowsOf = (model: BESSERModel): Row[] => (model as any).nodes[0].data.attributes as Row[];
const row = (model: BESSERModel, name: string): Row => {
  const found = rowsOf(model).find((r) => r.name === name);
  if (!found) throw new Error(`no row ${name}`);
  return found;
};

const modifier = new ClassDiagramModifier();
const modify = (model: BESSERModel, attributeName: string, changes: Record<string, unknown>) =>
  modifier.applyModification(model, {
    action: 'modify_attribute',
    target: { className: 'Person', attributeName },
    changes,
  } as unknown as ModelModification);
const add = (model: BESSERModel, changes: Record<string, unknown>) =>
  modifier.applyModification(model, {
    action: 'add_attribute',
    target: { className: 'Person' },
    changes,
  } as unknown as ModelModification);

describe('readLength', () => {
  it('reads a positive whole number, or the text of one', () => {
    expect(readLength(50)).toBe(50);
    expect(readLength('100')).toBe(100);
    expect(readLength(' 7 ')).toBe(7);
  });

  it('refuses everything else', () => {
    for (const bad of [0, -1, 1.5, NaN, Infinity, '0', '1.5', 'abc', '', null, undefined, true]) {
      expect(readLength(bad)).toBeUndefined();
    }
  });

  it('follows the inspector rule', () => {
    expect(parseMaxLength('1e3')).toBeNull();
    expect(readLength('1e3')).toBeUndefined();
  });
});

describe('max length: a dropped or ignored length is logged', () => {
  afterEach(() => vi.restoreAllMocks());
  const spyWarn = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

  it('add: a length that is not a whole number', () => {
    const warn = spyWarn();
    const target: LengthRow = { name: 'name', attributeType: 'str' };
    applyMaxLength(target, { maxLength: 0 });
    expect(target.maxLength).toBeUndefined();
    expect(warn.mock.calls[0][0]).toMatch(/\[maxLength\].*'name'/);
  });

  it('add: a length on a type other than str', () => {
    const warn = spyWarn();
    const target: LengthRow = { name: 'age', attributeType: 'int' };
    applyMaxLength(target, { maxLength: 5 });
    expect(target.maxLength).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('dropUnfittingLength drops a length the type cannot carry', () => {
    const warn = spyWarn();
    const target: LengthRow = { name: 'x', attributeType: 'int', maxLength: 5 };
    dropUnfittingLength(target);
    expect(target.maxLength).toBeUndefined();
    expect(warn.mock.calls[0][0]).toMatch(/\[maxLength\] 'x' \(int\)/);
  });

  it('nothing is logged when nothing is dropped', () => {
    const warn = spyWarn();
    const target: LengthRow = { name: 'name', attributeType: 'str' };
    applyMaxLength(target, { maxLength: 50 });
    applyMaxLength({ name: 'nick', attributeType: 'str' }, {});
    patchMaxLength(target, { maxLength: null });
    patchMaxLength(target, {});
    expect(target.maxLength).toBe(50);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('ClassDiagramModifier max length', () => {
  it('modify_attribute sets the length of a str attribute', () => {
    const result = modify(personModel([{ id: 'a1', name: 'name', attributeType: 'str' }]), 'name', { maxLength: 50 });
    expect(row(result, 'name').maxLength).toBe(50);
  });

  it('modify_attribute treats null as not given', () => {
    const model = personModel([{ id: 'a1', name: 'name', attributeType: 'str', maxLength: 50 }]);
    const result = modify(model, 'name', { maxLength: null, isOptional: true });
    expect(row(result, 'name')).toMatchObject({ maxLength: 50, isOptional: true });
  });

  it('modify_attribute leaves the length alone when the change does not mention it', () => {
    const model = personModel([{ id: 'a1', name: 'name', attributeType: 'str', maxLength: 50 }]);
    expect(row(modify(model, 'name', { isOptional: true }), 'name').maxLength).toBe(50);
  });

  it('modify_attribute ignores a length on an attribute that is not str', () => {
    const result = modify(personModel([{ id: 'a1', name: 'age', attributeType: 'int' }]), 'age', { maxLength: 5 });
    expect(row(result, 'age').maxLength).toBeUndefined();
  });

  it('modify_attribute removes the length on 0', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = personModel([
      { id: 'a1', name: 'name', attributeType: 'str', maxLength: 20 },
      { id: 'a2', name: 'nick', attributeType: 'str' },
    ]);
    expect('maxLength' in row(modify(model, 'name', { maxLength: 0 }), 'name')).toBe(false);
    expect('maxLength' in row(modify(model, 'nick', { maxLength: 0 }), 'nick')).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('modify_attribute ignores a length that is not a whole number of at least 1', () => {
    const model = personModel([{ id: 'a1', name: 'name', attributeType: 'str', maxLength: 20 }]);
    expect(row(modify(model, 'name', { maxLength: -1 }), 'name').maxLength).toBe(20);
    expect(row(modify(model, 'name', { maxLength: 2.5 }), 'name').maxLength).toBe(20);
  });

  it('modify_attribute drops the length when the type is no longer str', () => {
    const model = personModel([{ id: 'a1', name: 'name', attributeType: 'str', maxLength: 50 }]);
    const result = modify(model, 'name', { type: 'int' });
    expect(row(result, 'name').attributeType).toBe('int');
    expect(row(result, 'name').maxLength).toBeUndefined();
  });

  it('modify_attribute takes a length together with a type change to str', () => {
    const model = personModel([{ id: 'a1', name: 'code', attributeType: 'int' }]);
    const result = modify(model, 'code', { type: 'str', maxLength: 10 });
    expect(row(result, 'code')).toMatchObject({ attributeType: 'str', maxLength: 10 });
  });

  it('add_attribute keeps the length on a str attribute only', () => {
    const result = add(add(personModel([]), { name: 'name', type: 'str', maxLength: 50 }), {
      name: 'age',
      type: 'int',
      maxLength: 50,
    });
    expect(row(result, 'name').maxLength).toBe(50);
    expect(row(result, 'age').maxLength).toBeUndefined();
  });

  it('add_class copies the length of its attributes', () => {
    const result = modifier.applyModification(personModel([]), {
      action: 'add_class',
      target: { className: 'Item' },
      changes: {
        name: 'Item',
        attributes: [
          { name: 'code', type: 'str', maxLength: 10 },
          { name: 'qty', type: 'int', maxLength: 10 },
          { name: 'note', type: 'str' },
        ],
      },
    } as unknown as ModelModification);
    const item = (result as any).nodes.find((n: any) => n.data.name === 'Item');
    const byName = Object.fromEntries(item.data.attributes.map((a: any) => [a.name, a]));
    expect(byName.code.maxLength).toBe(10);
    expect(byName.qty.maxLength).toBeUndefined();
    expect(byName.note.maxLength).toBeUndefined();
  });
});

describe('ClassDiagramConverter max length', () => {
  const build = (attributes: unknown[]) =>
    new ClassDiagramConverter().convertCompleteSystem({
      systemName: 'People',
      classes: [{ className: 'Person', attributes, methods: [] }],
      relationships: [],
    });
  const rows = (model: unknown): Row[] =>
    (model as any).nodes.find((n: any) => n.data?.name === 'Person').data.attributes;

  it('copies the length of a str attribute only', () => {
    const [code, qty, note] = rows(
      build([
        { name: 'code', type: 'str', maxLength: 10 },
        { name: 'qty', type: 'int', maxLength: 10 },
        { name: 'note', type: 'str' },
      ]),
    );
    expect(code.maxLength).toBe(10);
    expect(qty.maxLength).toBeUndefined();
    expect('maxLength' in note).toBe(false);
  });

  it('writes no length that is not a whole number of at least 1', () => {
    const [zero, fractional] = rows(
      build([
        { name: 'a', type: 'str', maxLength: 0 },
        { name: 'b', type: 'str', maxLength: 2.5 },
      ]),
    );
    expect(zero.maxLength).toBeUndefined();
    expect(fractional.maxLength).toBeUndefined();
  });
});
