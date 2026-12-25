/**
 * What a run leaves behind: the request it was started with (from its start,
 * whatever its end), the project's last-run record (the base of the next
 * modify run) and, for a user who left the tab, a sign that it ended.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { store } from '@/main/app/store/store';
import { conversationStore } from '@/main/features/assistant';
import { useSpecDrivenTrigger } from '@/main/features/spec-driven/hooks/useSpecDrivenTrigger';
import { readProjectLastRun, writeProjectLastRun } from '@/main/features/spec-driven/storage';
import { generationCount } from '@/main/shared/services/generatedCode';
import { readLastGeneration } from '@/main/features/spec-driven/lastGeneration';
import { SPEC_DRIVEN_RUN_SUCCEEDED_EVENT } from '@/main/features/spec-driven/runSucceeded';
import { cancelSpecDrivenRun } from '@/main/shared/api/specDriven';
import { toast } from 'react-toastify';
import type { SpecDrivenEvent, TriggerSpecDrivenPayload } from '@/main/features/spec-driven/types';
import * as sseClient from '@/main/features/spec-driven/services/specDrivenSseClient';
import i18n from '@/main/shared/i18n';
import fr from '../../../../../../../i18n/fr/webapp.json';
import { sessionStorageLlmApiKey, sessionStorageLlmProvider } from '@/main/shared/constants/constant';

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock('@/main/features/spec-driven/services/specDrivenSseClient', () => ({
  followSpecDrivenRun: vi.fn(() => ({
    controller: new AbortController(),
    abort: vi.fn(),
    events: (async function* () {})(),
  })),
  startSpecDrivenRun: vi.fn(),
}));

vi.mock('@/main/shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<any>();
  return { ...mod, getSpecDrivenConfig: vi.fn(() => Promise.resolve(mod.FALLBACK_SMART_GEN_CONFIG)) };
});

const PROJECT_ID = 'proj-run-record';
const finished = vi.fn();
const RUN = 'd'.repeat(32);

type TriggerFn = (p: TriggerSpecDrivenPayload) => Promise<void>;

function Surface({ apiRef }: { apiRef: { current: TriggerFn | null } }) {
  const [, setIsGenerating] = React.useState(false);
  const currentProjectRef = React.useRef<any>({
    id: PROJECT_ID,
    name: 'P',
    diagrams: { ClassDiagram: [{ id: 'cd1', title: 'd', model: {} }] },
    currentDiagramIndices: { ClassDiagram: 0 },
  });
  apiRef.current = useSpecDrivenTrigger({
    currentProjectRef,
    setMessages: conversationStore.setMessages,
    setIsGenerating,
    onRunFinished: finished,
  }).handleTrigger;
  return null;
}

type Step = SpecDrivenEvent | (() => Promise<unknown>);

/** Start run `runId` whose stream yields `steps` (a function runs in between), and wait until it has ended. */
async function runWith(steps: Step[], instructions: string, runId: string = RUN) {
  vi.mocked(sseClient.startSpecDrivenRun).mockImplementation((params) => {
    params.onRunAccepted?.(runId);
    return {
      controller: new AbortController(),
      abort: () => {},
      events: (async function* () {
        for (const step of steps) {
          if (typeof step === 'function') await step();
          else yield step;
        }
      })(),
    } as ReturnType<typeof sseClient.startSpecDrivenRun>;
  });
  const api: { current: TriggerFn | null } = { current: null };
  render(
    <Provider store={store}>
      <Surface apiRef={api} />
    </Provider>,
  );
  await act(async () => {
    await api.current!({ action: 'trigger_smart_generator', instructions, planApproved: true });
  });
  await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));
}

const start = (runId: string = RUN) => ({ event: 'start', runId, provider: 'anthropic' }) as SpecDrivenEvent;

const done = (overrides: Partial<Extract<SpecDrivenEvent, { event: 'done' }>> = {}, runId: string = RUN): SpecDrivenEvent => ({
  event: 'done',
  runId,
  downloadUrl: `/spec-driven/download/${runId}`,
  fileName: 'app.zip',
  isZip: true,
  ...overrides,
} as SpecDrivenEvent);

beforeEach(() => {
  vi.clearAllMocks();
  conversationStore.clear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.sessionStorage.setItem(sessionStorageLlmApiKey, 'sk-test');
  window.sessionStorage.setItem(sessionStorageLlmProvider, 'anthropic');
});

