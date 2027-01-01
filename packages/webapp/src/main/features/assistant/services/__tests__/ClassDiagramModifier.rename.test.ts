/**
 * "Rename Genre to Category" in the assistant changed the class only: the
 * attribute and method types kept `Genre`, and the diagram failed validation
 * with "Unknown type 'Genre'".
 */
import { expect, it } from 'vitest';

import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

const cls = (id: string, data: object) => ({
  id, type: 'class', position: { x: 0, y: 0 }, width: 220, height: 120,
  measured: { width: 220, height: 120 },
  data: { name: id, attributes: [], methods: [], ...data },
});

it('carries a class rename into the types that use it', () => {
  const model = {
    version: '4.0.0', id: 'm', title: 'Library', type: 'ClassDiagram', edges: [], assessments: {},
    nodes: [
      cls('Genre', {
        stereotype: 'Enumeration',
        // A class may refer to itself.
        methods: [{ id: 'm0', name: '+ parent(): Genre', attributeType: 'Genre' }],
      }),
      cls('Book', {
        attributes: [{ id: 'a1', name: 'genre', attributeType: 'Genre' }],
        methods: [{ id: 'm1', name: '+ find(genre: Genre): Genre', attributeType: 'Genre' }],
      }),
    ],
  } as unknown as BESSERModel;

  const result = new ClassDiagramModifier().applyModification(model, {
    action: 'modify_class',
    target: { className: 'Genre' },
    changes: { name: 'Category' },
  } as unknown as ModelModification);

  const [genre, book] = result.nodes.map((n) => n.data as any);
  expect(genre.name).toBe('Category');
  expect(genre.methods[0]).toMatchObject({ name: '+ parent(): Category', attributeType: 'Category' });
  expect(book.attributes[0].attributeType).toBe('Category');
  expect(book.methods[0]).toMatchObject({
    name: '+ find(genre: Category): Category', attributeType: 'Category',
  });
});
