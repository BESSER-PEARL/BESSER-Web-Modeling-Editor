/**
 * The change view (D4 W10): the chat of a change's thread, its header and its tabs. The chat engine is the real one
 * (`useAssistantLogic` in lab mode); the canvas and the preview are stubs, since their own tests cover them.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../../../app/store/store';
import { ApiError } from '../../../shared/api/api-client';
import {
  dropLabChange,
  getLabChange,
  getLabDiff,
  getLabHome,
  getLabReview,
  startLabRun,
  type LabChangeDetail,
  type LabHomeResponse,
  type LabThreadItem,
} from '../../../shared/api/lab';
import { resetGitHubAuthForTests, signInToGitHubForTests } from '../../../shared/services/github/githubAuth';
import { getOpenLabChange, requestLabView } from '../../../shared/services/labSession';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { conversationStore } from '../../assistant';
import { LabAuthGate } from '../LabAuthGate';
import { LabChangeView } from '../LabChangeView';
import { labProposalChangeId } from '../labDone';
import { labProjectId } from '../labProject';
import { LAB_CHANGE_POLL_MS } from '../useLabChange';

const lab = vi.hoisted(() => ({ connectCalls: 0 }));

vi.mock('../../../shared/constants/constant', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/constants/constant')>()),
  LAB_BUILD: true,
}));
vi.mock('../../../shared/services/labConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/services/labConfig')>()),
  resolveLabEnabled: vi.fn(async () => true),
}));
vi.mock('../../../shared/api/lab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/api/lab')>()),
  getLabHome: vi.fn(),
  getLabChange: vi.fn(),
  getLabReview: vi.fn(),
  getLabDiff: vi.fn(),
  startLabRun: vi.fn(),
  dropLabChange: vi.fn(),
  openLabPullRequests: vi.fn(),
  updateLabChangeFromBase: vi.fn(),
  closeLabChange: vi.fn(),
}));
// The durable-run follow the chat uses for a run in progress.
const followSpecDrivenRun = vi.hoisted(() => vi.fn());
vi.mock('../../spec-driven/services/specDrivenSseClient', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  followSpecDrivenRun,
}));
// The modeling agent's socket is never opened in the lab build; a fake client proves it.
vi.mock('../../assistant/services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../assistant/services')>();
  const unsubscribe = () => {};
  class FakeAssistantClient {
    onMessage() { return unsubscribe; }
    onConnection() { return unsubscribe; }
    onTyping() { return unsubscribe; }
    onInjection() { return unsubscribe; }
    onAction() { return unsubscribe; }
    clearHandlers() {}
    connect() { lab.connectCalls += 1; return Promise.resolve(); }
    disconnect() {}
    resetSession() {}
    setContextProvider() {}
    setHistoryProvider() {}
    sendHistoryWithNextMessage() {}
    restartWithHistoryOnNextMessage() {}
    sendMessage() { return 'sent'; }
    sendVoiceMessage() { return 'sent'; }
    sendFrontendEvent() { return 'sent'; }
    get connected() { return true; }
    get connectionState() { return 'connected'; }
  }
  const shared = new FakeAssistantClient();
  return { ...actual, AssistantClient: FakeAssistantClient, getSharedAssistantClient: () => shared };
});
vi.mock('react-toastify', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), update: vi.fn(), dismiss: vi.fn() }),
  ToastContainer: () => null,
}));
const confirm = vi.hoisted(() => ({ answer: true }));
vi.mock('../../../shared/services/confirm/globalConfirm', () => ({ globalConfirm: vi.fn(async () => confirm.answer) }));
// The editor's shell has its own tests: here it is its lab slots around the page.
vi.mock('../../../app/shell/WorkspaceShell', () => ({
  WorkspaceShell: ({ children, lab, onOpenProjectHub }: {
    children: React.ReactNode;
    lab: { actions: React.ReactNode; conversation: React.ReactNode };
    onOpenProjectHub: () => void;
  }) => (
    <div data-testid="editor-shell">
      <header>
        <button type="button" onClick={() => onOpenProjectHub()}>BESSER</button>
        {lab.actions}
      </header>
      <main>{children}</main>
      {lab.conversation}
    </div>
  ),
}));
vi.mock('../../../app/hooks/useStorageSync', () => ({ useStorageSync: () => {} }));
// Stubs: the canvas and the preview have their own tests.
vi.mock('../../editors/EditorView', () => ({ EditorView: () => <div data-testid="lab-canvas" /> }));
vi.mock('../LabPreviewTab', () => ({
  LabPreviewTab: ({ visible }: { visible: boolean }) => <div data-testid="lab-preview" data-visible={String(visible)} />,
}));

const SESSION = 'gh-session-0123456789';
const CHANGE_ID = '0123456789ab';
const RUN = 'f'.repeat(32);
const NOW = Math.floor(Date.now() / 1000);

const HOME = (login: string, isAdmin = false): LabHomeResponse => ({
  user: { login, isAdmin },
  bases: [],
  runs: { inProgress: [], cap: 2 },
  meters: {
    month: '2026-11',
    user: { spentUsd: 3, reservedUsd: 0, capUsd: 75 },
    instance: { spentUsd: 20, reservedUsd: 0, capUsd: 300 },
  },
  previewSlots: 1,
  linkMode: 'reflink',
  memory: { enabled: true, reason: '', count: 0, max: 60 },
  labKey: true,
});

const classModel = (...classNames: string[]) => ({
  version: '4.0.0',
  id: 'model',
  title: '',
  type: 'ClassDiagram',
  nodes: classNames.map((name) => ({
    id: `id-${name}`,
    type: 'class',
    position: { x: 0, y: 0 },
    width: 160,
    height: 100,
    measured: { width: 160, height: 100 },
    data: { name, stereotype: null, attributes: [], methods: [] },
  })),
  edges: [],
  assessments: {},
});

function change(overrides: Partial<LabChangeDetail> = {}): LabChangeDetail {
  return {
    changeId: CHANGE_ID,
    title: 'Note element',
    kind: 'editor_element',
    status: 'open',
    baseBranch: null,
    outcome: null,
    owner: 'jordi',
    phase: 'built',
    repos: ['frontend'],
    behind: {},
    run: null,
    pullRequests: [],
    cost: { usd: 1.2, turns: 20, elapsedSeconds: 300, runs: 2 },
    requestedBy: ['jordi'],
    createdAt: NOW - 3600,
    updatedAt: NOW - 60,
    closedAt: null,
    branches: { frontend: 'lab/note-element' },
    bases: [],
    view: null,
    thread: [],
    runs: [],
    ...overrides,
  };
}

const message = (id: string, login: string, text: string, at: number, model: Record<string, unknown> | null = null): LabThreadItem => ({
  type: 'message', id, at, login, text, action: 'auto', model,
});

/** What the router sent the change view: shown so a test can see the state being cleared. */
const StateProbe: React.FC = () => {
  const location = useLocation();
  return (
    <>
      <pre data-testid="router-state">{JSON.stringify(location.state)}</pre>
      <pre data-testid="router-path">{location.pathname}</pre>
    </>
  );
};

