/**
 * What the chat does to a Spec-Driven run that is working: the composer's Stop ends
 * the chat reply only, and a project switch stops the run, without writing into the
 * chat of the project that is opened; opening its project again brings its files.
 */
import React from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { syncProjectFromStorage, workspaceReducer } from '../../../../app/store/workspaceSlice';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { specDrivenReducer } from '../../../../features/spec-driven';
import { sessionStorageLlmApiKey, sessionStorageLlmProvider } from '../../../../shared/constants/constant';
import { BesserEditorProvider } from '../../../editors';

const _client = vi.hoisted(() => ({ actionHandlers: new Set<(a: Record<string, unknown>) => void>() }));

vi.mock('../../services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services')>();
  const unsubscribe = () => {};
  const client = {
    onMessage: () => unsubscribe,
    onInjection: () => unsubscribe,
    onConnection: () => unsubscribe,
    onTyping: () => unsubscribe,
    onAction(handler: (a: Record<string, unknown>) => void) {
      _client.actionHandlers.add(handler);
      return () => _client.actionHandlers.delete(handler);
    },
    clearHandlers() {},
    connect: () => Promise.resolve(),
    disconnect() {},
    resetSession() {},
    setContextProvider() {},
    setHistoryProvider() {},
    sendHistoryWithNextMessage() {},
    restartWithHistoryOnNextMessage() {},
    sendMessage: () => 'sent',
    sendFrontendEvent: () => 'sent',
    turnId: null,
    connected: true,
    connectionState: 'connected',
  };
  return { ...actual, getSharedAssistantClient: () => client };
});

vi.mock('../../../../shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../../shared/services/specDrivenConfig')>();
  return { ...mod, getSpecDrivenConfig: vi.fn(() => Promise.resolve(mod.FALLBACK_SMART_GEN_CONFIG)) };
});

// A run that starts and then waits; stopping it surfaces as an AbortError, as the real client does.
vi.mock('../../../spec-driven/services/specDrivenSseClient', () => ({
  // The run's stored events, read again: what it had written when the server stopped it.
  followSpecDrivenRun: vi.fn((runId: string) => ({
    controller: new AbortController(),
    abort: () => {},
    events: (async function* () {
      yield { event: 'start', sequence: 1, runId, provider: 'anthropic', llmModel: 'm', maxCost: 1, maxRuntime: 600 };
      yield {
        event: 'done', sequence: 2, runId, downloadUrl: `/spec-driven/download/${runId}`, fileName: 'app.zip', isZip: true,
        incomplete: true, cancelled: true, fileCount: 9,
      };
    })(),
  })),
  startSpecDrivenRun: vi.fn(() => {
    let abort: () => void = () => {};
    const aborted = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new DOMException('stopped', 'AbortError'));
    });
    aborted.catch(() => undefined);
    return {
      controller: new AbortController(),
      abort: () => abort(),
      events: (async function* () {
        yield { event: 'start', sequence: 1, runId: 'c'.repeat(32), provider: 'anthropic', llmModel: 'm', maxCost: 1, maxRuntime: 600 };
        await aborted;
      })(),
    };
  }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../../shared/services/analytics/events', () => ({
  track: vi.fn(),
  errorProperties: () => ({ error_type: 'Error', network_error: false }),
}));

import { useAssistantLogic } from '../useAssistantLogic';
import { conversationStore } from '../assistantConversationStore';
import { FALLBACK_SMART_GEN_CONFIG, getSpecDrivenConfig } from '../../../../shared/services/specDrivenConfig';
// eslint-disable-next-line no-restricted-imports -- mocked above, not in spec-driven/index.ts
import { followSpecDrivenRun, startSpecDrivenRun } from '../../../spec-driven/services/specDrivenSseClient';
// eslint-disable-next-line no-restricted-imports -- what the feature stores, not in its index.ts
import { readProjectLastRun } from '../../../spec-driven/storage';
import { SseHttpError } from '../../../../shared/api/sseClient';

type SurfaceName = 'widget' | 'workspace';
const _surfaces: Partial<Record<SurfaceName, ReturnType<typeof useAssistantLogic>>> = {};

function Surface({ surface }: { surface: SurfaceName }) {
  _surfaces[surface] = useAssistantLogic({ isActive: true, switchDiagram: async () => true, surface });
  return null;
}

const cancelCalls = () =>
  vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/spec-driven/cancel/'));

function mount(project: BesserProject, surfaces: readonly SurfaceName[]) {
  const store = configureStore({
    reducer: combineReducers({ workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer }),
    preloadedState: { workspace: { ...workspaceReducer(undefined, { type: 'init' }), project } },
  });
  render(
    <Provider store={store}>
      <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
        {surfaces.map((surface) => <Surface key={surface} surface={surface} />)}
      </BesserEditorProvider>
    </Provider>,
  );
  return store;
}

