/**
 * What each assistant turn used is kept on the project whether or not it records traces (gap G13): before,
 * quizapplication@caedc43 diagrams.json held 50 turns of {role, content} and no cost, model or time.
 */

import React from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AssistantActionPayload, ChatMessage, InjectionCommand, SendStatus } from '../../services/assistant-types';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { specDrivenReducer } from '../../../../features/spec-driven';
import { BesserEditorProvider } from '../../../editors';

vi.setConfig({ testTimeout: 20_000 });

const _client = vi.hoisted(() => ({
  messageHandlers: [] as Array<(m: ChatMessage) => void>,
  injectionHandlers: [] as Array<(c: InjectionCommand) => void>,
  actionHandlers: [] as Array<(p: AssistantActionPayload) => void>,
  // The turns the client still knows: like the real AssistantClient, a send starts one and resetSession (a new
  // chat) forgets them all, and a frame stamped with a turn it does not know is dropped (acceptTurnFrame).
  knownTurns: new Set<string>(),
}));

vi.mock('../../services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services')>();
  const noopUnsub = () => {};
  class FakeAssistantClient {
    onMessage(handler: (m: ChatMessage) => void) {
      _client.messageHandlers.push(handler);
      return () => {
        _client.messageHandlers = _client.messageHandlers.filter((h) => h !== handler);
      };
    }
    onInjection(handler: (c: InjectionCommand) => void) {
      _client.injectionHandlers.push(handler);
      return noopUnsub;
    }
    onAction(handler: (p: AssistantActionPayload) => void) {
      _client.actionHandlers.push(handler);
      return () => {
        _client.actionHandlers = _client.actionHandlers.filter((h) => h !== handler);
      };
    }
    onConnection() {
      return noopUnsub;
    }
    onTyping() {
      return noopUnsub;
    }
    clearHandlers() {}
    connect() {
      return Promise.resolve();
    }
    disconnect() {}
    resetSession() {
      _client.knownTurns.clear();
    }
    setContextProvider() {}
    setHistoryProvider() {}
    sendHistoryWithNextMessage() {}
    restartWithHistoryOnNextMessage() {}
    sendMessage(): SendStatus {
      _client.knownTurns.add('t1');
      return 'sent';
    }
    sendVoiceMessage(): SendStatus {
      return 'sent';
    }
    sendFrontendEvent(): SendStatus {
      return 'sent';
    }
    get connected() {
      return true;
    }
    get connectionState() {
      return 'connected';
    }
  }
  const sharedFake = new FakeAssistantClient();
  return { ...actual, AssistantClient: FakeAssistantClient, getSharedAssistantClient: () => sharedFake };
});

vi.mock('../useModelInjection', () => ({
  useModelInjection: () => ({
    handleInjection: async () => {},
    ensureTargetDiagramReady: async () => true,
    handleUndo: () => {},
    undoAvailable: false,
    refreshUndoState: () => {},
  }),
}));
vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('../../../../shared/services/analytics/events', () => ({
  track: vi.fn(),
  errorProperties: () => ({ error_type: 'Error', network_error: false }),
}));

import { useAssistantLogic } from '../useAssistantLogic';

function renderOnProject() {
  const project = createDefaultProject('Shop', '', '');
  ProjectStorageRepository.saveProject(project);
  const workspace = { ...workspaceReducer(undefined, { type: 'init' }), project };
  const reducer = combineReducers({ workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer });
  const store = configureStore({ reducer, preloadedState: { workspace } });
  const api: { current: ReturnType<typeof useAssistantLogic> | null } = { current: null };
  function Surface() {
    api.current = useAssistantLogic({ isActive: true, switchDiagram: async () => true, surface: 'workspace' });
    return null;
  }
  render(
    <Provider store={store}>
      <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
        <Surface />
      </BesserEditorProvider>
    </Provider>,
  );
  return { api, project: () => store.getState().workspace.project! };
}

/** Whether the client hands a frame on: one stamped with a turn it no longer knows is dropped. */
const delivered = (frame: { turnId?: unknown }) =>
  typeof frame.turnId !== 'string' || _client.knownTurns.has(frame.turnId);

