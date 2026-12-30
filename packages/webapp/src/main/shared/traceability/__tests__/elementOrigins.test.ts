import { describe, expect, it } from 'vitest';
import { elementOrigins } from '../elementOrigins';

const base = {
  elements: { 'db:table:tag': { name: 'tag', bounds: { x: 0 } }, 'db:table:order': { name: 'order' } },
  relationships: { 'db:fk:order:c': { name: 'c', path: [1] } },
};

describe('elementOrigins', () => {
  it('marks an element the user left alone as source, even when it moved', () => {
    const current = structuredClone(base);
    current.elements['db:table:tag'].bounds = { x: 99 };
    expect(elementOrigins(base, current).get('db:table:tag')).toBe('source');
  });

  it('does not count what the editor adds on its own as an edit', () => {
    const current = structuredClone(base) as Record<string, Record<string, Record<string, unknown>>>;
    Object.assign(current.elements['db:table:tag'], { code: '', visibility: 'public', stereotype: 'enumeration' });
    expect(elementOrigins(base, current).get('db:table:tag')).toBe('source');
  });

  it('does not count the editor dropping the stereotype of an enumeration', () => {
    const imported = { elements: { 'db:enum:s': { name: 's', stereotype: 'enumeration' } }, relationships: {} };
    expect(elementOrigins(imported, { elements: { 'db:enum:s': { name: 's' } }, relationships: {} }).get('db:enum:s')).toBe('source');
  });

  it('marks an edited element and a drawn one as manual', () => {
    const current = structuredClone(base) as typeof base & { elements: Record<string, unknown> };
    current.elements['db:table:tag'].name = 'label_set';
    current.elements['abc-123'] = { name: 'Note' };
    const origins = elementOrigins(base, current);
    expect(origins.get('db:table:tag')).toBe('manual');
    expect(origins.get('abc-123')).toBe('manual');
    expect(origins.get('db:table:order')).toBe('source');
    expect(origins.get('db:fk:order:c')).toBe('source');
  });

  it('has no origins for a project that was not imported', () => {
    expect(elementOrigins(undefined, base).size).toBe(0);
  });

  describe('the v4 shape (nodes and edges)', () => {
    const v4 = {
      version: '4.0.0',
      nodes: [
        { id: 'db:table:tag', type: 'class', position: { x: 0, y: 0 }, data: { name: 'tag' } },
        { id: 'db:table:order', type: 'class', position: { x: 5, y: 5 }, data: { name: 'order' } },
      ],
      edges: [{ id: 'db:fk:order:c', source: 'a', target: 'b', data: { name: 'c', points: [1] } }],
    };

    it('marks a moved or selected node as source and an edited or drawn one as manual', () => {
      const current = structuredClone(v4);
      Object.assign(current.nodes[0], { position: { x: 99, y: 9 }, selected: true, measured: { width: 1, height: 1 } });
      current.nodes[1].data.name = 'purchase';
      current.nodes.push({ id: 'abc-123', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Note' } });
      const origins = elementOrigins(v4, current);
      expect(origins.get('db:table:tag')).toBe('source');
      expect(origins.get('db:table:order')).toBe('manual');
      expect(origins.get('abc-123')).toBe('manual');
      expect(origins.get('db:fk:order:c')).toBe('source');
    });

    it('puts an edited attribute on the attribute, not on its class', () => {
      const withMembers = {
        version: '4.0.0',
        nodes: [{ id: 'db:table:product', type: 'class', data: { name: 'product', attributes: [{ id: 'db:column:product:region', name: 'region' }, { id: 'db:column:product:sku', name: 'sku' }] } }],
        edges: [],
      };
      const current = structuredClone(withMembers);
      current.nodes[0].data.attributes[0].name = 'location';
      const origins = elementOrigins(withMembers, current);
      expect(origins.get('db:column:product:region')).toBe('manual');
      expect(origins.get('db:column:product:sku')).toBe('source');
      expect(origins.get('db:table:product')).toBe('source');
      current.nodes[0].data.attributes.push({ id: 'abc', name: 'extra' });
      expect(elementOrigins(withMembers, current).get('db:table:product')).toBe('manual');
    });
  });
});
