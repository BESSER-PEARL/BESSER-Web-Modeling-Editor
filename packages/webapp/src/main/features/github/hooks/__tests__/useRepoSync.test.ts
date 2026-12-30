import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearProjectGitHubLink,
  getProjectGitHubLink,
  modelFingerprint,
  setProjectGitHubLink,
} from '../../../../shared/services/storage/projectGitHubLink';
import type { SyncStatus } from '../../../../shared/api/github';
import { setProjectAttribution } from '../../../../app/store/workspaceSlice';
import { UNSAVED_PAGE_EDITS_EVENT, type UnsavedPageEditsRequest } from '../../../../shared/utils/unsavedPageEdits';
import { useRepoSync } from '../useRepoSync';

const BASE = 'a'.repeat(40);
const SAVED = 'b'.repeat(40);
const project = { id: 'p1', name: 'Library', diagrams: { ClassDiagram: [{ model: { v: 1 } }] } };
// What the project store holds now: edits made while a save runs change it.
let storedProject: unknown = project;

// Stable references, as the real hooks return: the hook's effects depend on them.
const stable = vi.hoisted(() => ({
  auth: { isAuthenticated: true, isExpired: false, isNotInTab: false, githubSession: 'session' as string | null },
  project: { currentProject: null as unknown, loadProject: vi.fn(async () => {}) },
  dispatch: vi.fn(),
}));
const stored = vi.hoisted(() => [] as unknown[]);
const api = vi.hoisted(() => ({
  getSyncStatus: vi.fn(),
  saveModel: vi.fn(),
  createPullRequest: vi.fn(),
  loadModelAtCommit: vi.fn(),
}));
vi.mock('../../../../shared/api/github', () => api);
vi.mock('../../../../shared/hooks/useGitHubAuth', () => ({ useGitHubAuth: () => stable.auth }));
vi.mock('../../../../app/hooks/useProject', () => ({ useProject: () => stable.project }));
vi.mock('../../../../app/store/hooks', () => ({ useAppDispatch: () => stable.dispatch }));
vi.mock('../../../../shared/services/storage/ProjectStorageRepository', () => ({
  ProjectStorageRepository: {
    loadProject: () => storedProject,
    saveProject: (saved: unknown) => stored.push(saved),
    withoutNotify: (write: () => void) => write(),
  },
}));
vi.mock('../../../../shared/utils/projectExportUtils', () => ({
  buildGitHubExportEnvelope: async (project: { id: string }) => ({ builtForGitHub: project.id }),
}));
const pullRepoIntoProject = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/services/github/pullRepoIntoProject', () => ({ pullRepoIntoProject }));

const status = (commitsSince = 0, pending: SyncStatus['pending'] = null): SyncStatus => ({
  head_sha: 'f'.repeat(40),
  commits_since: Array.from({ length: commitsSince }, (_, i) => ({
    sha: String(i).repeat(40), message: 'theirs', author: 'ben', author_login: 'ben', is_merge: false, date: '', html_url: '', origin: null,
  })),
  in_sync: commitsSince === 0,
  pending,
});

beforeEach(() => {
  localStorage.clear();
  stable.project.currentProject = project;
  storedProject = project;
  Object.assign(stable.auth, { isAuthenticated: true, isExpired: false, isNotInTab: false, githubSession: 'session' });
  pullRepoIntoProject.mockReset();
  Object.values(api).forEach((fn) => fn.mockReset());
  setProjectGitHubLink('p1', {
    owner: 'me', repo: 'library', branch: 'main', baseCommitSha: BASE, syncedModel: modelFingerprint(project as never),
  });
});

