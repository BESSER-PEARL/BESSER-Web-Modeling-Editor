/**
 * Removing OCL constraints through the assistant.
 *
 * BESSER-PEARL/modeling-agent#98: "remove book_has_title constraint" deleted the Book class.
 * BESSER-PEARL/BESSER#837: "remove the OCL constraints" left them on the diagram.
 *
 * The agent now names a constraint with target.constraintName (the block's own name, else
 * "Class::op pre" / "Class inv"). One ClassOCLConstraint box can hold several `context`
 * blocks, so a name removes its block; the box goes only once it is empty.
 */
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import { classesNamedForRemoval, type ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

const node = (id: string, type: string, data: Record<string, unknown>) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  width: 200,
  height: 100,
  measured: { width: 200, height: 100 },
  data,
});
const oclLink = (id: string, source: string, target: string) => ({
  id,
  type: 'ClassOCLLink',
  source,
  target,
  sourceHandle: 'right',
  targetHandle: 'left',
  data: { points: [] },
});

function libraryModel(): BESSERModel {
  return {
    version: '4.0.0',
    id: 'library',
    title: 'Library',
    type: 'ClassDiagram',
    nodes: [
      node('c-book', 'class', {
        name: 'Book',
        attributes: [{ id: 'a-title', name: 'title', attributeType: 'str' }],
        methods: [],
      }),
      node('c-account', 'class', { name: 'Account', attributes: [], methods: [] }),
      node('ocl-book', 'ClassOCLConstraint', {
        name: '',
        description: '',
        expression:
          "context Book inv book_has_title: self.title <> ''\n\n" +
          'context Book inv title_is_short: self.title.size() < 200',
      }),
      node('ocl-acc', 'ClassOCLConstraint', {
        name: 'OCL',
        description: '',
        expression: 'context Account::deposit(amount: Integer) pre: amount > 0',
      }),
    ],
    edges: [oclLink('l-book', 'ocl-book', 'c-book'), oclLink('l-acc', 'ocl-acc', 'c-account')],
    assessments: {},
  } as unknown as BESSERModel;
}

type V4 = {
  nodes: Array<{ id: string; type: string; data: Record<string, any> }>;
  edges: Array<{ id: string; type: string }>;
};
const el = (model: BESSERModel, id: string) => (model as unknown as V4).nodes.find((n) => n.id === id);
const rel = (model: BESSERModel, id: string) => (model as unknown as V4).edges.find((e) => e.id === id);
const expression = (model: BESSERModel, id: string) => el(model, id)?.data.expression;

const remove = (target: Record<string, string>): ModelModification =>
  ({ action: 'remove_element', target, changes: {} }) as unknown as ModelModification;

describe('ClassDiagramModifier — remove an OCL constraint', () => {
  const modifier = new ClassDiagramModifier();

  it('removes the named constraint and keeps its class (modeling-agent#98)', () => {
    const result = modifier.applyModification(
      libraryModel(),
      remove({ className: 'Book', constraintName: 'book_has_title' }),
    );

    expect(el(result, 'c-book')).toBeDefined();
    expect(el(result, 'c-book')!.data.attributes.map((a: { id: string }) => a.id)).toEqual(['a-title']);
    // The other invariant in the same box stays.
    expect(expression(result, 'ocl-book')).toBe('context Book inv title_is_short: self.title.size() < 200');
    expect(rel(result, 'l-book')).toBeDefined();
    expect(el(result, 'ocl-acc')).toBeDefined();
  });

  it('never removes the class, even when className alone would match it', () => {
    const result = modifier.applyModification(libraryModel(), remove({ className: 'Book', constraintName: 'nope' }));
    expect(el(result, 'c-book')).toBeDefined();
    expect(expression(result, 'ocl-book')).toContain('book_has_title');
  });

  it('deletes the box and its link once its last constraint is removed', () => {
    let model = modifier.applyModification(libraryModel(), remove({ constraintName: 'book_has_title' }));
    model = modifier.applyModification(model, remove({ constraintName: 'TITLE_IS_SHORT' }));

    expect(el(model, 'ocl-book')).toBeUndefined();
    expect(rel(model, 'l-book')).toBeUndefined();
    expect(el(model, 'c-book')).toBeDefined();
  });

  it('removes an unnamed precondition by its label', () => {
    const result = modifier.applyModification(libraryModel(), remove({ constraintName: 'Account::deposit pre' }));
    expect(el(result, 'ocl-acc')).toBeUndefined();
    expect(rel(result, 'l-acc')).toBeUndefined();
    expect(el(result, 'c-account')).toBeDefined();
  });

  it('removes every constraint when each is named, leaving all classes (BESSER#837)', () => {
    let model = libraryModel();
    for (const target of [
      { className: 'Book', constraintName: 'book_has_title' },
      { className: 'Book', constraintName: 'title_is_short' },
      { className: 'Account', constraintName: 'Account::deposit pre' },
    ]) {
      model = modifier.applyModification(model, remove(target));
    }

    const v4 = model as unknown as V4;
    expect(v4.nodes.filter((n) => n.type === 'ClassOCLConstraint')).toHaveLength(0);
    expect(v4.edges.filter((e) => e.type === 'ClassOCLLink')).toHaveLength(0);
    expect(el(model, 'c-book')).toBeDefined();
    expect(el(model, 'c-account')).toBeDefined();
  });

  it('removes one of two unnamed blocks per op, so "remove all" removes both', () => {
    const model = libraryModel();
    el(model, 'ocl-book')!.data.expression =
      "context Book inv: self.title <> ''\n\ncontext Book inv: self.title.size() < 200";

    const once = modifier.applyModification(model, remove({ constraintName: 'Book inv' }));
    expect(expression(once, 'ocl-book')).toBe('context Book inv: self.title.size() < 200');
    const twice = modifier.applyModification(once, remove({ constraintName: 'Book inv' }));
    expect(el(twice, 'ocl-book')).toBeUndefined();
  });

  it('finds non-ASCII names, as the agent lists them', () => {
    const model = libraryModel();
    el(model, 'ocl-book')!.data.expression = "context Bücher inv größe_ok: self.title <> ''";
    const result = modifier.applyModification(model, remove({ constraintName: 'größe_ok' }));
    expect(el(result, 'ocl-book')).toBeUndefined();
  });

  it('is not an intended class removal for the collateral-deletion check', () => {
    expect([...classesNamedForRemoval([remove({ className: 'Book', constraintName: 'book_has_title' })])]).toEqual([]);
  });

  it('removes a whole box by its id', () => {
    const result = modifier.applyModification(libraryModel(), remove({ constraintId: 'ocl-book' }));
    expect(el(result, 'ocl-book')).toBeUndefined();
    expect(rel(result, 'l-book')).toBeUndefined();
    expect(el(result, 'c-book')).toBeDefined();
  });
});
