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
import { openedLinks, withRequiredLinksInForms } from '../../../shared/utils/requiredLinks';
import { runModelOfferState, takeRunModel } from '../runModelOffer';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/api/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../shared/api/api-client')>();
  return { ...actual, apiClient: { get } };
});

const RUN_ID = 'b'.repeat(32);
const BOOK_POS = { x: 300, y: 120 };

const classModel = (nodes: unknown[]) => ({
  version: '4.0.0', type: 'ClassDiagram', nodes, edges: [], assessments: {},
});

const classNode = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, type: 'class', position: { x: BOOK_POS.x, y: BOOK_POS.y }, width: 160, height: 100,
  data: { name, attributes: [], methods: [], ...extra },
});
const book = classNode('cls-book', 'Book', { fillColor: '#ffcc00' });

/** The same two classes as a v3 export, which a run served by an older server still returns. */
const v3Export = (project: BesserProject, withPayment: boolean) => ({
  id: project.id, type: 'Project', name: project.name, currentDiagramIndices: { ClassDiagram: 0 },
  diagrams: { ClassDiagram: [{ id: 'cd1', title: 'Class Diagram', model: {
    version: '3.0.0', type: 'ClassDiagram', size: { width: 800, height: 600 },
    elements: {
      'cls-book': { id: 'cls-book', name: 'Book', type: 'Class', owner: null, bounds: { ...BOOK_POS, width: 160, height: 100 }, attributes: [], methods: [] },
      ...(withPayment ? { 'cls-payment': { id: 'cls-payment', name: 'Payment', type: 'Class', owner: null, bounds: { x: 0, y: 0, width: 160, height: 100 }, attributes: [], methods: [] } } : {}),
    },
    relationships: {}, interactive: { elements: {}, relationships: {} }, assessments: {},
  } }] },
});

function libraryProject(): BesserProject {
  const project = createDefaultProject('Library', '', 'me');
  project.diagrams.ClassDiagram[0] = { ...project.diagrams.ClassDiagram[0], id: 'cd1', model: classModel([book]) as never };
  project.assistantConversation = { turns: [{ role: 'user', content: 'add payments' }], updatedAt: '' } as never;
  ProjectStorageRepository.saveProject(project);
  return project;
}

/** What the server returns: the generation request's project, with the synced class diagram. */
const runExport = (project: BesserProject) => {
  // The server's round trip drops the colour and adds Payment next to Book.
  return {
    id: project.id, type: 'Project', name: project.name, createdAt: project.createdAt,
    currentDiagramIndices: { ClassDiagram: 0 },
    diagrams: {
      ClassDiagram: [{
        id: 'cd1', title: 'Class Diagram',
        model: classModel([classNode('cls-book', 'Book'), classNode('cls-payment', 'Payment')]),
      }],
    },
  };
};

const nodesOf = (project: BesserProject) =>
  (project.diagrams.ClassDiagram[0].model as unknown as { nodes: Array<{ id: string; data: Record<string, unknown> }> }).nodes;
