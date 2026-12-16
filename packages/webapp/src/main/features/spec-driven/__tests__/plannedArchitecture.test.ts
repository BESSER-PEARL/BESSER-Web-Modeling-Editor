/**
 * The Component diagram a run planned joins the project as soon as it is planned, once, never over a diagram the user
 * drew: it takes an empty tab or a new one. A later run's version is offered, not loaded.
 */
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadProjectThunk, workspaceReducer } from '../../../app/store/workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  getProjectGitHubLink,
  hasUnsyncedModelChanges,
  modelContentFingerprint,
  modelFingerprint,
  setProjectGitHubLink,
} from '../../../shared/services/storage/projectGitHubLink';
import {
  projectHoldsRunResult,
  projectHoldsRunSeed,
  recordRunResult,
  recordRunSeedModel,
  withoutPlannedDiagrams,
} from '../../../shared/services/storage/specDrivenRunRecords';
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
const nameOf = (of: BesserProject) =>
  (of.diagrams.ComponentDiagram[0].model as unknown as ReturnType<typeof model>).nodes[0].data.name;
const add = (store: Awaited<ReturnType<typeof openProject>>, what = plan, sent: typeof planned | null = planned) =>
  store.dispatch(addPlannedDiagram(project.id, RUN_ID, what, sent) as never);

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

describe('adding it while the run goes on', () => {
  it('stores it and shows it in the open project without moving the user or fetching anything', async () => {
    const store = await openProject();
    const revision = store.getState().workspace.editorRevision;
    await add(store);
    expect(get).not.toHaveBeenCalled();
    expect(ids(stored())).toEqual(['plan']);
    const { workspace } = store.getState();
    expect(ids(workspace.project!)).toEqual(['plan']);
    expect(workspace.activeDiagramType).toBe('ClassDiagram');
    expect(workspace.editorRevision).toBe(revision);
  });

  it('leaves an empty Component tab on the canvas alone and goes beside it', async () => {
    project.currentDiagramType = 'ComponentDiagram';
    const onScreen = project.diagrams.ComponentDiagram[0].id;
    const store = await openProject();
    const revision = store.getState().workspace.editorRevision;
    await add(store);
    expect(ids(stored())).toEqual([onScreen, 'plan']);
    expect(store.getState().workspace.activeDiagram?.id).toBe(onScreen);
    expect(store.getState().workspace.editorRevision).toBe(revision);
  });

  it('adds it once: a replay, the end of the run and a second tab change nothing', async () => {
    const store = await openProject();
    const otherTab = await openProject();
    await Promise.all([add(store), add(otherTab)]);
    await add(store, { ...plan, url: '/x' } as PlannedArchitecture, null);
    expect(ids(stored())).toEqual(['plan']);
    expect(get).not.toHaveBeenCalled();
  });

  it('keeps the edits the user made to it during the run', async () => {
    const store = await openProject();
    await add(store);
    const edited = stored();
    edited.diagrams.ComponentDiagram[0].model = model('My edit') as never;
    ProjectStorageRepository.saveProject(edited);
    await add(store);
    expect(nameOf(stored())).toBe('My edit');
  });

  it('does not bring back one the user deleted, which the card offers instead', async () => {
    project.diagrams.ComponentDiagram = [diagram('mine', 'My own')];
    const store = await openProject();
    await add(store);
    const without = stored();
    without.diagrams.ComponentDiagram = without.diagrams.ComponentDiagram.filter((d) => d.id !== 'plan');
    ProjectStorageRepository.saveProject(without);
    await add(store);
    await add(store, plan, null);
    expect(ids(stored())).toEqual(['mine']);
    expect(plannedDiagramState(plan, stored())).toBe('add');
  });

  it('never puts in a changed version of the diagram unasked', async () => {
    project.diagrams.ComponentDiagram = [diagram('plan', 'Mine now', 'run-0')];
    const store = await openProject();
    await add(store, { ...plan, status: 'updated', replaces: 'run-0' });
    expect(nameOf(stored())).toBe('Mine now');
  });

  it('reaches the run’s project when another one is open, which stays the open one', async () => {
    ProjectStorageRepository.saveProject(project);
    const other = createDefaultProject('Other', '', 'me');
    ProjectStorageRepository.saveProject(other);
    const store = configureStore({ reducer: { workspace: workspaceReducer } });
    await store.dispatch(loadProjectThunk(other.id));
    await add(store);
    expect(ids(stored())).toEqual(['plan']);
    expect(store.getState().workspace.project!.id).toBe(other.id);
    expect(ids(store.getState().workspace.project!)).not.toContain('plan');
    expect(ProjectStorageRepository.getLatestProjectId()).toBe(other.id);
  });

  it('fetches it at the end of a run whose early event never came', async () => {
    const store = await openProject();
    await add(store, plan, null);
    expect(get.mock.calls[0][0]).toBe(`/spec-driven/download/${RUN_ID}/architecture`);
    expect(ids(stored())).toEqual(['plan']);
  });

  it('leaves the project alone when it cannot be fetched, and tries again later', async () => {
    const store = await openProject();
    get.mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = ids(stored());
    await add(store, plan, null);
    expect(ids(stored())).toEqual(before);
    await add(store, plan, null);
    expect(ids(stored())).toEqual(['plan']);
  });
});

