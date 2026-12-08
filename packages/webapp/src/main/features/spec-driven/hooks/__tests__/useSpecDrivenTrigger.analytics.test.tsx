/**
 * Every Spec-Driven run sends `spec_run_started` and exactly one terminal event
 * (completed / failed / cancelled), and a run that cannot start says why.
 * Real fetch-level stream, SSE client, hook and store; only the analytics
 * `track`, the config fetch and toasts are mocked.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { specDrivenReducer } from '../../state/specDrivenSlice';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { useSpecDrivenTrigger } from '../useSpecDrivenTrigger';
import type { TriggerSpecDrivenPayload } from '../../types';
import { track } from '../../../../shared/services/analytics/events';
import {
  sessionStorageLlmApiKey,
  sessionStorageLlmModel,
  sessionStorageLlmProvider,
  sessionStorageRunPrincipal,
} from '../../../../shared/constants/constant';

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock('../../../../shared/services/analytics/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/services/analytics/events')>()),
  track: vi.fn(),
}));

vi.mock('../../../../shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../../shared/services/specDrivenConfig')>();
  return {
    ...mod,
    getSpecDrivenConfig: vi.fn(() => Promise.resolve(mod.FALLBACK_SMART_GEN_CONFIG)),
  };
});

const encoder = new TextEncoder();
const RUN_ID = '9b851145aaaaaaaaaaaaaaaaaaaaaaaa';
const START_FRAME =
  `event: start\ndata: {"event":"start","runId":"${RUN_ID}",` +
  '"provider":"anthropic","maxCost":1.0,"maxRuntime":900}\n\n';
const DONE_FRAME =
  `event: done\ndata: {"event":"done","runId":"${RUN_ID}",` +
  `"downloadUrl":"/besser_api/spec-driven/download/${RUN_ID}",` +
  '"fileName":"out.zip","isZip":true,"fileCount":12,"tokensUsed":3400,' +
  '"recipe":{"generator_used":"fastapi"}}\n\n';
const ERROR_FRAME = 'event: error\ndata: {"event":"error","code":"UPSTREAM_LLM","message":"Acme model said no"}\n\n';

/** An SSE response that delivers `frames` and closes. */
function streamOf(frames: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function makeStore() {
  return configureStore({
    reducer: { workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer },
  });
}

function Harness(props: { apiRef: { current: ((p: TriggerSpecDrivenPayload) => Promise<void>) | null } }) {
  const [, setMessages] = React.useState<any[]>([]);
  const [, setIsGenerating] = React.useState(false);
  const currentProjectRef = React.useRef<any>({
    id: 'analytics-project',
    name: 'AcmeSecretProject',
    diagrams: { ClassDiagram: [{ id: 'cd1', title: 'd', model: {} }] },
    currentDiagramIndices: { ClassDiagram: 0 },
  });
  const hook = useSpecDrivenTrigger({ currentProjectRef, setMessages, setIsGenerating });
  props.apiRef.current = hook.handleTrigger;
  return null;
}

const PAYLOAD: TriggerSpecDrivenPayload = {
  action: 'trigger_smart_generator',
  instructions: 'build the Acme booking app',
  provider: 'anthropic',
  message: 'Starting…',
  planApproved: true,
};

const flushMicrotasks = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

async function runOnce(response: Response): Promise<void> {
  // The tab already holds its run principal: the run start is the only request.
  window.sessionStorage.setItem(sessionStorageRunPrincipal, 'p'.repeat(43));
  globalThis.fetch = vi.fn().mockResolvedValue(response);
  const apiRef: { current: ((p: TriggerSpecDrivenPayload) => Promise<void>) | null } = { current: null };
  render(
    <Provider store={makeStore()}>
      <Harness apiRef={apiRef} />
    </Provider>,
  );
  await act(async () => {
    await apiRef.current!(PAYLOAD);
    await flushMicrotasks();
  });
}

const sent = (event: string) =>
  vi
    .mocked(track)
    .mock.calls.filter(([name]) => name === event)
    .map(([, props]) => props);
const terminalEvents = () =>
  vi
    .mocked(track)
    .mock.calls.filter(([name]) => ['spec_run_completed', 'spec_run_failed', 'spec_run_cancelled'].includes(name));

describe('Spec-Driven run analytics', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.mocked(track).mockClear();
    window.sessionStorage.clear();
    window.localStorage?.clear();
    window.sessionStorage.setItem(sessionStorageLlmApiKey, 'sk-test');
    window.sessionStorage.setItem(sessionStorageLlmProvider, 'anthropic');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.sessionStorage.clear();
    window.localStorage?.clear();
  });

  it('sends started, then completed with the result facts', async () => {
    await runOnce(streamOf([START_FRAME, DONE_FRAME]));

    expect(sent('spec_run_started')).toEqual([
      expect.objectContaining({ tier: 'own_key', provider: 'anthropic', run_mode: 'generate', reattached: false }),
    ]);
    expect(terminalEvents()).toHaveLength(1);
    expect(sent('spec_run_completed')[0]).toMatchObject({
      outcome: 'success',
      generator_used: 'fastapi',
      file_count: 12,
      tokens_used: 3400,
      is_zip: true,
      run_mode: 'generate',
      duration_ms: expect.any(Number),
    });
  });

  it('counts what was only found in the code apart from what was run', async () => {
    const doneWithReport =
      `event: done\ndata: {"event":"done","runId":"${RUN_ID}",` +
      `"downloadUrl":"/besser_api/spec-driven/download/${RUN_ID}",` +
      '"fileName":"out.zip","isZip":true,"recipe":{},' +
      '"verification":{"verified":[],"foundInCode":[],"notVerified":[],"shippedUnenforced":[],' +
      '"counts":{"verified":2,"foundInCode":7,"notVerified":3,"shippedUnenforced":0}}}\n\n';
    await runOnce(streamOf([START_FRAME, doneWithReport]));

    expect(sent('spec_run_completed')[0]).toMatchObject({
      verified: 2,
      found_in_code: 7,
      not_verified: 3,
      shipped_unenforced: 0,
    });
  });

  it('sends no found-in-code count for a backend that does not report it', async () => {
    const doneWithOlderReport =
      `event: done\ndata: {"event":"done","runId":"${RUN_ID}",` +
      `"downloadUrl":"/besser_api/spec-driven/download/${RUN_ID}",` +
      '"fileName":"out.zip","isZip":true,"recipe":{},' +
      '"verification":{"verified":[],"notVerified":[],"shippedUnenforced":[],' +
      '"counts":{"verified":2,"notVerified":3,"shippedUnenforced":0}}}\n\n';
    await runOnce(streamOf([START_FRAME, doneWithOlderReport]));

    const completed = sent('spec_run_completed')[0];
    expect(completed).toMatchObject({ verified: 2, not_verified: 3 });
    expect((completed as { found_in_code?: number }).found_in_code).toBeUndefined();
  });

  const doneWith = (fields: string) =>
    `event: done\ndata: {"event":"done","runId":"${RUN_ID}",` +
    `"downloadUrl":"/besser_api/spec-driven/download/${RUN_ID}",` +
    `"fileName":"out.zip","isZip":true,"recipe":{},${fields}}\n\n`;

  it('tells a run that is not verified apart from a success, with the real counts', async () => {
    await runOnce(
      streamOf([
        START_FRAME,
        doneWith(
          '"incomplete":false,"blockerCount":3,"notConfirmedCount":2,"unresolvedBlockerCount":0,' +
            '"unverified":true,"unverifiedReason":"Acme app never started"',
        ),
      ]),
    );

    const completed = sent('spec_run_completed')[0];
    expect(completed).toMatchObject({
      outcome: 'unverified',
      unverified: true,
      not_confirmed_count: 2,
      unresolved_blocker_count: 0,
      blocker_count: 3,
    });
    expect(JSON.stringify(completed)).not.toMatch(/Acme/);
  });

  it('tells a run left with real blockers apart from a success', async () => {
    await runOnce(
      streamOf([
        START_FRAME,
        doneWith('"incomplete":false,"blockerCount":5,"notConfirmedCount":3,"unresolvedBlockerCount":2'),
      ]),
    );

    expect(sent('spec_run_completed')[0]).toMatchObject({
      outcome: 'unresolved',
      unverified: false,
      not_confirmed_count: 3,
      unresolved_blocker_count: 2,
      blocker_count: 5,
    });
  });

  it('keeps a run from an older backend a success, with no counts it cannot know', async () => {
    await runOnce(streamOf([START_FRAME, doneWith('"incomplete":false,"blockerCount":2')]));

    const completed = sent('spec_run_completed')[0] as Record<string, unknown>;
    expect(completed).toMatchObject({ outcome: 'success', unverified: false, blocker_count: 2 });
    expect(completed.not_confirmed_count).toBeUndefined();
    expect(completed.unresolved_blocker_count).toBeUndefined();
  });

  it('reports a server error as failed at the server stage, without its message', async () => {
    await runOnce(streamOf([START_FRAME, ERROR_FRAME]));

    expect(terminalEvents()).toHaveLength(1);
    expect(sent('spec_run_failed')[0]).toMatchObject({ error_code: 'UPSTREAM_LLM', stage: 'server' });
    expect(JSON.stringify(vi.mocked(track).mock.calls)).not.toMatch(/Acme/);
  });

  it('reports a rejected start request with its HTTP status', async () => {
    await runOnce(new Response('busy', { status: 503 }));

    expect(terminalEvents()).toHaveLength(1);
    expect(sent('spec_run_failed')[0]).toMatchObject({
      error_code: 'INTERNAL',
      stage: 'stream',
      error_type: 'SseHttpError',
      http_status: 503,
      network_error: false,
    });
  });

  it('reports a stream that closes without a result', async () => {
    await runOnce(streamOf([START_FRAME]));

    expect(terminalEvents()).toHaveLength(1);
    expect(sent('spec_run_failed')[0]).toMatchObject({ stage: 'stream', error_type: 'Error', events_received: 1 });
  });

  it('runs a first keyless run on the free tier when the server offers it', async () => {
    const { getSpecDrivenConfig, FALLBACK_SMART_GEN_CONFIG } = await import(
      '../../../../shared/services/specDrivenConfig'
    );
    const withFreeTier = { ...FALLBACK_SMART_GEN_CONFIG, free_tier: { available: true, model: null, models: [] } };
    vi.mocked(getSpecDrivenConfig).mockResolvedValueOnce(withFreeTier).mockResolvedValueOnce(withFreeTier);
    window.sessionStorage.clear();
    await runOnce(streamOf([START_FRAME, DONE_FRAME]));

    expect(sent('spec_run_started')[0]).toMatchObject({ tier: 'free', provider: 'free' });
    expect(sent('spec_run_completed')).toHaveLength(1);
  });

  describe('with a model catalog', () => {
    beforeEach(async () => {
      const { getSpecDrivenConfig, FALLBACK_SMART_GEN_CONFIG } = await import(
        '../../../../shared/services/specDrivenConfig'
      );
      vi.mocked(getSpecDrivenConfig).mockResolvedValue({
        ...FALLBACK_SMART_GEN_CONFIG,
        providers: [
          {
            id: 'anthropic',
            label: 'Anthropic',
            hint: null,
            key_prefix: null,
            models: [{ id: 'claude-sonnet-5-5', label: 'Sonnet', default: true }],
          },
        ],
      });
    });

    afterEach(async () => {
      const { getSpecDrivenConfig, FALLBACK_SMART_GEN_CONFIG } = await import(
        '../../../../shared/services/specDrivenConfig'
      );
      vi.mocked(getSpecDrivenConfig).mockImplementation(() => Promise.resolve(FALLBACK_SMART_GEN_CONFIG));
    });

    it('never sends a model id the user typed', async () => {
      window.sessionStorage.setItem(sessionStorageLlmModel, 'acme-corp/customer-x-ft');
      await runOnce(streamOf([START_FRAME, DONE_FRAME]));
      expect(sent('spec_run_started')[0]).toMatchObject({ provider: 'anthropic', llm_model: undefined });
      expect(JSON.stringify(vi.mocked(track).mock.calls)).not.toMatch(/acme/i);
    });

    it('sends a model id from the catalog', async () => {
      window.sessionStorage.setItem(sessionStorageLlmModel, 'claude-sonnet-5-5');
      await runOnce(streamOf([START_FRAME, DONE_FRAME]));
      expect(sent('spec_run_started')[0]).toMatchObject({ llm_model: 'claude-sonnet-5-5' });
    });
  });

  it('says a key is needed when the server offers no free tier', async () => {
    // The fallback config (no server) offers none.
    window.sessionStorage.clear();
    await runOnce(streamOf([]));

    expect(sent('spec_run_blocked')).toEqual([{ reason: 'needs_key' }]);
    expect(sent('spec_run_started')).toHaveLength(0);
  });
});