const askForRun = () =>
  act(async () => {
    _client.actionHandlers.forEach((handler) => handler({ action: 'trigger_smart_generator', instructions: 'a library app' }));
  });

const RUN = 'c'.repeat(32);
const cards = () => conversationStore.getMessages().filter((m) => m.specDriven);

beforeEach(() => {
  vi.mocked(startSpecDrivenRun).mockClear();
  vi.mocked(followSpecDrivenRun).mockClear();
  vi.mocked(getSpecDrivenConfig).mockImplementation(() => Promise.resolve(FALLBACK_SMART_GEN_CONFIG));
  window.localStorage.clear();
  window.sessionStorage.setItem(sessionStorageLlmApiKey, 'test-key');
  window.sessionStorage.setItem(sessionStorageLlmProvider, 'anthropic');
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))));
  conversationStore.clear();
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

it.each([
  ['one surface', ['workspace'] as const],
  ['the widget and the drawer', ['workspace', 'widget'] as const],
])('a run stopped by a project switch is shown with its files when its project is opened again, with %s', async (_label, surfaces) => {
  const library = createDefaultProject(`Library ${surfaces.length}`, '', '');
  const shop = createDefaultProject(`Shop ${surfaces.length}`, '', '');
  const store = mount(library, surfaces);
  const open = async (project: BesserProject) => {
    act(() => {
      store.dispatch(syncProjectFromStorage(project));
    });
    // Let the stopped stream surface its AbortError.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };

  await askForRun();
  await waitFor(() => expect(cards()).toHaveLength(1));

  await open(shop);
  expect(cancelCalls()).toEqual([expect.stringContaining(RUN)]);
  expect(conversationStore.getMessages()).toEqual([]);
  expect(store.getState().specDriven.runStatus).toBe('idle');

  await open(library);
  await waitFor(() => expect(cards()).toHaveLength(1));
  await waitFor(() => expect(cards()[0].specDriven).toMatchObject({
    runId: RUN, status: 'done', stoppedByUser: true, fileName: 'app.zip', needsDownload: true,
  }));
  // The next edit builds on those files.
  expect(readProjectLastRun(library.id)?.runId).toBe(RUN);
  expect(followSpecDrivenRun).toHaveBeenCalledTimes(1);
});

it('says so when the server no longer keeps the run it was stopped in', async () => {
  const library = createDefaultProject('Library', '', '');
  const store = mount(library, ['workspace']);
  await askForRun();
  await waitFor(() => expect(cards()).toHaveLength(1));
  vi.mocked(followSpecDrivenRun).mockReturnValueOnce({
    controller: new AbortController(),
    abort: () => {},
    // eslint-disable-next-line require-yield
    events: (async function* () { throw new SseHttpError(410, 'SSE request failed: 410'); })(),
  });
  act(() => { store.dispatch(syncProjectFromStorage(createDefaultProject('Shop', '', ''))); });
  act(() => { store.dispatch(syncProjectFromStorage(library)); });

  await waitFor(() => expect(cards()[0]?.specDriven?.status).toBe('error'));
  // The texts only: a random message id may hold these digits, too.
  const chat = conversationStore.getMessages()
    .flatMap((m) => [m.content, ...(m.specDriven?.warnings ?? []).map((warning) => warning.message)])
    .join('\n');
  expect(chat).toContain('no longer keeps the result');
  expect(chat).not.toContain('410');
});

describe("the composer's Stop", () => {
  it.each([
    ['widget', ['workspace', 'widget'] as const],
    ['workspace', ['widget', 'workspace'] as const],
    ['widget', ['widget', 'workspace'] as const],
    ['workspace', ['workspace', 'widget'] as const],
  ])('leaves a working run alone (%s, mounted %j)', async (surface, surfaces) => {
    const store = mount(createDefaultProject('Library', '', ''), surfaces);
    await askForRun();
    await waitFor(() => expect(cards()).toHaveLength(1));

    await act(async () => _surfaces[surface as SurfaceName]!.stopGenerating());

    expect(cancelCalls()).toEqual([]);
    expect(store.getState().specDriven.runStatus).toBe('running');
    expect(_surfaces[surface as SurfaceName]!.isGenerating).toBe(false);
  });

  it('still stops a run that is being prepared: it has no card yet', async () => {
    let answer: (cfg: typeof FALLBACK_SMART_GEN_CONFIG) => void = () => {};
    vi.mocked(getSpecDrivenConfig).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const store = mount(createDefaultProject('Library', '', ''), ['workspace']);
    await askForRun();
    await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('preparing'));

    await act(async () => {
      _surfaces.workspace!.stopGenerating();
      answer(FALLBACK_SMART_GEN_CONFIG);
    });

    await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));
    expect(cards()).toEqual([]);
    expect(startSpecDrivenRun).not.toHaveBeenCalled();
  });
});
