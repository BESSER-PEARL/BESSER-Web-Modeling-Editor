import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { createProjectThunk, PIPELINE_DIAGRAM_TITLE, refreshApplicationViewThunk, setSourceImportThunk, workspaceReducer } from '../workspaceSlice';
import * as reverse from '../../../shared/api/reverse';
import { applicationViewRequest } from '../../../shared/utils/applicationViewRequest';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { flushTraceSaves, loadProjectTrace } from '../../../shared/traceability/traceStore';
import type { ProjectDiagram, SourceImportReport } from '../../../shared/types/project';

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

describe('setSourceImportThunk with the component diagram of the database', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('writes it into the project’s Component diagram, in the store and in storage', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    const components = {
      version: '4.0.0', type: 'ComponentDiagram', edges: [],
      nodes: [{ id: 'db:component:database', type: 'componentSubsystem', data: { name: 'shop' } }],
    };
    await store.dispatch(setSourceImportThunk({ report, components })).unwrap();

    const project = store.getState().workspace.project!;
    expect((project.diagrams.ComponentDiagram[0].model as any).nodes[0].id).toBe('db:component:database');
    const saved = ProjectStorageRepository.loadProject(project.id)!;
    expect((saved.diagrams.ComponentDiagram[0].model as any).nodes[0].id).toBe('db:component:database');
  });
});

describe('setSourceImportThunk with the pipeline diagram (View A)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const pipeline = (status: string) => ({
    version: '4.0.0', type: 'ComponentDiagram', edges: [],
    nodes: [{ id: 'component:pipeline:importer', type: 'component', data: { name: 'Importer', stereotype: status } }],
  });
  const importerOf = (diagram: ProjectDiagram) => (diagram.model as any).nodes[0];

  it('puts it in a second Component diagram and leaves the application view and the open diagram alone', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    const components = { version: '4.0.0', type: 'ComponentDiagram', edges: [], nodes: [{ id: 'db:component:database', type: 'componentSubsystem', data: { name: 'shop' } }] };
    await store.dispatch(setSourceImportThunk({ report, components, pipeline: pipeline('compatible') })).unwrap();

    const project = store.getState().workspace.project!;
    expect(project.diagrams.ComponentDiagram.map((diagram) => diagram.title)).toEqual([expect.any(String), PIPELINE_DIAGRAM_TITLE]);
    expect((project.diagrams.ComponentDiagram[0].model as any).nodes[0].id).toBe('db:component:database');
    expect(importerOf(project.diagrams.ComponentDiagram[1]).id).toBe('component:pipeline:importer');
    expect(project.currentDiagramIndices.ComponentDiagram ?? 0).toBe(0);
    const saved = ProjectStorageRepository.loadProject(project.id)!;
    expect(importerOf(saved.diagrams.ComponentDiagram[1]).id).toBe('component:pipeline:importer');
    expect(saved.currentDiagramIndices.ComponentDiagram ?? 0).toBe(0);
  });

  it('takes the new statuses on a second read, in the same diagram', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    await store.dispatch(setSourceImportThunk({ report, pipeline: pipeline('compatible') })).unwrap();
    await store.dispatch(setSourceImportThunk({ report, pipeline: pipeline('requires update') })).unwrap();
    const project = store.getState().workspace.project!;
    expect(project.diagrams.ComponentDiagram).toHaveLength(2);
    expect(importerOf(project.diagrams.ComponentDiagram[1]).data.stereotype).toBe('requires update');
    const saved = ProjectStorageRepository.loadProject(project.id)!;
    expect(importerOf(saved.diagrams.ComponentDiagram[1]).data.stereotype).toBe('requires update');
  });
});