afterEach(() => {
  cleanup();
});

/** Instructions as the assistant frames the user's request. */
const framed = (request: string) =>
  "## Assistant's notes (may be inaccurate)\n\nNotes.\n\n" +
  `## The user's original request, verbatim\n\nThis is the authority.\n\n${request}`;

const FRAMED = framed('Build a task board.');

it('a run counts as generated code once it delivers, not when it fails', async () => {
  const count = generationCount();
  await runWith([start(), { event: 'error', code: 'INTERNAL', message: 'x' } as SpecDrivenEvent], FRAMED);
  expect(generationCount()).toBe(count);
  await runWith([start(), async () => expect(generationCount()).toBe(count), done()], FRAMED);
  expect(generationCount()).toBe(count + 1);
});

describe('the request a run is started with', () => {
  it("is kept in the user's words from the run's start, before it ends", async () => {
    let atStart: unknown;
    await runWith(
      [
        start(),
        async () => {
          atStart = readLastGeneration(PROJECT_ID);
        },
        done(),
      ],
      FRAMED,
    );
    expect(atStart).toEqual({ request: 'Build a task board.' });
    expect(readLastGeneration(PROJECT_ID)).toMatchObject({ runId: RUN, request: 'Build a task board.' });
  });

  it('is kept when the run fails', async () => {
    const id = '7'.repeat(32);
    await runWith(
      [start(id), { event: 'error', code: 'UPSTREAM_LLM', message: 'Provider unavailable' } as SpecDrivenEvent],
      FRAMED,
      id,
    );
    expect(readLastGeneration(PROJECT_ID)).toEqual({ request: 'Build a task board.' });
  });

  it('is not replaced by a run started with words that describe nothing', async () => {
    const id = '8'.repeat(32);
    await runWith([start(id), done({}, id)], FRAMED, id);
    const again = '9'.repeat(32);
    await runWith([start(again), done({}, again)], 'regenerate with fixes.', again);
    expect(readLastGeneration(PROJECT_ID)).toMatchObject({ runId: again, request: 'Build a task board.' });
  });
});

describe('the last-run record of a finished run', () => {
  it('records the run as the base of the next one', async () => {
    await runWith([start(), done()], FRAMED);
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(RUN);
  });

  it('stamps the finished card with the time the record holds, for its download lifetime', async () => {
    await runWith([start(), done()], 'Build a task board.');
    const card = conversationStore.getMessages().find((m) => m.specDriven)?.specDriven;
    expect(card?.status).toBe('done');
    expect(card?.finishedAt).toBe(readProjectLastRun(PROJECT_ID)?.at);
  });
});

describe('the signal that a run delivered its whole result', () => {
  /** Listen for the signal while `body` runs; the runs it named, with their project. */
  const heard = async (body: () => Promise<void>) => {
    const runs: Array<{ projectId: string; runId: string }> = [];
    const on = (event: Event) => runs.push((event as CustomEvent).detail);
    window.addEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, on);
    try {
      await body();
    } finally {
      window.removeEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, on);
    }
    return runs;
  };

  it('is sent for a complete run of the project (what may push it to GitHub)', async () => {
    const runs = await heard(() => runWith([start(), done()], FRAMED));
    expect(runs).toEqual([{ projectId: PROJECT_ID, runId: RUN }]);
  });

  it('is not sent for a run cut short', async () => {
    const CUT = '6e'.repeat(16);
    const runs = await heard(() =>
      runWith([start(CUT), done({ incomplete: true, incompleteReason: 'The run hit its cost cap.' }, CUT)], FRAMED),
    );
    expect(runs).toEqual([]);
  });
});

