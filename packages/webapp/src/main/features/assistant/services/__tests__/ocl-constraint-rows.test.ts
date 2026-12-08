/**
 * A class diagram lifted from v3 keeps its owned OCL constraints as rows on the class
 * (`data.oclConstraints`) until it is next saved from the editor. Develop removed them
 * by id or block name; the assistant must still find them there.
 */
import { describe, expect, it } from 'vitest';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

const migratedModel = (): BESSERModel =>
  ({
    version: '4.0.0',
    id: 'm',
    title: '',
    type: 'ClassDiagram',
    nodes: [
      {
        id: 'c-book',
        type: 'class',
        position: { x: 0, y: 0 },
        width: 200,
        height: 100,
        data: {
          name: 'Book',
          attributes: [{ id: 'a-title', name: 'title', attributeType: 'str' }],
          methods: [],
          oclConstraints: [
            {
              id: 'ocl-1',
              name: 'OCL',
              expression:
                "context Book inv book_has_title: self.title <> ''\n\n" +
                'context Book inv title_is_short: self.title.size() < 200',
            },
            { id: 'ocl-2', name: 'OCL', expression: 'context Book inv positive: self.title.size() > 0' },
          ],
        },
      },
    ],
    edges: [],
    assessments: {},
  }) as unknown as BESSERModel;

const remove = (target: Record<string, string>): ModelModification =>
  ({ action: 'remove_element', target, changes: {} }) as unknown as ModelModification;
const book = (model: BESSERModel) => (model as any).nodes.find((n: any) => n.id === 'c-book');

describe('ClassDiagramModifier — remove an OCL constraint stored as a class row', () => {
  const modifier = new ClassDiagramModifier();

  it('removes one named block from a row and keeps the class', () => {
    const result = modifier.applyModification(
      migratedModel(),
      remove({ constraintName: 'book_has_title', className: 'Book' }),
    );
    const rows = book(result).data.oclConstraints;
    expect(rows.map((r: any) => r.id)).toEqual(['ocl-1', 'ocl-2']);
    expect(rows[0].expression).toBe('context Book inv title_is_short: self.title.size() < 200');
    expect(book(result).data.attributes).toHaveLength(1);
  });

  it('drops a row whose last block is removed', () => {
    const result = modifier.applyModification(migratedModel(), remove({ constraintName: 'positive' }));
    expect(book(result).data.oclConstraints.map((r: any) => r.id)).toEqual(['ocl-1']);
  });

  it('removes a row by its id', () => {
    const result = modifier.applyModification(migratedModel(), remove({ constraintId: 'ocl-1' }));
    expect(book(result).data.oclConstraints.map((r: any) => r.id)).toEqual(['ocl-2']);
    expect((result as any).nodes).toHaveLength(1);
  });
});
