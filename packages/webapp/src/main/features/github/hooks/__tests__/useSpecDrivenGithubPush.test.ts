import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../shared/api/api-client';
import {
  getProjectGitHubLink,
  hasUnsyncedModelChanges,
  modelContentFingerprint,
  modelFingerprint,
  setProjectGitHubLink,
} from '../../../../shared/services/storage/projectGitHubLink';
import {
  readNextRunBase,
  readProjectLastRun,
  readRunModelOutcome,
  recordRunResultModel,
  recordRunSeedModel,
  withoutPlannedDiagrams,
  writeProjectLastRun,
} from '../../../../shared/services/storage/specDrivenRunRecords';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { UNSAVED_PAGE_EDITS_EVENT, type UnsavedPageEditsRequest } from '../../../../shared/utils/unsavedPageEdits';
import { openedLinks, withRequiredLinksInForms } from '../../../../shared/utils/requiredLinks';
import { readChangeTarget } from '../../../assistant';
import { describePushError, useSpecDrivenGithubPush } from '../useSpecDrivenGithubPush';
import { recordAssistantRequest, setTraceStorage } from '../../../../shared/traceability/traceStore';
import { memoryTraceStorage } from '../../../../shared/traceability/traceDatabase';
import { setPublishAssistantConversation } from '../../../../app/store/workspaceSlice';

const RUN_ID = 'e'.repeat(32);
/** What a push returns for a run that changed the model: its project, the class diagram changed. */
const runModel = (name: string) => ({ project: { name, diagrams: { ClassDiagram: [{ id: 'cd1', model: { v: 2 } }] } } });
/** The project with the run's class diagram in place of its own. */
const withRunDiagram = (name: string) =>
  expect.objectContaining({ name, diagrams: { ClassDiagram: [{ id: 'cd1', model: expect.objectContaining({ v: 2 }) }] } });
const confirm = vi.hoisted(() => ({ answer: false, fn: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock('../../../../shared/services/confirm/globalConfirm', () => {
  confirm.fn = vi.fn(async () => confirm.answer);
  return { globalConfirm: confirm.fn };
});

const track = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/services/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/services/analytics/events')>()),
  track,
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
// Stable references, as the real hooks return: the hook's effects depend on them.
const stable = vi.hoisted(() => ({
  auth: { isAuthenticated: true, isChecking: false, githubSession: 'session' as string | null, login: vi.fn() },
  project: { loadProject: vi.fn(async () => {}) },
  dispatch: (() => {}) as (action: unknown) => void,
}));
const post = vi.hoisted(() => vi.fn());
const get = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/api/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../shared/api/api-client')>();
  return { ...actual, apiClient: { post, get } };
});
const storeRepoModelAsProject = vi.hoisted(() =>
  vi.fn((data: { name: string }, id: string) => ({ id, name: data.name, diagrams: { ClassDiagram: [{ model: { v: 2 } }] } })),
);
vi.mock('../../../../shared/services/project-import/projectImport', () => ({ storeRepoModelAsProject }));
const buildGitHubExportEnvelope = vi.hoisted(() => vi.fn(async (project: { id: string }): Promise<unknown> => ({ builtForGitHub: project.id })));
vi.mock('../../../../shared/utils/projectExportUtils', () => ({ buildGitHubExportEnvelope }));
vi.mock('../../../../shared/hooks/useGitHubAuth', () => ({ useGitHubAuth: () => stable.auth }));
vi.mock('../../../../app/hooks/useProject', () => ({ useProject: () => stable.project }));
vi.mock('../../../../app/store/hooks', () => ({
  useAppDispatch: () => stable.dispatch,
  useAppSelector: (select: (state: unknown) => unknown) => select({ specDriven: { pushDialogRunId: RUN_ID } }),
}));

describe('describePushError', () => {
  it('tells a missing repository apart from an expired generation', () => {
    expect(describePushError(new ApiError(404, 'repo_missing')).code).toBe('repo_missing');
    expect(describePushError(new ApiError(404, 'run_expired')).code).toBe('expired');
  });

  it('tells a taken repository name apart from a branch that moved', () => {
    expect(describePushError(new ApiError(409, 'name already exists on this account')).code).toBe('conflict');
    const moved = describePushError(new ApiError(409, 'Update is not a fast forward'));
    expect(moved.code).toBe('branch_moved');
    expect(moved.message).toContain('Update is not a fast forward');
  });

  it('says when the account cannot write to the repository', () => {
    expect(describePushError(new ApiError(403, 'Resource not accessible')).code).toBe('forbidden');
  });
});

describe('useSpecDrivenGithubPush — Change repo', () => {
  const project = { id: 'p1', name: 'Library' } as never;
  const link = { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: 'a'.repeat(40) };

  beforeEach(() => {
    localStorage.clear();
    setProjectGitHubLink('p1', link);
  });

  it('keeps the project link until a push to another repository succeeds', () => {
    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
    expect(result.current.dialog.linkedRepo?.repo).toBe('library');

    act(() => result.current.dialog.onChangeRepo());

    expect(result.current.dialog.linkedRepo).toBeNull();
    expect(getProjectGitHubLink('p1')).toMatchObject(link);
  });
});

describe('useSpecDrivenGithubPush — what reaches the repository', () => {
  beforeEach(() => localStorage.clear());

  it('names the defaults that leak into the app and offers the chat choice (G41, G48)', () => {
    // quizapplication@53f029a: New_Project, and Class_Diagram_3 in main_api.py, database.py, docker-compose.yml.
    const classDiagram = { id: 'c3', title: 'Class Diagram 3', model: { type: 'ClassDiagram', version: '4.0.0', nodes: [{ id: 'e', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Quiz' } }], edges: [] } };
    const project = {
      id: 'p1', name: 'New_Project', settings: {}, currentDiagramIndices: { ClassDiagram: 1 },
      diagrams: { ClassDiagram: [{ id: 'c1', title: 'Quiz model', model: { type: 'ClassDiagram', version: '4.0.0', nodes: [], edges: [] } }, classDiagram] },
      assistantConversation: { turns: [{ role: 'user', content: 'A quiz' }, { role: 'assistant', content: 'Done' }], updatedAt: '' },
    } as never;
    const dispatch = vi.fn();
    stable.dispatch = dispatch;
    try {
      const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
      expect(result.current.dialog.defaultNames).toEqual({ projectName: 'New_Project', diagramTitle: 'Class Diagram 3' });
      expect(result.current.dialog.conversationTurns).toBe(2);
      expect(result.current.dialog.publishConversation).toBe(true);

      act(() => result.current.dialog.onPublishConversationChange(false));
      expect(dispatch).toHaveBeenCalledWith(setPublishAssistantConversation({ projectId: 'p1', publish: false }));
    } finally {
      stable.dispatch = () => {};
    }
  });
});

describe('useSpecDrivenGithubPush — pushing from the dialog records the chat choice it showed', () => {
  const chat = { turns: [{ role: 'user', content: 'A quiz' }], updatedAt: '' };
  const pushFrom = async (project: unknown) => {
    const dispatch = vi.fn();
    stable.dispatch = dispatch;
    try {
      const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project as never }));
      await act(async () => {
        await result.current.dialog.push({ useExisting: false, repoName: 'quiz', isPrivate: true });
      });
    } finally {
      stable.dispatch = () => {};
    }
    return { dispatch, pushed: buildGitHubExportEnvelope.mock.calls[0]?.[0] as { settings?: Record<string, unknown> } };
  };

  beforeEach(() => {
    localStorage.clear();
    post.mockReset();
    post.mockResolvedValue({ success: false });
    buildGitHubExportEnvelope.mockClear();
  });

  it('turns an unset choice into an explicit yes, so the trace goes with the chat the checkbox showed', async () => {
    // Only an explicit yes bundles the trace; the checkbox shows an unset choice as checked.
    const { dispatch, pushed } = await pushFrom({ id: 'p1', name: 'Quiz', settings: {}, diagrams: {}, assistantConversation: chat });
    expect(pushed.settings?.publishAssistantConversation).toBe(true);
    expect(dispatch).toHaveBeenCalledWith(setPublishAssistantConversation({ projectId: 'p1', publish: true }));
  });

  it('keeps a no, and records nothing when the dialog offered no choice', async () => {
    const declined = await pushFrom({ id: 'p1', name: 'Quiz', settings: { publishAssistantConversation: false }, diagrams: {}, assistantConversation: chat });
    expect(declined.pushed.settings?.publishAssistantConversation).toBe(false);
    expect(declined.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: setPublishAssistantConversation.type }));

    buildGitHubExportEnvelope.mockClear();
    const nothingShown = await pushFrom({ id: 'p2', name: 'Quiz', settings: {}, diagrams: {} });
    expect(nothingShown.pushed.settings?.publishAssistantConversation).toBeUndefined();
    expect(nothingShown.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: setPublishAssistantConversation.type }));
  });
});