describe('a run the user stopped', () => {
  const PREVIOUS = 'e'.repeat(32);
  const STOPPED = 'f'.repeat(32);
  const BUDGET_STOP = '1'.repeat(32);
  const LATE_STOP = '2a'.repeat(16);
  const REPLAYED = '3b'.repeat(16);
  const NOT_HONOURED = '4c'.repeat(16);
  const COMPLETE = '5d'.repeat(16);
  const STOPPED_REASON = 'The run was cancelled before the customization loop finished.';

  /** The server's answer to a stop request. */
  const answerStop = (status: 'cancelled' | 'not_found') =>
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ status }), { status: 200 }))));

  beforeEach(() => {
    answerStop('cancelled');
    writeProjectLastRun(PROJECT_ID, PREVIOUS, 1_000);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('becomes the base of the next run when it ends with output, and its card says it was stopped', async () => {
    await runWith(
      [
        start(STOPPED),
        () => cancelSpecDrivenRun(STOPPED),
        done({ incomplete: true, incompleteReason: STOPPED_REASON }, STOPPED),
      ],
      framed('Build a task board with labels.'),
      STOPPED,
    );
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(STOPPED);
    expect(store.getState().specDriven.lastRunByProject[PROJECT_ID]?.runId).toBe(STOPPED);
    expect(readLastGeneration(PROJECT_ID)).toMatchObject({ runId: STOPPED, request: 'Build a task board with labels.' });
    const card = conversationStore.getMessages().find((m) => m.specDriven?.runId === STOPPED)?.specDriven;
    expect(card?.stoppedByUser).toBe(true);
    expect(card?.needsDownload).toBe(true);
  });

  it('is not announced as a whole result (nothing pushes it to GitHub on its own)', async () => {
    const runs: unknown[] = [];
    const on = (event: Event) => runs.push((event as CustomEvent).detail);
    window.addEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, on);
    try {
      await runWith(
        [start(STOPPED), () => cancelSpecDrivenRun(STOPPED), done({ cancelled: true }, STOPPED)],
        FRAMED,
        STOPPED,
      );
    } finally {
      window.removeEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, on);
    }
    expect(runs).toEqual([]);
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(STOPPED);
  });

  it('is recorded and announced when it had already finished as Stop was clicked', async () => {
    answerStop('not_found');
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => 'hidden');
    document.title = 'BESSER';
    await runWith([start(LATE_STOP), () => cancelSpecDrivenRun(LATE_STOP), done({}, LATE_STOP)], FRAMED, LATE_STOP);
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(LATE_STOP);
    expect(document.title).toBe('(Done) BESSER');
  });

  it('is recorded when it completes although the stop was accepted', async () => {
    await runWith([start(COMPLETE), () => cancelSpecDrivenRun(COMPLETE), done({}, COMPLETE)], FRAMED, COMPLETE);
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(COMPLETE);
  });

  it('is told apart by the server even without a stop request from this tab (a replay after a reload)', async () => {
    await runWith(
      [start(REPLAYED), done({ incomplete: true, incompleteReason: STOPPED_REASON, cancelled: true }, REPLAYED)],
      FRAMED,
      REPLAYED,
    );
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(REPLAYED);
    const card = conversationStore.getMessages().find((m) => m.specDriven?.runId === REPLAYED)?.specDriven;
    expect(card?.stoppedByUser).toBe(true);
  });

  it('is not blamed on the user, nor announced as a whole result, when nobody was connected to the run', async () => {
    const UNATTENDED = '7f'.repeat(16);
    const succeeded = vi.fn();
    window.addEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, succeeded);
    await runWith(
      [start(UNATTENDED), done({ cancelled: true, reason: 'abandoned' }, UNATTENDED)],
      FRAMED,
      UNATTENDED,
    );
    window.removeEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, succeeded);
    const card = conversationStore.getMessages().find((m) => m.specDriven?.runId === UNATTENDED)?.specDriven;
    expect(card).toMatchObject({ stoppedUnattended: true, incomplete: true, needsDownload: true });
    expect(card?.stoppedByUser).toBeUndefined();
    expect(succeeded).not.toHaveBeenCalled();
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(UNATTENDED);
  });

  it("follows the server when it says the stop was not honoured", async () => {
    await runWith(
      [
        start(NOT_HONOURED),
        () => cancelSpecDrivenRun(NOT_HONOURED),
        done({ incomplete: true, incompleteReason: 'The run hit its cost cap.', cancelled: false }, NOT_HONOURED),
      ],
      FRAMED,
      NOT_HONOURED,
    );
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(NOT_HONOURED);
  });

  it('a run that stopped on its own budget still becomes the base', async () => {
    await runWith(
      [start(BUDGET_STOP), done({ incomplete: true, incompleteReason: 'The run hit its cost cap.' }, BUDGET_STOP)],
      FRAMED,
      BUDGET_STOP,
    );
    expect(readProjectLastRun(PROJECT_ID)?.runId).toBe(BUDGET_STOP);
  });
});

