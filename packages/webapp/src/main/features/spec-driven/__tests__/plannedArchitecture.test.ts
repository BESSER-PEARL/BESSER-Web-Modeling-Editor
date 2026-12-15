/**
 * The Component diagram a run planned joins the project when the run ends, never over a diagram the user drew:
 * it takes an empty tab or a new one. A later run's version is offered, not loaded.
 */
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadProjectThunk, workspaceReducer } from '../../../app/store/workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { modelFingerprint } from '../../../shared/services/storage/projectGitHubLink';
import { projectHoldsRunSeed, recordRunSeedModel } from '../../../shared/services/storage/specDrivenRunRecords';
import { MAX_DIAGRAMS_PER_TYPE, createDefaultProject, type BesserProject, type ProjectDiagram } from '../../../shared/types/project';
import { buildProjectPayloadForBackend } from '../../../shared/utils/projectExportUtils';
import { ComponentDiagramLimitError, addPlannedDiagram, plannedDiagramState, withPlannedDiagram } from '../plannedArchitecture';
import { isPlannedArchitecture, type PlannedArchitecture } from '../types';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/api/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../shared/api/api-client')>();
  return { ...actual, apiClient: { get } };
});

const RUN_ID = 'd'.repeat(32);
const model = (name: string) => ({
  version: '4.0.0', type: 'ComponentDiagram', edges: [], assessments: {},
  nodes: [{ id: `n-${name}`, type: 'component', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name } }],
});
const diagram = (id: string, name: string, plannedBy?: string) =>
  ({ id, title: id, model: model(name), lastUpdate: '', ...(plannedBy ? { plannedBy } : {}) }) as unknown as ProjectDiagram;
const planned = { id: 'plan', title: 'Planned architecture', model: model('FastAPI backend'), plannedBy: 'run-1' };
const plan: PlannedArchitecture = { status: 'planned', components: ['FastAPI backend'], diagramId: 'plan', plannedBy: 'run-1', replaces: null };

let project: BesserProject;
const stored = () => ProjectStorageRepository.loadProject(project.id)!;
const ids = (of: BesserProject) => of.diagrams.ComponentDiagram.map((d) => d.id);

async function openProject() {
  ProjectStorageRepository.saveProject(project);
  const store = configureStore({ reducer: { workspace: workspaceReducer } });
  await store.dispatch(loadProjectThunk(project.id));
  return store;
}
const add = (store: Awaited<ReturnType<typeof openProject>>, what = plan) =>
  store.dispatch(addPlannedDiagram(project.id, RUN_ID, what) as never);

beforeEach(() => {
  localStorage.clear();
  get.mockReset();
  get.mockResolvedValue({ run_id: RUN_ID, diagram: planned });
  project = createDefaultProject('Shop', '', 'me');
});

describe('where a planned diagram goes', () => {
  it('takes the empty tab of a new project', () => {
    const updated = withPlannedDiagram(project, planned);
    expect(ids(updated)).toEqual(['plan']);
    expect(updated.diagrams.ComponentDiagram[0].plannedBy).toBe('run-1');
  });

  it('is added beside a diagram the user drew, and its tab is the one that opens', () => {
    project.diagrams.ComponentDiagram = [diagram('mine', 'My own')];
    const updated = withPlannedDiagram(project, planned);
    expect(ids(updated)).toEqual(['mine', 'plan']);
    expect(updated.diagrams.ComponentDiagram[0]).toEqual(project.diagrams.ComponentDiagram[0]);
    expect(updated.currentDiagramIndices.ComponentDiagram).toBe(1);
  });

  it('replaces only its own earlier version', () => {
    project.diagrams.ComponentDiagram = [diagram('mine', 'My own'), diagram('plan', 'Old', 'run-0')];
    const updated = withPlannedDiagram(project, planned);
    expect(ids(updated)).toEqual(['mine', 'plan']);
    expect((updated.diagrams.ComponentDiagram[1].model as unknown as ReturnType<typeof model>).nodes[0].data.name).toBe('FastAPI backend');
  });

  it('says so when the project can hold no other Component diagram', () => {
    project.diagrams.ComponentDiagram = Array.from({ length: MAX_DIAGRAMS_PER_TYPE }, (_, i) => diagram(`d${i}`, `D${i}`));
    expect(() => withPlannedDiagram(project, planned)).toThrow(ComponentDiagramLimitError);
  });

  it('shows Component diagrams when the project hides them', () => {
    project.settings.perspectives = { ...project.settings.perspectives, ComponentDiagram: false };
    expect(withPlannedDiagram(project, planned).settings.perspectives.ComponentDiagram).toBe(true);
  });
});

