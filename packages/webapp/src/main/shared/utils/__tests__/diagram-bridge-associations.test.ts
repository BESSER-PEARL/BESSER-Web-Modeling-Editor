import { describe, expect, it } from 'vitest';
import { DiagramBridgeService } from '../../../../../../editor/src/main/services/diagram-bridge/diagram-bridge-service';

describe('diagram bridge associations', () => {
  it('only synthesizes hidden-container links for user profile elements', () => {
    const bridge = new DiagramBridgeService();
    bridge.setClassDiagramData({ elements: {
      b: { id: 'b', type: 'Class', name: 'Building' },
      a: { id: 'a', type: 'Class', name: 'Accessibility' },
      r: { id: 'r', type: 'Class', name: 'Ramp' },
    }, relationships: {
      r1: { id: 'r1', type: 'ClassBidirectional', source: { element: 'b' }, target: { element: 'a' } },
      r2: { id: 'r2', type: 'ClassBidirectional', name: 'Accessibility_Ramp', source: { element: 'a' }, target: { element: 'r' } },
    } } as any);
    expect(bridge.getAvailableAssociations('b', 'r')).toEqual([]);
    expect(bridge.getAvailableAssociations('b', 'r', true)).toEqual([expect.objectContaining({ id: 'bridge:b:r2' })]);
    expect(bridge.getAvailableAssociations('b', 'a').map((a) => a.id)).toContain('r1');
  });
});