describe('the end of a run, seen from a hidden tab', () => {
  let visibility: DocumentVisibilityState = 'visible';

  beforeEach(() => {
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    document.title = 'BESSER';
  });

  afterEach(() => {
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    vi.restoreAllMocks();
  });

  it('marks the tab title when a run finishes while the user is away', async () => {
    const id = '2'.repeat(32);
    await runWith(
      [
        start(id),
        async () => {
          visibility = 'hidden';
        },
        done({}, id),
      ],
      'Build a task board.',
      id,
    );
    expect(document.title).toBe('(Done) BESSER');
  });

  it('marks a run that finished with real blockers as such, not as done', async () => {
    const id = '4'.repeat(32);
    await runWith(
      [
        start(id),
        async () => {
          visibility = 'hidden';
        },
        done({ incomplete: false, blockerCount: 1, notConfirmedCount: 0, unresolvedBlockerCount: 1 }, id),
      ],
      'Build a task board.',
      id,
    );
    expect(document.title).toBe('(Blockers remain) BESSER');
  });

  it('marks a failed run too', async () => {
    const id = '3'.repeat(32);
    await runWith(
      [
        start(id),
        async () => {
          visibility = 'hidden';
        },
        { event: 'error', code: 'UPSTREAM_LLM', message: 'Provider unavailable' } as SpecDrivenEvent,
      ],
      'Build a task board.',
      id,
    );
    expect(document.title).toBe('(Failed) BESSER');
  });
});

describe('a run whose previous result expired', () => {
  const notices = () =>
    conversationStore.getMessages().find((m) => m.specDriven)?.specDriven?.warnings ?? [];

  it('says on its card that the app is rebuilt, not edited in place', async () => {
    writeProjectLastRun(PROJECT_ID, '4'.repeat(32), Date.now() - 48 * 3_600_000);
    const id = '5'.repeat(32);
    await runWith([start(id), done({}, id)], 'Build a task board.', id);

    expect(vi.mocked(sseClient.startSpecDrivenRun).mock.calls[0][0].mode).toBe('generate');
    expect(notices()).toEqual([
      {
        code: 'BASE_EXPIRED',
        severity: 'info',
        message:
          'The previous run can no longer be edited in place, so the application is rebuilt from the model and the original request.',
      },
    ]);
  });

  it('says nothing on a first run', async () => {
    const id = '6'.repeat(32);
    await runWith([start(id), done({}, id)], 'Build a task board.', id);
    expect(notices()).toEqual([]);
  });
});

describe('the summary after a run', () => {
  const summary = () => conversationStore.getMessages().filter((m) => !m.specDriven).map((m) => m.content).pop();

  it.each([
    [3, 'Updated **3** files of your application'],
    [1, 'Updated **1** file of your application'],
    [0, 'Changed no files of your application'],
    [undefined, 'Updated your application'],
  ])('an edit of the app with %s changed files says what it changed', async (changed, lead) => {
    const id = '8'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'modify', fileCount: 40, changedFileCount: changed, recipe: { generator_used: 'fastapi' } }, id)],
      'Fix the save button.',
      id,
    );
    expect(summary()?.startsWith(`✅ ${lead}.`)).toBe(true);
    expect(summary()).not.toContain('Generated');
  });

  it('an edit that stopped early says so after what it changed', async () => {
    const id = '9'.repeat(32);
    await runWith([start(id), done({ mode: 'modify', changedFileCount: 2, incomplete: true }, id)], 'Fix the save button.', id);
    expect(summary()).toMatch(/^⚠️ Updated \*\*2\*\* files of your application, but the run \*\*stopped early/);
  });

  it('a generation keeps saying what it generated', async () => {
    const id = 'a'.repeat(32);
    await runWith([start(id), done({ mode: 'create', fileCount: 40, changedFileCount: 40 }, id)], 'Build a task board.', id);
    expect(summary()).toMatch(/^✅ Generated \*\*40\*\* files\./);
  });

  it('an edit left with issues speaks of the update and a follow-up run, not of generating', async () => {
    const id = 'b'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'modify', changedFileCount: 2, incomplete: true, blockerCount: 2 }, id)],
      'Fix the save button.',
      id,
    );
    expect(summary()).toBe(
      '⚠️ Updated **2** files of your application, but the run **finished with 2 unresolved implementation or '
      + 'verification issues**. The updated app is **not verified complete**. Start a follow-up run to address '
      + 'them, or use the **Download** button on the run card to save the code as-is.',
    );
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith('Update incomplete — output available to inspect');
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({ ok: true, mode: 'modify' }));
  });

  it('an edit that stopped early suggests another run', async () => {
    const id = 'c'.repeat(32);
    await runWith([start(id), done({ mode: 'modify', changedFileCount: 1, incomplete: true }, id)], 'Fix the save button.', id);
    expect(summary()).toContain('Start another run to finish the remaining changes');
    expect(summary()).not.toMatch(/generat/i);
  });

  it('a generation left with issues reads exactly as before', async () => {
    const id = 'e'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: true, blockerCount: 2 }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe(
      '⚠️ Generated **40** files, but the run **finished with 2 unresolved implementation or verification '
      + 'issues**. The generated app is **not verified complete**. Start a follow-up generation to address them, '
      + 'or use the **Download** button on the run card to save the code as-is.',
    );
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith('Generation incomplete — output available to inspect');
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({ ok: true, mode: 'create' }));
  });
});

