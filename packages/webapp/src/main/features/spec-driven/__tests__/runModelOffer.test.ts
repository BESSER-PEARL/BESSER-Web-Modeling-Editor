/**
 * The model an edit run's model sync changed is offered, never loaded unasked (BESSER#845):
 * "Update my diagram" loads it only while the canvas holds the model the run started from,
 * keeps the ids and layout of what was there, and leaves the rest of the project alone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../shared/api/api-client';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  modelContentFingerprint,
  modelFingerprint,
  setProjectGitHubLink,
  setProjectGitHubPushRuns,
} from '../../../shared/services/storage/projectGitHubLink';
import {
  closeRunModelOffer,
  projectHoldsRunResult,
  readRunModelOutcome,
  readRunSeedModel,
  recordRunSeedModel,
  reopenRunModelOffer,
} from '../../../shared/services/storage/specDrivenRunRecords';
import { createDefaultProject, type BesserProject } from '../../../shared/types/project';
import { withRunClassDiagram } from '../../../shared/services/project-import/runClassDiagram';
import { runModelOfferState, takeRunModel } from '../runModelOffer';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/api/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../shared/api/api-client')>();
  return { ...actual, apiClient: { get } };
});

const RUN_ID = 'b'.repeat(32);
const BOOK_BOUNDS = { x: 300, y: 120, width: 160, height: 100 };

const classModel = (elements: Record<string, unknown>) => ({
  version: '3.0.0', type: 'ClassDiagram', size: { width: 800, height: 600 }, elements, relationships: {},
  interactive: { elements: {}, relationships: {} }, assessments: {},
});

const book = {
  id: 'cls-book', name: 'Book', type: 'Class', owner: null, bounds: BOOK_BOUNDS,
  attributes: ['attr-title'], methods: [], fillColor: '#ffcc00',
};
const title = { id: 'attr-title', name: 'title', type: 'ClassAttribute', owner: 'cls-book', bounds: { ...BOOK_BOUNDS, height: 30 } };

function libraryProject(): BesserProject {
  const project = createDefaultProject('Library', '', 'me');
  project.diagrams.ClassDiagram[0] = { ...project.diagrams.ClassDiagram[0], id: 'cd1', model: classModel({ 'cls-book': book, 'attr-title': title }) as never };
  project.assistantConversation = { turns: [{ role: 'user', content: 'add payments' }], updatedAt: '' } as never;
  ProjectStorageRepository.saveProject(project);
  return project;
}

/** What the server returns: the generation request's project, with the synced class diagram. */
const runExport = (project: BesserProject) => {
  // The server's round trip drops the colour and adds Payment next to Book.
  const { fillColor: _dropped, ...bookFromServer } = book;
  return {
    id: project.id, type: 'Project', name: project.name, createdAt: project.createdAt,
    currentDiagramIndices: { ClassDiagram: 0 },
    diagrams: {
      ClassDiagram: [{
        id: 'cd1', title: 'Class Diagram',
        model: classModel({
          'cls-book': { ...bookFromServer, stereotype: null },
          'attr-title': title,
          'cls-payment': { id: 'cls-payment', name: 'Payment', type: 'Class', owner: null, bounds: { x: 0, y: 0, width: 160, height: 100 }, attributes: [], methods: [] },
        }),
      }],
    },
  };
};

const classIds = (project: BesserProject) =>
  Object.keys((project.diagrams.ClassDiagram[0].model as { elements: object }).elements).sort();

beforeEach(() => {
  localStorage.clear();
  get.mockReset();
});

describe('runModelOfferState', () => {
  it('offers the model while the canvas holds the one the run started from', () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project), { content: modelContentFingerprint(project) });
    expect(runModelOfferState(RUN_ID, project, true)).toBe('offer');
  });

  it('warns that taking it replaces edits once the canvas changed, or when it cannot tell', () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, 'the model before an edit');
    expect(runModelOfferState(RUN_ID, project, true)).toBe('edited');
    localStorage.clear();
    expect(runModelOfferState(RUN_ID, project, true)).toBe('edited');
  });

  it('offers nothing to a project whose link pushes the run, which brings the model', () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    setProjectGitHubLink(project.id, { owner: 'me', repo: 'library', branch: 'main' });
    setProjectGitHubPushRuns(project.id, true);
    expect(runModelOfferState(RUN_ID, project, true)).toBe('none');
    // A run cut short is not pushed: its model is still offered.
    expect(runModelOfferState(RUN_ID, project, false)).toBe('offer');
  });

  it('folds the offer once the user said "Not now", until they open it again', () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    closeRunModelOffer(RUN_ID);
    expect(runModelOfferState(RUN_ID, project, true)).toBe('closed');
    reopenRunModelOffer(RUN_ID);
    expect(runModelOfferState(RUN_ID, project, true)).toBe('offer');
  });
});

