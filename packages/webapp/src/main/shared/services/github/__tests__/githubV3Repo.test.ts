/**
 * A repo pushed by the v3 editor (v8.11) holds `buml/diagrams.json` with
 * `{elements, relationships}` models. The 9.0.0 backend rejects those with a 400, so every path that
 * loads such a file must lift it to v4 `{nodes, edges}` before it is stored or sent on.
 * Only the network layer is mocked here: parsing, migration and storage are the real ones.
 */
import { isV3Format } from '@besser/wme';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const importRepoAsRun = vi.fn();
const loadModel = vi.fn();
const loadModelAtCommit = vi.fn();
vi.mock('../../../api/github', () => ({
  importRepoAsRun: (...args: unknown[]) => importRepoAsRun(...args),
  loadModel: (...args: unknown[]) => loadModel(...args),
  loadModelAtCommit: (...args: unknown[]) => loadModelAtCommit(...args),
}));
const exportModelAsSvg = vi.fn(async (_model: unknown, _options: unknown) => ({
  svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  clip: { x: 0, y: 0, width: 10, height: 10 },
}));
vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  return {
    ...actual,
    BesserEditor: {
      ...actual.BesserEditor,
      exportModelAsSvg: (...args: [unknown, unknown]) => exportModelAsSvg(...args),
    },
  };
});
vi.mock('../../analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/events')>()),
  track: vi.fn(),
}));
vi.mock('../../../services/confirm/globalConfirm', () => ({ globalConfirm: vi.fn(async () => true) }));

import { continueFromGithubRepo } from '../continueFromGithub';
import { pullRepoIntoProject } from '../pullRepoIntoProject';
import { loadRepoChangePreview } from '../repoChangePreview';
import { readRepoProject, storeRepoModelAsProject } from '../../project-import/projectImport';
import { ProjectStorageRepository } from '../../storage/ProjectStorageRepository';
import { markProjectGitHubSynced } from '../../storage/projectGitHubLink';
import { buildProjectPayloadForBackend } from '../../../utils/projectExportUtils';
import { createDefaultProject, isUMLModel, type BesserProject } from '../../../types/project';

const SHA = 'b'.repeat(40);
const RUN = 'f'.repeat(32);

const v3ClassModel = (className: string) => ({
  version: '3.0.0',
  type: 'ClassDiagram',
  size: { width: 400, height: 300 },
  interactive: { elements: {}, relationships: {} },
  elements: {
    c1: {
      id: 'c1',
      name: className,
      type: 'Class',
      owner: null,
      bounds: { x: 0, y: 0, width: 160, height: 80 },
      attributes: ['a1'],
      methods: [],
    },
    a1: {
      id: 'a1',
      name: '+ title: str',
      type: 'ClassAttribute',
      owner: 'c1',
      bounds: { x: 0, y: 40, width: 160, height: 30 },
    },
    c2: {
      id: 'c2',
      name: 'Author',
      type: 'Class',
      owner: null,
      bounds: { x: 300, y: 0, width: 160, height: 60 },
      attributes: [],
      methods: [],
    },
  },
  relationships: {
    r1: {
      id: 'r1',
      type: 'ClassBidirectional',
      name: 'writes',
      source: { element: 'c1', direction: 'Right', multiplicity: '*', role: '' },
      target: { element: 'c2', direction: 'Left', multiplicity: '1', role: '' },
      bounds: { x: 160, y: 20, width: 140, height: 1 },
      path: [
        { x: 0, y: 0 },
        { x: 140, y: 0 },
      ],
    },
  },
  assessments: {},
});

/** The project as the v3 editor pushed it: schemaVersion 4, v3 UML models. */
const v3Project = (className = 'Book'): BesserProject => {
  const project = createDefaultProject('Library', '', '');
  project.schemaVersion = 4;
  project.diagrams.ClassDiagram[0].model = v3ClassModel(className) as never;
  return JSON.parse(JSON.stringify(project));
};

/** The `buml/diagrams.json` a v8.11 push wrote. */
const v3DiagramsJson = (className = 'Book') => ({
  project: v3Project(className),
  exportedAt: '2026-10-01T00:00:00Z',
  version: '2.0.0',
});

const everyUmlModelIsV4 = (project: BesserProject) => {
  const models = Object.values(project.diagrams).flatMap((list) => (list as { model?: unknown }[]).map((d) => d.model));
  return models.filter(Boolean).every((model) => !isV3Format(model, { projectModel: true }));
};

const expectBookLiftedToV4 = (project: BesserProject, first = 'Book') => {
  const model = project.diagrams.ClassDiagram[0].model as unknown as {
    nodes: { id: string; data: { name: string } }[];
    edges: unknown[];
    elements?: unknown;
  };
  expect(isUMLModel(model)).toBe(true);
  expect(model.elements).toBeUndefined();
  expect(model.nodes.map((n) => n.data.name)).toEqual(expect.arrayContaining([first, 'Author']));
  expect(model.edges).toHaveLength(1);
  expect(everyUmlModelIsV4(project)).toBe(true);
};

const storedProject = (id: string) => ProjectStorageRepository.loadProject(id) as BesserProject;

