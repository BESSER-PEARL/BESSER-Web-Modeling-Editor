/**
 * The desktop app's backend runs the Spec-Driven Agent on the user's installed
 * Claude Code CLI (`local_engine` in GET /spec-driven/config). Without a key of
 * their own the run starts on it, keyless, instead of asking for an API key.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { store } from '@/main/app/store/store';
import { conversationStore } from '@/main/features/assistant';
import { useSpecDrivenTrigger } from '@/main/features/spec-driven/hooks/useSpecDrivenTrigger';
import { closeByokDialog, resetRun } from '@/main/features/spec-driven/state/specDrivenSlice';
import type { SpecDrivenEvent, TriggerSpecDrivenPayload } from '@/main/features/spec-driven/types';
import type { BesserProject } from '@/main/shared/types/project';
import * as sseClient from '@/main/features/spec-driven/services/specDrivenSseClient';
import * as configModule from '@/main/shared/services/specDrivenConfig';
import {
  readFreeTierSelected,
  readLlmKey,
  writeLlmKey,
  writeLocalEngineSelected,
} from '@/main/shared/services/llmKeyStorage';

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
  const mod = await importOriginal<typeof import('@/main/shared/services/specDrivenConfig')>();
  return { ...mod, getSpecDrivenConfig: vi.fn(), peekServerSpecDrivenConfig: vi.fn() };
});

const LABEL = 'Claude Code (your installed CLI)';
const WITH_LOCAL_ENGINE: configModule.SpecDrivenConfig = {
  ...configModule.FALLBACK_SMART_GEN_CONFIG,
  local_engine: { available: true, provider: 'claude-code', label: LABEL },
};
const RUN = 'c'.repeat(32);

/** The agent's trigger: no provider hint, but a model hint that must not reach the CLI. */
const PAYLOAD: TriggerSpecDrivenPayload = {
  action: 'trigger_smart_generator',
  instructions: 'Build a task board.',
  llmModel: 'claude-sonnet-4-6',
};

type TriggerFn = (p: TriggerSpecDrivenPayload) => Promise<void>;

function Surface({ apiRef }: { apiRef: { current: TriggerFn | null } }) {
  const [, setIsGenerating] = React.useState(false);
  const currentProjectRef = React.useRef<BesserProject | null>({
    id: 'proj-local-engine',
    name: 'P',
    diagrams: { ClassDiagram: [{ id: 'cd1', title: 'd', model: {} }] },
    currentDiagramIndices: { ClassDiagram: 0 },
  } as unknown as BesserProject);
  apiRef.current = useSpecDrivenTrigger({
    currentProjectRef,
    setMessages: conversationStore.setMessages,
    setIsGenerating,
  }).handleTrigger;
  return null;
}

function useConfig(config: configModule.SpecDrivenConfig) {
  vi.mocked(configModule.getSpecDrivenConfig).mockResolvedValue(config);
  vi.mocked(configModule.peekServerSpecDrivenConfig).mockReturnValue(config);
}

const DONE = {
  event: 'done',
  runId: RUN,
  downloadUrl: `/x/${RUN}`,
  fileName: 'app.zip',
  isZip: true,
} as SpecDrivenEvent;

async function trigger(end: SpecDrivenEvent = DONE) {
  vi.mocked(sseClient.startSpecDrivenRun).mockImplementation((params) => {
    params.onRunAccepted?.(RUN);
    return {
      controller: new AbortController(),
      abort: () => {},
      events: (async function* () {
        yield { event: 'start', runId: RUN, provider: params.provider, llmModel: params.provider } as SpecDrivenEvent;
        yield end;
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
    await api.current!(PAYLOAD);
  });
}

const startedWith = async () => {
  await waitFor(() => expect(sseClient.startSpecDrivenRun).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(store.getState().specDriven.runStatus).toBe('idle'));
  return vi.mocked(sseClient.startSpecDrivenRun).mock.calls[0][0];
};

beforeEach(() => {
  vi.clearAllMocks();
  conversationStore.clear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  store.dispatch(closeByokDialog());
  store.dispatch(resetRun());
});

afterEach(() => {
  cleanup();
});

describe('a run on the local engine', () => {
  it('starts without a key or a popup: provider claude-code, no key, no model hint', async () => {
    useConfig(WITH_LOCAL_ENGINE);
    await trigger();
    const params = await startedWith();
    expect(params.provider).toBe('claude-code');
    expect(params.apiKey).toBe('');
    expect(params.baseUrl).toBeUndefined();
    expect(params.llmModel).toBeUndefined();
    expect(store.getState().specDriven.byokDialogOpen).toBe(false);
    // Not recorded as a free-tier opt-in.
    expect(readFreeTierSelected()).toBe(false);
  });

  it("leaves the user's own key in charge", async () => {
    useConfig(WITH_LOCAL_ENGINE);
    writeLlmKey('anthropic', 'sk-ant-test', 'claude-test-model');
    await trigger();
    const params = await startedWith();
    expect(params).toMatchObject({ provider: 'anthropic', apiKey: 'sk-ant-test', llmModel: 'claude-test-model' });
  });

  it('runs on it over a stored key once the user picked it in the key dialog', async () => {
    useConfig(WITH_LOCAL_ENGINE);
    writeLlmKey('anthropic', 'sk-ant-test');
    writeLocalEngineSelected(true);
    await trigger();
    const params = await startedWith();
    expect(params).toMatchObject({ provider: 'claude-code', apiKey: '' });
  });

  it('keeps the stored key when the engine is not signed in (INVALID_KEY): the run never used it', async () => {
    useConfig(WITH_LOCAL_ENGINE);
    writeLlmKey('anthropic', 'sk-ant-test');
    writeLocalEngineSelected(true);
    await trigger({
      event: 'error',
      code: 'INVALID_KEY',
      message: 'Claude Code (your installed CLI) is not signed in. Run `claude auth login` in a terminal.',
    } as SpecDrivenEvent);
    await startedWith();
    expect(readLlmKey()?.apiKey).toBe('sk-ant-test');
  });

  it('asks for a key as before when the server offers no local engine', async () => {
    useConfig(configModule.FALLBACK_SMART_GEN_CONFIG);
    await trigger();
    expect(store.getState().specDriven.byokDialogOpen).toBe(true);
    expect(sseClient.startSpecDrivenRun).not.toHaveBeenCalled();
  });
});
