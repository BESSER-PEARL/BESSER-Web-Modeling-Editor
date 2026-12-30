/**
 * Optional `precision` and `scale` of float attributes written by the assistant:
 * the converter and the modifier copy a pair that fits and drop one that does not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

type Row = Record<string, unknown>;

const product = (attribute: Row): BESSERModel =>
  ({
    version: '4.0.0', id: 'm', title: 'Shop', type: 'ClassDiagram', edges: [], assessments: {},
    nodes: [{
      id: 'c1', type: 'class', position: { x: 0, y: 0 }, width: 220, height: 120, measured: { width: 220, height: 120 },
      data: { name: 'Product', attributes: [{ id: 'a1', name: 'price', ...attribute }], methods: [] },
    }],
  }) as unknown as BESSERModel;

const apply = (model: BESSERModel, action: string, target: Row, changes: Row): Row[] => {
  const result = new ClassDiagramModifier().applyModification(model, { action, target, changes } as unknown as ModelModification);
  return (result as any).nodes.at(-1).data.attributes;
};
const modify = (attribute: Row, changes: Row): Row =>
  apply(product(attribute), 'modify_attribute', { className: 'Product', attributeName: 'price' }, changes)[0];
const pair = (row: Row) => ({ ...('precision' in row && { precision: row.precision }), ...('scale' in row && { scale: row.scale }) });

const float = { attributeType: 'float' };
const price = { attributeType: 'float', precision: 10, scale: 2 };

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe('assistant: new attributes with a precision and a scale', () => {
  const spec = (extra: Row) => ({ name: 'cost', type: 'float', ...extra });
  const ways: [string, (attribute: Row) => Row][] = [
    ['add_attribute', (a) => apply(product(float), 'add_attribute', { className: 'Product' }, a)[1]],
    ['add_class', (a) => apply(product(float), 'add_class', { className: 'Order' }, { className: 'Order', attributes: [a] })[0]],
    ['a whole system', (a) => {
      const model = new ClassDiagramConverter().convertCompleteSystem({ classes: [{ className: 'Order', attributes: [a] }] });
      return (model as any).nodes[0].data.attributes[0];
    }],
  ];

  it.each(ways)('%s carries a pair that fits', (_name, build) => {
    expect(pair(build(spec({ precision: 10, scale: 2 })))).toEqual({ precision: 10, scale: 2 });
    expect(pair(build(spec({ precision: 10, scale: 0 })))).toEqual({ precision: 10, scale: 0 });
    expect(pair(build(spec({ precision: '8', scale: null })))).toEqual({ precision: 8 });
    expect(pair(build(spec({})))).toEqual({});
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(ways)('%s drops a pair that does not fit', (_name, build) => {
    for (const bad of [{ scale: 2 }, { precision: 2, scale: 3 }, { precision: 'x' }, { precision: 0 }, { precision: 1.5 }]) {
      expect(pair(build(spec(bad)))).toEqual({});
    }
    expect(pair(build({ name: 'cost', type: 'int', precision: 10, scale: 2 }))).toEqual({});
    expect(warn).toHaveBeenCalledTimes(6);
  });
});

describe('assistant: modify_attribute', () => {
  it('sets both, or one next to the other, and leaves them on null', () => {
    expect(pair(modify(float, { precision: 10, scale: 2 }))).toEqual({ precision: 10, scale: 2 });
    expect(pair(modify(price, { scale: 4, precision: null }))).toEqual({ precision: 10, scale: 4 });
    expect(pair(modify(price, { precision: 12 }))).toEqual({ precision: 12, scale: 2 });
    expect(pair(modify(price, { precision: null, scale: null, isOptional: true }))).toEqual({ precision: 10, scale: 2 });
    expect(pair(modify({ attributeType: 'str' }, { type: 'float', precision: 10, scale: 2 }))).toEqual({ precision: 10, scale: 2 });
  });

  it('ignores a change that would leave a wrong pair', () => {
    expect(pair(modify(price, { precision: 1 }))).toEqual({ precision: 10, scale: 2 });
    expect(pair(modify(price, { scale: 11 }))).toEqual({ precision: 10, scale: 2 });
    expect(pair(modify(float, { scale: 2 }))).toEqual({});
    expect(pair(modify({ attributeType: 'int' }, { precision: 10 }))).toEqual({});
  });

  it('removes both on precision 0 and on another type', () => {
    expect(pair(modify(price, { precision: 0 }))).toEqual({});
    expect(pair(modify(price, { type: 'string' }))).toEqual({});
  });
});
