/**
 * Optional value range (`minValue` / `maxValue`) of int / float attributes
 * written by the assistant: the converter and the modifier copy the bounds
 * and keep them only where the metamodel allows one (int and float; whole
 * numbers on int).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';
import { applyValueRange, patchValueRange, readBound } from '../shared/valueRange';
import type { RangeRow } from '../shared/valueRange';
import { parseRangeBound } from '@besser/wme';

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

describe('readBound', () => {
  it('reads numbers and numeric strings on int and float only', () => {
    expect(readBound(5, 'int')).toBe(5);
    expect(readBound('5', 'int')).toBe(5);
    expect(readBound(0, 'int')).toBe(0);
    expect(readBound(130.0, 'int')).toBe(130);
    expect(readBound(1.5, 'float')).toBe(1.5);
    expect(readBound(5, 'str')).toBeUndefined();
    expect(readBound(5, 'bool')).toBeUndefined();
    expect(readBound(5, undefined)).toBeUndefined();
  });

  it('refuses a fractional bound on int and anything that is not a finite number', () => {
    expect(readBound(1.5, 'int')).toBeUndefined();
    expect(readBound('abc', 'float')).toBeUndefined();
    expect(readBound('', 'float')).toBeUndefined();
    expect(readBound(NaN, 'float')).toBeUndefined();
    expect(readBound(Infinity, 'float')).toBeUndefined();
    expect(readBound(null, 'int')).toBeUndefined();
    expect(readBound(true, 'int')).toBeUndefined();
  });
});

describe('readBound follows the inspector rule for a bound given as text', () => {
  it('takes a whole number written without a fraction on int', () => {
    expect(readBound('130', 'int')).toBe(130);
    expect(readBound(' -5 ', 'int')).toBe(-5);
    expect(readBound('1.5', 'float')).toBe(1.5);
  });

  it('refuses what the Min / Max fields refuse', () => {
    expect(parseRangeBound('130.0', 'int')).toBeNull();
    expect(readBound('130.0', 'int')).toBeUndefined();
    expect(parseRangeBound('1e3', 'int')).toBeNull();
    expect(readBound('1e3', 'int')).toBeUndefined();
    expect(parseRangeBound('0x10', 'float')).toBeNull();
    expect(readBound('0x10', 'float')).toBeUndefined();
    expect(readBound('5', 'str')).toBeUndefined();
  });
});

describe('value range: a dropped or ignored bound is logged', () => {
  afterEach(() => vi.restoreAllMocks());
  const spyWarn = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

  it('add: crossed bounds', () => {
    const warn = spyWarn();
    const target: RangeRow = { name: 'score', attributeType: 'int' };
    applyValueRange(target, { minValue: 9, maxValue: 1 });
    expect(target.minValue).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/\[valueRange\].*'score'.*9.*1/);
  });

  it('modify: a change that crosses the stored bound', () => {
    const warn = spyWarn();
    const target: RangeRow = { name: 'age', attributeType: 'int', minValue: 0, maxValue: 10 };
    patchValueRange(target, { minValue: 50 });
    expect(target).toMatchObject({ minValue: 0, maxValue: 10 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/\[valueRange\].*'age'.*50.*10/);
  });

  it('modify: bounds the new type cannot carry', () => {
    const warn = spyWarn();
    const target: RangeRow = { name: 'x', attributeType: 'int', minValue: 0.5, maxValue: 9 };
    patchValueRange(target, {});
    expect(target.minValue).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/\[valueRange\] 'x' \(int\).*minValue 0\.5/);
  });

  it('nothing is logged when nothing is dropped', () => {
    const warn = spyWarn();
    const target: RangeRow = { name: 'age', attributeType: 'int' };
    applyValueRange(target, { minValue: 0, maxValue: 130 });
    applyValueRange({ name: 'nick', attributeType: 'str' }, {});
    patchValueRange(target, { minValue: null, maxValue: null });
    patchValueRange(target, {});
    patchValueRange(target, { maxValue: 99 });
    patchValueRange({ name: 'nick', attributeType: 'str' }, {});
    expect(target).toMatchObject({ minValue: 0, maxValue: 99 });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('ClassDiagramModifier value range', () => {
  it('modify_attribute sets one bound or both', () => {
    let result = modify(personModel([{ id: 'a1', name: 'age', attributeType: 'int' }]), 'age', { minValue: 0 });
    expect(row(result, 'age').minValue).toBe(0);
    expect(row(result, 'age').maxValue).toBeUndefined();
    result = modify(result, 'age', { maxValue: 130 });
    expect(row(result, 'age')).toMatchObject({ minValue: 0, maxValue: 130 });
  });

  it('modify_attribute treats null as not given, as it does for the flags', () => {
    const model = personModel([{ id: 'a1', name: 'age', attributeType: 'int', minValue: 0, maxValue: 130 }]);
    const result = modify(model, 'age', { minValue: null, maxValue: null, isOptional: true });
    expect(row(result, 'age')).toMatchObject({ minValue: 0, maxValue: 130, isOptional: true });
  });

  it('modify_attribute leaves the range alone when the change does not mention it', () => {
    const model = personModel([{ id: 'a1', name: 'age', attributeType: 'int', minValue: 0, maxValue: 130 }]);
    const result = modify(model, 'age', { isOptional: true });
    expect(row(result, 'age')).toMatchObject({ minValue: 0, maxValue: 130, isOptional: true });
  });

  it('modify_attribute ignores a bound on an attribute that is not int or float', () => {
    const result = modify(personModel([{ id: 'a1', name: 'name', attributeType: 'str' }]), 'name', {
      minValue: 1,
      maxValue: 5,
    });
    expect(row(result, 'name').minValue).toBeUndefined();
    expect(row(result, 'name').maxValue).toBeUndefined();
  });

  it('modify_attribute ignores a fractional bound on int but keeps it on float', () => {
    const onInt = modify(personModel([{ id: 'a1', name: 'age', attributeType: 'int' }]), 'age', { minValue: 1.5 });
    expect(row(onInt, 'age').minValue).toBeUndefined();
    const onFloat = modify(personModel([{ id: 'a1', name: 'price', attributeType: 'float' }]), 'price', {
      minValue: 0.5,
    });
    expect(row(onFloat, 'price').minValue).toBe(0.5);
  });

  it('modify_attribute drops the range when the type becomes non-numeric', () => {
    const model = personModel([{ id: 'a1', name: 'age', attributeType: 'int', minValue: 0, maxValue: 130 }]);
    const result = modify(model, 'age', { type: 'str' });
    expect(row(result, 'age').attributeType).toBe('str');
    expect(row(result, 'age').minValue).toBeUndefined();
    expect(row(result, 'age').maxValue).toBeUndefined();
  });

  it('modify_attribute drops a fractional bound when a float becomes an int', () => {
    const model = personModel([{ id: 'a1', name: 'x', attributeType: 'float', minValue: 0.5, maxValue: 9 }]);
    const result = modify(model, 'x', { type: 'int' });
    expect(row(result, 'x').minValue).toBeUndefined();
    expect(row(result, 'x').maxValue).toBe(9);
  });

  it('modify_attribute takes a range together with a type change to int', () => {
    const model = personModel([{ id: 'a1', name: 'age', attributeType: 'str' }]);
    const result = modify(model, 'age', { type: 'int', minValue: 18 });
    expect(row(result, 'age')).toMatchObject({ attributeType: 'int', minValue: 18 });
  });

  it('modify_attribute ignores a change that would put the minimum above the maximum', () => {
    const model = personModel([{ id: 'a1', name: 'age', attributeType: 'int', minValue: 0, maxValue: 10 }]);
    const result = modify(model, 'age', { minValue: 50 });
    expect(row(result, 'age')).toMatchObject({ minValue: 0, maxValue: 10 });
  });

  it('add_attribute applies a range on int and float, and none on str', () => {
    let result = add(personModel([]), { name: 'age', type: 'int', minValue: 0, maxValue: 130 });
    result = add(result, { name: 'rating', type: 'float', minValue: 0.5 });
    result = add(result, { name: 'nick', type: 'str', minValue: 1 });
    expect(row(result, 'age')).toMatchObject({ minValue: 0, maxValue: 130 });
    expect(row(result, 'rating').minValue).toBe(0.5);
    expect(row(result, 'rating').maxValue).toBeUndefined();
    expect(row(result, 'nick').minValue).toBeUndefined();
  });

  it('add_class applies the range of an attribute', () => {
    const empty = personModel([]);
    (empty as any).nodes = [];
    const result = modifier.applyModification(empty, {
      action: 'add_class',
      target: { className: 'Room' },
      changes: {
        className: 'Room',
        attributes: [
          { name: 'maxOccupancy', type: 'int', minValue: 1, maxValue: 8 },
          { name: 'label', type: 'str' },
        ],
      },
    } as unknown as ModelModification);
    const room = (result as any).nodes.find((n: any) => n.data?.name === 'Room');
    const [occupancy, label] = room.data.attributes;
    expect(occupancy).toMatchObject({ minValue: 1, maxValue: 8 });
    expect(label.minValue).toBeUndefined();
    expect(label.maxValue).toBeUndefined();
  });
});

describe('ClassDiagramConverter value range', () => {
  const build = (attributes: unknown[]) =>
    new ClassDiagramConverter().convertCompleteSystem({
      systemName: 'People',
      classes: [{ className: 'Person', attributes, methods: [] }],
      relationships: [],
    });
  const rows = (model: unknown): Row[] =>
    (model as any).nodes.find((n: any) => n.data?.name === 'Person').data.attributes;

  it('copies the bounds of an int and a float attribute', () => {
    const [age, price] = rows(
      build([
        { name: 'age', type: 'int', minValue: 0, maxValue: 130 },
        { name: 'price', type: 'float', minValue: 0.5 },
      ]),
    );
    expect(age).toMatchObject({ minValue: 0, maxValue: 130 });
    expect(price.minValue).toBe(0.5);
    expect(price.maxValue).toBeUndefined();
  });

  it('keeps a bound of zero', () => {
    const [age] = rows(build([{ name: 'age', type: 'int', minValue: 0 }]));
    expect(age.minValue).toBe(0);
  });

  it('writes no range for other types, fractional int bounds or crossed bounds', () => {
    const [name, age, crossed] = rows(
      build([
        { name: 'name', type: 'str', minValue: 1 },
        { name: 'age', type: 'int', minValue: 1.5 },
        { name: 'score', type: 'int', minValue: 9, maxValue: 1 },
      ]),
    );
    for (const attribute of [name, age, crossed]) {
      expect(attribute.minValue).toBeUndefined();
      expect(attribute.maxValue).toBeUndefined();
    }
  });

  it('leaves an attribute without a range without the fields', () => {
    const [age] = rows(build([{ name: 'age', type: 'int' }]));
    expect('minValue' in age).toBe(false);
    expect('maxValue' in age).toBe(false);
  });
});

describe('valueRange helpers', () => {
  it('applyValueRange and patchValueRange work on a plain row', () => {
    const row1: RangeRow = { attributeType: 'int' };
    applyValueRange(row1, { minValue: 1, maxValue: 3 });
    expect(row1).toMatchObject({ minValue: 1, maxValue: 3 });
    patchValueRange(row1, { maxValue: 9 });
    expect(row1).toMatchObject({ minValue: 1, maxValue: 9 });
    patchValueRange(row1, { minValue: null });
    expect(row1.minValue).toBe(1);
    row1.attributeType = 'str';
    patchValueRange(row1, {});
    expect('minValue' in row1).toBe(false);
    expect('maxValue' in row1).toBe(false);
  });
});