describe('useSpecDrivenGithubPush — the trace that reaches the repository', () => {
  beforeEach(() => {
    localStorage.clear();
    setTraceStorage(memoryTraceStorage());
  });

  it('counts the operations of a traced project\'s trace, even with no chat', async () => {
    // A new chat leaves no assistantConversation, while the trace keeps every earlier request and is pushed.
    const project = { id: 'p-trace', name: 'Shop', settings: { traceabilityEnabled: true }, diagrams: {} } as never;
    await recordAssistantRequest(project, 'A shop for my cousin');
    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
    await waitFor(() => expect(result.current.dialog.traceOperations).toBeGreaterThan(0));
    expect(result.current.dialog.conversationTurns).toBe(0);
  });
});

describe('useSpecDrivenGithubPush — a run that changed the model', () => {
  const project = { id: 'p1', name: 'Library', diagrams: { ClassDiagram: [{ id: 'cd1', model: { v: 1 } }] } } as never;
  const response = (projectExport: unknown) => ({
    success: true, repo_url: '', owner: 'me', repo_name: 'library', is_first_push: false, files_uploaded: 3,
    branch: 'main', commit_sha: 'c'.repeat(40), status: 'pushed', conflict_branch: null, pull_request_url: null,
    base_run_id: null, warnings: [], project_export: projectExport,
  });
  const push = async () => {
    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
    await act(async () => {
      await result.current.dialog.push({ useExisting: true, repoName: 'library', isPrivate: true });
    });
  };

  beforeEach(() => {
    localStorage.clear();
    setProjectGitHubLink('p1', { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: 'a'.repeat(40) });
    // The run started from the model the project still holds.
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    post.mockReset();
    storeRepoModelAsProject.mockClear();
    stable.project.loadProject.mockClear();
    confirm.fn.mockClear();
    confirm.answer = false;
  });

  it('loads the model the push wrote, so the editor matches the repo', async () => {
    post.mockResolvedValue(response(runModel('Library with User')));

    await push();

    expect(confirm.fn).not.toHaveBeenCalled();
    expect(storeRepoModelAsProject).toHaveBeenCalledWith(withRunDiagram('Library'), 'p1');
    expect(stable.project.loadProject).toHaveBeenCalledWith('p1');
    // Synced at the pushed commit, its fingerprint taken once the editor settles on the new model.
    expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: 'c'.repeat(40), baselinePending: true });
  });

  it('asks nothing about the architecture planned during the run, and keeps it', async () => {
    const before = { id: 'p1', name: 'Library', diagrams: {
      ClassDiagram: [{ id: 'cd1', title: 'Classes', model: { version: '4.0.0', edges: [],
        nodes: [{ id: 'cls-book', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Book' } }] } }],
    } };
    const during = { ...before, diagrams: { ...before.diagrams, ComponentDiagram: [{ id: 'plan', title: 'Planned architecture',
      plannedBy: 'run-1', model: { version: '4.0.0', edges: [],
        nodes: [{ id: 'api', type: 'component', position: { x: 0, y: 0 }, data: { name: 'API, edited by the user' } }] } }] } } as never;
    recordRunSeedModel(RUN_ID, modelFingerprint(before as never), {
      withoutPlan: modelFingerprint(withoutPlannedDiagrams(before as never)) });
    post.mockResolvedValue(response({ project: { ...before, currentDiagramIndices: { ClassDiagram: 0 }, diagrams: {
      ClassDiagram: [{ id: 'cd1', title: 'Classes', model: { version: '4.0.0', edges: [], nodes: [
        { id: 'cls-loan', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Loan' } }] } }] } } }));

    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: during }));
    await act(async () => {
      await result.current.dialog.push({ useExisting: true, repoName: 'library', isPrivate: true });
    });

    expect(confirm.fn).not.toHaveBeenCalled();
    const taken = storeRepoModelAsProject.mock.calls[0][0] as unknown as Record<string, any>;
    expect(taken.diagrams.ClassDiagram[0].model.nodes.map((n: { id: string }) => n.id)).toEqual(['cls-loan']);
    expect(taken.diagrams.ComponentDiagram).toEqual((during as Record<string, any>).diagrams.ComponentDiagram);
  });

  it("takes only the run's class diagram: the rest of the project stays the editor's", async () => {
    // The push returns the generation request's project, which leaves out fields the editor keeps.
    const local = {
      id: 'p1', name: 'Library', schemaVersion: 3, elementLineage: { cd1: { 'cls-book': ['req-1'] } },
      diagrams: {
        ClassDiagram: [{ id: 'cd1', title: 'Classes', description: 'What the library lends',
          model: { version: '4.0.0', nodes: [{ id: 'cls-book', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Book', fillColor: '#ffcc00' } }], edges: [],
            assessments: { 'cls-book': { modelElementId: 'cls-book', elementType: 'class', score: 2 } } } }],
        AgentDiagram: [{ id: 'ad1', title: 'Agent', agentConfigForm: { llm: { provider: 'openai' } }, model: { version: '4.0.0', nodes: [], edges: [] } }],
      },
    } as never;
    const runExport = { project: {
      id: 'p1', name: 'Library', attribution: { 'cls-loan': { addedBy: 'me', addedAt: '2026-12-01T00:00:00Z' } },
      currentDiagramIndices: { ClassDiagram: 0 },
      diagrams: {
        ClassDiagram: [{ id: 'cd1', title: 'Classes', model: { version: '4.0.0', nodes: [
          { id: 'cls-book', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Book' } },
          { id: 'cls-loan', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Loan' } },
        ], edges: [], assessments: {} } }],
        AgentDiagram: [{ id: 'ad1', title: 'Agent', model: { version: '4.0.0', nodes: [], edges: [] } }],
      },
    } };
    recordRunSeedModel(RUN_ID, modelFingerprint(local));
    post.mockResolvedValue(response(runExport));

    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: local }));
    await act(async () => {
      await result.current.dialog.push({ useExisting: true, repoName: 'library', isPrivate: true });
    });

    const taken = storeRepoModelAsProject.mock.calls[0][0] as unknown as Record<string, any>;
    expect(taken.diagrams.ClassDiagram[0].model.nodes.map((n: { id: string }) => n.id)).toEqual(['cls-book', 'cls-loan']);
    expect(taken.diagrams.ClassDiagram[0].model.nodes[0].data.fillColor).toBe('#ffcc00');
    expect(taken.diagrams.ClassDiagram[0].model.assessments).toHaveProperty('cls-book.score', 2);
    expect(taken.diagrams.ClassDiagram[0].model).not.toHaveProperty('elements');
    expect(taken.diagrams.ClassDiagram[0].model).not.toHaveProperty('relationships');
    expect(taken.diagrams.ClassDiagram[0].description).toBe('What the library lends');
    expect(taken.diagrams.AgentDiagram[0].agentConfigForm).toEqual({ llm: { provider: 'openai' } });
    expect(taken).toMatchObject({ schemaVersion: 3, elementLineage: { cd1: { 'cls-book': ['req-1'] } } });
    // Who added the new class, as the push recorded it in the repository.
    expect(taken.attribution).toEqual(runExport.project.attribution);
  });

  it("keeps the editor's model when the class diagram the run changed is no longer in the project", async () => {
    post.mockResolvedValue(response({ project: { diagrams: { ClassDiagram: [{ id: 'deleted', model: { v: 2 } }] } } }));

    await push();

    expect(confirm.fn).not.toHaveBeenCalled();
    expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: 'c'.repeat(40) });
    expect(getProjectGitHubLink('p1')?.syncedModel).toBeUndefined();
  });

  it('sends the project file built for GitHub: BESSER version, trace, chat choice (G14, G40, G41)', async () => {
    post.mockResolvedValue(response(null));

    await push();

    expect(post.mock.calls[0][1]).toMatchObject({ projectExport: { builtForGitHub: 'p1' } });
  });

  it('keeps the editor model when the push wrote the model the editor sent', async () => {
    post.mockResolvedValue(response(null));

    await push();

    expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe('c'.repeat(40));
    expect(getProjectGitHubLink('p1')?.syncedModel).toBeTruthy();
  });

  // Review 2026-11-04: the editor rewrites a pulled model into its own format, so the run's seed
  // no longer matches though nobody edited anything.
  describe('when the seed no longer matches the canvas', () => {
    const BASE = 'a'.repeat(40);
    const seedBefore = (base = BASE, content = modelContentFingerprint(project)) =>
      recordRunSeedModel(RUN_ID, 'before the editor rewrote it', { baseCommitSha: base, content });
    const linkAt = (overrides: Record<string, unknown>) =>
      setProjectGitHubLink('p1', { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: BASE, ...overrides });

    beforeEach(() => post.mockResolvedValue(response(runModel('Library with User'))));

    it('does not ask when only the editor rewrote the model', async () => {
      seedBefore();
      linkAt({ syncedModel: modelFingerprint(project) });

      await push();

      expect(confirm.fn).not.toHaveBeenCalled();
      expect(storeRepoModelAsProject).toHaveBeenCalled();
    });

    it('asks about an edit saved to GitHub during the run', async () => {
      seedBefore('0'.repeat(40));
      linkAt({ syncedModel: modelFingerprint(project) });

      await push();

      expect(confirm.fn).toHaveBeenCalledTimes(1);
      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    });

    it('asks while the model has not settled', async () => {
      seedBefore();
      linkAt({ baselinePending: true });

      await push();

      expect(confirm.fn).toHaveBeenCalledTimes(1);
    });

    it('asks about an edit the settling took for the rewrite', async () => {
      seedBefore(BASE, 'the content before the edit');
      linkAt({ syncedModel: modelFingerprint(project) });

      await push();

      expect(confirm.fn).toHaveBeenCalledTimes(1);
      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    });

    it('asks when the run recorded nothing to compare with', async () => {
      recordRunSeedModel(RUN_ID, 'before the editor rewrote it');
      linkAt({ syncedModel: modelFingerprint(project) });

      await push();

      expect(confirm.fn).toHaveBeenCalledTimes(1);
    });
  });

  it('remembers what the push left in the repo, for the chat and the agent', async () => {
    const recap = { runs: [], open_items: [], open_item_count: 0, commits_since_run: [], commit_count: 0 };
    post.mockResolvedValue({ ...response(null), recap });

    await push();

    expect(getProjectGitHubLink('p1')).toMatchObject({ hasCode: true, recap });
  });

  it('keeps canvas edits made after the run started when the user keeps their model', async () => {
    // The class added on the canvas during the run must not vanish on Save to GitHub.
    recordRunSeedModel(RUN_ID, modelFingerprint({ id: 'p1', diagrams: { ClassDiagram: [{ model: { v: 0 } }] } } as never));
    post.mockResolvedValue(response(runModel('Library with User')));

    await push();

    expect(confirm.fn).toHaveBeenCalledTimes(1);
    expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    expect(stable.project.loadProject).not.toHaveBeenCalled();
    // Linked at the pushed commit, with the user's model counted as not saved there yet.
    const link = getProjectGitHubLink('p1');
    expect(link?.baseCommitSha).toBe('c'.repeat(40));
    expect(link?.syncedModel).toBeUndefined();
    expect(link?.baselinePending).toBeUndefined();
  });

  it("takes the run's model over canvas edits only when the user says so", async () => {
    recordRunSeedModel(RUN_ID, modelFingerprint({ id: 'p1', diagrams: { ClassDiagram: [{ model: { v: 0 } }] } } as never));
    confirm.answer = true;
    post.mockResolvedValue(response(runModel('Library with User')));

    await push();

    expect(confirm.fn).toHaveBeenCalledTimes(1);
    expect(storeRepoModelAsProject).toHaveBeenCalledWith(withRunDiagram('Library'), 'p1');
  });

  // BESSER#845: the run's card can load the same model before the push; the push must not take it again or ask.
  describe("once the run's card loaded the run's model", () => {
    beforeEach(() => {
      recordRunSeedModel(RUN_ID, 'the model the run started from', { content: 'the content it started from' });
      recordRunResultModel(RUN_ID, modelContentFingerprint(project));
    });

    it('neither asks nor loads it again, and counts the canvas as saved', async () => {
      post.mockResolvedValue(response(runModel('Library with User')));

      await push();

      expect(confirm.fn).not.toHaveBeenCalled();
      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
      expect(stable.project.loadProject).not.toHaveBeenCalled();
      expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: 'c'.repeat(40), syncedModel: modelFingerprint(project) });
    });

    it('neither asks nor loads it again on a pull-request push', async () => {
      post.mockResolvedValue({ ...response(runModel('Library with User')), status: 'pull_request', pull_request_branch: 'besser/update-1' });

      await push();

      expect(confirm.fn).not.toHaveBeenCalled();
      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    });

    it('asks again once the user edited the model after taking it', async () => {
      recordRunResultModel(RUN_ID, 'the content the card loaded');
      post.mockResolvedValue(response(runModel('Library with User')));

      await push();

      expect(confirm.fn).toHaveBeenCalledTimes(1);
    });
  });

  it("records the model it took as the run's own result, so the run's card no longer offers it", async () => {
    post.mockResolvedValue(response(runModel('Library with User')));

    await push();

    expect(readRunModelOutcome(RUN_ID).resultContent).toBe(
      modelContentFingerprint({ id: 'p1', name: 'Library', diagrams: { ClassDiagram: [{ model: { v: 2 } }] } } as never),
    );
  });

  it("closes the run's card offer when the user keeps their model", async () => {
    recordRunSeedModel(RUN_ID, 'another model');
    post.mockResolvedValue(response(runModel('Library with User')));

    await push();

    expect(readRunModelOutcome(RUN_ID).closed).toBe(true);
  });

  // The run's model replaces the seed with no edit by the user: the assistant's
  // "Changes go to" must stay on the app, not read the run's own classes as an edit.
  describe("the assistant's change target once the editor took the run's model", () => {
    const takenModel = { id: 'p1', name: 'Library with User', diagrams: { ClassDiagram: [{ model: { v: 2 } }] } } as never;

    beforeEach(() => {
      writeProjectLastRun('p1', RUN_ID, Date.now());
      recordRunSeedModel(RUN_ID, modelFingerprint(project), { content: modelContentFingerprint(project) });
    });

    it('stays on the app after a push', async () => {
      post.mockResolvedValue(response(runModel('Library with User')));

      await push();

      expect(storeRepoModelAsProject).toHaveBeenCalled();
      expect(readChangeTarget(takenModel)?.target).toBe('app');
    });

    it('stays on the app after a push GitHub merged with newer commits', async () => {
      post.mockResolvedValue({ ...response(runModel('Library with User')), status: 'merged' });
      get.mockResolvedValue({ project: { name: 'Library with User' } });

      await push();

      expect(storeRepoModelAsProject).toHaveBeenCalledWith({ name: 'Library with User' }, 'p1');
      expect(readChangeTarget(takenModel)?.target).toBe('app');
    });

    it('stays on the app after a pull-request push', async () => {
      post.mockResolvedValue({
        ...response(runModel('Library with User')), status: 'pull_request', pull_request_branch: 'besser/update-1',
      });

      await push();

      expect(storeRepoModelAsProject).toHaveBeenCalled();
      expect(readChangeTarget(takenModel)?.target).toBe('app');
    });

    it('goes to the model when the user keeps their own, edited model', async () => {
      recordRunSeedModel(RUN_ID, 'another model', { content: 'the content before the edit' });
      post.mockResolvedValue(response(runModel('Library with User')));

      await push();

      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
      expect(readChangeTarget(project)?.target).toBe('model');
    });
  });

  it('asks when it cannot tell which model the run started from', async () => {
    localStorage.clear();
    setProjectGitHubLink('p1', { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: 'a'.repeat(40) });
    post.mockResolvedValue(response(runModel('Library with User')));

    await push();

    expect(confirm.fn).toHaveBeenCalledTimes(1);
    expect(storeRepoModelAsProject).not.toHaveBeenCalled();
  });
});

describe('useSpecDrivenGithubPush — what is edited while the push runs', () => {
  const BASE = 'a'.repeat(40);
  const PUSHED = 'c'.repeat(40);
  const node = (id: string) => ({ id, type: 'class', position: { x: 0, y: 0 }, data: { name: id, attributes: [], methods: [] } });
  let sent: BesserProject;
  /** Edits the stored project, as an editor that is open during the push does. */
  const edit = (change: (project: BesserProject) => void) => {
    const now = ProjectStorageRepository.loadProject(sent.id)!;
    change(now);
    ProjectStorageRepository.saveProject(now);
  };
  const addBlock = (project: BesserProject) => { (project.diagrams.GUINoCodeDiagram[0].model as any).pages = [{ id: 'home', name: 'Added' }]; };
  const addClass = (project: BesserProject, id: string) => { (project.diagrams.ClassDiagram[0].model as any).nodes.push(node(id)); };
  const withClass = (project: BesserProject, id: string) => { const copy = structuredClone(project); addClass(copy, id); return copy; };

  /** Pushes the run, which added the class Loan; `during` happens before GitHub answers. */
  const push = async (during: () => void, answer: Record<string, unknown> = {}) => {
    post.mockImplementation(async () => {
      during();
      return {
        success: true, repo_url: '', owner: 'me', repo_name: 'library', is_first_push: false, files_uploaded: 3, branch: 'main',
        commit_sha: PUSHED, status: 'pushed', conflict_branch: null, pull_request_url: null, base_run_id: null, warnings: [],
        project_export: { project: withClass(sent, 'Loan') }, ...answer,
      };
    });
    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: sent }));
    await act(async () => {
      await result.current.dialog.push({ useExisting: true, repoName: 'library', isPrivate: true });
    });
    const taken = storeRepoModelAsProject.mock.calls.at(-1)?.[0] as unknown as BesserProject | undefined;
    return taken && {
      classes: (taken.diagrams.ClassDiagram[0].model as any).nodes.map((n: { id: string }) => n.id).join(),
      page: (taken.diagrams.GUINoCodeDiagram[0].model as any).pages[0]?.name,
      object: taken.diagrams.ObjectDiagram[0].title,
    };
  };

  beforeEach(() => {
    localStorage.clear();
    const created = createDefaultProject('Library', '', 'me');
    addClass(created, 'Book');
    ProjectStorageRepository.saveProject(created);
    sent = ProjectStorageRepository.loadProject(created.id)!;
    setProjectGitHubLink(sent.id, { owner: 'me', repo: 'library', branch: 'main', baseCommitSha: BASE, syncedModel: modelFingerprint(sent) });
    recordRunSeedModel(RUN_ID, modelFingerprint(sent), { baseCommitSha: BASE });
    [post, get].forEach((call) => call.mockReset());
    storeRepoModelAsProject.mockClear();
    confirm.fn.mockClear();
    confirm.answer = false;
  });

  it("stays next to the run's class, without a question, and counts as not saved to GitHub", async () => {
    const taken = await push(() => edit((project) => { addBlock(project); project.diagrams.ObjectDiagram[0].title = 'Renamed'; }));
    expect(taken).toEqual({ classes: 'Book,Loan', page: 'Added', object: 'Renamed' });
    expect(confirm.fn).not.toHaveBeenCalled();
    const link = getProjectGitHubLink(sent.id)!;
    expect(link.baseCommitSha).toBe(PUSHED);
    expect(hasUnsyncedModelChanges(ProjectStorageRepository.loadProject(sent.id)!, link)).toBe(true);
  });

  it('stays when the page editor had not saved it yet', async () => {
    const onAsked = (event: Event) => { if ((event as CustomEvent<UnsavedPageEditsRequest>).detail.save) edit(addBlock); };
    window.addEventListener(UNSAVED_PAGE_EDITS_EVENT, onAsked);
    const taken = await push(() => undefined);
    window.removeEventListener(UNSAVED_PAGE_EDITS_EVENT, onAsked);
    expect(taken).toMatchObject({ classes: 'Book,Loan', page: 'Added' });
  });

  it('stays after a pull-request push too', async () => {
    const taken = await push(() => edit(addBlock), { status: 'pull_request', pull_request_branch: 'run' });
    expect(taken).toMatchObject({ classes: 'Book,Loan', page: 'Added' });
  });

  it('is asked about when it is in the class diagram, which the run changed too', async () => {
    expect(await push(() => edit((project) => addClass(project, 'Mine')))).toBeUndefined();
    expect(confirm.fn).toHaveBeenCalledTimes(1);
  });

  it("stays when the canvas held the run's model already", async () => {
    addClass(sent, 'Loan');
    ProjectStorageRepository.saveProject(sent);
    recordRunResultModel(RUN_ID, modelContentFingerprint(sent));
    expect(await push(() => edit(addBlock))).toBeUndefined();
    expect(confirm.fn).not.toHaveBeenCalled();
    expect(hasUnsyncedModelChanges(ProjectStorageRepository.loadProject(sent.id)!, getProjectGitHubLink(sent.id)!)).toBe(true);
  });

  describe('and GitHub merged the push with what others changed', () => {
    const merged = { status: 'merged', base_run_id: 'f'.repeat(32) };
    beforeEach(() => get.mockImplementation(async () => ({ project: withClass(withClass(sent, 'Loan'), 'Theirs') })));

    it("stays with the run's class; the branch is ahead, for Save and merge", async () => {
      expect(await push(() => edit(addBlock), merged)).toMatchObject({ classes: 'Book,Loan', page: 'Added' });
      expect(getProjectGitHubLink(sent.id)?.baseCommitSha).toBe(BASE);
      expect(readProjectLastRun(sent.id)?.runId).not.toBe(merged.base_run_id);
    });

    it('is loaded when nothing was edited', async () => {
      expect(await push(() => undefined, merged)).toMatchObject({ classes: 'Book,Loan,Theirs' });
      expect(getProjectGitHubLink(sent.id)).toMatchObject({ baseCommitSha: PUSHED, baselinePending: true });
    });
  });
});

describe('useSpecDrivenGithubPush — a run that was sent the required links open', () => {
  const node = (id: string) => ({ id, type: 'class', position: { x: 0, y: 0 }, data: { name: id } });
  const madeOn = (extra: object = {}) => ({
    id: 'made-on', type: 'ClassBidirectional', source: 'Use', target: 'Reparation',
    data: { sourceMultiplicity: '1', targetMultiplicity: '0..*', sourceNavigable: false, targetNavigable: true, ...extra },
  });
  const projectWith = (...edges: object[]) => ({
    id: 'p1', name: 'Passport', currentDiagramIndices: { ClassDiagram: 0 },
    diagrams: { ClassDiagram: [{ id: 'cd1', title: 'Passport', model: { version: '4.0.0', type: 'ClassDiagram', nodes: [node('Use'), node('Reparation')], edges } }] },
  }) as unknown as BesserProject;
  const edgesOf = (data: any) => (data.project ?? data).diagrams.ClassDiagram[0].model.edges;
  const RUN_COMMIT = 'c'.repeat(40);
  const SAVED_COMMIT = 'd'.repeat(40);
  const SAVED_RUN = 'f'.repeat(32);

  /** What the repository's branches hold, as the server writes them. */
  let repo: Record<string, any>;
  const save = vi.fn((_body: any) => ({ status: 'pushed', commit_sha: SAVED_COMMIT }));
  const importHead = vi.fn(() => ({ run_id: SAVED_RUN, commit_sha: SAVED_COMMIT }));
  const push = async (project: BesserProject, result: Record<string, unknown> = {}) => {
    // The run gives back what it got, with a class of its own.
    const run = { version: '2.0.0', project: structuredClone(withRequiredLinksInForms(project)) as any };
    run.project.diagrams.ClassDiagram[0].model.nodes.push(node('Payment'));
    const response = {
      success: true, repo_url: '', owner: 'me', repo_name: 'passport', is_first_push: false, files_uploaded: 3,
      branch: 'main', commit_sha: RUN_COMMIT, status: 'pushed', conflict_branch: null, pull_request_url: null,
      pull_request_branch: null, base_run_id: null, warnings: [], project_export: run, ...result,
    };
    repo[response.conflict_branch ?? response.pull_request_branch ?? 'main'] ??= response.project_export;
    post.mockImplementation(async (path: string, body: any) => {
      if (path === '/spec-driven/import-github-run') return importHead();
      if (path !== '/github/project/save') return response;
      const saved = save(body);
      repo[body.branch] = body.project_export;
      return saved;
    });
    get.mockImplementation(async (path: string) =>
      ({ success: true, project: repo[new URLSearchParams(path.split('?')[1]).get('branch')!] }));
    const { result: hook } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
    await act(async () => { await hook.current.dialog.push({ useExisting: true, repoName: 'passport', isPrivate: true }); });
  };
  const startRun = (project: BesserProject) => {
    recordRunSeedModel(RUN_ID, modelFingerprint(project), { openedLinks: openedLinks(project) });
    return project;
  };

  beforeEach(() => {
    localStorage.clear();
    setProjectGitHubLink('p1', { owner: 'me', repo: 'passport', branch: 'main', baseCommitSha: 'a'.repeat(40) });
    repo = {};
    save.mockReset().mockImplementation(() => ({ status: 'pushed', commit_sha: SAVED_COMMIT }));
    importHead.mockReset().mockImplementation(() => ({ run_id: SAVED_RUN, commit_sha: SAVED_COMMIT }));
    post.mockReset();
    get.mockReset();
    stable.project.loadProject.mockClear();
    storeRepoModelAsProject.mockClear();
    confirm.fn.mockClear();
    confirm.answer = false;
  });

  it('leaves the arrows as drawn in the repository and on the canvas', async () => {
    await push(startRun(projectWith(madeOn())));

    expect(edgesOf(repo.main)).toEqual([madeOn()]);
    expect(repo.main.project.diagrams.ClassDiagram[0].model.nodes).toContainEqual(node('Payment'));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ owner: 'me', repo: 'passport', branch: 'main', base_commit_sha: RUN_COMMIT }));
    expect(edgesOf(storeRepoModelAsProject.mock.lastCall![0])).toEqual([madeOn()]);
    expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: SAVED_COMMIT, baselinePending: true });
  });

  it('does so when GitHub merged the push with newer commits, and keeps what those changed', async () => {
    repo.main = { project: projectWith(madeOn({ sourceNavigable: true, name: 'made on' }), { ...madeOn(), id: 'of a teammate' }) };
    await push(startRun(projectWith(madeOn())), { status: 'merged' });

    const merged = [madeOn({ name: 'made on' }), { ...madeOn(), id: 'of a teammate' }];
    expect(edgesOf(repo.main)).toEqual(merged);
    expect(edgesOf(storeRepoModelAsProject.mock.lastCall![0])).toEqual(merged);
    expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: SAVED_COMMIT, baselinePending: true });
  });

  it.each([
    ['pull_request', { pull_request_branch: 'besser/update-1' }, 'besser/update-1'],
    ['conflict', { conflict_branch: 'besser/sync-1' }, 'besser/sync-1'],
  ])('does so on the branch of a push that ends as a %s', async (status, branches, branch) => {
    await push(startRun(projectWith(madeOn())), { status, ...branches });

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ branch }));
    expect(edgesOf(repo[branch])).toEqual([madeOn()]);
    expect(edgesOf(storeRepoModelAsProject.mock.lastCall![0])).toEqual([madeOn()]);
  });

  it('does so when the user keeps their own model', async () => {
    startRun(projectWith(madeOn()));
    await push(projectWith(madeOn({ name: 'edited since' })));

    expect(confirm.fn).toHaveBeenCalledTimes(1);
    expect(edgesOf(repo.main)[0].data.sourceNavigable).toBe(false);
    expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe(SAVED_COMMIT);
  });

  it('counts the model as not saved when GitHub could not be put right, with the arrows as drawn on the canvas', async () => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    save.mockImplementation(() => { throw new ApiError(502, 'GitHub is down'); });
    await push(startRun(projectWith(madeOn())));

    expect(edgesOf(storeRepoModelAsProject.mock.lastCall![0])).toEqual([madeOn()]);
    const link = getProjectGitHubLink('p1');
    expect(link?.baseCommitSha).toBe(RUN_COMMIT);
    expect([link?.syncedModel, link?.baselinePending]).toEqual([undefined, undefined]);
  });

  it('makes no commit of its own when no link was opened, or the run changed no model', async () => {
    await push(startRun(projectWith(madeOn({ sourceMultiplicity: '0..1' }))));
    await push(startRun(projectWith(madeOn())), { project_export: null });
    expect(save).not.toHaveBeenCalled();
    expect(importHead).not.toHaveBeenCalled();
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe(RUN_COMMIT);
  });

  // The commit that puts the arrows back moves the branch past the commit the server starts the next run from.
  describe('and the push after it', () => {
    const FINISHED_AT = 1000;
    /** What only the editor keeps: the server's copy of the project lacks it. */
    const withAgent = (project: BesserProject) => {
      const agent = { id: 'ad1', title: 'Helpdesk', agentConfigForm: { llm: { model: 'gpt-x' } }, model: { version: '4.0.0', nodes: [], edges: [] } };
      return { ...project, diagrams: { ...project.diagrams, AgentDiagram: [agent] } } as unknown as BesserProject;
    };
    const asExported = ({ project }: any) => {
      const copy = structuredClone(project);
      copy.diagrams.AgentDiagram?.forEach((diagram: any) => delete diagram.agentConfigForm);
      return { version: '2.0.0', project: copy };
    };
    beforeEach(() => {
      writeProjectLastRun('p1', RUN_ID, FINISHED_AT);
      buildGitHubExportEnvelope.mockImplementation(async (project: any) => asExported({ project }));
    });
    afterEach(() => {
      buildGitHubExportEnvelope.mockReset().mockImplementation(async (project: { id: string }) => ({ builtForGitHub: project.id }));
    });

    it('starts the next run from that commit, so GitHub has nothing to merge', async () => {
      await push(startRun(projectWith(madeOn())));

      expect(readNextRunBase('p1')).toEqual({ runId: SAVED_RUN, at: FINISHED_AT });
      // For the rest of the editor the finished run stays the project's last one.
      expect(readProjectLastRun('p1')).toMatchObject({ runId: RUN_ID, at: FINISHED_AT });
    });

    it('does so after a push GitHub merged with newer commits', async () => {
      repo.main = { project: projectWith(madeOn({ sourceNavigable: true }), { ...madeOn(), id: 'of a teammate' }) };
      await push(startRun(projectWith(madeOn())), { status: 'merged', base_run_id: '1'.repeat(32) });

      expect(readNextRunBase('p1')?.runId).toBe(SAVED_RUN);
    });

    it.each([
      ['the code cannot be read back', () => { throw new ApiError(429, 'busy'); }],
      ['someone pushed in between', () => ({ run_id: SAVED_RUN, commit_sha: '9'.repeat(40) })],
    ])('leaves the run as the next base when %s', async (_when, answer) => {
      importHead.mockImplementation(answer);
      await push(startRun(projectWith(madeOn())));

      expect(readNextRunBase('p1')?.runId).toBe(RUN_ID);
      expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: SAVED_COMMIT, baselinePending: true });
    });

    it('keeps the project when a merge brings nothing but what was pushed', async () => {
      const project = withAgent(projectWith(madeOn()));
      // The server writes its keys in another order and says who added what.
      const { diagrams, ...rest } = asExported({ project }).project;
      repo.main = { version: '2.0.0', project: { attribution: { Use: { addedBy: 'me' } }, diagrams, ...rest } };
      await push(startRun(project), { status: 'merged', project_export: null, base_run_id: '1'.repeat(32) });

      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
      expect(stable.project.loadProject).not.toHaveBeenCalled();
      expect(getProjectGitHubLink('p1')).toMatchObject({ baseCommitSha: RUN_COMMIT, syncedModel: modelFingerprint(project) });
      expect(readNextRunBase('p1')?.runId).toBe('1'.repeat(32));
    });

    it('keeps the project when the same run is pushed again', async () => {
      const project = startRun(withAgent(projectWith(madeOn())));
      await push(project);
      const taken = storeRepoModelAsProject.mock.lastCall![0] as unknown as BesserProject;
      expect(taken.diagrams.AgentDiagram[0]).toHaveProperty('agentConfigForm');
      recordRunResultModel(RUN_ID, modelContentFingerprint(taken));
      storeRepoModelAsProject.mockClear();

      await push(taken, { status: 'merged', project_export: structuredClone(repo.main) });

      expect(save).toHaveBeenCalledTimes(1);
      expect(confirm.fn).not.toHaveBeenCalled();
      expect(storeRepoModelAsProject).not.toHaveBeenCalled();
      expect(getProjectGitHubLink('p1')?.syncedModel).toBe(modelFingerprint(taken));
    });

    it('loads the merged project when someone else changed it', async () => {
      const project = withAgent(projectWith(madeOn()));
      repo.main = asExported({ project: projectWith(madeOn({ targetMultiplicity: '1..*' })) });
      await push(startRun(project), { status: 'merged', project_export: null, base_run_id: '1'.repeat(32) });

      expect(edgesOf(storeRepoModelAsProject.mock.lastCall![0])[0].data.targetMultiplicity).toBe('1..*');
      expect(readProjectLastRun('p1')?.runId).toBe('1'.repeat(32));
    });
  });
});

