/**
 * Identifier flags sent by the assistant (modeling-agent #121).
 *
 * "Make the id attributes identifiers" was confirmed but never applied:
 * `modify_attribute` applied `isDerived` / `isOptional` only, so `isId` and
 * `isExternalId` were dropped. The add paths and the converter dropped `isId`
 * too. The row is
 * patched as the class inspector does: no other row is touched.
 */
import { describe, expect, it } from 'vitest';

import { ClassDiagramConverter } from '../converters/ClassDiagramConverter';
import { ClassDiagramModifier } from '../modifiers/ClassDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

type Row = Record<string, unknown> & { id: string; name: string };

function bookModel(rows: Row[]): BESSERModel {
  return {
    version: '4.0.0',
    id: 'library',
    title: 'Library',
    type: 'ClassDiagram',
    nodes: [
      {
        id: 'c-book',
        type: 'class',
        position: { x: 0, y: 0 },
        width: 220,
        height: 120,
        measured: { width: 220, height: 120 },
        data: { name: 'Book', attributes: rows, methods: [] },
      },
    ],
    edges: [],
    assessments: {},
  } as unknown as BESSERModel;
}

function rowsOf(model: BESSERModel): Row[] {
  return (model as any).nodes[0].data.attributes as Row[];
}

function row(model: BESSERModel, name: string): Row {
  const found = rowsOf(model).find((r) => r.name === name);
  if (!found) throw new Error(`no row ${name}`);
  return found;
}

const modifier = new ClassDiagramModifier();

function modifyAttribute(model: BESSERModel, attributeName: string, changes: Record<string, unknown>) {
  const mod = {
    action: 'modify_attribute',
    target: { className: 'Book', attributeName },
    changes,
  } as unknown as ModelModification;
  return modifier.applyModification(model, mod);
}

const ROWS = (): Row[] => [
  { id: 'a-id', name: 'id', attributeType: 'int', visibility: 'public' },
  { id: 'a-isbn', name: 'isbn', attributeType: 'str', visibility: 'public' },
];

describe('ClassDiagramModifier identifier flags', () => {
  describe('modify_attribute', () => {
    it('sets isId', () => {
      const result = modifyAttribute(bookModel(ROWS()), 'id', { isId: true });
      expect(row(result, 'id').isId).toBe(true);
    });

    it('sets isExternalId', () => {
      const result = modifyAttribute(bookModel(ROWS()), 'isbn', { isExternalId: true });
      expect(row(result, 'isbn').isExternalId).toBe(true);
    });

    it('clears isId and isExternalId with false', () => {
      const model = bookModel([
        { id: 'a-id', name: 'id', attributeType: 'int', isId: true },
        { id: 'a-isbn', name: 'isbn', attributeType: 'str', isExternalId: true },
      ]);
      let result = modifyAttribute(model, 'id', { isId: false });
      result = modifyAttribute(result, 'isbn', { isExternalId: false });
      expect(row(result, 'id').isId).toBe(false);
      expect(row(result, 'isbn').isExternalId).toBe(false);
    });

    it('clears isDerived and isOptional with false', () => {
      const model = bookModel([
        { id: 'a-isbn', name: 'isbn', attributeType: 'str', isDerived: true, isOptional: true },
      ]);
      const result = modifyAttribute(model, 'isbn', { isDerived: false, isOptional: false });
      expect(row(result, 'isbn').isDerived).toBe(false);
      expect(row(result, 'isbn').isOptional).toBe(false);
    });

    it('applies the identifier and isOptional: false the agent sends together', () => {
      const model = bookModel([{ id: 'a-isbn', name: 'isbn', attributeType: 'str', isOptional: true }]);
      const result = modifyAttribute(model, 'isbn', { isExternalId: true, isOptional: false });
      expect(row(result, 'isbn')).toMatchObject({ isExternalId: true, isOptional: false });
    });

    it('leaves the flags it is not given, and the other rows, as they are', () => {
      const model = bookModel([
        { id: 'a-id', name: 'id', attributeType: 'int', isId: true },
        { id: 'a-isbn', name: 'isbn', attributeType: 'str', isExternalId: true, isOptional: false },
      ]);
      const result = modifyAttribute(model, 'isbn', { type: 'int', isId: null, isExternalId: null });
      expect(row(result, 'isbn')).toMatchObject({ attributeType: 'int', isExternalId: true, isOptional: false });
      expect(row(result, 'isbn').isId).toBeUndefined();
      expect(row(result, 'id').isId).toBe(true);
    });
  });

  describe('add paths', () => {
    it('add_attribute applies isId and isExternalId', () => {
      let result = modifier.applyModification(bookModel(ROWS()), {
        action: 'add_attribute',
        target: { className: 'Book' },
        changes: { name: 'code', type: 'str', isId: true },
      } as unknown as ModelModification);
      result = modifier.applyModification(result, {
        action: 'add_attribute',
        target: { className: 'Book' },
        changes: { name: 'sku', type: 'str', isExternalId: true },
      } as unknown as ModelModification);
      expect(row(result, 'code').isId).toBe(true);
      expect(row(result, 'sku').isExternalId).toBe(true);
    });

    it('add_class applies isId on an attribute', () => {
      const empty = bookModel([]);
      (empty as any).nodes = [];
      const result = modifier.applyModification(empty, {
        action: 'add_class',
        target: { className: 'Author' },
        changes: {
          className: 'Author',
          attributes: [
            { name: 'id', type: 'int', isId: true },
            { name: 'name', type: 'str' },
          ],
        },
      } as unknown as ModelModification);
      const author = (result as any).nodes.find((n: any) => n.data?.name === 'Author');
      const [id, name] = author.data.attributes;
      expect(id.isId).toBe(true);
      expect(name.isId).toBeUndefined();
    });
  });

  it('a built class keeps the primary key the agent marks', () => {
    const model = new ClassDiagramConverter().convertCompleteSystem({
      systemName: 'Library',
      classes: [
        {
          className: 'Book',
          attributes: [
            { name: 'id', type: 'int', isId: true },
            { name: 'title', type: 'str' },
          ],
          methods: [],
        },
      ],
      relationships: [],
    });
    const book = (model as any).nodes.find((n: any) => n.data?.name === 'Book');
    const [id, title] = book.data.attributes;
    expect(id.isId).toBe(true);
    expect(title.isId).toBeUndefined();
  });
});