describe('useRepoSync', () => {
  it('remembers a save GitHub could not merge, and opens its pull request once asked', async () => {
    api.getSyncStatus.mockResolvedValue(status());
    api.saveModel.mockResolvedValue({
      success: false, commit_sha: SAVED, message: '', status: 'conflict', conflict_branch: 'besser/sync-bbbbbbb',
    });
    api.createPullRequest.mockResolvedValue({ number: 4, html_url: 'https://github.com/me/library/pull/4' });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('Rename Author');
    });
    expect(getProjectGitHubLink('p1')?.pendingChange).toMatchObject({ kind: 'conflict', branch: 'besser/sync-bbbbbbb' });

    // Opened later from the GitHub menu, which knows no message: the save's own message titles it.
    let url = '';
    await act(async () => {
      url = await result.current.openPullRequest('Model changes from the BESSER editor');
    });

    expect(url).toBe('https://github.com/me/library/pull/4');
    expect(api.createPullRequest).toHaveBeenCalledWith('session', expect.objectContaining({
      head: 'besser/sync-bbbbbbb', base: 'main', title: 'Rename Author',
    }));
    expect(getProjectGitHubLink('p1')?.pendingChange).toMatchObject({ pullRequestNumber: 4 });
  });

  it('asks about the pending branch, and forgets it once its pull request is merged', async () => {
    setProjectGitHubLink('p1', {
      ...getProjectGitHubLink('p1')!,
      pendingChange: { kind: 'conflict', branch: 'besser/sync-bbbbbbb', createdAt: '2026-10-29T10:00:00Z' },
    });
    api.getSyncStatus.mockResolvedValue(status(1, {
      branch: 'besser/sync-bbbbbbb', branch_exists: true, pull_request_number: 4,
      pull_request_url: 'https://github.com/me/library/pull/4', pull_request_state: 'merged',
    }));

    const { result } = renderHook(() => useRepoSync());

    await waitFor(() => expect(getProjectGitHubLink('p1')?.pendingChange).toBeUndefined());
    expect(api.getSyncStatus.mock.calls[0][5]).toBe('besser/sync-bbbbbbb');
    await waitFor(() => expect(result.current.state).toBe('behind'));
  });

  it('ignores a sync check answered for the commit before a save', async () => {
    // The check started at mount answers late, for the old base: the saved
    // commit would show as one new commit on GitHub.
    let answerOld: (value: SyncStatus) => void = () => undefined;
    api.getSyncStatus
      .mockReturnValueOnce(new Promise<SyncStatus>((resolve) => (answerOld = resolve)))
      .mockResolvedValue(status());
    api.saveModel.mockResolvedValue({ success: true, commit_sha: SAVED, message: '', status: 'pushed', conflict_branch: null });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('Add Loan');
    });
    await act(async () => answerOld(status(1)));

    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe(SAVED);
    expect(result.current.state).toBe('in-sync');
  });

  // An autosave runs in the background: an Unlink clicked while it is in
  // flight must stay unlinked, not be written back when the save returns.
  it('does not bring back a link removed while a save was running', async () => {
    api.getSyncStatus.mockResolvedValue(status());
    let answerSave: (value: Awaited<ReturnType<typeof api.saveModel>>) => void = () => undefined;
    api.saveModel.mockReturnValue(new Promise((resolve) => (answerSave = resolve)));
    const { result } = renderHook(() => useRepoSync());

    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = result.current.save('Autosave');
    });
    clearProjectGitHubLink('p1');
    await act(async () => {
      answerSave({ success: true, commit_sha: SAVED, message: '', status: 'pushed', conflict_branch: null });
      await saving;
    });

    expect(getProjectGitHubLink('p1')).toBeNull();
  });

  // A save GitHub merged with newer commits loads the merge over the project.
  // An autosave runs while the user edits: edits made during its request were
  // replaced by the merge. They stay, and the newer commits wait as "behind".
  it('keeps edits made while a save was running instead of loading the merge over them', async () => {
    api.getSyncStatus.mockResolvedValue(status());
    let answerSave: (value: Awaited<ReturnType<typeof api.saveModel>>) => void = () => undefined;
    api.saveModel.mockReturnValue(new Promise((resolve) => (answerSave = resolve)));
    const { result } = renderHook(() => useRepoSync());

    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = result.current.save('Autosave');
    });
    storedProject = { ...project, diagrams: { ClassDiagram: [{ model: { v: 2 } }] } };
    await act(async () => {
      answerSave({ success: true, commit_sha: SAVED, message: '', status: 'merged', conflict_branch: null });
      await saving;
    });

    expect(pullRepoIntoProject).not.toHaveBeenCalled();
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe(BASE);
  });

  describe('while the merge is on its way', () => {
    /** Saves, and does `edit` before the import returns. */
    const saveAnd = async (edit: () => void) => {
      api.getSyncStatus.mockResolvedValue(status());
      api.saveModel.mockResolvedValue({ success: true, commit_sha: SAVED, message: '', status: 'merged', conflict_branch: null });
      const written = vi.fn();
      pullRepoIntoProject.mockImplementation(async (_session, _link, _id, beforeStore?: () => void) => {
        edit();
        beforeStore?.();
        written();
        return { has_code: true, run_id: 'r' };
      });
      const { result } = renderHook(() => useRepoSync());
      let saved: unknown;
      await act(async () => {
        saved = await result.current.save('Autosave');
      });
      expect(saved).toMatchObject({ status: 'merged' });
      expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe(BASE);
      return written;
    };

    it('keeps an edit that is saved', async () => {
      const written = await saveAnd(() => {
        storedProject = { ...project, diagrams: { ClassDiagram: [{ model: { v: 2 } }] } };
      });
      expect(written).not.toHaveBeenCalled();
    });

    it('keeps an edit the page editor has not saved yet', async () => {
      const onAsked = (event: Event) => { (event as CustomEvent<UnsavedPageEditsRequest>).detail.found = true; };
      const written = await saveAnd(() => window.addEventListener(UNSAVED_PAGE_EDITS_EVENT, onAsked));
      window.removeEventListener(UNSAVED_PAGE_EDITS_EVENT, onAsked);
      expect(written).not.toHaveBeenCalled();
    });

    it('loads the merge when nothing is edited', async () => {
      expect(await saveAnd(() => undefined)).toHaveBeenCalledTimes(1);
    });
  });

  it('loads the merge when nothing was edited while the save ran', async () => {
    api.getSyncStatus.mockResolvedValue(status());
    api.saveModel.mockResolvedValue({ success: true, commit_sha: SAVED, message: '', status: 'merged', conflict_branch: null });
    pullRepoIntoProject.mockResolvedValue({ has_code: false });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('Add Loan');
    });

    expect(pullRepoIntoProject).toHaveBeenCalledTimes(1);
  });

  it('checks GitHub once for every component showing the repo, also on focus (review repro)', async () => {
    // The GitHub menu and the chat header each polled sync-status on their own, and could disagree.
    api.getSyncStatus.mockResolvedValue(status());
    const menu = renderHook(() => useRepoSync());
    const chatHeader = renderHook(() => useRepoSync());

    await waitFor(() => expect(menu.result.current.state).toBe('in-sync'));
    expect(chatHeader.result.current.state).toBe('in-sync');
    expect(api.getSyncStatus).toHaveBeenCalledTimes(1);

    api.getSyncStatus.mockClear();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.getSyncStatus).toHaveBeenCalledTimes(1);

    // Both see the same answer.
    api.getSyncStatus.mockResolvedValue(status(2));
    await act(async () => {
      await menu.result.current.refresh();
    });
    expect(menu.result.current.state).toBe('behind');
    expect(chatHeader.result.current.state).toBe('behind');
  });

  it('stops checking once nothing shows the repo any more', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      api.getSyncStatus.mockResolvedValue(status());
      const { unmount } = renderHook(() => useRepoSync());
      await waitFor(() => expect(api.getSyncStatus).toHaveBeenCalledTimes(1));
      unmount();
      api.getSyncStatus.mockClear();
      await act(async () => {
        vi.advanceTimersByTime(120_000);
        window.dispatchEvent(new Event('focus'));
      });
      expect(api.getSyncStatus).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('credits what this save added, without waiting for a pull', async () => {
    const attribution = { c1: { addedBy: 'me', addedAt: '2026-11-04T12:00:00Z' } };
    stored.length = 0;
    api.getSyncStatus.mockResolvedValue(status());
    api.saveModel.mockResolvedValue({
      success: true, commit_sha: SAVED, message: '', status: 'pushed', conflict_branch: null, attribution,
    });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('Add Book');
    });

    expect(stored).toEqual([expect.objectContaining({ id: 'p1', attribution })]);
    expect(stable.dispatch).toHaveBeenCalledWith(setProjectAttribution({ projectId: 'p1', attribution }));
  });

  it('leaves the project alone when the save credited nothing', async () => {
    stored.length = 0;
    api.getSyncStatus.mockResolvedValue(status());
    api.saveModel.mockResolvedValue({
      success: true, commit_sha: SAVED, message: '', status: 'pushed', conflict_branch: null, attribution: {},
    });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('Rename');
    });

    expect(stored).toEqual([]);
  });

  it("sends the old sidebar's model file on the first save, and forgets it once saved", async () => {
    // Models the old sidebar saved at <dir>/<project>.json stayed in the repo, invisible to the new menu.
    setProjectGitHubLink('p1', { ...getProjectGitHubLink('p1')!, legacyFilePath: 'models/library.json' });
    api.getSyncStatus.mockResolvedValue(status());
    api.saveModel.mockResolvedValue({ success: true, commit_sha: SAVED, message: '', status: 'pushed', conflict_branch: null });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('First save');
    });
    expect(api.saveModel.mock.calls[0][1]).toMatchObject({ legacy_file_path: 'models/library.json' });
    // The project file built for GitHub: BESSER version, trace, chat choice (G14, G40, G41).
    expect(api.saveModel.mock.calls[0][1]).toMatchObject({ project_export: { builtForGitHub: 'p1' } });
    expect(getProjectGitHubLink('p1')?.legacyFilePath).toBeUndefined();

    await act(async () => {
      await result.current.save('Second save');
    });
    expect(api.saveModel.mock.calls[1][1]).not.toHaveProperty('legacy_file_path');
  });

  it("keeps the old sidebar's file to delete when the save did not reach the branch", async () => {
    setProjectGitHubLink('p1', { ...getProjectGitHubLink('p1')!, legacyFilePath: 'models/library.json' });
    api.getSyncStatus.mockResolvedValue(status());
    api.saveModel.mockResolvedValue({
      success: false, commit_sha: SAVED, message: '', status: 'conflict', conflict_branch: 'besser/sync-bbbbbbb',
    });
    const { result } = renderHook(() => useRepoSync());

    await act(async () => {
      await result.current.save('Rename Author');
    });
    expect(getProjectGitHubLink('p1')?.legacyFilePath).toBe('models/library.json');
  });

  it('says "not connected in this tab" on a linked project in a tab without a session', () => {
    Object.assign(stable.auth, { isAuthenticated: false, isNotInTab: true, githubSession: null });

    const { result } = renderHook(() => useRepoSync());

    expect(result.current.state).toBe('not-in-tab');
    expect(api.getSyncStatus).not.toHaveBeenCalled();
  });

  it('offers Reconnect on a linked project when the session expired', () => {
    Object.assign(stable.auth, { isAuthenticated: false, isExpired: true, githubSession: null });

    const { result } = renderHook(() => useRepoSync());

    expect(result.current.state).toBe('reconnect');
    expect(api.getSyncStatus).not.toHaveBeenCalled();
  });
});
