import { describe, expect, it } from 'vitest';

import { snapshotWithModel } from '../workspaceSnapshot';

const snapshot = {
  id: 'p',
  diagrams: {
    ClassDiagram: [
      { id: 'a', model: { nodes: [1] } },
      { id: 'b', model: { nodes: [2] } },
    ],
    ObjectDiagram: [{ id: 'o', model: { nodes: [] } }],
  },
};

describe('snapshotWithModel', () => {
  it('puts the model on the active tab, which is where the agent reads it', () => {
    const next = snapshotWithModel(snapshot, 'ClassDiagram', { ClassDiagram: 1 }, { nodes: [9] });
    expect(next.diagrams.ClassDiagram[1].model).toEqual({ nodes: [9] });
    expect(next.diagrams.ClassDiagram[0]).toBe(snapshot.diagrams.ClassDiagram[0]);
    expect(next.diagrams.ObjectDiagram).toBe(snapshot.diagrams.ObjectDiagram);
    expect(snapshot.diagrams.ClassDiagram[1].model).toEqual({ nodes: [2] });
  });

  it('uses the first tab without indices, and leaves a snapshot without the tab alone', () => {
    expect(
      snapshotWithModel(snapshot, 'ClassDiagram', undefined, { nodes: [7] }).diagrams.ClassDiagram[0].model,
    ).toEqual({
      nodes: [7],
    });
    expect(snapshotWithModel(snapshot, 'AgentDiagram', undefined, { nodes: [7] })).toBe(snapshot);
    expect(snapshotWithModel(undefined, 'ClassDiagram', undefined, { nodes: [7] })).toBeUndefined();
    expect(snapshotWithModel(snapshot, 'ClassDiagram', { ClassDiagram: 5 }, { nodes: [7] })).toBe(snapshot);
  });
});