/** `onLeave` of the last rendered view. */
const leave = vi.fn();

/** The change in the editor, at `entry` under the change's own address (`/` is its canvas). */
async function renderView(detail: LabChangeDetail, { login = 'ana', isAdmin = false, entry = '/' as string | { pathname: string; state: unknown } } = {}) {
  const changeId = detail.changeId;
  vi.mocked(getLabHome).mockResolvedValue(HOME(login, isAdmin));
  signInToGitHubForTests(SESSION, login);
  vi.mocked(getLabChange).mockResolvedValue(detail);
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[entry]}>
        <LabAuthGate>
          <LabChangeView changeId={changeId} onLeave={leave} />
          <StateProbe />
        </LabAuthGate>
      </MemoryRouter>
    </Provider>,
  );
  await screen.findByTestId('lab-change-actions');
}

beforeEach(() => {
  localStorage.clear();
  resetGitHubAuthForTests();
  conversationStore.clear();
  confirm.answer = true;
  leave.mockReset();
  lab.connectCalls = 0;
  vi.mocked(startLabRun).mockReset().mockImplementation(() => ({
    controller: new AbortController(),
    abort: () => {},
    events: (async function* () {})(),
  }));
  vi.mocked(getLabReview).mockReset().mockImplementation(async (_session, changeId) => ({
    changeId, pullRequests: [], lifecycle: 'open', closable: false, closableNote: '', nextPollSeconds: null, fetchedAt: 0,
  }));
  vi.mocked(getLabDiff).mockReset().mockResolvedValue({ changeId: CHANGE_ID, repos: [] } as never);
  vi.mocked(dropLabChange).mockReset();
  followSpecDrivenRun.mockReset();
});
afterEach(() => {
  cleanup();
});

