/**
 * LiveSpecDrivenCard — the run card's own Redux subscription.
 *
 * The architectural fix for the "empty bubble until the run finishes"
 * bug: a live run's chat message is only a stub carrying
 * `specDriven.liveKey`; the card renders the slice entry
 * `specDriven.runs[liveKey]` via useAppSelector. These tests lock the
 * core guarantee — dispatching an SSE event into the slice updates what
 * the card renders WITHOUT any other trigger (no message write, no
 * parent re-render, no prop change).
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '../chat-message';
import {
  liveRunEnded,
  liveRunEvent,
  liveRunStarted,
  specDrivenReducer,
} from '@/main/features/spec-driven/state/specDrivenSlice';

// The card module imports the shared download helper; mock it so jsdom
// never deals with URL.createObjectURL / anchor clicks.
vi.mock('@/main/shared/utils/specDrivenDownload', () => ({
  fetchAndSaveSpecDrivenArtifact: vi.fn(() =>
    Promise.resolve({ ok: true, sizeBytes: 42 }),
  ),
}));

const LIVE_KEY = 'live-run-key-1';

function makeStore() {
  return configureStore({ reducer: { specDriven: specDrivenReducer } });
}

/** Render the stub message a live run puts into the chat. */
function renderLiveStub(store: ReturnType<typeof makeStore>) {
  return render(
    <Provider store={store}>
      <ChatMessage
        id="m1"
        role="assistant"
        content=""
        isStreaming
        specDriven={{
          liveKey: LIVE_KEY,
          phases: [],
          warnings: [],
          text: '',
          status: 'running',
        }}
      />
    </Provider>,
  );
}

afterEach(() => {
  cleanup();
});

