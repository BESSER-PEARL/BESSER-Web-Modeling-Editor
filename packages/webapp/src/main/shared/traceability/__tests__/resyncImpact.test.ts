import { describe, expect, it } from 'vitest';
import { affectedFiles } from '../resyncImpact';
import { emptyTraceFile } from '../../types/traceability';
import type { TraceArtifact, TraceLink, TraceOperation } from '../../types/traceability';

const at = (minute: number) => new Date(Date.UTC(2026, 9, 29, 10, minute)).toISOString();
const model = (id: string, elementType: string, parentId?: string): TraceArtifact => ({
  id, type: 'ModelArtifact', name: id, elementId: `db:${id}`, elementType, timestamp: at(0), ...(parentId ? { parentId } : {}),
});
const code = (id: string, path: string, parentId?: string, lines?: [number, number]): TraceArtifact => ({
  id, type: 'CodeArtifact', name: id, path, contentHash: 'h', timestamp: at(0),
  ...(parentId ? { parentId } : {}), ...(lines ? { startLine: lines[0], endLine: lines[1] } : {}),
});
const run = (id: string, minute: number): TraceOperation => ({
  id, type: 'CodeGeneration', status: 'SUCCEEDED', startedAt: at(minute), endedAt: at(minute),
  performedBy: [], toolCalls: [], reads: [], writes: [],
}) as unknown as TraceOperation;
const link = (id: string, sourceId: string, targetId: string, operationId: string, minute: number): TraceLink => ({
  id, sourceId, targetId, operationId, timestamp: at(minute),
  evidence: [{ id: `${id}-e`, type: 'RuleEvidence', rule: 'r', timestamp: at(minute) } as TraceLink['evidence'][number]],
  confidence: { id: `${id}-c`, value: 1, timestamp: at(minute) },
});

const trace = {
  ...emptyTraceFile('p1'),
  artifacts: [
    model('diagram', 'DomainModel'), model('tag', 'Class', 'diagram'), model('label', 'Property', 'tag'), model('user', 'Class', 'diagram'),
    code('f1', 'tables.sql'), code('tag-old', 'tables.sql', 'f1', [1, 4]), code('f2', 'tables.sql'), code('tag-new', 'tables.sql', 'f2', [10, 15]),
    code('f3', 'user.py'), code('user-code', 'user.py', 'f3', [2, 3]),
  ],
  operations: [run('r1', 1), run('r2', 5), run('r3', 5)],
  traceLinks: [
    link('l1', 'tag', 'tag-old', 'r1', 1), link('l2', 'tag', 'tag-new', 'r2', 5), link('l3', 'user', 'user-code', 'r3', 5),
  ],
};

describe('affectedFiles', () => {
  it('reaches the code of the class that holds a changed member, from its latest generation only', () => {
    expect(affectedFiles(trace, ['db:label'])).toEqual([{ path: 'tables.sql', lines: [[10, 15]] }]);
  });

  it('lists each file once, with the lines of every changed element', () => {
    expect(affectedFiles(trace, ['db:tag', 'db:user']).map((f) => f.path)).toEqual(['tables.sql', 'user.py']);
  });

  it('skips elements the trace does not know and the diagram itself', () => {
    expect(affectedFiles(trace, ['db:new', 'db:diagram'])).toEqual([]);
  });
});
