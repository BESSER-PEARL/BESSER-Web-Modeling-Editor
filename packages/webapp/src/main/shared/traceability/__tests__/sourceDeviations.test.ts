import { describe, expect, it } from 'vitest';
import { indexTrace } from '../traceQueries';
import { isRecoverySource } from '../sourceDeviations';
import type { TraceFile } from '../../types/traceability';

const T = '2026-01-01T00:00:00.000Z';
const code = (id: string, name: string, extra: object) => ({
  id, type: 'CodeArtifact', name, path: 'shop.sql', contentHash: 'a'.repeat(64), content: name, timestamp: T, ...extra,
});
const trace = {
  schemaVersion: 6,
  projectId: 'p',
  actors: [{ id: 'a1', type: 'Person', name: 'user', timestamp: T }],
  tools: [{ id: 't1', type: 'ModelGenerator', name: 'db_to_buml', version: '1', timestamp: T }],
  artifacts: [
    code('file', 'shop.sql', {}),
    code('table', 'customer', { parentId: 'file', startLine: 4, endLine: 10 }),
    code('column', 'email', { parentId: 'table', startLine: 6, endLine: 6 }),
    code('index', 'idx', { parentId: 'table', startLine: 9, endLine: 9 }),
    { id: 'm1', type: 'ModelArtifact', name: 'customer', elementId: 'db:table:customer', elementType: 'Class', timestamp: T },
    { id: 'm2', type: 'ModelArtifact', name: 'email', elementId: 'db:column:customer:email', elementType: 'Property', timestamp: T },
  ],
  operations: [{
    id: 'op', type: 'ModelExtraction', status: 'SUCCEEDED', startedAt: T, endedAt: T, performedBy: ['a1'],
    toolCalls: [{ id: 'c', toolId: 't1', sequenceNumber: 0, status: 'SUCCEEDED', startedAt: T, logs: [] }],
    reads: ['file', 'table', 'column', 'index'], writes: ['m1', 'm2'],
  }],
  traceLinks: ['table:m1', 'column:m2'].map((pair, i) => {
    const [sourceId, targetId] = pair.split(':');
    return { id: `l${i}`, sourceId, targetId, operationId: 'op', timestamp: T, evidence: [{ id: `e${i}`, type: 'RuleEvidence', rule: 'r', timestamp: T }] };
  }),
} as unknown as TraceFile;

describe('isRecoverySource', () => {
  const index = indexTrace(trace);

  it('knows which artifact a model was recovered from', () => {
    expect(isRecoverySource(index, index.artifacts.get('file')!)).toBe(true);
    expect(isRecoverySource(index, index.artifacts.get('table')!)).toBe(false);
  });
});
