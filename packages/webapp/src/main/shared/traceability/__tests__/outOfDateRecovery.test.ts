import { describe, expect, it } from 'vitest';
import { indexTrace, outOfDate } from '../traceQueries';
import type { TraceFile } from '../../types/traceability';

const T0 = '2026-01-01T00:00:00.000Z';
const EDIT = '2026-01-02T00:00:00.000Z';
const GENERATED = '2026-01-03T00:00:00.000Z';

const recovered = (): TraceFile => ({
  schemaVersion: 6,
  projectId: 'p',
  actors: [{ id: 'a1', type: 'Person', name: 'user', timestamp: T0 }],
  tools: [{ id: 't1', type: 'ModelGenerator', name: 'db_to_buml', version: '1', timestamp: T0 }],
  artifacts: [
    { id: 'file', type: 'CodeArtifact', name: 'shop.sql', path: 'shop.sql', contentHash: 'a'.repeat(64), content: 'x', timestamp: T0 },
    { id: 'diagram', type: 'ModelArtifact', name: 'Shop', elementId: 'd', elementType: 'ClassDiagram', timestamp: T0 },
    { id: 'product', type: 'ModelArtifact', name: 'Product', elementId: 'db:table:product', elementType: 'Class', parentId: 'diagram', timestamp: T0 },
  ],
  operations: [{
    id: 'op', type: 'ModelExtraction', status: 'SUCCEEDED', startedAt: T0, endedAt: T0, performedBy: ['a1'],
    toolCalls: [{ id: 'c', toolId: 't1', sequenceNumber: 0, status: 'SUCCEEDED', startedAt: T0, logs: [] }],
    reads: ['file'], writes: ['product'],
  }],
  traceLinks: [{ id: 'l0', sourceId: 'file', targetId: 'product', operationId: 'op', timestamp: T0, evidence: [] }],
} as unknown as TraceFile);

const edited = (trace: TraceFile): TraceFile => ({
  ...trace,
  operations: [...trace.operations, {
    id: 'edit', type: 'ModelingSession', status: 'SUCCEEDED', startedAt: EDIT, endedAt: EDIT, performedBy: ['a1'], toolCalls: [], reads: [], writes: [],
    changes: [{ id: 'ch', kind: 'UPDATED', artifactId: 'product', feature: 'name', oldValue: 'region', newValue: 'location', timestamp: EDIT }],
  }],
} as unknown as TraceFile);

const generated = (trace: TraceFile): TraceFile => ({
  ...trace,
  artifacts: [...trace.artifacts, { id: 'sql', type: 'CodeArtifact', name: 'tables.sql', path: 'tables.sql', contentHash: 'b'.repeat(64), content: 'y', timestamp: GENERATED }],
  operations: [...trace.operations, {
    id: 'gen', type: 'CodeGeneration', status: 'SUCCEEDED', startedAt: GENERATED, endedAt: GENERATED, performedBy: ['a1'], toolCalls: [], reads: ['diagram'], writes: ['sql'],
  }],
  traceLinks: [...trace.traceLinks, { id: 'l1', sourceId: 'diagram', targetId: 'sql', operationId: 'gen', timestamp: GENERATED, evidence: [] }],
} as unknown as TraceFile);

const recoveryLink = (trace: TraceFile) => {
  const index = indexTrace(trace);
  return outOfDate(index, index.trace.traceLinks.find((l) => l.id === 'l0')!);
};

describe('a recovery link after the recovered model is edited', () => {
  it('holds while the model is as recovered', () => {
    expect(recoveryLink(recovered())).toEqual([]);
  });

  it('is out of date once the model is edited', () => {
    expect(recoveryLink(edited(recovered()))).toEqual(['TARGET_CHANGED']);
  });

  it('is up to date again once code was generated from the edited model', () => {
    expect(recoveryLink(generated(edited(recovered())))).toEqual([]);
  });

  it('is still out of date when the code was generated before the edit', () => {
    const early = { ...generated(recovered()) };
    const later = '2026-01-04T00:00:00.000Z';
    early.operations = [...early.operations, {
      id: 'late', type: 'ModelingSession', status: 'SUCCEEDED', startedAt: later, endedAt: later, performedBy: ['a1'], toolCalls: [], reads: [], writes: [],
      changes: [{ id: 'ch2', kind: 'UPDATED', artifactId: 'product', feature: 'name', oldValue: 'region', newValue: 'location', timestamp: later }],
    } as never];
    expect(recoveryLink(early)).toEqual(['TARGET_CHANGED']);
  });
});
