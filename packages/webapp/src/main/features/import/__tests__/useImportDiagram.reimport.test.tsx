/** Importing a B-UML file into a project: updating the diagram it came from, or adding a new one. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dispatch = vi.hoisted(() => vi.fn(async () => undefined));
const toast = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn() }));

vi.mock('react-toastify', () => ({ toast }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => dispatch }));
vi.mock('../../../app/store/workspaceSlice', () => ({
  bumpEditorRevision: () => ({ type: 'bump' }),
  loadProjectThunk: (id: string) => ({ type: 'load', id }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../../shared/services/confirm/globalConfirm', () => ({ globalConfirm: vi.fn() }));
vi.mock('../../../shared/api/conversion', () => ({ getJsonModel: vi.fn() }));

import { useImportDiagramToProject } from '../useImportDiagram';
import { getJsonModel } from '../../../shared/api/conversion';
import { ApiError } from '../../../shared/api/api-client';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  createDefaultProject,
  MAX_DIAGRAMS_PER_TYPE,
  type ProjectDiagram,
  type SupportedDiagramType,
} from '../../../shared/types/project';

type ConvertedFile = Awaited<ReturnType<typeof getJsonModel>>;

const modelOf = (type: string, nodeId: string, x: number, extra = {}) => ({
  version: '4.0.0',
  type,
  title: 'x',
  nodes: [{ id: nodeId, type: 'class', position: { x, y: 0 }, width: 200, height: 100, data: { name: 'Book' } }],
  edges: [],
  assessments: {},
  ...extra,
});

const answer = (model: { type: string }, warnings: unknown[] | null = null, title = 'library'): ConvertedFile =>
  ({ title, model, diagramType: model.type, exportedAt: 'x', version: '1', warnings }) as unknown as ConvertedFile;

const drawn = (title: string, type = 'ClassDiagram', extra: Partial<ProjectDiagram> = {}): ProjectDiagram =>
  ({ id: `id-${title}`, title, lastUpdate: 'x', description: 'mine', model: modelOf(type, 'old', 700), ...extra }) as unknown as ProjectDiagram;

const storeProject = (type: SupportedDiagramType, ...diagrams: ProjectDiagram[]) => {
  const project = createDefaultProject('Acme', '', '');
  project.diagrams[type] = diagrams;
  ProjectStorageRepository.saveProject(project);
  ProjectStorageRepository.setLatestProjectId(project.id);
  return project;
};

const stored = () => ProjectStorageRepository.getCurrentProject()!;
const sent = () => vi.mocked(getJsonModel).mock.calls.map(([, existing]) => existing);

const importFile = async (file = new File(['x'], 'library.py')) => {
  const { result } = renderHook(() => useImportDiagramToProject());
  let outcome: Awaited<ReturnType<typeof result.current>> | undefined;
  await act(async () => {
    outcome = await result.current(file);
  });
  return outcome!;
};

const freshImport = answer(modelOf('ClassDiagram', 'fresh', 0));
const laidOut = answer(modelOf('ClassDiagram', 'old', 700), [
  { code: 'layout-adopted', message: 'x', matched: 1, edgesKept: 0, edgesRerouted: 0, edgesAdded: 0 },
]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getJsonModel).mockReset();
  vi.mocked(globalConfirm).mockReset();
  localStorage.clear();
});

describe('importing a B-UML file named after a diagram of the project', () => {
  it('sends the diagram and updates it in place once the user agrees', async () => {
    const project = storeProject('ClassDiagram', drawn('Other'), drawn('Library', 'ClassDiagram', { references: { AgentDiagram: 'a' } }));
    vi.mocked(getJsonModel).mockResolvedValueOnce(freshImport).mockResolvedValueOnce(laidOut);
    vi.mocked(globalConfirm).mockResolvedValue(true);

    const result = await importFile();

    expect(vi.mocked(globalConfirm).mock.calls[0][0].title).toBe('Update "Library" (Class Diagram)?');
    expect(sent()).toEqual([undefined, modelOf('ClassDiagram', 'old', 700)]);
    const { diagrams, currentDiagramIndices } = stored();
    expect(diagrams.ClassDiagram.map(({ id }) => id)).toEqual(['id-Other', 'id-Library']);
    expect(diagrams.ClassDiagram[0]).toEqual(project.diagrams.ClassDiagram[0]);
    expect(diagrams.ClassDiagram[1]).toMatchObject({ title: 'Library', description: 'mine', references: { AgentDiagram: 'a' } });
    expect(diagrams.ClassDiagram[1].model).toEqual(laidOut.model);
    expect(currentDiagramIndices.ClassDiagram).toBe(1);
    expect(dispatch).toHaveBeenCalledWith({ type: 'load', id: project.id });
    expect(toast.info.mock.calls.map(([text]) => text)).toEqual(['Elements of "Library" kept in place: 1']);
    expect(result.message).toBe('Diagram "Library" updated from library.py.');
  });

  it('adds a new diagram and leaves the existing one alone when the user declines', async () => {
    const project = storeProject('ClassDiagram', drawn('Library'));
    vi.mocked(getJsonModel).mockResolvedValue(freshImport);
    vi.mocked(globalConfirm).mockResolvedValue(false);

    await importFile();

    expect(sent()).toEqual([undefined]);
    const [existing, added] = stored().diagrams.ClassDiagram;
    expect(existing).toEqual(project.diagrams.ClassDiagram[0]);
    expect(added.model).toEqual(freshImport.model);
    expect(stored().currentDiagramIndices.ClassDiagram).toBe(1);
  });

  it('can update a diagram of a project that has no room for another one', async () => {
    const others = Array.from({ length: MAX_DIAGRAMS_PER_TYPE - 1 }, (_, i) => drawn(`Other ${i}`));
    storeProject('ClassDiagram', drawn('Library'), ...others);
    vi.mocked(getJsonModel).mockResolvedValueOnce(freshImport).mockResolvedValueOnce(laidOut);
    vi.mocked(globalConfirm).mockResolvedValue(true);

    await importFile();

    expect(stored().diagrams.ClassDiagram).toHaveLength(MAX_DIAGRAMS_PER_TYPE);
    expect(stored().diagrams.ClassDiagram[0].model).toEqual(laidOut.model);
  });

  it('changes nothing when converting the file again fails', async () => {
    const project = storeProject('ClassDiagram', drawn('Library'));
    vi.mocked(getJsonModel).mockResolvedValueOnce(freshImport).mockRejectedValueOnce(new ApiError(500, 'boom', 'boom'));
    vi.mocked(globalConfirm).mockResolvedValue(true);

    await expect(importFile()).rejects.toThrow('boom');

    expect(stored().diagrams).toEqual(project.diagrams);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("takes an agent's default LLM from the file and keeps its other settings", async () => {
    storeProject('AgentDiagram', drawn('Library', 'AgentDiagram', { config: { default_llm_name: 'old', agentPlatform: 'telegram' } }));
    const agent = answer(modelOf('AgentDiagram', 'old', 700, { components: {}, config: { default_llm_name: 'new' } }));
    vi.mocked(getJsonModel).mockResolvedValue(agent);
    vi.mocked(globalConfirm).mockResolvedValue(true);

    await importFile();

    expect(vi.mocked(globalConfirm).mock.calls[0][0].title).toBe('Update "Library" (Agent Diagram)?');

    expect(stored().diagrams.AgentDiagram[0].config).toEqual({ default_llm_name: 'new', agentPlatform: 'telegram' });
  });
});

describe('imports that add a diagram without asking, as before', () => {
  it.each<[string, SupportedDiagramType, ProjectDiagram[], ConvertedFile]>([
    ['a first import', 'ClassDiagram', [drawn('Other')], freshImport],
    ['two diagrams with the name of the file', 'ClassDiagram', [drawn('Library'), drawn('library')], freshImport],
    ['a type whose layout the backend does not keep', 'ComponentDiagram', [drawn('Library', 'ComponentDiagram')], answer(modelOf('ComponentDiagram', 'c', 0))],
  ])('%s', async (_case, type, existing, response) => {
    const project = storeProject(type, ...existing);
    vi.mocked(getJsonModel).mockResolvedValue(response);

    const result = await importFile();

    expect(globalConfirm).not.toHaveBeenCalled();
    expect(sent()).toEqual([undefined]);
    expect(stored().diagrams[type].slice(0, -1)).toEqual(project.diagrams[type]);
    expect(stored().diagrams[type].at(-1)!.model).toEqual(response.model);
    expect(result.message).toBe(`${type} diagram imported into project "Acme".`);
  });

  it('a JSON file with the name of a diagram', async () => {
    const project = storeProject('ClassDiagram', drawn('Library'));
    const json = JSON.stringify({ title: 'Library', model: modelOf('ClassDiagram', 'json', 0) });

    await importFile(new File([json], 'library.json'));

    expect(globalConfirm).not.toHaveBeenCalled();
    expect(getJsonModel).not.toHaveBeenCalled();
    expect(stored().diagrams.ClassDiagram).toHaveLength(2);
    expect(stored().diagrams.ClassDiagram[0]).toEqual(project.diagrams.ClassDiagram[0]);
  });
});