/** What the backend would receive: it reads only v4. */
const expectBackendPayloadIsV4 = (project: BesserProject) => {
  const payload = buildProjectPayloadForBackend(project) as { diagrams: Record<string, { model?: unknown }[]> };
  const models = Object.values(payload.diagrams).flatMap((list) => list.map((d) => d.model));
  expect(models.some((m) => isV3Format(m, { projectModel: true }))).toBe(false);
  expect(payload.diagrams.ClassDiagram).toHaveLength(1);
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  importRepoAsRun.mockReset();
  loadModel.mockReset();
  loadModelAtCommit.mockReset();
});

const repoImport = (project: unknown) => ({
  run_id: RUN,
  project,
  has_model: true,
  has_code: true,
  owner: 'me',
  repo: 'library',
  branch: 'main',
  commit_sha: SHA,
  model_path: 'buml/diagrams.json',
});

describe('a repo written by the v3 editor', () => {
  it('opens from the first-run landing / hub as a v4 project', async () => {
    importRepoAsRun.mockResolvedValue(repoImport(v3DiagramsJson()));

    const result = await continueFromGithubRepo({ owner: 'me', repo: 'library', githubSession: 's' });

    expect(result.ok).toBe(true);
    const stored = storedProject((result as { projectId: string }).projectId);
    expectBookLiftedToV4(stored);
    expectBackendPayloadIsV4(stored);
  });

  it('opens from a bare project file (an older editor, no envelope)', async () => {
    importRepoAsRun.mockResolvedValue(repoImport(v3Project()));

    const result = await continueFromGithubRepo({ owner: 'me', repo: 'library', githubSession: 's' });

    expectBookLiftedToV4(storedProject((result as { projectId: string }).projectId));
  });

  it('pulls into the linked project as v4, which is what the next push sends', async () => {
    const local = createDefaultProject('Library', '', '');
    ProjectStorageRepository.saveProject(local);
    const link = { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: 'a'.repeat(40) };
    markProjectGitHubSynced(link, local, link.baseCommitSha);
    importRepoAsRun.mockResolvedValue(repoImport(v3DiagramsJson('Pulled')));

    await pullRepoIntoProject('s', link, local.id);

    const stored = storedProject(local.id);
    expectBookLiftedToV4(stored, 'Pulled');
    expectBackendPayloadIsV4(stored);
  });

  it('continues from a repository a local project already links to (pull path)', async () => {
    const local = createDefaultProject('Library', '', '');
    ProjectStorageRepository.saveProject(local);
    const link = { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: 'a'.repeat(40) };
    markProjectGitHubSynced(link, local, link.baseCommitSha);
    importRepoAsRun.mockResolvedValue(repoImport(v3DiagramsJson()));

    const result = await continueFromGithubRepo({ owner: 'me', repo: 'library', githubSession: 's' });

    expect((result as { projectId: string }).projectId).toBe(local.id);
    expectBookLiftedToV4(storedProject(local.id));
  });

  it('stores a restored version, and the model a spec-driven push merges back, as v4', () => {
    // useRepoSync (restore) and useSpecDrivenGithubPush (merged) both store through this function.
    const local = createDefaultProject('Library', '', '');
    ProjectStorageRepository.saveProject(local);

    storeRepoModelAsProject(v3DiagramsJson(), local.id);

    expectBookLiftedToV4(storedProject(local.id));
  });

  it('keeps a stored project openable when the file also holds a v3 agent diagram', () => {
    const local = createDefaultProject('Library', '', '');
    ProjectStorageRepository.saveProject(local);
    const data = v3DiagramsJson();
    data.project.diagrams.AgentDiagram[0].model = { ...v3ClassModel('Bot'), type: 'AgentDiagram' } as never;

    storeRepoModelAsProject(data, local.id);

    expect(everyUmlModelIsV4(storedProject(local.id))).toBe(true);
  });

  it('reads it as v4 without storing, for the preview of incoming changes', () => {
    const data = v3DiagramsJson();

    const read = readRepoProject(data);

    expectBookLiftedToV4(read);
    // The caller's object is not touched.
    expect(isV3Format(data.project.diagrams.ClassDiagram[0].model, { projectModel: true })).toBe(true);
  });

  it('previews incoming changes against a v3 base and head', async () => {
    const base = v3DiagramsJson('Book');
    const headProject = v3Project('Book');
    (headProject.diagrams.ClassDiagram[0].model as unknown as { elements: Record<string, unknown> }).elements.c3 = {
      id: 'c3',
      name: 'Publisher',
      type: 'Class',
      owner: null,
      bounds: { x: 0, y: 200, width: 160, height: 60 },
      attributes: [],
      methods: [],
    };
    loadModelAtCommit.mockImplementation(async (_s: string, _o: string, _r: string, sha: string) => ({
      project: sha === 'head' ? { project: headProject, version: '2.0.0' } : base,
    }));

    const preview = await loadRepoChangePreview(
      's',
      { owner: 'me', repo: 'library', headSha: 'head', baseSha: 'base' },
      headProject.diagrams.ClassDiagram[0].id,
    );

    expect(preview.changes.added.map((c) => c.name)).toContain('Publisher');
    expectBookLiftedToV4(preview.head);
    // The drawing is made from the lifted model: the editor reads v4 only.
    expect(isV3Format(exportModelAsSvg.mock.calls[0][0], { projectModel: true })).toBe(false);
  });
});
