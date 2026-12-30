import { beforeEach, describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { createProjectThunk, setSourceImportThunk, workspaceReducer } from '../workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { flushTraceSaves, loadProjectTrace } from '../../../shared/traceability/traceStore';
import type { SourceImportReport } from '../../../shared/types/project';

const report: SourceImportReport = {
  source: 'database',
  kind: 'ddl',
  dialect: 'mysql',
  name: 'shop.sql',
  importedAt: '2026-12-05T10:00:00.000Z',
  deviations: [{ code: 'view', message: 'not mapped', object: 'vip_customer', line: 58, limit: 'model' }],
};

describe('setSourceImportThunk', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps the import report with the project, in the store and in storage', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    await store.dispatch(setSourceImportThunk({ report })).unwrap();

    const project = store.getState().workspace.project;
    expect(project?.sourceImport).toEqual(report);
    expect(ProjectStorageRepository.loadProject(project!.id)?.sourceImport).toEqual(report);
  });
});

const T = '2026-12-06T10:00:00.000Z';
const recoveryTrace = {
  schemaVersion: 6,
  projectId: 'ignored',
  actors: [{ id: 'actor1', type: 'Person', name: 'user', timestamp: T }],
  tools: [{ id: 'tool1', type: 'ModelGenerator', name: 'db_to_buml', version: '1', timestamp: T }],
  artifacts: [
    { id: 'src1', type: 'CodeArtifact', name: 'customer', path: 'shop.sql', contentHash: 'a'.repeat(64), content: 'CREATE TABLE customer', timestamp: T },
    { id: 'mod1', type: 'ModelArtifact', name: 'customer', elementId: 'db:table:customer', elementType: 'Class', timestamp: T },
  ],
  operations: [{
    id: 'op1', type: 'ModelExtraction', status: 'SUCCEEDED', startedAt: T, endedAt: T, performedBy: ['actor1'],
    toolCalls: [{ id: 'call1', toolId: 'tool1', sequenceNumber: 0, status: 'SUCCEEDED', startedAt: T, logs: [] }],
    reads: ['src1'], writes: ['mod1'],
  }],
  traceLinks: [{
    id: 'link1', sourceId: 'src1', targetId: 'mod1', operationId: 'op1', timestamp: T,
    evidence: [{ id: 'ev1', type: 'RuleEvidence', rule: 'db_to_buml:table->class', timestamp: T }],
  }],
};

describe('setSourceImportThunk with the trace of the recovery', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('turns trace recording on when given the trace, and starts the project trace with the recovery', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    await store.dispatch(setSourceImportThunk({ report, trace: recoveryTrace })).unwrap();
    await flushTraceSaves();

    const project = store.getState().workspace.project!;
    expect(project.settings?.traceabilityEnabled).toBe(true);
    expect(ProjectStorageRepository.loadProject(project.id)?.settings?.traceabilityEnabled).toBe(true);
    const trace = await loadProjectTrace(project.id);
    expect(trace.operations.map((operation) => operation.type)).toEqual(['ModelExtraction']);
    expect(trace.traceLinks).toHaveLength(1);
  });

  it('leaves recording off when the import has no trace', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    await store.dispatch(setSourceImportThunk({ report })).unwrap();
    expect(store.getState().workspace.project?.settings?.traceabilityEnabled).not.toBe(true);
  });
});
