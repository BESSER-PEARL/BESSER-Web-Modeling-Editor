/**
 * Resuming an interrupted run. The backend keeps a checkpoint of a run it
 * gave up on after a disconnect or lost in a restart, says so with
 * `resumeAvailable`, and accepts `/spec-driven/resume/<id>` only with the
 * run's own instructions and model. The card offers Resume for exactly those
 * runs, and only while this page still holds the request it can send again.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { store } from '@/main/app/store/store';
import { conversationStore } from '@/main/features/assistant';
import {
  canResumeSpecDrivenRun,
  requestOfRunCard,
  useSpecDrivenTrigger,
  type UseSpecDrivenTriggerReturn,
} from '@/main/features/spec-driven/hooks/useSpecDrivenTrigger';
import type { SpecDrivenEvent } from '@/main/features/spec-driven/types';
import * as sseClient from '@/main/features/spec-driven/services/specDrivenSseClient';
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

const PROJECT_ID = 'proj-resume';
const RUN = 'e'.repeat(32);
const INSTRUCTIONS = 'Build a task board with projects and tasks.';

function Surface({ apiRef }: { apiRef: { current: UseSpecDrivenTriggerReturn | null } }) {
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
  });
  return null;
}

/** The next `startSpecDrivenRun` call accepts run `runId` and streams `events`. */
function nextStream(events: SpecDrivenEvent[], runId: string = RUN) {
  vi.mocked(sseClient.startSpecDrivenRun).mockImplementationOnce((params) => {
    params.onRunAccepted?.(runId);
    return {
      controller: new AbortController(),
      abort: () => {},
      events: (async function* () {
        for (const event of events) yield event;
      })(),
    } as ReturnType<typeof sseClient.startSpecDrivenRun>;
  });
}

function mount() {
  const api: { current: UseSpecDrivenTriggerReturn | null } = { current: null };
  render(
    <Provider store={store}>
      <Surface apiRef={api} />
    </Provider>,
  );
  return api;
}

async function runToTheEnd(api: { current: UseSpecDrivenTriggerReturn | null }) {
  await act(async () => {
    await api.current!.handleTrigger({ action: 'trigger_smart_generator', instructions: INSTRUCTIONS, planApproved: true });
  });
  await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));
}

const start = (runId: string = RUN) => ({ event: 'start', runId, provider: 'anthropic' }) as SpecDrivenEvent;
const abandoned = { event: 'error', code: 'CANCELLED', reason: 'abandoned', resumeAvailable: true,
  message: 'Generation stopped after no browser reconnected within the configured grace period.' } as SpecDrivenEvent;
const serverRestarted = { event: 'error', code: 'INTERNAL', resumeAvailable: true,
  message: 'The server restarted before this run finished.' } as SpecDrivenEvent;
const done = { event: 'done', runId: RUN, downloadUrl: `/spec-driven/download/${RUN}`, fileName: 'app.zip', isZip: true } as SpecDrivenEvent;

const runCards = () => conversationStore.getMessages().filter((m) => m.specDriven?.runId === RUN).map((m) => m.specDriven!);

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

describe('Resume on an interrupted run', () => {
  it('is offered when the server gave the run up after a disconnect and kept a checkpoint', async () => {
    const api = mount();
    nextStream([start(), abandoned]);
    await runToTheEnd(api);

    expect(runCards()).toEqual([expect.objectContaining({ status: 'error', resumable: true })]);
    expect(canResumeSpecDrivenRun(RUN)).toBe(true);
  });

  it('is offered when a server restart interrupted the run and kept a checkpoint', async () => {
    const api = mount();
    nextStream([start(), serverRestarted]);
    await runToTheEnd(api);

    expect(runCards()[0]).toMatchObject({ status: 'error', resumable: true });
  });

  it('is not offered when the server kept no checkpoint', async () => {
    const api = mount();
    nextStream([start(), { ...serverRestarted, resumeAvailable: false } as SpecDrivenEvent]);
    await runToTheEnd(api);

    expect(runCards()[0].resumable).toBeFalsy();
  });

  it('is not offered for a run the user stopped', async () => {
    const api = mount();
    nextStream([start(), { event: 'error', code: 'CANCELLED', reason: 'user', message: 'Cancelled by user.' } as SpecDrivenEvent]);
    await runToTheEnd(api);

    expect(runCards()[0].resumable).toBeFalsy();
  });

  it('is not offered for a run that finished', async () => {
    const api = mount();
    nextStream([start(), done]);
    await runToTheEnd(api);

    expect(runCards()[0]).toMatchObject({ status: 'done' });
    expect(runCards()[0].resumable).toBeFalsy();
  });

  it('resumes with the very request the run started with, and shows the run on a new card', async () => {
    const api = mount();
    nextStream([start(), abandoned]);
    await runToTheEnd(api);
    const original = vi.mocked(sseClient.startSpecDrivenRun).mock.calls[0][0];

    nextStream([start(), done]);
    await act(async () => {
      api.current!.resumeRun(RUN);
    });
    await waitFor(() => expect(runCards()).toHaveLength(2));
    await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));

    const resumed = vi.mocked(sseClient.startSpecDrivenRun).mock.calls[1][0];
    expect(resumed.resumeRunId).toBe(RUN);
    // The server checks the resume against the run's instructions and model.
    expect(resumed.instructions).toBe(original.instructions);
    expect(resumed.project).toBe(original.project);
    expect(resumed.apiKey).toBe('sk-test');
    expect(resumed.provider).toBe(original.provider);
    expect(resumed.mode).toBe(original.mode);
    // The old card hands over: it stops offering Resume; the new one shows the result.
    const [oldCard, newCard] = runCards();
    expect(oldCard).toMatchObject({ status: 'error', resumable: false });
    expect(newCard).toMatchObject({ status: 'done' });
  });

  it('is offered again when the resumed run is interrupted too', async () => {
    const api = mount();
    nextStream([start(), abandoned]);
    await runToTheEnd(api);
    nextStream([start(), serverRestarted]);
    await act(async () => {
      api.current!.resumeRun(RUN);
    });
    await waitFor(() => expect(runCards()).toHaveLength(2));
    await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));

    expect(runCards()[1]).toMatchObject({ status: 'error', resumable: true });
    expect(canResumeSpecDrivenRun(RUN)).toBe(true);
  });

  it('is withdrawn once a newer run starts', async () => {
    const api = mount();
    nextStream([start(), abandoned]);
    await runToTheEnd(api);
    const NEWER = 'f'.repeat(32);
    nextStream([start(NEWER), { ...done, runId: NEWER } as SpecDrivenEvent], NEWER);
    await runToTheEnd(api);

    expect(canResumeSpecDrivenRun(RUN)).toBe(false);
    await act(async () => {
      api.current!.resumeRun(RUN);
    });
    expect(sseClient.startSpecDrivenRun).toHaveBeenCalledTimes(2);
  });
});