const classIds = (project: BesserProject) => nodesOf(project).map((node) => node.id).sort();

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
    expect(classIds(stored)).toEqual(['cls-book', 'cls-payment']);
    const storedBook = nodesOf(stored).find((node) => node.id === 'cls-book');
    expect(storedBook).toMatchObject({ id: 'cls-book', position: BOOK_POS, data: { name: 'Book', fillColor: '#ffcc00' } });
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
    expect(classIds(ProjectStorageRepository.loadProject(project.id)!)).toEqual(['cls-book']);

    await takeRunModel(RUN_ID, project, { replaceEdits: true });
    expect(classIds(ProjectStorageRepository.loadProject(project.id)!)).toContain('cls-payment');
  });

  it('passes on a model the server no longer has', async () => {
    const project = libraryProject();
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    get.mockRejectedValue(new ApiError(404, 'This run changed no model, or it has expired'));

    await expect(takeRunModel(RUN_ID, project, { replaceEdits: false })).rejects.toMatchObject({ status: 404 });
    expect(classIds(ProjectStorageRepository.loadProject(project.id)!)).toEqual(['cls-book']);
  });

  describe('of a run that was sent a required link open', () => {
    const link = (id: string, sourceMultiplicity: string, extra: Record<string, unknown> = {}) => ({
      id, type: 'ClassBidirectional', source: 'cls-author', target: 'cls-book',
      data: { sourceMultiplicity, targetMultiplicity: '0..*', sourceNavigable: false, targetNavigable: true, ...extra },
    });
    const edgesOf = (project: any) => project.diagrams.ClassDiagram[0].model.edges;
    /** The project a run started from, and what the run gives back: a renamed link and a new one. */
    const start = () => {
      const project = libraryProject();
      project.diagrams.ClassDiagram[0].model = {
        ...classModel([book, classNode('cls-author', 'Author')]), edges: [link('needed', '1'), link('optional', '0..1')],
      } as never;
      const run = structuredClone(withRequiredLinksInForms(project));
      expect(edgesOf(run).map(({ data }: any) => data.sourceNavigable)).toEqual([true, false]);
      edgesOf(run)[1].data.name = 'reviewed by';
      edgesOf(run).push(link('added by the run', '1'));
      get.mockResolvedValue({ run_id: RUN_ID, project_export: run });
      return project;
    };
    const taken = [link('needed', '1'), link('optional', '0..1', { name: 'reviewed by' }), link('added by the run', '1')];

    it('keeps its arrow as drawn, and takes the other changes of the links', async () => {
      const project = start();
      recordRunSeedModel(RUN_ID, modelFingerprint(project), { openedLinks: openedLinks(project) });
      expect(edgesOf(await takeRunModel(RUN_ID, project, { replaceEdits: false }))).toEqual(taken);
    });

    it('does so too when the link was changed or deleted on the canvas during the run', async () => {
      const project = start();
      recordRunSeedModel(RUN_ID, modelFingerprint(project), { openedLinks: openedLinks(project) });
      edgesOf(project)[0].data.sourceMultiplicity = '0..1';
      expect(edgesOf(await takeRunModel(RUN_ID, project, { replaceEdits: true }))).toEqual(taken);
      edgesOf(project).shift();
      expect(edgesOf(await takeRunModel(RUN_ID, project, { replaceEdits: true }))).toEqual(taken);
    });

    it('goes by the project when the browser no longer knows what the run started from', async () => {
      expect(edgesOf(await takeRunModel(RUN_ID, start(), { replaceEdits: true }))).toEqual(taken);
    });
  });
});

describe('withRunClassDiagram', () => {
  const keysOf = (project: BesserProject) => Object.keys(project.diagrams.ClassDiagram[0].model as object);

  it('refuses a run whose class diagram is no longer in the project', () => {
    const project = libraryProject();
    const other = runExport(project);
    other.diagrams.ClassDiagram[0].id = 'deleted-diagram';
    expect(() => withRunClassDiagram(project, other)).toThrow(/no longer in the project/);
  });

  it("merges a v4 run's nodes into a v4 diagram, keeping the colour the server leaves out", () => {
    const project = libraryProject();
    const merged = withRunClassDiagram(project, runExport(project));

    expect(classIds(merged)).toEqual(['cls-book', 'cls-payment']);
    expect(nodesOf(merged).find((node) => node.id === 'cls-book')?.data.fillColor).toBe('#ffcc00');
    expect(nodesOf(merged).find((node) => node.id === 'cls-payment')?.data.name).toBe('Payment');
  });

  it("brings a v3 run's new class into a v4 diagram as a node, keeping the local colour", () => {
    const project = libraryProject();
    const merged = withRunClassDiagram(project, v3Export(project, true));

    expect(classIds(merged)).toEqual(['cls-book', 'cls-payment']);
    expect(nodesOf(merged).find((node) => node.id === 'cls-book')?.data.fillColor).toBe('#ffcc00');
    expect(nodesOf(merged).find((node) => node.id === 'cls-payment')).toMatchObject({ type: 'class', data: { name: 'Payment' } });
  });

  it('leaves no v3 tables on the v4 model it returns', () => {
    const project = libraryProject();
    for (const exported of [runExport(project), v3Export(project, true)]) {
      const keys = keysOf(withRunClassDiagram(project, exported));
      expect(keys).toEqual(expect.arrayContaining(['nodes', 'edges']));
      expect(keys).not.toContain('elements');
      expect(keys).not.toContain('relationships');
    }
  });

  it('takes a model the run dropped a class from as the run has it', () => {
    const project = libraryProject();
    const withoutBook = runExport(project);
    withoutBook.diagrams.ClassDiagram[0].model = classModel([classNode('cls-payment', 'Payment')]);
    expect(classIds(withRunClassDiagram(project, withoutBook))).toEqual(['cls-payment']);
  });
});
