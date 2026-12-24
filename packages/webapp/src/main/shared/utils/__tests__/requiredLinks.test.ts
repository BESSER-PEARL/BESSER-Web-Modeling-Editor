/** A record the generated API refuses without a link needs a field for it, whatever way the association points. */
import { describe, expect, it } from 'vitest';
import { withRequiredLinks } from '../requiredLinks';

const classNode = (id: string) => ({ id, type: 'class', data: { name: id } });

/** One-way associations `[class, multiplicity, class, multiplicity]`, each followed from the first class to the second only. */
const oneWay = (...associations: [string, string | undefined, string, string | undefined][]) => ({
  version: '4.0.0', id: 'cd', title: '', type: 'ClassDiagram', assessments: {},
  nodes: [...new Set(associations.flatMap(([source, , target]) => [source, target]))].map(classNode),
  edges: associations.map(([source, sourceMultiplicity, target, targetMultiplicity], i) => ({
    id: `e${i}`, type: 'ClassBidirectional', source, target,
    data: { sourceMultiplicity, targetMultiplicity, sourceNavigable: false, targetNavigable: true },
  })),
});

/** For each association, whether the second class can now follow it back to the first. */
const reachable = (...associations: Parameters<typeof oneWay>) =>
  withRequiredLinks(oneWay(...associations)).edges.map((edge) => edge.data.sourceNavigable);

describe('withRequiredLinks', () => {
  it.each(['1', '1..1', '', undefined])('opens a one-way association with "%s" on the far side', (one) => {
    expect(reachable(['Use', one, 'Reparation', '0..*'])).toEqual([true]);
  });

  it.each(['0..1', '0..*', '1..*', '*'])('leaves a far side of "%s" alone: the API does not require it', (many) => {
    const model = oneWay(['Use', many, 'Reparation', '0..*']);
    expect(withRequiredLinks(model)).toBe(model);
  });

  it('opens a one to one association for the class that holds the key only', () => {
    expect(reachable(['Order', '1', 'Invoice', '0..1'])).toEqual([true]);
    expect(reachable(['Order', '1', 'Invoice', '1'])).toEqual([true]);
    expect(reachable(['Invoice', '1', 'Order', '1'])).toEqual([false]);
  });

  it('leaves classes that need each other in a circle alone', () => {
    expect(reachable(['Guest', '1', 'Booking', '0..*'], ['Booking', '1', 'Guest', '0..*'], ['Guest', '1', 'Bill', '0..*'])).toEqual([
      false, false, true,
    ]);
    expect(reachable(['Person', '1', 'Person', '0..*'])).toEqual([false]);
  });

  it('does not touch the diagram it was given, or a model that is not a class diagram', () => {
    const model = oneWay(['Use', '1', 'Reparation', '0..*']);
    withRequiredLinks(model);
    expect(model.edges[0].data.sourceNavigable).toBe(false);
    const gui = { pages: [] };
    expect(withRequiredLinks(gui)).toBe(gui);
    expect(withRequiredLinks(undefined)).toBeUndefined();
  });
});
