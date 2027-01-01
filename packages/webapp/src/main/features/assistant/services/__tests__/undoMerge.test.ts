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

  describe('what was there before the edit', () => {
    const order = node('o', 'Order', [], 40);
    const pool = { ...node('p', 'Pool', [], 300), type: 'bpmnPool' };
    const lane = { ...node('s', 'Lane', [], 20), type: 'bpmnSwimlane', parentId: 'p' };
    const inside = (parentId: string, x: number) => ({ ...order, parentId, position: { x, y: 5 } });

    it('stays when the user dragged it into a container the assistant added', () => {
      const [before, after] = [model([order, book], [edge('e', 'o', 'b')]), model([order, book, pool], [edge('e', 'o', 'b')])];
      const live = model([book, pool, inside('p', 7)], [edge('e', 'o', 'b')]);
      const undone = undoMerge(before, after, live);
      expect(undone).toEqual({ model: model([book, order], before.edges), clashes: ['Pool'] });
      expect(undoMerge(before, after, live, { keep: true })).toEqual({ model: live, clashes: ['Pool'] });
    });

    it('stays when the container is inside another one the assistant added', () => {
      const live = model([pool, lane, inside('s', 7)]);
      const undone = undoMerge(model([order]), model([order, pool, lane]), live);
      expect(undone).toEqual({ model: model([order]), clashes: ['Pool', 'Lane'] });
      expect(undoMerge(model([order]), model([order, pool, lane]), live, { keep: true }).model).toEqual(live);
    });

    it('goes back into its old container, and to the canvas when the user removed that one', () => {
      const old = { ...pool, id: 'old', data: { name: 'Old' } };
      const [before, after] = [model([old, inside('old', 9)]), model([old, inside('old', 9), pool])];
      const undone = (live: unknown) => undoMerge(before, after, live).model;
      expect(undone(model([pool, inside('p', 7), old]))).toEqual(model([old, inside('old', 9)]));
      expect(undone(model([pool, inside('p', 7)]))).toEqual(model([{ ...order, position: { x: 307, y: 5 } }]));
    });

    it('stays when the assistant took it out of a container the user removed afterwards', () => {
      const before = model([pool, inside('p', 7)]);
      expect(undoMerge(before, model([pool, order]), model([order])).model).toEqual(model([order]));
    });

    it('keeps a link the user attached to a class the assistant added, at its old ends', () => {
      const customer = node('c', 'Customer');
      const link = { ...edge('e', 'o', 'c', 'places'), data: { name: 'places', points: [{ x: 1, y: 1 }] } };
      const [before, after] = [model([order, customer], [link]), model([order, customer, loan], [link])];
      const live = model([order, customer, loan], [{ ...link, target: 'l', data: { name: 'makes', points: [] } }]);
      expect(undoMerge(before, after, live)).toEqual({
        model: model([order, customer], [{ ...link, data: { ...link.data, name: 'makes' } }]), clashes: ['Loan'],
      });
      expect(undoMerge(before, after, live, { keep: true })).toEqual({ model: live, clashes: ['Loan'] });
    });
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

  // The canvas sets them again after every change of the relations, by the type and the generalizations around it.
  describe('the multiplicities of a relation nobody edited', () => {
    const relation = (type: string, multiplicities = '', mark?: string, extra: object = {}) => {
      const [sourceMultiplicity, targetMultiplicity] = multiplicities.split(' ');
      return {
        ...edge('e', 'l', 'b'), type: `Class${type}`,
        data: { name: '', ...(targetMultiplicity && { sourceMultiplicity, targetMultiplicity }), ...(mark && { multiplicitiesAsDrawn: mark }), ...extra },
      };
    };
    const association = (multiplicities: string, mark?: string, extra?: object) => relation('Bidirectional', multiplicities, mark, extra);
    const [none, one, optional] = [relation('Inheritance'), association('1 0..*', 'source'), association('0..1 0..*', 'source')];
    const undo = (before: unknown[], after: unknown, live: unknown, keep = false) => {
      const undone = undoMerge(...([before, [after], [live]].map((edges) => model([book, loan], edges)) as [unknown, unknown, unknown]), { keep });
      return { edges: (undone.model as { edges: unknown[] }).edges, clashes: undone.clashes };
    };

    it.each([
      ['a generalization the assistant turned into an association', [none], one, optional, [none]],
      ['the same, when the first one was remembered as optional', [none], optional, one, [none]],
      ['a relation the assistant added', [], one, optional, []],
      ['an association the assistant turned into a composition', [one], relation('Composition', '0..* 1', 'source'),
        relation('Composition', '0..* 0..1', 'source'), [one]],
      ['an association the assistant turned into a generalization, and the user back', [one], none, optional, [optional]],
      ['a relation the assistant did not touch', [one], one, optional, [optional]],
    ])('are no change by the user: %s', (_, before, after, live, expected) => {
      expect(undo(before, after, live)).toEqual({ edges: expected, clashes: [] });
    });

    it.each([
      ['typed a multiplicity', association('2..5 0..*')],
      ['made it a composition', relation('Composition', '0..* 0..1', 'source')],
      ['turned it around', { ...association('0..* 0..1', 'target'), source: 'b', target: 'l' }],
    ])('are no change by the assistant, whose generalization made it optional: the user %s', (_, live) => {
      expect(undo([one], optional, live)).toEqual({ edges: [live], clashes: [] });
    });

    it('do not replace one the user typed after the assistant gave another', () => {
      const given = association('1 3');
      expect(undo([one], given, given)).toEqual({ edges: [one], clashes: [] });
      expect(undo([one], given, association('4 3'))).toEqual({ edges: [association('4 0..*')], clashes: [] });
      expect(undo([one], given, association('1 5'))).toEqual({ edges: [one], clashes: ['Loan - Book'] });
      expect(undo([one], given, association('1 5'), true)).toEqual({ edges: [association('1 5')], clashes: ['Loan - Book'] });
    });

    it('are asked about when the user typed one at the association a generalization became, and left as they are', () => {
      const typed = association('2..5 0..*');
      expect(undo([none], one, typed)).toEqual({ edges: [none], clashes: ['Loan - Book'] });
      expect(undo([none], one, typed, true)).toEqual({ edges: [typed], clashes: ['Loan - Book'] });
    });

    it('leave the name both changed to the user', () => {
      const [named, renamed] = ['takes', 'borrows'].map((name) => association('1 0..*', 'source', { name }));
      expect(undo([one], named, renamed)).toEqual({ edges: [one], clashes: ['borrows'] });
      expect(undo([one], named, renamed, true)).toEqual({ edges: [renamed], clashes: ['borrows'] });
    });
  });

  it('changes neither of the models it was given', () => {
    const live = Object.freeze(model([book, loan], [edge('mine', 'b', 'l')]));
    undoMerge(Object.freeze(model([book])), model([book, loan]), live);
    expect(live.edges).toHaveLength(1);
  });
});
