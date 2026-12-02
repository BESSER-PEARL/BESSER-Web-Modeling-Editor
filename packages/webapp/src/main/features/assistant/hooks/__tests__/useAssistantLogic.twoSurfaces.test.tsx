/**
 * Widget + drawer mounted together share ONE client and ONE conversation, and
 * replies run through a single last-writer-wins dispatcher (the surface that
 * mounted last). Per-turn state that the send side writes and the reply side
 * reads must therefore be shared too, or the two surfaces disagree:
 *  - voice sent from the drawer left "🎤 Transcribing…" stuck, because the
 *    widget's handler looked for the placeholder in its own (empty) ref;
 *  - auto-fix ran once per page load: the sending surface reset its own
 *    `attempted` flag, the dispatch winner's flag stayed spent forever.
 */

import React from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatMessage, InjectionCommand, SendStatus } from '../../services/assistant-types';
import { syncProjectFromStorage, workspaceReducer } from '../../../../app/store/workspaceSlice';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { specDrivenReducer } from '../../../../features/spec-driven';
import { BesserEditorProvider } from '../../../editors';

const _client = vi.hoisted(() => ({
  messageHandlers: [] as Array<(m: ChatMessage) => void>,
  injectionHandlers: [] as Array<(c: InjectionCommand) => void>,
  actionHandlers: [] as Array<(a: Record<string, unknown>) => void>,
  sentMessages: [] as string[],
  sentModes: [] as Array<string | undefined>,
  historyRequests: 0,
  turnId: null as string | null,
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
    onConnection() {
      return noopUnsub;
    }
    onTyping() {
      return noopUnsub;
    }
    onAction(handler: (a: Record<string, unknown>) => void) {
      _client.actionHandlers.push(handler);
      return noopUnsub;
    }
    clearHandlers() {}
    connect() {
      return Promise.resolve();
    }
    disconnect() {}
    resetSession() {}
    setContextProvider() {}
    setHistoryProvider() {}
    sendHistoryWithNextMessage() {
      _client.historyRequests += 1;
    }
    sendMessage(
      text: string,
      _type?: string,
      _context?: unknown,
      _attachments?: unknown,
      clientMode?: string,
    ): SendStatus {
      _client.sentMessages.push(text);
      _client.sentModes.push(clientMode);
      _client.turnId = `turn_${_client.sentMessages.length}`;
      return 'sent';
    }
    get turnId() {
      return _client.turnId;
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

// The real injection path needs a live editor; the auto-fix loop only cares
// that a ClassDiagram model is reported back as applied (onModelApplied) or
// as not applicable (onModelApplyFailed, for a command marked `unappliable`).
vi.mock('../useModelInjection', () => ({
  useModelInjection: (options: {
    onModelApplied?: (info: any) => void;
    onModelApplyFailed?: (info: any) => boolean;
  }) => ({
    handleInjection: async (command: InjectionCommand & { unappliable?: boolean }) => {
      if (command.unappliable) {
        options.onModelApplyFailed?.({ action: command.action, diagramType: 'ClassDiagram', turnId: command.turnId });
        return;
      }
      options.onModelApplied?.({ action: command.action, diagramType: 'ClassDiagram', model: {} });
    },
    ensureTargetDiagramReady: async () => true,
    handleUndo: () => {},
    undoAvailable: false,
    refreshUndoState: () => {},
  }),
}));

const validateDiagramMock = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: validateDiagramMock,
}));

vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('../../../../shared/services/analytics/events', () => ({
  track: vi.fn(),
  errorProperties: () => ({ error_type: 'Error', network_error: false }),
}));

import { useAssistantLogic } from '../useAssistantLogic';
import { autoFixRef, conversationStore, freshAutoFixState, voicePlaceholderIdRef } from '../assistantConversationStore';
import { autoFixInterruptedMessage } from '../autoFixMessages';

interface SurfaceAPI {
  sendVoiceMessage: (blob: Blob) => Promise<void>;
  submit: (text: string) => Promise<void>;
  input: string;
  setInput: (text: string) => void;
}

function Surface({ apiRef, surface }: { apiRef: { current: SurfaceAPI | null }; surface: 'widget' | 'workspace' }) {
  const hook = useAssistantLogic({ isActive: true, switchDiagram: async () => true, surface });
  apiRef.current = {
    sendVoiceMessage: hook.sendVoiceMessage,
    submit: (text) => hook.handleSubmit(undefined, { overrideText: text }),
    input: hook.inputValue,
    setInput: hook.setInputValue,
  };
  return null;
}

/** Mount the drawer first and the widget second, so the widget wins dispatch. */
function renderTwoSurfaces() {
  const drawer: { current: SurfaceAPI | null } = { current: null };
  const widget: { current: SurfaceAPI | null } = { current: null };
  const store = configureStore({
    reducer: { workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer },
  });
  const tree = (showWidget: boolean) => (
    <Provider store={store}>
      <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
        <Surface apiRef={drawer} surface="workspace" />
        {showWidget && <Surface apiRef={widget} surface="widget" />}
      </BesserEditorProvider>
    </Provider>
  );
  const { rerender } = render(tree(true));
  const unmountWidget = () => rerender(tree(false));
  return { drawer, widget, unmountWidget };
}

function emit(message: Partial<ChatMessage>) {
  const msg = {
    id: `m_${Math.random()}`,
    action: 'assistant_message',
    timestamp: new Date(),
    ...message,
  } as ChatMessage;
  act(() => {
    _client.messageHandlers.forEach((h) => h(msg));
  });
}

async function emitInjection(fields: Record<string, unknown> = {}) {
  await act(async () => {
    _client.injectionHandlers.forEach((h) => h({ action: 'modify_model', ...fields } as InjectionCommand));
  });
}

async function emitAction(action: Record<string, unknown>) {
  await act(async () => {
    _client.actionHandlers.forEach((h) => h(action));
  });
}

const repairRequests = () => _client.sentMessages.filter((m) => m.startsWith('[auto-fix]'));

beforeEach(() => {
  _client.sentMessages = [];
  _client.sentModes = [];
  _client.historyRequests = 0;
  _client.turnId = null;
  conversationStore.clear();
  voicePlaceholderIdRef.current = null;
  autoFixRef.current = freshAutoFixState();
  validateDiagramMock.mockResolvedValue({ errors: ['Class "Book" has no attributes'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useAssistantLogic with widget and drawer both mounted', () => {
  it('sends each message as the surface it came from, so only the drawer gets generation offered', async () => {
    const { drawer, widget } = renderTwoSurfaces();
    await act(async () => drawer.current!.submit('a quiz app for students'));
    await act(async () => widget.current!.submit('add a Teacher class'));
    expect(_client.sentMessages).toEqual(['a quiz app for students', 'add a Teacher class']);
    expect(_client.sentModes).toEqual(['workspace', 'widget']);
  });

  it('voice sent from the drawer resolves its placeholder when the widget receives the echo', async () => {
    const { drawer } = renderTwoSurfaces();
    await waitFor(() => expect(drawer.current).not.toBeNull());

    await act(async () => {
      await drawer.current!.sendVoiceMessage(new Blob(['a'], { type: 'audio/wav' }));
    });
    emit({ action: 'user_message', message: 'add a Book class', isUser: true });

    const messages = conversationStore.getMessages();
    expect(messages.filter((m) => m.content.includes('Transcribing'))).toHaveLength(0);
    const userBubbles = messages.filter((m) => m.role === 'user');
    expect(userBubbles).toHaveLength(1);
    expect(userBubbles[0].content).toBe('add a Book class');
  });

  it('explains a cancelled API-key prompt once, not once per mounted surface', async () => {
    const { drawer, unmountWidget } = renderTwoSurfaces();
    await waitFor(() => expect(drawer.current).not.toBeNull());
    const noKeyMessages = () => conversationStore.getMessages().filter((m) => m.content.startsWith('No API key set'));

    act(() => {
      window.dispatchEvent(new Event('wme:specdriven-key-cancelled'));
    });
    expect(noKeyMessages()).toHaveLength(1);

    // The listener outlives one surface unmounting (ref-counted, not per surface).
    unmountWidget();
    act(() => {
      window.dispatchEvent(new Event('wme:specdriven-key-cancelled'));
    });
    expect(noKeyMessages()).toHaveLength(2);
  });

  it('auto-fix triggers again on a failure after a second message in the same page load', async () => {
    const { drawer } = renderTwoSurfaces();
    await waitFor(() => expect(drawer.current).not.toBeNull());

    // Turn 1: the drawer sends, the applied model fails validation -> one repair.
    await act(async () => {
      await drawer.current!.submit('create a library');
    });
    emit({ message: 'done', isUser: false });
    await emitInjection();
    await waitFor(() => expect(repairRequests()).toHaveLength(1));

    // Turn 2: a fresh user message grants a fresh repair attempt. Step past the
    // rate limiter's 1 s cooldown so the submit is not throttled.
    vi.setSystemTime(Date.now() + 5000);
    await act(async () => {
      await drawer.current!.submit('add a Member class');
    });
    emit({ message: 'done', isUser: false });
    await emitInjection();
    await waitFor(() => expect(repairRequests()).toHaveLength(2));
  });

  const spinning = () => conversationStore.getMessages().filter((m) => m.isProgress && m.content.includes('fixing'));
  const failedOutcome = () => conversationStore.getMessages().find((m) => m.content.includes('could not fix'));

  async function startRepair(drawer: { current: SurfaceAPI | null }) {
    await act(async () => {
      await drawer.current!.submit('create a library');
    });
    emit({ message: 'done', isUser: false });
    await emitInjection();
    await waitFor(() => expect(repairRequests()).toHaveLength(1));
    expect(spinning()).toHaveLength(1);
  }

  async function expectRepairFailed() {
    await waitFor(() => expect(failedOutcome()).toBeDefined());
    const outcome = failedOutcome()!;
    expect(outcome.content).toContain('Class "Book" has no attributes');
    expect(outcome.isProgress).toBeFalsy();
    expect(outcome.isError).toBe(true);
    expect(spinning()).toHaveLength(0);
    expect(autoFixRef.current.fixInFlight).toBe(false);
  }

  // BESSER#744: the repair request was answered "I couldn't process that
  // modification", with no model, and the "fixing them now…" line spun forever.
  it.each(['assistant_message', 'agent_error'])(
    'settles the auto-fix line when the repair is answered by %s instead of a model',
    async (action) => {
      const { drawer } = renderTwoSurfaces();
      await waitFor(() => expect(drawer.current).not.toBeNull());
      await startRepair(drawer);

      await emitAction({ action, message: "I couldn't process that modification." });

      await expectRepairFailed();
    },
  );

  it('settles the auto-fix line when the repair model cannot be applied', async () => {
    const { drawer } = renderTwoSurfaces();
    await waitFor(() => expect(drawer.current).not.toBeNull());
    await startRepair(drawer);

    await emitInjection({ unappliable: true, turnId: _client.turnId });

    await expectRepairFailed();
  });

  it('settles the auto-fix line only on a reply to the repair turn, not a late one to an earlier turn', async () => {
    const { drawer } = renderTwoSurfaces();
    await waitFor(() => expect(drawer.current).not.toBeNull());
    await startRepair(drawer);
    const repairTurn = _client.turnId;
    expect(repairTurn).toBe('turn_2');

    // A multi-diagram plan's second reply, stamped with the user's own turn.
    await emitAction({ action: 'assistant_message', message: 'Created the state machine.', turnId: 'turn_1' });
    expect(spinning()).toHaveLength(1);
    expect(autoFixRef.current.fixInFlight).toBe(true);

    await emitAction({ action: 'assistant_message', message: 'The diagram is unchanged.', turnId: repairTurn });
    await expectRepairFailed();
  });

  it('stops the auto-fix spinner when the user sends a new message before the repair answers', async () => {
    const { drawer } = renderTwoSurfaces();
    await waitFor(() => expect(drawer.current).not.toBeNull());
    await startRepair(drawer);

    vi.setSystemTime(Date.now() + 5000);
    await act(async () => {
      await drawer.current!.submit('add a Member class');
    });

    await waitFor(() => expect(spinning()).toHaveLength(0));
    const settled = conversationStore
      .getMessages()
      .find((m) => m.content === autoFixInterruptedMessage(['Class "Book" has no attributes']));
    expect(settled).toBeDefined();
    expect(settled?.isProgress).toBeFalsy();
    expect(autoFixRef.current.fixInFlight).toBe(false);
  });
});

describe('useAssistantLogic keeps the conversation with the project (BESSER#745)', () => {
  function renderWithProject(project: BesserProject) {
    const workspace = { ...workspaceReducer(undefined, { type: 'init' }), project };
    const reducer = combineReducers({
      workspace: workspaceReducer,
      errors: errorReducer,
      specDriven: specDrivenReducer,
    });
    const store = configureStore({ reducer, preloadedState: { workspace } });
    const api: { current: SurfaceAPI | null } = { current: null };
    render(
      <Provider store={store}>
        <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
          <Surface apiRef={api} surface="workspace" />
        </BesserEditorProvider>
      </Provider>,
    );
    return { store, api };
  }

  it("restores a project's saved conversation into an empty chat and gives the agent its history", async () => {
    const project = createDefaultProject('Library', '', '');
    project.assistantConversation = {
      turns: [
        { role: 'user', content: 'A library system with books, members and loans' },
        { role: 'assistant', content: 'Created Book, Member and Loan.' },
      ],
      updatedAt: '2026-11-08T00:00:00Z',
    };
    renderWithProject(project);

    await waitFor(() => expect(conversationStore.getMessages()).toHaveLength(2));
    expect(conversationStore.getMessages()[0]).toMatchObject({
      role: 'user',
      content: 'A library system with books, members and loans',
    });
    expect(_client.historyRequests).toBe(1);
  });

  it('writes the conversation to the project as it changes', async () => {
    const { store, api } = renderWithProject(createDefaultProject('Library', '', ''));
    await waitFor(() => expect(api.current).not.toBeNull());

    await act(async () => {
      await api.current!.submit('A library system with books and loans');
    });
    emit({ message: 'Created Book and Loan.' });

    await waitFor(
      () =>
        expect(store.getState().workspace.project?.assistantConversation?.turns).toEqual([
          { role: 'user', content: 'A library system with books and loans', at: expect.any(String) },
          { role: 'assistant', content: 'Created Book and Loan.', at: expect.any(String) },
        ]),
      { timeout: 4000 },
    );
  });
});

describe('a project switch with the widget and the drawer both mounted', () => {
  it('stops the turn in both surfaces, not only in the one whose effect runs first', async () => {
    const library = createDefaultProject('Library', '', '');
    const shop = createDefaultProject('Shop', '', '');
    const reducer = combineReducers({
      workspace: workspaceReducer,
      errors: errorReducer,
      specDriven: specDrivenReducer,
    });
    const store = configureStore({
      reducer,
      preloadedState: { workspace: { ...workspaceReducer(undefined, { type: 'init' }), project: library } },
    });
    const drawer: { current: SurfaceAPI | null } = { current: null };
    const widget: { current: SurfaceAPI | null } = { current: null };
    render(
      <Provider store={store}>
        <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
          <Surface apiRef={drawer} surface="workspace" />
          <Surface apiRef={widget} surface="widget" />
        </BesserEditorProvider>
      </Provider>,
    );
    act(() => {
      drawer.current!.setInput('a half-typed request');
      widget.current!.setInput('a half-typed request');
    });

    act(() => {
      store.dispatch(syncProjectFromStorage(shop));
    });
    await waitFor(() => {
      expect(drawer.current!.input).toBe('');
      expect(widget.current!.input).toBe('');
    });
  });
});