describe('LabChangeView chat', () => {
  it('renders the senders of a thread with two logins, and opens the change for the chat', async () => {
    await renderView(change({
      thread: [message('m1', 'jordi', 'Add a Note element to class diagrams', NOW - 300), message('m2', 'ana', 'Give it a colour too', NOW - 200)],
    }));
    expect(getOpenLabChange()).toBe(CHANGE_ID);
    expect(await screen.findByText('Add a Note element to class diagrams')).toBeTruthy();
    expect(screen.getByText('Give it a colour too')).toBeTruthy();
    expect(screen.getByText('@jordi')).toBeTruthy();
    expect(screen.getByText('@ana')).toBeTruthy();
    expect(lab.connectCalls).toBe(0);
  });

  it("shows the continuation line on another user's change only", async () => {
    await renderView(change({ owner: 'jordi' }), { login: 'ana' });
    expect(screen.getByTestId('lab-change-continuation')).toHaveTextContent(
      "@jordi's change. Your messages continue it and are signed with your login.",
    );
    cleanup();
    await renderView(change({ owner: 'ana' }), { login: 'ana' });
    expect(screen.queryByTestId('lab-change-continuation')).toBeNull();
  });

  it('follows a run of the change in progress, and gives the composer over to it', async () => {
    followSpecDrivenRun.mockReturnValue({ controller: new AbortController(), abort: () => {}, events: (async function* () {})() });
    await renderView(change({
      phase: 'running',
      run: { runId: RUN, changeId: CHANGE_ID, login: 'jordi', step: 'build', startedAt: NOW - 180 },
      thread: [
        message('m1', 'jordi', 'Build it', NOW - 200),
        { type: 'run', runId: RUN, at: NOW - 180, login: 'jordi', status: 'running', lab: null, error: null, costUsd: null, planVersion: null },
      ],
    }));
    await waitFor(() => expect(followSpecDrivenRun).toHaveBeenCalledWith(RUN, 0, SESSION));
    expect(screen.getByTestId('lab-change-running')).toHaveTextContent("@jordi's build is running (3 min).");
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  // W5-B hand-off 2b: a run a teammate started while the change was open showed only when it ended.
  it('follows a run a teammate starts while the change is open, from the re-read thread', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      followSpecDrivenRun.mockReturnValue({ controller: new AbortController(), abort: () => {}, events: (async function* () {})() });
      const first = message('m1', 'jordi', 'Add a Note element', NOW - 300);
      await renderView(change({ thread: [first] }));
      expect(await screen.findByText('Add a Note element')).toBeTruthy();
      vi.mocked(getLabChange).mockResolvedValue(change({
        phase: 'running',
        updatedAt: NOW,
        run: { runId: RUN, changeId: CHANGE_ID, login: 'jordi', step: 'build', startedAt: NOW - 5 },
        thread: [
          first,
          message('m2', 'jordi', 'Build it now', NOW - 10),
          { type: 'run', runId: RUN, at: NOW - 5, login: 'jordi', status: 'running', lab: null, error: null, costUsd: null, planVersion: null },
        ],
      }));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(LAB_CHANGE_POLL_MS);
      });

      await waitFor(() => expect(followSpecDrivenRun).toHaveBeenCalledWith(RUN, 0, SESSION));
      expect(screen.getByText('Build it now')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the home's first message once, then clears it from the history entry", async () => {
    await renderView(change({ status: 'draft', phase: 'draft', title: '' }), {
      entry: { pathname: '/', state: { labStart: { message: 'Add a TOML generator', issue: { repo: 'besser', number: 744 } } } },
    });
    await waitFor(() => expect(startLabRun).toHaveBeenCalledTimes(1));
    expect(vi.mocked(startLabRun).mock.calls[0][0]).toMatchObject({
      message: 'Add a TOML generator',
      issue: { repo: 'besser', number: 744 },
      changeId: CHANGE_ID,
      githubSession: SESSION,
    });
    await waitFor(() => expect(screen.getByTestId('router-state')).toHaveTextContent('null'));
    // A later read of the change does not send it again.
    await act(async () => {
      requestLabView({ kind: 'changes', changeId: CHANGE_ID });
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(startLabRun).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('router-path')).toHaveTextContent('/changes');
  });
});

describe('LabChangeView model', () => {
  // D4 test 10 (canvas part): a browser without the change's project rebuilds it from the thread.
  it('rebuilds the canvas project from the thread when this browser has none, and stays on the canvas', async () => {
    expect(ProjectStorageRepository.getAllProjects()).toEqual([]);
    await renderView(change({
      phase: 'planned',
      thread: [
        message('m1', 'jordi', 'Add a Note element', NOW - 300),
        {
          type: 'run', runId: 'r1', at: NOW - 200, login: 'jordi', status: 'done', error: null, costUsd: 0.4, planVersion: 1,
          lab: {
            step: 'plan', changeId: CHANGE_ID, title: 'Note element', kind: 'editor_element', plan: null,
            modelProposal: { title: 'Note metamodel', diagramType: 'ClassDiagram', model: classModel('Note', 'Page') },
            repoChanges: [], checks: [], checklist: [], summary: '', stopReason: 'completed', finalText: '', report: null,
            pullRequests: [], cost: { usd: 0.4, turns: 5, elapsedSeconds: 60, runs: 1 }, issues: [], noteProposals: [],
          },
        },
      ],
    }));
    expect(await screen.findByTestId('lab-canvas')).toBeTruthy();
    const project = ProjectStorageRepository.loadProject(labProjectId(CHANGE_ID))!;
    const [diagram] = project.diagrams.ClassDiagram;
    expect(labProposalChangeId(diagram)).toBe(CHANGE_ID);
    expect((diagram.model as { nodes: { id: string }[] }).nodes.map((node) => node.id)).toEqual(['id-Note', 'id-Page']);
    expect(store.getState().workspace.project?.id).toBe(labProjectId(CHANGE_ID));
    // The project is named after the change, and the proposal banner sits above the canvas.
    expect(project.name).toBe('Note element');
    expect(screen.getByRole('region', { name: 'Proposed model' })).toBeTruthy();
    expect(screen.getByTestId('router-path').textContent).toBe('/');
  });

  it('opens a built change that has no model on what was built, and leads with the conversation while a change has no model', async () => {
    const built: NonNullable<LabChangeDetail['view']> = {
      step: 'build', changeId: CHANGE_ID, title: 'Note element', kind: 'editor_element',
      repoChanges: [{ repo: 'frontend', branch: 'lab/note-element', base: 'develop', files: [{ path: 'a.ts', status: 'added' }] }],
      checks: [], checklist: [], summary: '', stopReason: 'completed', report: null,
      pullRequests: [], cost: { usd: 0.4, turns: 5, elapsedSeconds: 60, runs: 1 }, issues: [],
    };
    // A change of its own: the store still holds the project, with its model, of the test before.
    const other = 'ffffffffffff';
    await renderView(change({ changeId: other, phase: 'built', view: { ...built, changeId: other } }));
    await waitFor(() => expect(screen.getByTestId('router-path').textContent).toBe('/changes'));
    cleanup();
    await renderView(change({ changeId: other, phase: 'draft', status: 'draft', view: null }));
    // No model to draw yet: the conversation is the page, once, and there is no docked copy to hide.
    const page = await screen.findByTestId('lab-conversation-page');
    expect(within(page).getByRole('region', { name: 'Conversation' })).toBeTruthy();
    expect(screen.getAllByRole('region', { name: 'Conversation' })).toHaveLength(1);
    expect(screen.queryByTestId('lab-canvas')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hide the conversation' })).toBeNull();
    expect(screen.getByTestId('router-path').textContent).toBe('/');
    // The user's own choice wins: the canvas, with the conversation docked beside it, and back.
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Work on the model canvas/ }));
    expect(await screen.findByTestId('lab-canvas')).toBeTruthy();
    expect(screen.queryByTestId('lab-conversation-page')).toBeNull();
    expect(screen.getByRole('button', { name: 'Hide the conversation' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Work in the conversation/ }));
    expect(await screen.findByTestId('lab-conversation-page')).toBeTruthy();
  });
});

