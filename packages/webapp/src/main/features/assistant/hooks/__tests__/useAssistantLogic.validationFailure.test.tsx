/**
 * A validation that could not run (timed out, or the request failed) is not a
 * defect in the model. `validateDiagram` reports it as
 * `{ isValid: false, errors: ['Validation timed out'], failure }`; the auto-fix
 * loop used to read those strings as model errors and send an `[auto-fix]`
 * repair to the modeling agent, a paid call for a defect that does not exist.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatMessage, InjectionCommand, SendStatus } from '../../services/assistant-types';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { specDrivenReducer } from '../../../../features/spec-driven';
import { BesserEditorProvider } from '../../../editors';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';

const _client = vi.hoisted(() => ({
  messageHandlers: [] as Array<(m: ChatMessage) => void>,
  injectionHandlers: [] as Array<(c: InjectionCommand) => void>,
  sentMessages: [] as string[],
  contexts: [] as any[],
  diagramId: undefined as string | undefined,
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
    onAction() {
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
    sendHistoryWithNextMessage() {}
    sendMessage(text: string, _diagramType?: string, context?: unknown): SendStatus {
      _client.sentMessages.push(text);
      _client.contexts.push(context);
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

// The auto-fix loop only needs a ClassDiagram model reported back as applied.
vi.mock('../useModelInjection', () => ({
  useModelInjection: (options: { onModelApplied?: (info: any) => void }) => ({
    handleInjection: async (command: InjectionCommand) => {
      options.onModelApplied?.({ action: command.action, diagramType: 'ClassDiagram', diagramId: _client.diagramId, model: {} });
    },
    ensureTargetDiagramReady: async () => true,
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

const MODEL_ERROR = 'Class "Book" has no attributes';
// The exact shapes validateDiagram returns when the check itself could not run.
const TIMED_OUT = {
  isValid: false,
  errors: ['Validation timed out'],
  failure: new DOMException('signal timed out', 'TimeoutError'),
};
const REQUEST_FAILED = { isValid: false, errors: ['Validation failed'], failure: new Error('HTTP 502') };
// The backend's own failure code (BESSER `ValidationResponse.failure`): it could not check to the end.
const BACKEND_INTERNAL_ERROR = {
  isValid: false,
  errors: ['An unexpected error occurred during validation.'],
  failure: 'internal_error',
};
// A warning the Spec-Driven Agent turns into a blocker no code edit can repair (BESSER `contract_warnings`).
const CYCLE_WARNING = 'Mandatory creation cycle: Booking -> Room -> Booking. Relax one of the association ends.';
const CYCLE = {
  isValid: true,
  errors: [],
  warnings: [CYCLE_WARNING, 'Class "Room" has no attributes'],
  contract_warnings: [{ code: 'mandatory_creation_cycle', message: CYCLE_WARNING }],
};

function Surface({ apiRef }: { apiRef: { current: ((text: string) => Promise<void>) | null } }) {
  const hook = useAssistantLogic({ isActive: true, switchDiagram: async () => true, surface: 'workspace' });
  apiRef.current = (text) => hook.handleSubmit(undefined, { overrideText: text });
  return null;
}

function renderSurface(project?: BesserProject) {
  const submit: { current: ((text: string) => Promise<void>) | null } = { current: null };
  const store = configureStore({
    reducer: { workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer },
    ...(project && { preloadedState: { workspace: { ...workspaceReducer(undefined, { type: 'init' }), project, activeDiagramType: project.currentDiagramType } } as never }),
  });
  render(
    <Provider store={store}>
      <BesserEditorProvider value={{ editor: undefined, setEditor: () => {} }}>
        <Surface apiRef={submit} />
      </BesserEditorProvider>
    </Provider>,
  );
  return submit;
}

async function emitInjection() {
  await act(async () => {
    _client.injectionHandlers.forEach((h) => h({ action: 'modify_model' } as InjectionCommand));
  });
}

async function applyAgentModel(submit: { current: ((text: string) => Promise<void>) | null }) {
  await waitFor(() => expect(submit.current).not.toBeNull());
  await act(async () => {
    await submit.current!('create a library');
  });
  await emitInjection();
  await waitFor(() => expect(validateDiagramMock).toHaveBeenCalledTimes(1));
  // Let the post-validation continuation of the loop run.
  await act(async () => {
    await Promise.resolve();
  });
}

const repairRequests = () => _client.sentMessages.filter((m) => m.startsWith('[auto-fix]'));
const spinning = () => conversationStore.getMessages().filter((m) => m.isProgress && m.content.includes('fixing'));

beforeEach(() => {
  _client.sentMessages = [];
  _client.contexts = [];
  _client.diagramId = undefined;
  _client.turnId = null;
  conversationStore.clear();
  voicePlaceholderIdRef.current = null;
  autoFixRef.current = freshAutoFixState();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('auto-fix after a validation that could not run', () => {
  it.each([
    ['timed out', TIMED_OUT],
    ['request failed', REQUEST_FAILED],
    ['failed on the server', BACKEND_INTERNAL_ERROR],
  ])('sends no [auto-fix] repair when validation %s', async (_label, result) => {
    validateDiagramMock.mockResolvedValue(result);
    const submit = renderSurface();

    await applyAgentModel(submit);

    expect(_client.sentMessages).toEqual(['create a library']);
    expect(repairRequests()).toHaveLength(0);
    expect(spinning()).toHaveLength(0);
    // The repair attempt is not spent on a defect that does not exist.
    expect(autoFixRef.current.attempted).toBe(false);
  });

  it('still sends exactly one [auto-fix] repair for a real validation error', async () => {
    validateDiagramMock.mockResolvedValue({ isValid: false, errors: [MODEL_ERROR] });
    const submit = renderSurface();

    await applyAgentModel(submit);

    await waitFor(() => expect(repairRequests()).toHaveLength(1));
    expect(repairRequests()[0]).toContain(MODEL_ERROR);
  });

  it('sends the warnings code generation would block on to the [auto-fix] repair, and only those', async () => {
    validateDiagramMock.mockResolvedValue(CYCLE);
    const submit = renderSurface();

    await applyAgentModel(submit);

    await waitFor(() => expect(repairRequests()).toHaveLength(1));
    expect(repairRequests()[0]).toContain(`- ${CYCLE_WARNING}`);
    expect(repairRequests()[0]).not.toContain('has no attributes');
  });

  it('settles an in-flight repair when the re-validation of its model cannot run', async () => {
    validateDiagramMock.mockResolvedValueOnce({ isValid: false, errors: [MODEL_ERROR] });
    const submit = renderSurface();
    await applyAgentModel(submit);
    await waitFor(() => expect(repairRequests()).toHaveLength(1));
    expect(spinning()).toHaveLength(1);

    // The repair's model lands; its re-validation times out.
    validateDiagramMock.mockResolvedValueOnce(TIMED_OUT);
    await emitInjection();
    await waitFor(() => expect(validateDiagramMock).toHaveBeenCalledTimes(2));

    await waitFor(() => expect(spinning()).toHaveLength(0));
    const settled = conversationStore.getMessages().find((m) => m.content === autoFixInterruptedMessage([MODEL_ERROR]));
    expect(settled).toBeDefined();
    expect(settled?.isProgress).toBeFalsy();
    expect(autoFixRef.current.fixInFlight).toBe(false);
    expect(repairRequests()).toHaveLength(1);
  });

  describe('while another diagram is open', () => {
    const projectShowing = (diagramType: 'StateMachineDiagram' | 'ClassDiagram') => {
      const project = createDefaultProject('Library', '', 'Ada');
      project.currentDiagramType = diagramType;
      project.diagrams.ClassDiagram.push({ ...project.diagrams.ClassDiagram[0], id: 'second-class-tab', title: 'Second' });
      return project;
    };

    it.each(['StateMachineDiagram', 'ClassDiagram'] as const)('asks to repair the class diagram that was changed (%s open)', async (open) => {
      validateDiagramMock.mockResolvedValue({ isValid: false, errors: [MODEL_ERROR] });
      _client.diagramId = 'second-class-tab';
      const project = projectShowing(open);
      await applyAgentModel(renderSurface(project));

      await waitFor(() => expect(repairRequests()).toHaveLength(1));
      expect(_client.contexts.at(-1)).toMatchObject({
        activeDiagramType: 'ClassDiagram',
        activeDiagramId: 'second-class-tab',
        currentDiagramIndices: { ...project.currentDiagramIndices, ClassDiagram: 1 },
      });
    });

    it('asks for no repair of a diagram that is gone', async () => {
      validateDiagramMock.mockResolvedValue({ isValid: false, errors: [MODEL_ERROR] });
      _client.diagramId = 'closed-tab';
      await applyAgentModel(renderSurface(projectShowing('StateMachineDiagram')));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(repairRequests()).toHaveLength(0);
      expect(spinning()).toHaveLength(0);
    });
  });
});
