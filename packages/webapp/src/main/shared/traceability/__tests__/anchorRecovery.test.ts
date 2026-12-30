import { describe, expect, it } from 'vitest';
import { anchorRecoveryToDiagram } from '../traceStore';

const trace = {
  artifacts: [
    { id: 'a', type: 'ModelArtifact', elementType: 'DomainModel', elementId: 'db:schema:shop' },
    { id: 'b', type: 'ModelArtifact', elementType: 'Class', elementId: 'db:table:tag', parentId: 'a' },
    { id: 'c', type: 'CodeArtifact', name: 'shop.sql' },
  ],
};

describe('anchorRecoveryToDiagram', () => {
  it('gives the root model artifact the diagram id and leaves the rest as it is', () => {
    const { artifacts } = anchorRecoveryToDiagram(trace, 'diagram-1') as typeof trace;
    expect(artifacts[0].elementId).toBe('diagram-1');
    expect(artifacts[1]).toEqual(trace.artifacts[1]);
    expect(artifacts[2]).toEqual(trace.artifacts[2]);
  });

  it('returns what is not a trace unchanged', () => {
    expect(anchorRecoveryToDiagram(undefined, 'd')).toBeUndefined();
  });
});