describe('LabChangeView pages and views', () => {
  it('shows Try it at /try, visible while the page is, and not on the canvas', async () => {
    await renderView(change(), { entry: '/try' });
    expect(screen.getByTestId('lab-preview')).toHaveAttribute('data-visible', 'true');
    cleanup();
    await renderView(change());
    expect(screen.queryByTestId('lab-preview')).toBeNull();
  });

  it('opens the view a card asks for: the pull-request dialog, Try it, the Changes page with the diff', async () => {
    await renderView(change({ view: null }));
    await act(async () => {
      requestLabView({ kind: 'pullRequest', changeId: CHANGE_ID });
    });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Open pull request' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await act(async () => {
      requestLabView({ kind: 'tryIt', changeId: CHANGE_ID });
    });
    expect(screen.getByTestId('router-path').textContent).toBe('/try');
    expect(screen.getByTestId('lab-preview')).toHaveAttribute('data-visible', 'true');

    await act(async () => {
      requestLabView({ kind: 'changes', changeId: CHANGE_ID, file: { repo: 'frontend', path: 'a.ts' } });
    });
    expect(screen.getByTestId('router-path').textContent).toBe('/changes');
    await waitFor(() => expect(getLabDiff).toHaveBeenCalledWith(SESSION, CHANGE_ID, undefined));

    // A request for another change is not this view's.
    await act(async () => {
      requestLabView({ kind: 'tryIt', changeId: 'another' });
    });
    expect(screen.getByTestId('router-path').textContent).toBe('/changes');
  });

  it('says a change that does not exist any more may have been dropped, and leads back to the changes', async () => {
    vi.mocked(getLabHome).mockResolvedValue(HOME('ana'));
    signInToGitHubForTests(SESSION, 'ana');
    vi.mocked(getLabChange).mockRejectedValue(new ApiError(404, 'No change.', 'No change.'));
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/']}>
          <LabAuthGate>
            <LabChangeView changeId={CHANGE_ID} onLeave={leave} />
          </LabAuthGate>
        </MemoryRouter>
      </Provider>,
    );
    expect(await screen.findByTestId('lab-change-not-found')).toHaveTextContent('It may have been dropped.');
    fireEvent.click(screen.getByRole('button', { name: 'Back to changes' }));
    expect(leave).toHaveBeenCalledWith('/');
  });
});