describe('useSpecDrivenGithubPush — a push that did not land on the branch', () => {
  const project = { id: 'p1', name: 'Library', diagrams: { ClassDiagram: [{ id: 'cd1', model: { v: 1 } }] } } as never;
  const base = 'a'.repeat(40);
  const response = (extra: Record<string, unknown>) => ({
    success: true, repo_url: '', owner: 'acme', repo_name: 'library', is_first_push: false, files_uploaded: 3,
    branch: 'main', commit_sha: 'c'.repeat(40), conflict_branch: null, pull_request_url: null,
    pull_request_branch: null, base_run_id: null, warnings: [], project_export: null, ...extra,
  });
  const push = async (pushMode: 'commit' | 'pull_request' = 'commit') => {
    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
    await act(async () => {
      await result.current.dialog.push({ useExisting: true, owner: 'acme', repoName: 'library', isPrivate: true, pushMode });
    });
  };

  beforeEach(() => {
    localStorage.clear();
    setProjectGitHubLink('p1', { owner: 'acme', repo: 'library', branch: 'main', baseCommitSha: base });
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    confirm.fn.mockClear();
    confirm.answer = false;
    post.mockReset();
    storeRepoModelAsProject.mockClear();
    stable.project.loadProject.mockClear();
  });

  it('sends the owner of the linked repository, e.g. an organization', async () => {
    post.mockResolvedValue(response({ status: 'pushed' }));

    await push();

    expect(post.mock.calls[0][1].deploy_config).toMatchObject({ owner: 'acme', repo_name: 'library', base_commit_sha: base });
  });

  it('remembers a conflict branch on the project, so the GitHub menu can offer its pull request later', async () => {
    post.mockResolvedValue(response({ status: 'conflict', commit_sha: 'd'.repeat(40), conflict_branch: 'besser/sync-ddddddd' }));

    await push();

    const link = getProjectGitHubLink('p1');
    expect(link?.pendingChange).toMatchObject({ kind: 'conflict', branch: 'besser/sync-ddddddd' });
    expect(link?.baseCommitSha).toBe(base); // the branch did not move
  });

  it("shows the run's model after a pull-request push, unsaved against the branch until the PR is merged", async () => {
    post.mockResolvedValue(response({
      status: 'pull_request', pull_request_url: 'https://github.com/acme/library/pull/7',
      pull_request_branch: 'besser/update-1234abcd', project_export: runModel('Library with Loan'),
    }));

    await push('pull_request');

    expect(storeRepoModelAsProject).toHaveBeenCalledWith(withRunDiagram('Library'), 'p1');
    expect(stable.project.loadProject).toHaveBeenCalledWith('p1');
    const link = getProjectGitHubLink('p1');
    expect(link?.baseCommitSha).toBe(base);
    expect(link?.syncedModel).toBeUndefined();
    expect(link?.pendingChange).toMatchObject({
      kind: 'pull_request', branch: 'besser/update-1234abcd', pullRequestUrl: 'https://github.com/acme/library/pull/7',
    });
  });

  it("keeps the user's newer canvas after a pull-request push when they keep their model", async () => {
    recordRunSeedModel(RUN_ID, 'another model');
    post.mockResolvedValue(response({
      status: 'pull_request', pull_request_url: 'https://github.com/acme/library/pull/7',
      pull_request_branch: 'besser/update-1234abcd', project_export: runModel('Library with Loan'),
    }));

    await push('pull_request');

    expect(confirm.fn).toHaveBeenCalledTimes(1);
    expect(storeRepoModelAsProject).not.toHaveBeenCalled();
    expect(getProjectGitHubLink('p1')?.pendingChange).toMatchObject({ kind: 'pull_request' });
  });
});