describe('LiveSpecDrivenCard — store-driven rendering', () => {
  it('renders live slice state and re-renders on each dispatched SSE event, with no prop change', () => {
    const store = makeStore();
    store.dispatch(liveRunStarted({ key: LIVE_KEY }));
    renderLiveStub(store);

    // Fresh run: no events yet.
    expect(screen.getByText(/waiting for the first event/i)).toBeTruthy();

    // A start event fills the header (provider / model) — via the store
    // alone; the rendered message props never change.
    act(() => {
      store.dispatch(
        liveRunEvent({
          key: LIVE_KEY,
          event: {
            event: 'start',
            runId: 'a'.repeat(32),
            provider: 'anthropic',
            llmModel: 'claude-sonnet-4-6',
            maxCost: 1.0,
            maxRuntime: 600,
          },
        }),
      );
    });
    expect(screen.getByText(/anthropic/)).toBeTruthy();

    // A phase event appends a timeline row.
    act(() => {
      store.dispatch(
        liveRunEvent({
          key: LIVE_KEY,
          event: { event: 'phase', phase: 'generate', message: '' },
        }),
      );
    });
    expect(screen.getByText('Running deterministic generator')).toBeTruthy();
    expect(screen.queryByText(/waiting for the first event/i)).toBeNull();

    // A text delta streams into the card body.
    act(() => {
      store.dispatch(
        liveRunEvent({
          key: LIVE_KEY,
          event: { event: 'text', delta: 'Scaffolding your app…' },
        }),
      );
    });
    expect(screen.getByText(/scaffolding your app/i)).toBeTruthy();
  });

  it('names the second model when the server reports one', () => {
    const store = makeStore();
    store.dispatch(liveRunStarted({ key: LIVE_KEY }));
    renderLiveStub(store);
    const start = {
      event: 'start' as const, runId: 'a'.repeat(32), provider: 'anthropic' as const, llmModel: 'claude-big', maxCost: 1, maxRuntime: 600,
    };
    act(() => { store.dispatch(liveRunEvent({ key: LIVE_KEY, event: start })); });
    expect(screen.queryByText(/simple tasks/i)).toBeNull();
    act(() => {
      store.dispatch(liveRunEvent({
        key: LIVE_KEY, event: { ...start, simpleLlm: { provider: 'mistral', llmModel: 'mistral-small' } },
      }));
    });
    expect(screen.getByText('anthropic / claude-big')).toBeTruthy();
    expect(screen.getByText('Simple tasks: mistral / mistral-small')).toBeTruthy();

    // The finished card keeps both behind "Show steps".
    act(() => {
      store.dispatch(liveRunEvent({ key: LIVE_KEY, event: { event: 'phase', phase: 'generate', message: '' } }));
      store.dispatch(liveRunEvent({
        key: LIVE_KEY,
        event: { event: 'done', runId: 'a'.repeat(32), downloadUrl: '/d', fileName: 'a.zip', isZip: true, recipe: {} },
      }));
    });
    expect(screen.queryByText(/simple tasks/i)).toBeNull();
    fireEvent.click(screen.getByText('Show steps'));
    expect(screen.getByText('anthropic / claude-big')).toBeTruthy();
    expect(screen.getByText('Simple tasks: mistral / mistral-small')).toBeTruthy();
  });

  it('falls back to the message snapshot when the live entry is gone (finalized elsewhere)', () => {
    const store = makeStore();
    store.dispatch(liveRunStarted({ key: LIVE_KEY }));
    renderLiveStub(store);

    act(() => {
      store.dispatch(
        liveRunEvent({
          key: LIVE_KEY,
          event: { event: 'phase', phase: 'select', message: '' },
        }),
      );
      store.dispatch(liveRunEnded({ key: LIVE_KEY }));
    });

    // No crash, and the card renders the (stub) message snapshot again.
    expect(screen.getByText(/waiting for the first event/i)).toBeTruthy();
  });

  it('keeps an incomplete done artifact downloadable without announcing readiness', () => {
    const store = makeStore();
    store.dispatch(liveRunStarted({ key: LIVE_KEY }));
    const view = renderLiveStub(store);
    act(() => {
      store.dispatch(liveRunEvent({ key: LIVE_KEY, event: {
        event: 'done', runId: 'f'.repeat(32), downloadUrl: '/output.zip',
        fileName: 'output.zip', isZip: true, recipe: {},
        // Blockers alone must be sufficient even if the boolean is missing.
        blockerCount: 19, incompleteReason: 'The app cannot start.',
      } }));
    });
    expect(screen.getByText('Generated — incomplete')).toBeTruthy();
    expect(screen.getByText(/19 unresolved blockers/)).toBeTruthy();
    expect(screen.getByText('The app cannot start.')).toBeTruthy();
    expect(screen.queryByText('Application ready')).toBeNull();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();

    // Finalized/history snapshots retain the same verdict without Redux.
    const snapshot = store.getState().specDriven.runs[LIVE_KEY];
    view.unmount();
    const saved = render(<ChatMessage id="saved" role="assistant" content="" specDriven={snapshot} />);
    expect(screen.getByText('Generated — incomplete')).toBeTruthy();
    expect(screen.queryByText('Application ready')).toBeNull();
    saved.rerender(<ChatMessage id="saved" role="assistant" content="" specDriven={{
      ...snapshot, incomplete: undefined, blockerCount: undefined,
      warnings: [{ code: 'INCOMPLETE', severity: 'warning', message: 'Legacy incomplete run.' }],
    }} />);
    expect(screen.getByText('Generated — incomplete')).toBeTruthy();
    expect(screen.queryByText('Application ready')).toBeNull();
  });

  it('trusts incomplete:false from the backend: remaining blockers read as could-not-verify', () => {
    // Live evidence: done carried incomplete:false + blockerCount:2 (unverified
    // findings only) and the card still said "Generated — incomplete".
    const store = makeStore();
    store.dispatch(liveRunStarted({ key: LIVE_KEY }));
    renderLiveStub(store);
    act(() => {
      store.dispatch(liveRunEvent({ key: LIVE_KEY, event: {
        event: 'done', runId: 'e'.repeat(32), downloadUrl: '/output.zip',
        fileName: 'output.zip', isZip: true, recipe: {},
        incomplete: false, blockerCount: 2,
      } }));
    });
    expect(store.getState().specDriven.runs[LIVE_KEY].incomplete).toBe(false);
    expect(screen.queryByText('Generated — incomplete')).toBeNull();
    expect(screen.queryByText(/unresolved blocker/)).toBeNull();
    expect(screen.getByText(/2 could not be verified/)).toBeTruthy();

    // The card itself trusts the flag too (persisted snapshot, no Redux).
    cleanup();
    render(<ChatMessage id="saved" role="assistant" content="" specDriven={{
      phases: [], warnings: [], text: '', status: 'done',
      incomplete: false, blockerCount: 2,
    }} />);
    expect(screen.queryByText('Generated — incomplete')).toBeNull();
    expect(screen.getByText(/2 could not be verified/)).toBeTruthy();
  });

  it('a message WITHOUT a liveKey renders the plain card and never touches the store', () => {
    // No Provider at all — historical/final cards must not subscribe.
    render(
      <ChatMessage
        id="m2"
        role="assistant"
        content=""
        specDriven={{
          runId: 'f'.repeat(32),
          phases: [
            { phase: 'generate', label: 'Generated', message: '', toolCalls: [] },
          ],
          warnings: [],
          text: '',
          status: 'done',
          fileName: 'out.zip',
          isZip: true,
        }}
      />,
    );
    expect(screen.getByText('Application ready')).toBeTruthy();
  });
});
