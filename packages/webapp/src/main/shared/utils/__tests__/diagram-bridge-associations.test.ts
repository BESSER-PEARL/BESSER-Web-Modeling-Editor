import { describe, expect, it } from 'vitest';
import { DiagramBridgeService } from '@besser/wme';

describe('diagram bridge associations', () => {
  it('only synthesizes hidden-container links for user profile elements', () => {
    const bridge = new DiagramBridgeService();
    const cls = (id: string, name: string) => ({
      id,
      type: 'class',
      position: { x: 0, y: 0 },
      data: { name, attributes: [] },
    });
    bridge.setClassDiagramData({
      nodes: [cls('b', 'Building'), cls('a', 'Accessibility'), cls('r', 'Ramp')],
      edges: [
        { id: 'r1', type: 'ClassBidirectional', source: 'b', target: 'a', data: {} },
        { id: 'r2', type: 'ClassBidirectional', source: 'a', target: 'r', data: { name: 'Accessibility_Ramp' } },
      ],
    } as any);
    expect(bridge.getAvailableAssociations('b', 'r')).toEqual([]);
    expect(bridge.getAvailableAssociations('b', 'r', true)).toEqual([expect.objectContaining({ id: 'bridge:b:r2' })]);
    expect(bridge.getAvailableAssociations('b', 'a').map((a) => a.id)).toContain('r1');
  });
});