describe('useSpecDrivenGithubPush — sign-in', () => {
  beforeEach(() => {
    stable.auth.login.mockClear();
    sessionStorage.clear();
  });

  it('waits while the stored session is being checked instead of starting a new sign-in', () => {
    Object.assign(stable.auth, { isAuthenticated: false, isChecking: true, githubSession: null });
    try {
      renderHook(() => useSpecDrivenGithubPush({ currentProject: { id: 'p1', name: 'Library' } as never }));
      expect(stable.auth.login).not.toHaveBeenCalled();
    } finally {
      Object.assign(stable.auth, { isAuthenticated: true, isChecking: false, githubSession: 'session' });
    }
  });
});

describe('useSpecDrivenGithubPush — analytics', () => {
  const project = { id: 'p1', name: 'Library', diagrams: { ClassDiagram: [{ id: 'cd1', model: { v: 1 } }] } } as never;
  const push = async () => {
    const { result } = renderHook(() => useSpecDrivenGithubPush({ currentProject: project }));
    await act(async () => {
      await result.current.dialog.push({ useExisting: false, repoName: 'library', isPrivate: true });
    });
  };

  beforeEach(() => {
    localStorage.clear();
    recordRunSeedModel(RUN_ID, modelFingerprint(project));
    post.mockReset();
    track.mockClear();
  });

  it('reports a completed push with its outcome and counts, never the repository', async () => {
    post.mockResolvedValue({
      success: true, repo_url: 'https://github.com/me/library', owner: 'me', repo_name: 'library',
      is_first_push: true, files_uploaded: 12, branch: 'main', commit_sha: 'c'.repeat(40), status: 'pushed',
      conflict_branch: null, pull_request_url: null, base_run_id: null, warnings: ['w'], project_export: null,
    });

    await push();

    expect(track).toHaveBeenCalledWith('github_push_completed', {
      status: 'pushed',
      new_repo: true,
      to_linked_repo: false,
      is_private: true,
      push_mode: 'commit',
      is_first_push: true,
      files_uploaded: 12,
      warnings_count: 1,
      took_run_model: false,
    });
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/library|github\.com|cccc/);
  });

  it('reports a failed push with the same code the dialog shows', async () => {
    post.mockRejectedValue(new ApiError(409, 'name already exists on this account'));

    await push();

    expect(track).toHaveBeenCalledWith('github_push_failed', {
      code: 'conflict',
      new_repo: true,
      error_type: 'ApiError',
      http_status: 409,
      network_error: false,
    });
    expect(track).not.toHaveBeenCalledWith('github_push_completed', expect.anything());
  });
});