describe('LabChangeView in the editor', () => {
  it("puts the change's actions in the editor's top bar and its conversation beside the editor", async () => {
    await renderView(change());
    const shell = screen.getByTestId('editor-shell');
    const actions = within(shell).getByTestId('lab-change-actions');
    // Beside the canvas: the change's own page leads with the conversation until it has a model.
    fireEvent.keyDown(within(actions).getByRole('button', { name: 'More actions' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Work on the model canvas/ }));
    expect(within(actions).getByRole('button', { name: 'Open pull request' })).toBeTruthy();
    expect(within(actions).getByTestId('lab-key-chip')).toHaveTextContent("Lab's key");
    expect(within(actions).getByTestId('lab-meter')).toBeTruthy();
    // Hidden, not unmounted: the conversation keeps its scroll position and its draft.
    const chat = within(shell).getByRole('region', { name: 'Conversation' });
    // Its resizable column is what hides, with its handle.
    const column = chat.parentElement!;
    fireEvent.click(within(actions).getByRole('button', { name: 'Hide the conversation' }));
    expect(column.className.split(' ')).toContain('hidden');
    expect(within(shell).getByTestId('lab-chat-resize').className.split(' ')).toContain('hidden');
    expect(within(shell).getByRole('region', { name: 'Conversation' })).toBe(chat);
    fireEvent.click(within(actions).getByRole('button', { name: 'Show the conversation' }));
    expect(column.className.split(' ')).not.toContain('hidden');
  });

  it('lets the docked conversation be resized with its handle, and remembers the width', async () => {
    await renderView(change());
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Work on the model canvas/ }));
    const handle = await screen.findByRole('separator', { name: 'Resize the conversation' });
    const pane = screen.getByRole('region', { name: 'Conversation' }).parentElement!;
    expect(pane.style.width).toBe('420px');
    // The handle is left of the pane: ArrowLeft widens it, ArrowRight narrows it, within its bounds.
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(pane.style.width).toBe('444px');
    expect(localStorage.getItem('besser_lab_chat_width')).toBe('444');
    for (let press = 0; press < 12; press += 1) fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(pane.style.width).toBe('320px');
  });

  it("leaves for the lab's screens from the editor's logo and the change's menu", async () => {
    await renderView(change());
    fireEvent.click(screen.getByRole('button', { name: 'BESSER' }));
    expect(leave).toHaveBeenLastCalledWith('/');
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Settings and usage/ }));
    expect(leave).toHaveBeenLastCalledWith('/settings');
  });
});

