/**
 * Optional (`precision`, `scale`) pair of float attributes written by the
 * assistant: the converter and the modifier copy it and keep it only where the
 * metamodel allows one (float, a precision of at least 1, a scale from 0 to the
 * precision, a scale only with a precision).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';
import { applyDecimal, dropUnfittingDecimal, patchDecimal, readDecimalPart } from '../shared/decimal';
import type { DecimalRow } from '../shared/decimal';

type Row = Record<string, unknown> & { id: string; name: string };

function productModel(rows: Row[]): BESSERModel {
  return {
    version: '4.0.0',
    id: 'shop',
    title: 'Shop',
    type: 'ClassDiagram',
    nodes: [{
      id: 'c-product',
      type: 'class',
      position: { x: 0, y: 0 },
      width: 220,
      height: 120,
      measured: { width: 220, height: 120 },
      data: { name: 'Product', attributes: rows, methods: [] },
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
    target: { className: 'Product', attributeName },
    changes,
  } as unknown as ModelModification);
const add = (model: BESSERModel, changes: Record<string, unknown>) =>
  modifier.applyModification(model, {
    action: 'add_attribute',
    target: { className: 'Product' },
    changes,
  } as unknown as ModelModification);

describe('readDecimalPart', () => {
  it('reads a whole number in range, or the text of one', () => {
    expect(readDecimalPart(10, 'precision')).toBe(10);
    expect(readDecimalPart('12', 'precision')).toBe(12);
    expect(readDecimalPart(0, 'scale')).toBe(0);
    expect(readDecimalPart(' 2 ', 'scale')).toBe(2);
  });

  it('refuses everything else', () => {
    for (const bad of [0, -1, 1.5, NaN, Infinity, '0', '1.5', 'abc', '', null, undefined, true]) {
      expect(readDecimalPart(bad, 'precision')).toBeUndefined();
    }
    for (const bad of [-1, 1.5, '-1', 'abc', '', null, undefined, true]) {
      expect(readDecimalPart(bad, 'scale')).toBeUndefined();
    }
  });
});

describe('precision and scale: a dropped or ignored pair is logged', () => {
  afterEach(() => vi.restoreAllMocks());
  const spyWarn = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

  it('add: a precision that is not a whole number', () => {
    const warn = spyWarn();
    const target: DecimalRow = { name: 'price', attributeType: 'float' };
    applyDecimal(target, { precision: 0 });
    expect(target.precision).toBeUndefined();
    expect(warn.mock.calls[0][0]).toMatch(/\[decimal\].*'price'/);
  });

  it('add: a pair on a type other than float', () => {
    const warn = spyWarn();
    const target: DecimalRow = { name: 'age', attributeType: 'int' };
    applyDecimal(target, { precision: 5, scale: 2 });
    expect(target.precision).toBeUndefined();
    expect(target.scale).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('add: a scale without a precision, or above it', () => {
    const warn = spyWarn();
    const alone: DecimalRow = { name: 'price', attributeType: 'float' };
    applyDecimal(alone, { scale: 2 });
    const above: DecimalRow = { name: 'cost', attributeType: 'float' };
    applyDecimal(above, { precision: 4, scale: 6 });
    expect(alone.scale).toBeUndefined();
    expect(above.precision).toBeUndefined();
    expect(above.scale).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('dropUnfittingDecimal drops a pair the type cannot carry', () => {
    const warn = spyWarn();
    const target: DecimalRow = { name: 'x', attributeType: 'int', precision: 5, scale: 2 };
    dropUnfittingDecimal(target);
    expect(target.precision).toBeUndefined();
    expect(target.scale).toBeUndefined();
    expect(warn.mock.calls[0][0]).toMatch(/\[decimal\] 'x' \(int\)/);
  });

  it('nothing is logged when nothing is dropped', () => {
    const warn = spyWarn();
    const target: DecimalRow = { name: 'price', attributeType: 'float' };
    applyDecimal(target, { precision: 10, scale: 2 });
    applyDecimal({ name: 'cost', attributeType: 'float' }, {});
    patchDecimal(target, { precision: null, scale: null });
    patchDecimal(target, {});
    expect([target.precision, target.scale]).toEqual([10, 2]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('ClassDiagramModifier precision and scale', () => {
  afterEach(() => vi.restoreAllMocks());

  it('modify_attribute sets the pair of a float attribute', () => {
    const result = modify(productModel([{ id: 'a1', name: 'price', attributeType: 'float' }]), 'price', {
      precision: 10,
      scale: 2,
    });
    expect(row(result, 'price')).toMatchObject({ precision: 10, scale: 2 });
  });

  it('modify_attribute sets a precision alone', () => {
    const result = modify(productModel([{ id: 'a1', name: 'price', attributeType: 'float' }]), 'price', {
      precision: 10,
    });
    expect(row(result, 'price').precision).toBe(10);
    expect(row(result, 'price').scale).toBeUndefined();
  });

  it('modify_attribute takes a scale under the precision the row already has', () => {
    const model = productModel([{ id: 'a1', name: 'price', attributeType: 'float', precision: 10 }]);
    expect(row(modify(model, 'price', { scale: 2 }), 'price')).toMatchObject({ precision: 10, scale: 2 });
  });

  it('modify_attribute treats null as not given', () => {
    const model = productModel([{ id: 'a1', name: 'price', attributeType: 'float', precision: 10, scale: 2 }]);
    const result = modify(model, 'price', { precision: null, scale: null, isOptional: true });
    expect(row(result, 'price')).toMatchObject({ precision: 10, scale: 2, isOptional: true });
  });

  it('modify_attribute leaves the pair alone when the change does not mention it', () => {
    const model = productModel([{ id: 'a1', name: 'price', attributeType: 'float', precision: 10, scale: 2 }]);
    expect(row(modify(model, 'price', { isOptional: true }), 'price')).toMatchObject({ precision: 10, scale: 2 });
  });

  it('modify_attribute ignores a pair on an attribute that is not float', () => {
    const result = modify(productModel([{ id: 'a1', name: 'stock', attributeType: 'int' }]), 'stock', {
      precision: 5,
      scale: 2,
    });
    expect(row(result, 'stock').precision).toBeUndefined();
    expect(row(result, 'stock').scale).toBeUndefined();
  });

  it('modify_attribute removes the pair on a precision of 0', () => {
    const model = productModel([
      { id: 'a1', name: 'price', attributeType: 'float', precision: 10, scale: 2 },
      { id: 'a2', name: 'cost', attributeType: 'float' },
    ]);
    const removed = row(modify(model, 'price', { precision: 0 }), 'price');
    expect('precision' in removed).toBe(false);
    expect('scale' in removed).toBe(false);
    expect('precision' in row(modify(model, 'cost', { precision: 0 }), 'cost')).toBe(false);
  });

  it('modify_attribute ignores a precision that is not a whole number of at least 1', () => {
    const model = productModel([{ id: 'a1', name: 'price', attributeType: 'float', precision: 10 }]);
    expect(row(modify(model, 'price', { precision: -1 }), 'price').precision).toBe(10);
    expect(row(modify(model, 'price', { precision: 2.5 }), 'price').precision).toBe(10);
  });

  it('modify_attribute drops a scale above the precision', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = productModel([{ id: 'a1', name: 'price', attributeType: 'float', precision: 10 }]);
    const result = row(modify(model, 'price', { scale: 12 }), 'price');
    expect(result.scale).toBeUndefined();
  });

  it('modify_attribute drops the pair when the type is no longer float', () => {
    const model = productModel([{ id: 'a1', name: 'price', attributeType: 'float', precision: 10, scale: 2 }]);
    const result = modify(model, 'price', { type: 'int' });
    expect(row(result, 'price').attributeType).toBe('int');
    expect(row(result, 'price').precision).toBeUndefined();
    expect(row(result, 'price').scale).toBeUndefined();
  });

  it('modify_attribute takes a pair together with a type change to float', () => {
    const model = productModel([{ id: 'a1', name: 'amount', attributeType: 'int' }]);
    const result = modify(model, 'amount', { type: 'float', precision: 12, scale: 4 });
    expect(row(result, 'amount')).toMatchObject({ attributeType: 'float', precision: 12, scale: 4 });
  });

  it('add_attribute keeps the pair on a float attribute only', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = add(add(productModel([]), { name: 'price', type: 'float', precision: 10, scale: 2 }), {
      name: 'stock',
      type: 'int',
      precision: 10,
      scale: 2,
    });
    expect(row(result, 'price')).toMatchObject({ precision: 10, scale: 2 });
    expect(row(result, 'stock').precision).toBeUndefined();
    expect(row(result, 'stock').scale).toBeUndefined();
  });

  it('add_class copies the pair of its attributes', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = modifier.applyModification(productModel([]), {
      action: 'add_class',
      target: { className: 'Invoice' },
      changes: {
        name: 'Invoice',
        attributes: [
          { name: 'amount', type: 'float', precision: 12, scale: 4 },
          { name: 'qty', type: 'int', precision: 10, scale: 2 },
          { name: 'note', type: 'str' },
        ],
      },
    } as unknown as ModelModification);
    const invoice = (result as any).nodes.find((n: any) => n.data.name === 'Invoice');
    const byName = Object.fromEntries(invoice.data.attributes.map((a: any) => [a.name, a]));
    expect(byName.amount).toMatchObject({ precision: 12, scale: 4 });
    expect(byName.qty.precision).toBeUndefined();
    expect(byName.note.precision).toBeUndefined();
  });
});

describe('ClassDiagramConverter precision and scale', () => {
  afterEach(() => vi.restoreAllMocks());

  const build = (attributes: unknown[]) =>
    new ClassDiagramConverter().convertCompleteSystem({
      systemName: 'Shop',
      classes: [{ className: 'Product', attributes, methods: [] }],
      relationships: [],
    });
  const rows = (model: unknown): Row[] =>
    (model as any).nodes.find((n: any) => n.data?.name === 'Product').data.attributes;

  it('copies the pair of a float attribute only', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [price, qty, note] = rows(
      build([
        { name: 'price', type: 'float', precision: 10, scale: 2 },
        { name: 'qty', type: 'int', precision: 10, scale: 2 },
        { name: 'note', type: 'str' },
      ]),
    );
    expect(price).toMatchObject({ precision: 10, scale: 2 });
    expect(qty.precision).toBeUndefined();
    expect(note.precision).toBeUndefined();
  });

  it('keeps a precision alone and drops a pair that does not fit', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [alone, noPrecision, tooBig] = rows(
      build([
        { name: 'weight', type: 'float', precision: 6 },
        { name: 'tax', type: 'float', scale: 2 },
        { name: 'cost', type: 'float', precision: 4, scale: 6 },
      ]),
    );
    expect(alone.precision).toBe(6);
    expect(alone.scale).toBeUndefined();
    expect(noPrecision.scale).toBeUndefined();
    expect(tooBig.precision).toBeUndefined();
    expect(tooBig.scale).toBeUndefined();
  });
});
