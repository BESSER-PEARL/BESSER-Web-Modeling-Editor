/**
 * Backend contract follow-ups: un-numbered frames (a refused resume streams
 * without sequence numbers) never move the replay cursor, a rejected start
 * (HTTP 422 for a reused Idempotency-Key) shows the backend's own message,
 * and a `droppedEvents` count reaches the card.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { store } from '@/main/app/store/store';
import { conversationStore } from '@/main/features/assistant';
import { useSpecDrivenTrigger } from '@/main/features/spec-driven/hooks/useSpecDrivenTrigger';
import { readActiveSpecDrivenRun } from '@/main/features/spec-driven/storage';
import { SseHttpError } from '@/main/shared/api/sseClient';
import { toast } from 'react-toastify';
import type { SpecDrivenEvent, TriggerSpecDrivenPayload } from '@/main/features/spec-driven/types';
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

const PROJECT_ID = 'proj-contract';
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

const card = () => conversationStore.getMessages().find((m: any) => m.specDriven)?.specDriven as any;

describe('un-numbered frames (a refused resume)', () => {
  it('do not move the replay cursor or disturb the card shown so far', async () => {
    const cursors: Array<number | undefined> = [];
    const seen = () => cursors.push(readActiveSpecDrivenRun(PROJECT_ID)?.lastSequence);
    await runWith(
      [
        { ...start(), sequence: 4 } as SpecDrivenEvent,
        { event: 'phase', phase: 'generate', message: 'Generating', sequence: 5 } as SpecDrivenEvent,
        async () => seen(),
        // No `sequence`: a refusal / held frame, not a stored event.
        { event: 'step', phase: 'select', message: 'Resuming from the saved checkpoint' } as SpecDrivenEvent,
        { event: 'cost', usd: 0.01, turns: 1, elapsedSeconds: 1 } as SpecDrivenEvent,
        async () => seen(),
        {
          event: 'done',
          runId: RUN,
          downloadUrl: `/spec-driven/download/${RUN}`,
          fileName: 'a.zip',
          isZip: true,
          sequence: 6,
        } as SpecDrivenEvent,
      ],
      'Build a task board.',
    );
    expect(cursors).toEqual([5, 5]);
    expect(card().phases.map((p: any) => p.phase)).toEqual(['generate']);
    expect(card().status).toBe('done');
  });
});

describe('a rejected start', () => {
  const rejectWith = async (error: unknown) => {
    vi.mocked(sseClient.startSpecDrivenRun).mockImplementation(
      () =>
        ({
          controller: new AbortController(),
          abort: () => {},
          events: (async function* () {
            throw error;
          })(),
        }) as ReturnType<typeof sseClient.startSpecDrivenRun>,
    );
    const api: { current: TriggerFn | null } = { current: null };
    render(
      <Provider store={store}>
        <Surface apiRef={api} />
      </Provider>,
    );
    await act(async () => {
      await api.current!({ action: 'trigger_smart_generator', instructions: 'Build it', planApproved: true });
    });
    await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));
  };

  it('HTTP 422 shows the backend message instead of "SSE request failed: 422"', async () => {
    const detail = 'This Idempotency-Key was already used for a different request. Send a new key for a new run.';
    await rejectWith(new SseHttpError(422, JSON.stringify({ detail })));
    expect(card().status).toBe('error');
    expect(card().warnings.at(-1).message).toBe(detail);
    expect(JSON.stringify(conversationStore.getMessages())).not.toContain('SSE request failed');
  });

  it('a non-JSON error body falls back to the generic message', async () => {
    await rejectWith(new SseHttpError(502, '<html>Bad gateway</html>'));
    expect(card().warnings.at(-1).message).toBe('SSE request failed: 502');
  });
});

describe('droppedEvents', () => {
  it('reaches the finished card, and an older backend (no field) leaves it unset', async () => {
    await runWith(
      [
        start(),
        { event: 'cost', usd: 0.01, turns: 1, elapsedSeconds: 1, droppedEvents: 4 } as SpecDrivenEvent,
        {
          event: 'done',
          runId: RUN,
          downloadUrl: `/spec-driven/download/${RUN}`,
          fileName: 'a.zip',
          isZip: true,
        } as SpecDrivenEvent,
      ],
      'Build it',
    );
    expect(card().droppedEvents).toBe(4);
    cleanup();
    conversationStore.clear();
    await runWith(
      [
        start(),
        { event: 'cost', usd: 0.01, turns: 1, elapsedSeconds: 1 } as SpecDrivenEvent,
        {
          event: 'done',
          runId: RUN,
          downloadUrl: `/spec-driven/download/${RUN}`,
          fileName: 'a.zip',
          isZip: true,
        } as SpecDrivenEvent,
      ],
      'Build it',
    );
    expect(card().droppedEvents).toBeUndefined();
  });
});

describe('lostEvents', () => {
  it('reaches the finished card, and an older backend (no field) leaves it unset', async () => {
    await runWith(
      [
        start(),
        { event: 'cost', usd: 0.01, turns: 1, elapsedSeconds: 1, lostEvents: 3 } as SpecDrivenEvent,
        {
          event: 'done',
          runId: RUN,
          downloadUrl: `/spec-driven/download/${RUN}`,
          fileName: 'a.zip',
          isZip: true,
        } as SpecDrivenEvent,
      ],
      'Build it',
    );
    expect(card().lostEvents).toBe(3);
    cleanup();
    conversationStore.clear();
    await runWith(
      [
        start(),
        { event: 'cost', usd: 0.01, turns: 1, elapsedSeconds: 1 } as SpecDrivenEvent,
        {
          event: 'done',
          runId: RUN,
          downloadUrl: `/spec-driven/download/${RUN}`,
          fileName: 'a.zip',
          isZip: true,
        } as SpecDrivenEvent,
      ],
      'Build it',
    );
    expect(card().lostEvents).toBeUndefined();
  });
});
