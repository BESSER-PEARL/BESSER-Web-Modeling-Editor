/**
 * Switching project while a Spec-Driven run was active wrote the run's card and its
 * "stopped by user" line into the chat of the project that was opened, and left the
 * old project's chat without either.
 */
import React from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
  followSpecDrivenRun: vi.fn(),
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
        yield { event: 'start', runId: 'c'.repeat(32), provider: 'anthropic', llmModel: 'm', maxCost: 1, maxRuntime: 600 };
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

function Surface({ surface }: { surface: 'widget' | 'workspace' }) {
  useAssistantLogic({ isActive: true, switchDiagram: async () => true, surface });
  return null;
}

const STOPPED = 'run stopped by user';
const lines = () => conversationStore.getMessages().filter((m) => m.content.includes(STOPPED));
const cards = () => conversationStore.getMessages().filter((m) => m.specDriven);

beforeEach(() => {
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
])('a run stopped by a project switch stays in its own project, with %s', async (_label, surfaces) => {
  const library = createDefaultProject(`Library ${surfaces.length}`, '', '');
  const shop = createDefaultProject(`Shop ${surfaces.length}`, '', '');
  const store = configureStore({
    reducer: combineReducers({ workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer }),
    preloadedState: { workspace: { ...workspaceReducer(undefined, { type: 'init' }), project: library } },
  });
  render(
    <Provider store={store}>
      <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
        {surfaces.map((surface) => <Surface key={surface} surface={surface} />)}
      </BesserEditorProvider>
    </Provider>,
  );
  const open = async (project: BesserProject) => {
    act(() => {
      store.dispatch(syncProjectFromStorage(project));
    });
    // Let the stopped stream surface its AbortError.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };

  await act(async () => {
    _client.actionHandlers.forEach((handler) => handler({ action: 'trigger_smart_generator', instructions: 'a library app' }));
  });
  await waitFor(() => expect(cards()).toHaveLength(1));

  await open(shop);
  expect(conversationStore.getMessages()).toEqual([]);

  await open(library);
  expect(lines()).toHaveLength(1);
  expect(cards()).toHaveLength(1);
  expect(cards()[0].specDriven).toMatchObject({ status: 'done', stoppedByUser: true });
});