describe('A run whose events were lost', () => {
  it('is followed again on a card that takes the place of the old one', async () => {
    const api = mount();
    // The stream closes without a final event: the run may still work on the server.
    nextStream([start()]);
    await runToTheEnd(api);
    expect(runCards()).toEqual([expect.objectContaining({ status: 'error', connectionLost: true })]);

    vi.mocked(sseClient.followSpecDrivenRun).mockReturnValueOnce({
      controller: new AbortController(),
      abort: () => {},
      events: (async function* () { yield start(); yield done; })(),
    });
    await act(async () => {
      api.current!.reconnectRun(RUN);
    });
    await waitFor(() => expect(runCards()).toEqual([expect.objectContaining({ status: 'done', fileName: 'app.zip' })]));
    expect(sseClient.followSpecDrivenRun).toHaveBeenCalledWith(RUN, 0);
    expect(sseClient.startSpecDrivenRun).toHaveBeenCalledTimes(1);
  });

  it('can be followed again after a Reconnect that failed too', async () => {
    const api = mount();
    nextStream([start()]);
    await runToTheEnd(api);

    vi.mocked(sseClient.followSpecDrivenRun).mockReturnValueOnce({
      controller: new AbortController(),
      abort: () => {},
      // eslint-disable-next-line require-yield
      events: (async function* () { throw new TypeError('Failed to fetch'); })(),
    });
    await act(async () => {
      api.current!.reconnectRun(RUN);
    });
    await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));
    const cards = conversationStore.getMessages().filter((m) => m.specDriven).map((m) => m.specDriven);
    expect(cards).toEqual([expect.objectContaining({ status: 'error', connectionLost: true, runId: RUN })]);
  });

  it('keeps its card, and says so, while another tab follows it', async () => {
    const api = mount();
    nextStream([start()]);
    await runToTheEnd(api);
    const locks = { request: (name: string, _: unknown, callback: (lock: unknown) => unknown) =>
      Promise.resolve(callback(name.includes(RUN) ? null : { name })) };
    Object.defineProperty(window.navigator, 'locks', { configurable: true, value: locks });
    try {
      await act(async () => {
        api.current!.reconnectRun(RUN);
      });
    } finally {
      delete (window.navigator as { locks?: unknown }).locks;
    }
    expect(runCards()).toEqual([expect.objectContaining({ connectionLost: true })]);
    expect(conversationStore.getMessages().pop()).toMatchObject({ isError: true, content: expect.stringContaining('in another tab') });
    expect(sseClient.followSpecDrivenRun).not.toHaveBeenCalled();
  });

  it('is not said of a run the server ended, whose request is kept to be sent again', async () => {
    const api = mount();
    nextStream([start(), { event: 'error', code: 'UPSTREAM_LLM', message: 'The provider is down.' } as SpecDrivenEvent]);
    await runToTheEnd(api);
    expect(runCards()[0].connectionLost).toBeUndefined();
    const { id } = conversationStore.getMessages().find((m) => m.specDriven)!;
    expect(requestOfRunCard(id, PROJECT_ID)).toMatchObject({ instructions: INSTRUCTIONS });
    expect(requestOfRunCard(id, 'another-project')).toBeUndefined();
  });
});