const emitAction = (payload: AssistantActionPayload) =>
  act(async () => {
    if (delivered(payload)) _client.actionHandlers.forEach((h) => h(payload));
  });

beforeEach(() => {
  localStorage.clear();
  _client.knownTurns.clear();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('assistant turn usage on the project', () => {
  it('keeps each turn once in the running total and its usage on the reply, with traceability off', async () => {
    const { api, project } = renderOnProject();
    await waitFor(() => expect(api.current).not.toBeNull());
    expect(project().settings.traceabilityEnabled).toBeFalsy();
    await act(async () => {
      await api.current!.handleSubmit(undefined, { overrideText: 'A shop with products' });
    });

    // Two terminal replies of one turn: each carries the turn's totals so far.
    const early = {
      model: 'gpt-x',
      provider: 'openai',
      inputTokens: 400,
      outputTokens: 50,
      cachedTokens: 100,
      costUsd: 0.001,
    };
    const final = { ...early, inputTokens: 900, outputTokens: 120, cachedTokens: 300, costUsd: 0.0031 };
    await act(async () => {
      const injection = {
        action: 'inject_complete_system',
        message: 'Created Product.',
        turnId: 't1',
        llmUsage: early,
      } as InjectionCommand;
      if (delivered(injection)) _client.injectionHandlers.forEach((h) => h(injection));
    });
    // The agent's reply arrives as an action and, for display, as a message.
    await emitAction({ action: 'assistant_message', message: 'Your shop is ready.', turnId: 't1', llmUsage: final });
    act(() => {
      const reply = {
        id: 'm1',
        action: 'assistant_message',
        message: 'Your shop is ready.',
        timestamp: new Date(),
        isUser: false,
      } as ChatMessage;
      _client.messageHandlers.forEach((h) => h(reply));
    });

    // Kept under this copy's own id, so two copies pushing to one repo merge without a conflict.
    await waitFor(() =>
      expect(project().assistantUsage?.[project().id]).toMatchObject({
        turns: 1,
        inputTokens: 900,
        outputTokens: 120,
        cachedTokens: 300,
        costUsd: 0.0031,
        unpricedTurns: 0,
      }),
    );
    await waitFor(
      () => {
        const turns = project().assistantConversation?.turns ?? [];
        expect(turns[turns.length - 1]).toMatchObject({
          role: 'assistant',
          content: 'Your shop is ready.',
          model: 'gpt-x',
          llmUsage: final,
        });
        expect(turns.every((t) => typeof t.at === 'string')).toBe(true);
      },
      { timeout: 4000 },
    );
    // Saved with the project, so it reaches the repo with it.
    expect(ProjectStorageRepository.loadProject(project().id)?.assistantUsage?.[project().id]?.turns).toBe(1);
  });

  it('keeps a turn counted once with its last report before a new chat, which drops the later ones', async () => {
    // The agent stamps the turn's totals so far on each terminal reply. A new chat resets the client's session,
    // and the client drops a reply stamped with a turn of the old chat: the later report never reaches the hook.
    const { api, project } = renderOnProject();
    await waitFor(() => expect(api.current).not.toBeNull());
    await act(async () => {
      await api.current!.handleSubmit(undefined, { overrideText: 'A shop with products' });
    });
    await emitAction({
      action: 'assistant_message',
      message: 'Working.',
      turnId: 't1',
      llmUsage: { model: 'gpt-x', inputTokens: 100, costUsd: 0.01 },
    });
    act(() => api.current!.clearConversation());
    await emitAction({
      action: 'assistant_message',
      message: 'Done.',
      turnId: 't1',
      llmUsage: { model: 'gpt-x', inputTokens: 300, costUsd: 0.03 },
    });
    await waitFor(() =>
      expect(project().assistantUsage?.[project().id]).toMatchObject({ turns: 1, inputTokens: 100, costUsd: 0.01 }),
    );
    expect(api.current!.messages).toEqual([]);
  });
});