describe('the run’s class model is compared without it', () => {
  const withClass = (of: BesserProject, name: string) => {
    of.diagrams.ClassDiagram[0].model = { version: '4.0.0', type: 'ClassDiagram', edges: [], assessments: {},
      nodes: [{ id: 'c1', type: 'class', position: { x: 0, y: 0 }, data: { name, attributes: [], methods: [] } }] } as never;
    return of;
  };
  const start = (of: BesserProject) => recordRunSeedModel(RUN_ID, modelFingerprint(of), {
    content: modelContentFingerprint(of), withoutPlan: modelFingerprint(withoutPlannedDiagrams(of)) });
  const save = (change: (of: BesserProject) => void) => {
    const of = stored();
    change(of);
    ProjectStorageRepository.saveProject(of);
  };

  it('adding, editing and deleting the planned diagram are no change to the model; a class edit is', async () => {
    withClass(project, 'Book');
    const store = await openProject();
    start(stored());
    await add(store);
    expect(projectHoldsRunSeed(RUN_ID, stored())).toBe(true);
    save((of) => { of.diagrams.ComponentDiagram[0].model = model('My edit') as never; });
    expect(projectHoldsRunSeed(RUN_ID, stored())).toBe(true);
    save((of) => { of.diagrams.ComponentDiagram = [diagram('empty', 'x')].map((d) => ({ ...d, model: { ...model('x'), nodes: [] } as never })); });
    expect(projectHoldsRunSeed(RUN_ID, stored())).toBe(true);
    save((of) => { of.diagrams.ComponentDiagram = [diagram('mine', 'Drawn by the user')]; });
    expect(projectHoldsRunSeed(RUN_ID, stored())).toBe(false);
    save((of) => { of.diagrams.ComponentDiagram = []; withClass(of, 'Loan'); });
    expect(projectHoldsRunSeed(RUN_ID, stored())).toBe(false);
  });

  it('a project that took the run’s model still holds it after the planned diagram changed', async () => {
    withClass(project, 'Book');
    const store = await openProject();
    await add(store);
    recordRunResult(RUN_ID, stored());
    save((of) => { of.diagrams.ComponentDiagram[0].model = model('My edit') as never; });
    expect(projectHoldsRunResult(RUN_ID, stored())).toBe(true);
    save((of) => { withClass(of, 'Loan'); });
    expect(projectHoldsRunResult(RUN_ID, stored())).toBe(false);
  });

  it('counts as not saved to a linked repository, also while the link still settles after a pull', async () => {
    withClass(project, 'Book');
    const store = await openProject();
    setProjectGitHubLink(project.id, { owner: 'me', repo: 'shop', branch: 'main', baselinePending: true });
    await add(store);
    const link = getProjectGitHubLink(project.id)!;
    expect(link.baselinePending).toBeUndefined();
    expect(hasUnsyncedModelChanges(stored(), link)).toBe(true);
  });
});