describe('refreshApplicationViewThunk', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const importedProject = async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    await store.dispatch(setSourceImportThunk({ report })).unwrap();
    return store;
  };

  it('does nothing for a project that was not imported', async () => {
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(createProjectThunk({ name: 'Shop', description: '', owner: 'test' })).unwrap();
    const calls = vi.spyOn(reverse, 'applicationView');
    expect(await store.dispatch(refreshApplicationViewThunk({ generator: 'sql' })).unwrap()).toBeUndefined();
    expect(calls).not.toHaveBeenCalled();
  });

  it('does nothing for a generator that reads another diagram', async () => {
    const store = await importedProject();
    const calls = vi.spyOn(reverse, 'applicationView');
    expect(await store.dispatch(refreshApplicationViewThunk({ generator: 'qiskit' })).unwrap()).toBeUndefined();
    expect(calls).not.toHaveBeenCalled();
  });

  it('sends every generator that ran, keeps them with the report and puts the view in the first Component diagram', async () => {
    const store = await importedProject();
    const view = { nodes: [{ id: 'db:component:database', type: 'component', data: { name: 'shop (1 table)' } }], edges: [] };
    const call = vi.spyOn(reverse, 'applicationView').mockResolvedValue({ componentDiagram: view, comparison: null } as never);
    await store.dispatch(refreshApplicationViewThunk({ generator: 'sql' })).unwrap();
    await store.dispatch(refreshApplicationViewThunk({ generator: 'backend' })).unwrap();
    await store.dispatch(refreshApplicationViewThunk({ generator: 'sql' })).unwrap();

    const sent = call.mock.calls.map(([body]) => body.generated);
    expect(sent).toEqual([['sql'], ['sql', 'backend'], ['backend', 'sql']]);
    expect(call.mock.calls[0][0]).toMatchObject({ dialect: 'mysql', source: 'sql_file' });
    const project = store.getState().workspace.project!;
    expect(project.sourceImport?.generatedWith).toEqual(['backend', 'sql']);
    expect(ProjectStorageRepository.loadProject(project.id)?.sourceImport?.generatedWith).toEqual(['backend', 'sql']);
    expect((project.diagrams.ComponentDiagram[0].model as unknown as { nodes: { id: string }[] }).nodes.map((n) => n.id)).toContain('db:component:database');
  });

  it('forgets every earlier run when asked for the imported database alone', async () => {
    const store = await importedProject();
    const view = { nodes: [{ id: 'db:component:database', type: 'component', data: { name: 'shop (1 table)' } }], edges: [] };
    const call = vi.spyOn(reverse, 'applicationView').mockResolvedValue({ componentDiagram: view, comparison: null } as never);
    await store.dispatch(refreshApplicationViewThunk({ generator: 'backend' })).unwrap();
    await store.dispatch(refreshApplicationViewThunk({ generator: null })).unwrap();
    await store.dispatch(refreshApplicationViewThunk({ generator: 'sql' })).unwrap();

    expect(call.mock.calls.map(([body]) => body.generated)).toEqual([['backend'], [], ['sql']]);
    expect(store.getState().workspace.project!.sourceImport?.generatedWith).toEqual(['sql']);
  });

  it('sends what the pipeline lost and changed, read from the database box', async () => {
    const store = await importedProject();
    const project = store.getState().workspace.project!;
    const database = {
      id: 'db:component:database', type: 'component',
      data: { name: 'shop', stereotype: 'imported mysql', tags: { vendor_features: ['ENUM'], lost_features: ['CHECK x1'], transformed_features: ['TYPE x5'] } },
    };
    const request = applicationViewRequest(
      { ...project, diagrams: { ...project.diagrams, ComponentDiagram: [{ ...project.diagrams.ComponentDiagram[0], model: { nodes: [database], edges: [] } as never }] } },
      'sql', PIPELINE_DIAGRAM_TITLE,
    );
    expect(request).toMatchObject({ vendorFeatures: ['ENUM'], lostFeatures: ['CHECK x1'], transformedFeatures: ['TYPE x5'], views: 0 });
  });

  it('sends the generators oldest first, and a generator that runs again moves to the end', () => {
    const project = {
      diagrams: { ClassDiagram: [{ model: { nodes: [], edges: [] } }] },
      currentDiagramIndices: {}, sourceImport: { ...report, generatedWith: ['sql', 'sqlalchemy', 'django'] },
    } as never;
    expect(applicationViewRequest(project, 'sqlalchemy', PIPELINE_DIAGRAM_TITLE)?.generated).toEqual(['sql', 'django', 'sqlalchemy']);
    expect(applicationViewRequest(project, 'react', PIPELINE_DIAGRAM_TITLE)?.generated).toEqual(['sql', 'sqlalchemy', 'django', 'react']);
  });

  it('sends the views, triggers and procedures the import skipped, which a class model cannot say', () => {
    const database = {
      id: 'db:component:database', type: 'component',
      data: { name: 'shop', stereotype: 'imported mysql', tags: { skipped_constructs: ['VIEW x2', 'PROCEDURE x1'] } },
    };
    const project = {
      diagrams: { ClassDiagram: [{ model: { nodes: [], edges: [] } }], ComponentDiagram: [{ model: { nodes: [database], edges: [] } }] },
      currentDiagramIndices: {}, sourceImport: report,
    } as never;
    expect(applicationViewRequest(project, 'sql', PIPELINE_DIAGRAM_TITLE)).toMatchObject({ views: 2, triggers: 0, procedures: 1 });
  });
});
