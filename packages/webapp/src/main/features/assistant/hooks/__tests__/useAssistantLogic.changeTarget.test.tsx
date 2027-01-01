/**
 * `context.changeTarget` of a typed message: sent ("app" or "model") only while the project has a generated app,
 * so the agent reads where the change goes as a fact instead of guessing from the wording.
 */

import React from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AssistantWorkspaceContext, SendStatus } from '../../services/assistant-types';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { specDrivenReducer } from '../../../../features/spec-driven';
import { BesserEditorProvider } from '../../../editors';
import { createDefaultProject } from '../../../../shared/types/project';
import type { BesserProject } from '../../../../shared/types/project';

type Provider = (message?: string) => AssistantWorkspaceContext | undefined;

const _client = vi.hoisted(() => ({
  provider: undefined as ((message?: string) => unknown) | undefined,
  sent: [] as Array<{ message: string; override: Record<string, unknown> | undefined; base: Record<string, unknown> | undefined }>,
}));

vi.mock('../../services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services')>();
  const noopUnsub = () => {};
  class FakeAssistantClient {
    constructor(options?: { contextProvider?: Provider }) {
      if (options?.contextProvider) _client.provider = options.contextProvider;
    }
    onMessage() { return noopUnsub; }
    onInjection() { return noopUnsub; }
    onAction() { return noopUnsub; }
    onConnection() { return noopUnsub; }
    onTyping() { return noopUnsub; }
    clearHandlers() {}
    connect() { return Promise.resolve(); }
    disconnect() {}
    resetSession() {}
    setContextProvider(provider: Provider) { _client.provider = provider; }
    setHistoryProvider() {}
    get turnId() { return null; }
    // Like the real client: the context provider is called with the message when the payload is built.
    sendMessage(message: string, _type?: string, override?: Record<string, unknown>): SendStatus {
      _client.sent.push({ message, override, base: _client.provider?.(message) as Record<string, unknown> | undefined });
      return 'sent';
    }
    sendVoiceMessage(): SendStatus { return 'sent'; }
    sendFrontendEvent(): SendStatus { return 'sent'; }
    get connected() { return true; }
    get connectionState() { return 'connected'; }
  }
  const sharedFake = new FakeAssistantClient();
  return { ...actual, AssistantClient: FakeAssistantClient, getSharedAssistantClient: () => sharedFake };
});

vi.mock('../useModelInjection', () => ({
  useModelInjection: () => ({
    handleInjection: async () => {},
    ensureTargetDiagramReady: async () => true,
  }),
}));

const digest = vi.hoisted(() => ({
  buildAssistantTraceDigest: vi.fn((_project: unknown, message?: string, _selected?: string[]) => ({ focus: message ?? null })),
}));
vi.mock('../../services/traceDigestContext', () => digest);

vi.mock('../../../../shared/traceability/traceStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/traceability/traceStore')>()),
  recordAssistantRequest: vi.fn(async () => {}),
}));
vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../../../shared/services/analytics/events', () => ({
  track: vi.fn(),
  errorProperties: () => ({ error_type: 'Error', network_error: false }),
}));

import { useAssistantLogic } from '../useAssistantLogic';
import { writeProjectLastRun } from '../../../../shared/services/storage/specDrivenRunRecords';
import { writeChangeTargetChoice } from '../../../../shared/services/storage/assistantStorage';

async function renderWith(project: BesserProject, editor?: unknown, activeDiagramType: string = 'ClassDiagram') {
  const workspace = { ...workspaceReducer(undefined, { type: 'init' }), project, activeDiagramType };
  const reducer = combineReducers({ workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer });
  const store = configureStore({ reducer, preloadedState: { workspace } as never });
  const api: { current: ReturnType<typeof useAssistantLogic> | null } = { current: null };
  function Surface() {
    api.current = useAssistantLogic({ isActive: true, switchDiagram: async () => true, surface: 'workspace' });
    return null;
  }
  render(
    <Provider store={store}>
      <BesserEditorProvider value={{ editor: editor as never, setEditor: () => {} }}>
        <Surface />
      </BesserEditorProvider>
    </Provider>,
  );
  await waitFor(() => expect(api.current).not.toBeNull());
  return async (text: string) => {
    await act(async () => {
      await api.current!.handleSubmit(undefined, { overrideText: text });
    });
  };
}

const recording = (on: boolean): BesserProject => {
  const project = createDefaultProject('Library', '', '');
  return { ...project, settings: { ...project.settings, traceabilityEnabled: on } } as BesserProject;
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  _client.sent = [];
});

const RUN = 'a'.repeat(32);

// How the client merges the send's override over its provider's context (`mergeContexts`).
const sentTarget = () => {
  const [{ override, base }] = _client.sent;
  return override?.changeTarget ?? base?.changeTarget;
};

describe('context.changeTarget of a typed message', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('is absent while the project has no generated app', async () => {
    const submit = await renderWith(recording(false));
    await submit('make it nicer');
    expect(sentTarget()).toBeUndefined();
  });

  it('is the app after a run', async () => {
    const project = recording(false);
    writeProjectLastRun(project.id, RUN, 1_000);
    const submit = await renderWith(project);
    await submit('make it nicer');
    expect(sentTarget()).toBe('app');
  });

  it("is the user's choice", async () => {
    const project = recording(false);
    writeProjectLastRun(project.id, RUN, 1_000);
    writeChangeTargetChoice(project.id, { runId: RUN, target: 'model' });
    const submit = await renderWith(project);
    await submit('make it nicer');
    expect(sentTarget()).toBe('model');
  });
});

describe('a message sent while the user is asked which version of the pages stays', () => {
  it('waits for the choice', async () => {
    localStorage.clear();
    const project = { ...recording(false), currentDiagramType: 'GUINoCodeDiagram' } as BesserProject;
    let choose!: () => void;
    const onFlush = (event: Event) => {
      (event as CustomEvent).detail.waitFor = new Promise<void>((resolve) => { choose = resolve; });
    };
    window.addEventListener('wme:flush-gui-for-generation', onFlush);
    try {
      const submit = await renderWith(project, undefined, 'GUINoCodeDiagram');
      const submitted = submit('make it nicer');
      await waitFor(() => expect(choose).toBeDefined());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(_client.sent).toEqual([]);

      choose();
      await submitted;
      expect(_client.sent.map((one) => one.message)).toEqual(['make it nicer']);
    } finally {
      window.removeEventListener('wme:flush-gui-for-generation', onFlush);
    }
  });
});