describe('the summary after a run that could not show it works', () => {
  const summary = () => conversationStore.getMessages().filter((m) => !m.specDriven).map((m) => m.content).pop();
  const REASON =
    'The app was generated, but it was never started, so nothing shows it runs (its startup timed out).';

  it('says a generation is not verified and why, never that it is ready', async () => {
    const id = '1'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: false, blockerCount: 1, notConfirmedCount: 0, unresolvedBlockerCount: 0, unverified: true, unverifiedReason: REASON }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe(
      `⚠️ Generated **40** files, but the generated app is **not verified**. ${REASON} `
      + 'Use the **Download** button on the run card to save the code as-is.',
    );
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith('Generation not verified — output available to inspect');
    expect(vi.mocked(toast.success)).not.toHaveBeenCalled();
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({
      ok: true, unverified: true, unverifiedReason: REASON, notConfirmedCount: 0, unresolvedBlockerCount: 0, blockerCount: 1,
    }));
  });

  it('says an edit is an update that was not verified, in the reason the server words', async () => {
    const id = '2'.repeat(32);
    const updated = 'The app was updated, but it was never started, so nothing shows it runs (its startup timed out).';
    await runWith(
      [start(id), done({ mode: 'modify', changedFileCount: 2, incomplete: false, blockerCount: 1, notConfirmedCount: 1, unresolvedBlockerCount: 0, unverified: true, unverifiedReason: updated }, id)],
      'Fix the save button.',
      id,
    );
    expect(summary()).toBe(
      `⚠️ Updated **2** files of your application, but the updated app is **not verified**. ${updated} `
      + 'Use the **Download** button on the run card to save the code as-is.',
    );
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith('Update not verified — output available to inspect');
  });

  it('states the real blocker of a run that is not verified too', async () => {
    const id = '6'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: false, blockerCount: 2, notConfirmedCount: 0, unresolvedBlockerCount: 1, unverified: true, unverifiedReason: REASON }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe(
      `⚠️ Generated **40** files, but the generated app is **not verified**. ${REASON} `
      + '**1 unresolved implementation or verification issue** remains. '
      + 'Use the **Download** button on the run card to save the code as-is.',
    );
  });

  it('does not count a check switched off on the server as a blocker', async () => {
    const id = '7'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: false, blockerCount: 1, notConfirmedCount: 0, unresolvedBlockerCount: 0, checksOff: ['build'], unverified: false }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe('✅ Generated **40** files. Use the **Download** button on the run card to save it.');
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Spec-Driven Agent finished -- ready to download');
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({ unresolvedBlockerCount: 0, blockerCount: 1 }));
  });

  it('counts findings not confirmed apart, with no blocker', async () => {
    const id = '3'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: false, blockerCount: 3, notConfirmedCount: 3, unresolvedBlockerCount: 0 }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe(
      '✅ Generated **40** files. 3 checks could not be confirmed. Use the **Download** button on the run card to save it.',
    );
  });

  it('names the real blockers as unresolved issues and the rest as not confirmed', async () => {
    const id = '4'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: false, blockerCount: 5, notConfirmedCount: 3, unresolvedBlockerCount: 2 }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe(
      '⚠️ Generated **40** files, but **2 unresolved implementation or verification issues** remain. '
      + '3 checks could not be confirmed. Use the **Download** button on the run card to save the code as-is.',
    );
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith(
      'Generation finished with 2 unresolved blockers — output available to inspect',
    );
    expect(vi.mocked(toast.success)).not.toHaveBeenCalled();
  });

  it('warns of the real blocker of an edit, not that it is ready', async () => {
    const id = '8'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'modify', changedFileCount: 2, incomplete: false, blockerCount: 1, notConfirmedCount: 0, unresolvedBlockerCount: 1 }, id)],
      'Fix the save button.',
      id,
    );
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith(
      'Update finished with 1 unresolved blocker — output available to inspect',
    );
    expect(vi.mocked(toast.success)).not.toHaveBeenCalled();
  });

  it('reads an older backend exactly as before', async () => {
    const id = '5'.repeat(32);
    await runWith(
      [start(id), done({ mode: 'create', fileCount: 40, incomplete: false, blockerCount: 2 }, id)],
      'Build a task board.',
      id,
    );
    expect(summary()).toBe(
      '✅ Generated **40** files. 2 checks could not be verified. Use the **Download** button on the run card to save it.',
    );
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Spec-Driven Agent finished -- ready to download');
    const result = finished.mock.calls[0][0];
    for (const key of ['notConfirmedCount', 'unresolvedBlockerCount', 'unverified', 'unverifiedReason']) {
      expect(result[key]).toBeUndefined();
    }
  });
});