describe('LabChangeView drop', () => {
  const openMenu = () => fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'ArrowDown' });

  it("is not offered to a teammate on another user's change", async () => {
    await renderView(change({ owner: 'jordi' }), { login: 'ana' });
    openMenu();
    expect(await screen.findByRole('menuitem', { name: /Try this change/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Drop change/ })).toBeNull();
  });

  it('is offered to an admin, and drops the change after the confirmation', async () => {
    vi.mocked(dropLabChange).mockResolvedValue({ changes: [], ranking: [] });
    await renderView(change({ owner: 'jordi' }), { login: 'ana', isAdmin: true });
    openMenu();
    await act(async () => {
      fireEvent.click(await screen.findByRole('menuitem', { name: /Drop change/ }));
    });
    await waitFor(() => expect(dropLabChange).toHaveBeenCalledWith(SESSION, CHANGE_ID));
    await waitFor(() => expect(leave).toHaveBeenCalledWith('/'));
  });

  it('is offered to the owner, and does nothing when the owner cancels', async () => {
    confirm.answer = false;
    await renderView(change({ owner: 'ana' }), { login: 'ana' });
    openMenu();
    await act(async () => {
      fireEvent.click(await screen.findByRole('menuitem', { name: /Drop change/ }));
    });
    expect(dropLabChange).not.toHaveBeenCalled();
  });
});

describe('LabChangeView base notices', () => {
  // Jordi's change on bootstrapped (2026-12-08): "Update from development" conflicted in one file, the banner kept
  // offering the update, and every press was refused with "a merge from development is already in progress".
  it('offers to resolve a waiting merge instead of updating again', async () => {
    const base = {
      repo: 'besser' as const,
      upstream: 'BESSER-PEARL/BESSER',
      branch: 'development',
      sha: 'a'.repeat(40),
      latest: 'b'.repeat(40),
      behind: 36,
      merging: true,
    };
    await renderView(change({ repos: ['besser'], branches: { besser: 'lab/value-ranges' }, bases: [base] }));

    const notice = await screen.findByTestId('lab-change-merging');
    expect(notice).toHaveTextContent('The merge of development into');
    expect(screen.queryByTestId('lab-change-behind')).toBeNull();
    expect(screen.queryByRole('button', { name: /Update from development/ })).toBeNull();

    fireEvent.click(within(notice).getByRole('button', { name: /Resolve conflicts/ }));

    await waitFor(() => expect(startLabRun).toHaveBeenCalledTimes(1));
    expect(vi.mocked(startLabRun).mock.calls[0][0]).toMatchObject({
      changeId: CHANGE_ID,
      review: { task: 'resolve_conflicts', repo: 'besser' },
    });
  });
});
