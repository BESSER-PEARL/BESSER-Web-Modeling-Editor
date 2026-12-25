import { describe, expect, it } from 'vitest';
import { applyAssociationTypeChange, applyNewRelationMultiplicities } from '@besser/wme';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { mapAssistantRelationshipType } from '../shared/relationshipMapping';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

function makeEmptyModel(): BESSERModel {
  return {
    version: '4.0.0',
    id: 'm',
    title: '',
    type: 'ClassDiagram',
    nodes: [],
    edges: [],
    assessments: {},
  } as unknown as BESSERModel;
}

// v4: per-end navigability lives on edge.data.sourceNavigable / targetNavigable.
const nav = (edge: any) => [edge.data?.sourceNavigable, edge.data?.targetNavigable];
const nodeName = (model: any, id: string) => model.nodes.find((n: any) => n.id === id)?.data?.name;

// Relationship types the modeling agent's RelationshipSpec can send, plus
// legacy / free-form values the webapp still accepts.
describe('mapAssistantRelationshipType', () => {
  it.each([
    ['Association', 'ClassBidirectional', { source: true, target: true }],
    ['Bidirectional', 'ClassBidirectional', { source: true, target: true }],
    ['Unidirectional', 'ClassBidirectional', { source: false, target: true }],
    ['ClassUnidirectional', 'ClassBidirectional', { source: false, target: true }],
    ['Composition', 'ClassComposition', { source: true, target: true }],
    ['Aggregation', 'ClassAggregation', { source: true, target: true }],
    ['something-else', 'ClassBidirectional', { source: true, target: true }],
    [undefined, 'ClassBidirectional', { source: true, target: true }],
  ])('maps %s to %s with navigable %o', (input, type, navigable) => {
    expect(mapAssistantRelationshipType(input as string | undefined)).toEqual({ type, navigable });
  });

  it.each([
    ['Inheritance', 'ClassInheritance'],
    ['Generalization', 'ClassInheritance'],
    ['Realization', 'ClassRealization'],
    ['Dependency', 'ClassDependency'],
  ])('maps %s to %s without navigability', (input, type) => {
    expect(mapAssistantRelationshipType(input)).toEqual({ type });
  });
});

describe('ClassDiagramModifier relationships', () => {
  const modifier = new ClassDiagramModifier();

  function addRelationship(model: BESSERModel, relationshipType: string) {
    const mod: ModelModification = {
      action: 'add_relationship',
      target: {},
      changes: { sourceClass: 'Order', targetClass: 'Customer', relationshipType } as any,
    };
    return modifier.applyModification(model, mod);
  }

  function modifyRelationship(model: BESSERModel, changes: Record<string, unknown>) {
    return modifier.applyModification(model, {
      action: 'modify_relationship',
      target: { sourceClass: 'Order', targetClass: 'Customer' },
      changes: changes as any,
    });
  }

  const onlyRelationship = (model: BESSERModel) => ((model as any).edges as any[])[0];

  it('adds a plain association as ClassBidirectional with both ends navigable', () => {
    const rel = onlyRelationship(addRelationship(makeEmptyModel(), 'Association'));
    expect(rel.type).toBe('ClassBidirectional');
    expect(nav(rel)).toEqual([true, true]);
  });

  it('adds a unidirectional association pointing at the target class', () => {
    const result = addRelationship(makeEmptyModel(), 'unidirectional');
    const rel = onlyRelationship(result);
    expect(rel.type).toBe('ClassBidirectional');
    expect(nodeName(result, rel.source)).toBe('Order');
    expect(nodeName(result, rel.target)).toBe('Customer');
    expect(nav(rel)).toEqual([false, true]);
  });

  it('keeps the part end of a composition navigable', () => {
    const rel = onlyRelationship(addRelationship(makeEmptyModel(), 'Composition'));
    expect(rel.type).toBe('ClassComposition');
    expect(nav(rel)).toEqual([true, true]);
  });

  it('does not add navigability to an inheritance', () => {
    const rel = onlyRelationship(addRelationship(makeEmptyModel(), 'Inheritance'));
    expect(rel.type).toBe('ClassInheritance');
    expect(rel.data).not.toHaveProperty('sourceNavigable');
    expect(rel.data).not.toHaveProperty('targetNavigable');
  });

  it('updates navigability when modify_relationship changes the type', () => {
    let model = addRelationship(makeEmptyModel(), 'Association');

    model = modifyRelationship(model, { relationshipType: 'Unidirectional' });
    let rel = onlyRelationship(model);
    expect(rel.type).toBe('ClassBidirectional');
    expect(nav(rel)).toEqual([false, true]);

    model = modifyRelationship(model, { relationshipType: 'Composition' });
    rel = onlyRelationship(model);
    expect(rel.type).toBe('ClassComposition');
    expect(nav(rel)).toEqual([true, true]);

    model = modifyRelationship(model, { relationshipType: 'Inheritance' });
    rel = onlyRelationship(model);
    expect(rel.type).toBe('ClassInheritance');
    expect(rel.data).not.toHaveProperty('sourceNavigable');
  });

  it('leaves navigability untouched when only the multiplicity changes', () => {
    let model = addRelationship(makeEmptyModel(), 'Unidirectional');
    model = modifyRelationship(model, { targetMultiplicity: '1' });
    const rel = onlyRelationship(model);
    expect(nav(rel)).toEqual([false, true]);
  });
});