describe('the message of a finished run', () => {
  const lastMessage = () => conversationStore.getMessages().filter((m) => m.role === 'assistant').at(-1)?.content ?? '';
  const withTarget = (target: unknown, topLevel: string[], files: string[] = []) =>
    done({ recipe: { target, output_files: files.map((path) => ({ path })) }, topLevel, fileCount: 9 }, 'a5'.repeat(16));

  it("speaks the user's language, in the chat and in the notice", async () => {
    i18n.addResourceBundle('fr', 'translation', fr, true, true);
    await i18n.changeLanguage('fr');
    try {
      const id = '9'.repeat(32);
      await runWith([start(id), done({ mode: 'create', fileCount: 40, incomplete: false }, id)], 'Build a task board.', id);
      expect(lastMessage()).toBe(
        "✅ **40** fichiers générés. Utilisez le bouton **Télécharger** de la carte pour l'enregistrer.",
      );
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Agent Spec-Driven terminé : prêt à télécharger');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('names what was built and its README when that is not a web app', async () => {
    const target = { kind: 'other', description: 'Go command line tool', has_user_interface: false };
    await runWith([start('a5'.repeat(16)), withTarget(target, ['README.md', 'cmd', 'go.mod'])], FRAMED, 'a5'.repeat(16));
    expect(lastMessage()).toContain(
      'Generated **9** files. What was built: **Go command line tool**. `README.md` in the download says how to install and use it.',
    );
  });

  it('points to no README the download does not have', async () => {
    const target = { kind: 'backend', description: 'Spring Boot API', has_user_interface: false };
    const files = ['pom.xml', 'docs/README.md'];
    await runWith([start('a5'.repeat(16)), withTarget(target, ['docs', 'pom.xml'], files)], FRAMED, 'a5'.repeat(16));
    expect(lastMessage()).toContain('What was built: **Spring Boot API**.');
    expect(lastMessage()).not.toContain('README');
  });

  it.each([{ kind: 'web_app', description: 'web app', has_user_interface: true }, null, undefined])(
    'points to the README of a web app and of an older backend (%j)',
    async (target) => {
      await runWith([start('a5'.repeat(16)), withTarget(target, ['README.md', 'backend'])], FRAMED, 'a5'.repeat(16));
      expect(lastMessage()).toBe(
        '✅ Generated **9** files. `README.md` in the download says how to install and use it. Top level: `README.md`, `backend`. Use the **Download** button on the run card to save it.',
      );
    },
  );

  it('finds a README the twelve top level names leave out', async () => {
    const topLevel = Array.from({ length: 12 }, (_, i) => `.config-${10 + i}`);
    const run = withTarget({ kind: 'web_app', description: 'web app' }, topLevel, ['README.md', 'web_app/README.md']);
    await runWith([start('a5'.repeat(16)), run], FRAMED, 'a5'.repeat(16));
    expect(lastMessage()).toContain('`README.md` in the download says how to install and use it.');
  });
});
