import { describe, expect, it } from 'vitest';
import { undoMerge } from '../undoMerge';

const attribute = (id: string, name: string) => ({ id, name, attributeType: 'str' });
const node = (id: string, name: string, attributes: unknown[] = [], x = 0) =>
  ({ id, type: 'class', position: { x, y: 0 }, width: 200, data: { name, attributes } });
const edge = (id: string, source: string, target: string, name = '') => ({ id, source, target, type: 'ClassBidirectional', data: { name } });
const model = (nodes: unknown[], edges: unknown[] = []) => ({ version: '4.0.0', type: 'ClassDiagram', nodes, edges });

const loan = node('l', 'Loan', [attribute('d', 'date')]);
const book = node('b', 'Book');

describe('undoMerge', () => {
  it('puts back the exact element the assistant deleted, at its place, with its links', () => {
    const before = model([book, loan], [edge('e', 'l', 'b')]);
    const undone = undoMerge(before, model([book]), model([book]));
    expect(undone).toEqual({ model: before, clashes: [] });
  });

  it('takes one attribute out of a class the user added another to and moved', () => {
    const after = model([book, node('l', 'Loan', [attribute('d', 'date'), attribute('due', 'dueDate')])]);
    const live = model([book, node('l', 'Loan', [attribute('d', 'date'), attribute('due', 'dueDate'), attribute('n', 'note')], 500)]);
    const undone = undoMerge(model([book, loan]), after, live);
    expect(undone.clashes).toEqual([]);
    expect(undone.model).toEqual(model([book, node('l', 'Loan', [attribute('d', 'date'), attribute('n', 'note')], 500)]));
  });

  it('names what both changed, and leaves it to the user on request', () => {
    const [before, after, live] = ['Loan', 'Lending', 'Rental'].map((name) => model([book, node('l', name)]));
    expect(undoMerge(before, after, live)).toEqual({ model: before, clashes: ['Rental'] });
    expect(undoMerge(before, after, live, { keep: true })).toEqual({ model: live, clashes: ['Rental'] });
  });

  it('asks about a new class the user has linked, and leaves no link in the air', () => {
    const [before, after] = [model([book]), model([book, loan])];
    const live = model([book, loan], [edge('mine', 'b', 'l')]);
    expect(undoMerge(before, after, live)).toEqual({ model: before, clashes: ['Loan'] });
    expect(undoMerge(before, after, live, { keep: true }).model).toEqual(live);
  });

  it('treats a diagram without elements as a whole', () => {
    const [before, after, live] = [[['H']], [['H', 'X']], [['Z']]].map((cols) => ({ cols }));
    expect(undoMerge(before, after, after)).toEqual({ model: before, clashes: [] });
    expect(undoMerge(before, after, live, { title: 'Bell pair' })).toEqual({ model: before, clashes: ['Bell pair'] });
  });

  it('asks nothing about what the canvas writes by itself, also in a diagram that was empty', () => {
    const drawn = { ...loan, position: { x: 9, y: 9 }, measured: { width: 210, height: 90 } };
    const live = { ...model([drawn, book], [{ ...edge('e', 'l', 'b'), sourceHandle: 'left' }]), id: 'canvas', title: 'Library' };
    const after = { ...model([book, loan], [edge('e', 'l', 'b')]), id: '', title: '' };
    for (const before of [undefined, null, {}, { ...model([]), id: 'new', title: 'Class Diagram' }]) {
      const undone = undoMerge(before, after, live, { title: 'Library' });
      expect(undone.clashes).toEqual([]);
      expect(undone.model).toMatchObject({ id: 'canvas', title: 'Library', nodes: [], edges: [] });
    }
  });

  it('changes neither of the models it was given', () => {
    const live = Object.freeze(model([book, loan], [edge('mine', 'b', 'l')]));
    undoMerge(Object.freeze(model([book])), model([book, loan]), live);
    expect(live.edges).toHaveLength(1);
  });
});