// The editor keeps the multiplicities of a relation marked `multiplicitiesAsDrawn`.
describe('ClassDiagramModifier on a relation nobody edited', () => {
  it.each([
    [{ sourceMultiplicity: '0..1' }, undefined],
    [{ targetMultiplicity: '0..*' }, undefined],
    [{ name: 'places', sourceMultiplicity: null, targetMultiplicity: null }, 'source'],
  ])('%o leaves the mark %s', (changes, mark) => {
    const add = { action: 'add_relationship', target: { sourceClass: 'Customer', targetClass: 'Order' }, changes: {} };
    const model = new ClassDiagramModifier().applyModification(makeEmptyModel(), add as any);
    const relation = (m: unknown) => (m as { edges: { data: Record<string, unknown> }[] }).edges[0];
    relation(model).data.multiplicitiesAsDrawn = 'source';
    const modify = { ...add, action: 'modify_relationship', changes };
    const { data } = relation(new ClassDiagramModifier().applyModification(model, modify as any));
    expect(data.multiplicitiesAsDrawn).toBe(mark);
  });
});

// The relation panel turns a generalization into an association with `applyAssociationTypeChange`; the canvas
// gives it its multiplicities.
describe('ClassDiagramModifier on a generalization turned into an association', () => {
  const generalization = (source: string, target: string) => ({
    id: `${source}-${target}`, source, target, type: 'ClassInheritance', data: { points: [] },
  });
  const model = (...others: [string, string][]) => ({
    ...makeEmptyModel(),
    nodes: ['Manager', 'Employee', 'Director'].map((name) => ({ id: name, type: 'class', data: { name } })),
    edges: [['Manager', 'Employee'], ...others].map(([source, target]) => generalization(source, target)),
  }) as unknown as BESSERModel;
  const turnInto = (before: BESSERModel, relationshipType: string, given: Record<string, unknown> = {}) => {
    const { edges } = new ClassDiagramModifier().applyModification(before, {
      action: 'modify_relationship',
      target: { sourceClass: 'Manager', targetClass: 'Employee' },
      changes: { relationshipType, sourceMultiplicity: null, targetMultiplicity: null, ...given },
    } as any);
    return edges.find((edge) => edge.id === 'Manager-Employee')!;
  };
  const multiplicities = ({ data }: { data?: Record<string, unknown> }) =>
    [data?.sourceMultiplicity, data?.targetMultiplicity, data?.multiplicitiesAsDrawn];

  it.each([
    ['Association', 'ClassBidirectional', ['1', '0..*', 'source']],
    ['Composition', 'ClassComposition', ['0..*', '1', 'source']],
  ])('gives an %s the multiplicities the relation panel gives it', (type, panelType, expected) => {
    const before = model();
    const [byPanel] = applyNewRelationMultiplicities([applyAssociationTypeChange(before.edges[0], panelType)]);
    expect(multiplicities(byPanel)).toEqual(expected);
    expect(multiplicities(turnInto(before, type))).toEqual(expected);
  });

  it('gives 0..1 when a class still takes part in another generalization', () => {
    expect(multiplicities(turnInto(model(['Director', 'Employee']), 'Association'))).toEqual(['0..1', '0..*', 'source']);
  });

  it.each([
    [{ targetMultiplicity: '1..*' }, ['1', '1..*', undefined]],
    [{ sourceMultiplicity: '0..1' }, ['0..1', '0..*', undefined]],
    [{ sourceMultiplicity: '2', targetMultiplicity: '3' }, ['2', '3', undefined]],
  ])('keeps what the assistant gives: %o', (given, expected) => {
    expect(multiplicities(turnInto(model(), 'Association', given))).toEqual(expected);
  });

  it('leaves the multiplicities of a relation that had some', () => {
    const before = model();
    Object.assign(before.edges[0], { type: 'ClassBidirectional' });
    Object.assign(before.edges[0].data, { sourceMultiplicity: '1', targetMultiplicity: '*' });
    expect(multiplicities(turnInto(before, 'Composition'))).toEqual(['1', '*', undefined]);
  });
});

describe('ClassDiagramConverter relationships', () => {
  const converter = new ClassDiagramConverter();

  it('emits explicit per-end navigability for every association', () => {
    const result: any = converter.convertCompleteSystem({
      classes: [
        { className: 'Order' },
        { className: 'Customer' },
        { className: 'OrderLine' },
        { className: 'VipCustomer' },
      ],
      relationships: [
        { type: 'Association', source: 'Order', target: 'Customer' },
        { type: 'Unidirectional', source: 'OrderLine', target: 'Customer' },
        { type: 'Composition', source: 'OrderLine', target: 'Order' },
        { type: 'Inheritance', source: 'VipCustomer', target: 'Customer' },
      ],
    });
    const rels = result.edges as any[];
    const byType = (type: string) => rels.filter((r) => r.type === type);

    expect(rels.some((r) => r.type === 'ClassUnidirectional')).toBe(false);
    const [assoc, uni] = byType('ClassBidirectional');
    expect(nav(assoc)).toEqual([true, true]);
    expect(nav(uni)).toEqual([false, true]);
    const [composition] = byType('ClassComposition');
    expect(composition.data.sourceNavigable).toBe(true);
    const [inheritance] = byType('ClassInheritance');
    expect(inheritance.data).not.toHaveProperty('sourceNavigable');
  });
});
