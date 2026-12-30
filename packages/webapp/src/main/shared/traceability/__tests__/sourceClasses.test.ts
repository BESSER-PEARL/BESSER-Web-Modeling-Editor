import { describe, expect, it } from 'vitest';
import { indexTrace } from '../traceQueries';
import { hasSourceFragments, sourceViewOf } from '../sourceClasses';
import type { TraceFile } from '../../types/traceability';

const T = '2026-01-01T00:00:00.000Z';
const code = (id: string, name: string, extra: object) => ({
  id, type: 'CodeArtifact', name, path: 'shop.sql', contentHash: 'a'.repeat(64), timestamp: T, ...extra,
});
const model = (id: string, name: string, elementType: string) => ({
  id, type: 'ModelArtifact', name, elementId: `db:${id}`, elementType, timestamp: T,
});
const trace = {
  schemaVersion: 6,
  projectId: 'p',
  actors: [{ id: 'a1', type: 'Person', name: 'user', timestamp: T }],
  tools: [{ id: 't1', type: 'ModelGenerator', name: 'db_to_buml', version: '1', timestamp: T }],
  artifacts: [
    code('file', 'shop.sql', { content: 'a\nCREATE TABLE b (\n  id INT\n);\nc' }),
    code('table', 'b', { parentId: 'file', startLine: 2, endLine: 4 }),
    code('col', 'id', { parentId: 'table', startLine: 3, endLine: 3 }),
    model('m1', 'b', 'Class'),
    model('m2', 'id', 'Property'),
  ],
  operations: [{
    id: 'op', type: 'ModelExtraction', status: 'SUCCEEDED', startedAt: T, endedAt: T, performedBy: ['a1'],
    toolCalls: [{ id: 'c', toolId: 't1', sequenceNumber: 0, status: 'SUCCEEDED', startedAt: T, logs: [] }],
    reads: ['file', 'table', 'col'], writes: ['m1', 'm2'],
  }],
  traceLinks: [['table', 'm1'], ['col', 'm2']].map(([sourceId, targetId], i) => ({
    id: `l${i}`, sourceId, targetId, operationId: 'op', timestamp: T,
    evidence: [{ id: `e${i}`, type: 'RuleEvidence', rule: 'r', timestamp: T }],
  })),
} as unknown as TraceFile;

describe('sourceViewOf', () => {
  it('shows the table block for a picked table, a picked class or a picked column', () => {
    const index = indexTrace(trace);
    for (const id of ['table', 'm1']) {
      const view = sourceViewOf(index, id)!;
      expect(view.block.id).toBe('table');
      expect(view.focus.id).toBe('table');
      expect(view.lines).toEqual(['CREATE TABLE b (', '  id INT', ');']);
    }
    const column = sourceViewOf(index, 'col')!;
    expect(column.block.id).toBe('table');
    expect(column.focus.id).toBe('col');
    expect(sourceViewOf(index, 'm2')!.focus.id).toBe('col');
  });

  it('has nothing for the file itself or an unknown id', () => {
    const index = indexTrace(trace);
    expect(sourceViewOf(index, 'file')).toBeNull();
    expect(sourceViewOf(index, undefined)).toBeNull();
  });

  it('has nothing for a trace without a recovery source', () => {
    const generated = { ...trace, operations: [{ ...trace.operations[0], type: 'CodeGeneration' }] } as unknown as TraceFile;
    expect(hasSourceFragments(indexTrace(generated))).toBe(false);
    expect(sourceViewOf(indexTrace(generated), 'table')).toBeNull();
    expect(hasSourceFragments(indexTrace(trace))).toBe(true);
  });
});