describe("what became of a run's offer", () => {
  const otherRuns = () => {
    for (let i = 0; i < 25; i += 1) recordRunSeedModel(i.toString(16).padStart(32, '0'), 'another run');
  };

  it('a taken model is not offered again once later runs pushed its seed out', async () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project), { content: modelContentFingerprint(project) });
    get.mockResolvedValue({ run_id: RUN_ID, project_export: runExport(project) });
    const updated = await takeRunModel(RUN_ID, project, { replaceEdits: false });
    otherRuns();

    expect(readRunSeedModel(RUN_ID)).toBeNull();
    expect(runModelOfferState(RUN_ID, updated!, true)).toBe('none');
    expect(projectHoldsRunResult(RUN_ID, updated!)).toBe(true);
  });

  it('"Not now" is remembered once later runs pushed the seed out', () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    closeRunModelOffer(RUN_ID);
    otherRuns();

    expect(runModelOfferState(RUN_ID, project, true)).toBe('closed');
  });

  it('is remembered for a run whose seed this browser never knew', async () => {
    const project = libraryProject();
    get.mockResolvedValue({ run_id: RUN_ID, project_export: runExport(project) });

    const updated = await takeRunModel(RUN_ID, project, { replaceEdits: true });

    expect(runModelOfferState(RUN_ID, updated!, true)).toBe('none');
    const other = 'd'.repeat(32);
    closeRunModelOffer(other);
    expect(runModelOfferState(other, project, true)).toBe('closed');
  });
});

describe('takeRunModel', () => {
  it("loads the run's class diagram, keeping ids, layout and what the server leaves out", async () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project), { content: modelContentFingerprint(project) });
    get.mockResolvedValue({ run_id: RUN_ID, project_export: runExport(project) });

    const updated = await takeRunModel(RUN_ID, project, { replaceEdits: false });

    expect(get).toHaveBeenCalledWith(`/spec-driven/download/${RUN_ID}/model`, expect.anything());
    const stored = ProjectStorageRepository.loadProject(project.id)!;
    expect(classIds(stored)).toEqual(['attr-title', 'cls-book', 'cls-payment']);
    const storedBook = (stored.diagrams.ClassDiagram[0].model as unknown as { elements: Record<string, typeof book> }).elements['cls-book'];
    expect(storedBook).toMatchObject({ id: 'cls-book', bounds: BOOK_BOUNDS, fillColor: '#ffcc00', attributes: ['attr-title'] });
    // The rest of the project is the editor's, not the generation request's.
    expect(stored.assistantConversation?.turns).toHaveLength(1);
    expect(stored.diagrams.GUINoCodeDiagram[0].id).toBe(project.diagrams.GUINoCodeDiagram[0].id);
    // The run's own result, not an edit by the user: nothing is offered any more.
    expect(readRunModelOutcome(RUN_ID).resultContent).toBe(modelContentFingerprint(updated!));
    expect(runModelOfferState(RUN_ID, stored, true)).toBe('none');
  });

  it('changes nothing when the canvas changed since the run started, unless told to replace it', async () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, 'the model before an edit');
    get.mockResolvedValue({ run_id: RUN_ID, project_export: runExport(project) });

    expect(await takeRunModel(RUN_ID, project, { replaceEdits: false })).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(classIds(ProjectStorageRepository.loadProject(project.id)!)).toEqual(['attr-title', 'cls-book']);

    await takeRunModel(RUN_ID, project, { replaceEdits: true });
    expect(classIds(ProjectStorageRepository.loadProject(project.id)!)).toContain('cls-payment');
  });

  it('passes on a model the server no longer has', async () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    get.mockRejectedValue(new ApiError(404, 'This run changed no model, or it has expired'));

    await expect(takeRunModel(RUN_ID, project, { replaceEdits: false })).rejects.toMatchObject({ status: 404 });
    expect(classIds(ProjectStorageRepository.loadProject(project.id)!)).toEqual(['attr-title', 'cls-book']);
  });
});

describe('withRunClassDiagram', () => {
  it('refuses a run whose class diagram is no longer in the project', () => {
    const project = libraryProject();
    const other = runExport(project);
    other.diagrams.ClassDiagram[0].id = 'deleted-diagram';
    expect(() => withRunClassDiagram(project, other)).toThrow(/no longer in the project/);
  });
});