describe('what the run card offers', () => {
  const update: PlannedArchitecture = { ...plan, status: 'updated', plannedBy: 'run-2', replaces: 'run-1' };

  it('follows the diagram the project holds', () => {
    expect(plannedDiagramState(plan, project)).toBe('add');
    expect(plannedDiagramState(update, withPlannedDiagram(project, planned))).toBe('update');
    expect(plannedDiagramState(plan, withPlannedDiagram(project, planned))).toBe('held');
    expect(plannedDiagramState({ status: 'failed', components: [] }, project)).toBe('none');
  });

  it('never offers an older run’s version over a newer one', () => {
    const newer = withPlannedDiagram(project, { ...planned, plannedBy: 'run-3' });
    expect(plannedDiagramState(update, newer)).toBe('held');
    expect(plannedDiagramState(plan, newer)).toBe('held');
  });

  it('reads only a plan it can show', () => {
    expect(isPlannedArchitecture(plan)).toBe(true);
    for (const value of [null, undefined, 'x', { status: 'planned' }, { status: 'other', components: [] }, { status: 'planned', components: [1] }]) {
      expect(isPlannedArchitecture(value)).toBe(false);
    }
  });
});

describe('the next run', () => {
  it('receives the diagram with the mark it is recognised by', () => {
    const payload = buildProjectPayloadForBackend(withPlannedDiagram(project, planned)) as unknown as BesserProject;
    expect(payload.diagrams.ComponentDiagram[0]).toMatchObject({ id: 'plan', plannedBy: 'run-1' });
  });
});

describe('adding it when the run ends', () => {
  it('stores it and shows it in the open project without moving the user', async () => {
    const store = await openProject();
    const revision = store.getState().workspace.editorRevision;
    await add(store);
    expect(get.mock.calls[0][0]).toBe(`/spec-driven/download/${RUN_ID}/architecture`);
    expect(ids(stored())).toEqual(['plan']);
    const { workspace } = store.getState();
    expect(ids(workspace.project!)).toEqual(['plan']);
    expect(workspace.activeDiagramType).toBe('ClassDiagram');
    expect(workspace.editorRevision).toBe(revision);
  });

  it('redraws the canvas when the empty tab it takes is on screen', async () => {
    project.currentDiagramType = 'ComponentDiagram';
    const store = await openProject();
    const revision = store.getState().workspace.editorRevision;
    await add(store);
    expect(store.getState().workspace.activeDiagram?.id).toBe('plan');
    expect(store.getState().workspace.editorRevision).toBe(revision + 1);
  });

  it('adds it once when the end of the run is replayed', async () => {
    project.diagrams.ComponentDiagram = [diagram('mine', 'My own')];
    const store = await openProject();
    await add(store);
    await add(store);
    expect(ids(stored())).toEqual(['mine', 'plan']);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('is not an edit by the user: the run’s class model is still offered without a warning', async () => {
    const store = await openProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(stored()));
    await add(store);
    expect(projectHoldsRunSeed(RUN_ID, stored())).toBe(true);
  });

  it('leaves the project alone when the diagram cannot be fetched', async () => {
    const store = await openProject();
    get.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = ids(stored());
    await add(store);
    expect(ids(stored())).toEqual(before);
    expect(plannedDiagramState(plan, stored())).toBe('add');
  });
});
