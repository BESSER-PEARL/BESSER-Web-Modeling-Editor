import { describe, expect, it } from 'vitest';
import { countModelElements } from '../modelElementCount';

describe('countModelElements', () => {
  it('counts nodes and their rows, as the v3 format counted elements', () => {
    const model = {
      nodes: [
        {
          id: 'c1',
          type: 'class',
          data: { name: 'Book', attributes: [{ id: 'a1' }, { id: 'a2' }], methods: [{ id: 'm1' }] },
        },
        { id: 's1', type: 'State', data: { name: 'Idle', bodies: [{ id: 'b1' }], tags: ['x'] } },
        { id: 'n1', type: 'comment' },
      ],
      edges: [{ id: 'e1' }],
    };
    expect(countModelElements(model)).toBe(7);
  });

  it('is 0 for a model without nodes', () => {
    expect(countModelElements(undefined)).toBe(0);
    expect(countModelElements({ elements: {} })).toBe(0);
  });
});
