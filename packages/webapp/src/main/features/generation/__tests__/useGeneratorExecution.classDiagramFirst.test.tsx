/**
 * Every generator that reads the class diagram gets the class diagram, checked once and before anything else, whatever
 * is open: its problems are then listed beside its classes. The network and the dialogs are mocked, the check is real.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Awaitable, and `.unwrap()` for the thunks whose outcome the hook reads (the application view after a generation).
const dispatch = vi.hoisted(() => vi.fn((_action: unknown) => Object.assign(Promise.resolve(undefined), { unwrap: () => Promise.resolve(undefined) })));
const openDiagram = vi.hoisted(() => vi.fn((target: object) => ({ open: target })));
const postValidateDiagram = vi.hoisted(() => vi.fn());
const generateFromDiagram = vi.hoisted(() => vi.fn());
const generateFromProject = vi.hoisted(() => vi.fn());

vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/' }), useNavigate: () => vi.fn() }));
vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), warn: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => dispatch, useAppSelector: vi.fn() }));
vi.mock('../../../app/store/workspaceSlice', async (importOriginal) => ({ ...(await importOriginal<object>()), openDiagramThunk: openDiagram }));
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project }) }));
vi.mock('../hooks/useDeployLocally', () => ({ useDeployLocally: () => vi.fn() }));
vi.mock('../../../shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('../../../shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));
vi.mock('../../../shared/services/confirm/globalConfirm', () => ({ globalConfirm: vi.fn() }));
vi.mock('../../../shared/api/validation', () => ({ postValidateDiagram }));
vi.mock('../../../shared/api/generation', async (importOriginal) => ({
  ...(await importOriginal<object>()), generateFromDiagram, generateFromProject,
}));

import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { clearValidationFindings, getValidationFindings } from '../../../shared/services/validation/validationFindings';
import { createDefaultProject, type BesserProject, type SupportedDiagramType } from '../../../shared/types/project';
import { useGeneratorExecution } from '../useGeneratorExecution';
import type { GenerationResult } from '../types';

const classNode = (name: string) => ({
  id: name, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100,
  data: { name, attributes: [{ id: `${name}-name`, name: 'name', attributeType: 'str', visibility: 'public' }], methods: [] },
});
const classModel = (...names: string[]) => ({ version: '4.0.0', type: 'ClassDiagram', nodes: names.map(classNode), edges: [], assessments: {} });
const pagesFor = (...names: string[]) => ({
  pages: names.map((name) => ({
    id: name, name, frames: [{ component: { type: 'wrapper', components: [{ type: 'table', attributes: { 'data-source': name } }] } }],
  })),
});
const checked = (problems: { errors?: string[]; warnings?: string[] }) => {
  const { errors = [], warnings = [] } = problems;
  const findings = [...errors.map((message) => ({ message, severity: 'error', elementIds: ['Room'] })),
    ...warnings.map((message) => ({ message, severity: 'warning', elementIds: ['Room'] }))];
  postValidateDiagram.mockResolvedValue({ isValid: errors.length === 0, errors, warnings, findings, failure: null });
};

let project: BesserProject;

async function generate(generator: string, editor: unknown = null): Promise<GenerationResult> {
  const { result } = renderHook(() => useGeneratorExecution(editor as never));
  let outcome: GenerationResult | undefined;
  await act(async () => {
    outcome = await result.current.handleAssistantGenerate(generator as never);
  });
  return outcome!;
}

beforeEach(() => {
  vi.clearAllMocks();
  clearValidationFindings();
  project = createDefaultProject('Hotel', '', '');
  project.settings = { ...project.settings, traceabilityEnabled: false };
  project.diagrams.ClassDiagram[0].model = classModel('Guest', 'Room') as never;
  project.diagrams.GUINoCodeDiagram[0].model = pagesFor('Guest', 'Room') as never;
  vi.spyOn(ProjectStorageRepository, 'loadProject').mockImplementation(() => project);
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockImplementation(() => project);
  const answer = { blob: new Blob(['code']), headers: new Headers() };
  generateFromDiagram.mockResolvedValue(answer);
  generateFromProject.mockResolvedValue(answer);
  checked({});
});

describe('the web app', () => {
  it('asks once about the warnings of the class diagram, and generates when the user goes on', async () => {
    checked({ warnings: ["'Room' has two fields called 'guest'"] });
    vi.mocked(globalConfirm).mockResolvedValue(true);
    expect(await generate('web_app')).toMatchObject({ ok: true });
    expect(postValidateDiagram).toHaveBeenCalledTimes(1);
    expect(globalConfirm).toHaveBeenCalledTimes(1);
    expect(generateFromProject).toHaveBeenCalledTimes(1);
  });

  it('opens the class diagram with the list of its errors, and not the page editor', async () => {
    project.diagrams.GUINoCodeDiagram[0].model = pagesFor() as never;
    project.currentDiagramType = 'GUINoCodeDiagram';
    checked({ errors: ["Unknown type 'text' of attribute 'Room.view'"] });
    expect(await generate('web_app')).toMatchObject({ ok: false, reason: 'validation' });
    expect(dispatch.mock.calls).toEqual([[{ open: { diagramType: 'ClassDiagram', index: 0 } }]]);
    expect(getValidationFindings()).toMatchObject({ open: true, diagramId: project.diagrams.ClassDiagram[0].id });
    expect(getValidationFindings().findings).toHaveLength(1);
    expect(generateFromProject).not.toHaveBeenCalled();
  });

  it('is generated without a check for a site without classes', async () => {
    project.diagrams.ClassDiagram[0].model = classModel() as never;
    expect(await generate('web_app')).toMatchObject({ ok: true });
    expect(postValidateDiagram).not.toHaveBeenCalled();
  });

  it('asked for in the chat names a class that has no page yet, as the dialog does', async () => {
    project.diagrams.GUINoCodeDiagram[0].model = pagesFor('Guest') as never;
    vi.mocked(globalConfirm).mockResolvedValue(false);
    expect(await generate('web_app')).toMatchObject({ ok: true });
    expect(vi.mocked(globalConfirm).mock.calls.map(([question]) => question.title)).toEqual(['Add a page for Room']);
  });
});

describe('a generator of the class diagram', () => {
  const open: SupportedDiagramType[] = ['ObjectDiagram', 'StateMachineDiagram', 'AgentDiagram', 'UserDiagram', 'GUINoCodeDiagram'];

  it.each(open)('reads the class diagram while %s is open', async (diagramType) => {
    project.currentDiagramType = diagramType;
    const outcome = await generate('sql', { model: { ...classModel('State'), type: diagramType } });
    expect(outcome).toMatchObject({ ok: true, fromStoredModel: true });
    expect(generateFromDiagram.mock.calls[0][0].model).toEqual(project.diagrams.ClassDiagram[0].model);
    expect(postValidateDiagram).toHaveBeenCalledTimes(1);
  });

  it('says so when there is none', async () => {
    project.currentDiagramType = 'AgentDiagram';
    project.diagrams.ClassDiagram[0].model = classModel() as never;
    expect(await generate('sql', { model: { type: 'AgentDiagram', nodes: [{ id: 's' }], edges: [] } })).toMatchObject({ ok: false, reason: 'wrong_context' });
    expect(generateFromDiagram).not.toHaveBeenCalled();
  });

  it('reads the canvas while the class diagram is open', async () => {
    const drawn = classModel('Guest', 'Room', 'Drawn just now');
    expect(await generate('sql', { model: drawn })).toMatchObject({ ok: true });
    expect(generateFromDiagram.mock.calls[0][0].model).toEqual(drawn);
  });
});
