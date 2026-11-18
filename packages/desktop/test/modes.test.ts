import { describe, expect, it } from 'vitest';

import { assistantNotice, LOCAL_AGENT_NEEDS_KEY, NO_BUNDLED_RUNTIME, resolvePlan, type PlanInput } from '../src/backend/modes';

const input = (patch: Partial<PlanInput> = {}): PlanInput => ({
  backendMode: 'auto',
  assistantMode: 'auto',
  bundled: { available: true, hasAgent: true },
  ...patch,
});

describe('resolvePlan', () => {
  it('auto: bundled backend and agent when the app ships them', () => {
    expect(resolvePlan(input())).toEqual({ backend: { kind: 'bundled' }, agent: { kind: 'bundled' } });
  });

  it('auto without a runtime: the user Python, and the hosted assistant', () => {
    expect(resolvePlan(input({ bundled: { available: false, hasAgent: false } }))).toEqual({
      backend: { kind: 'python' },
      agent: { kind: 'hosted' },
    });
  });

  it('local: the user Python even when a runtime exists (the agent stays bundled)', () => {
    expect(resolvePlan(input({ backendMode: 'local' }))).toEqual({ backend: { kind: 'python' }, agent: { kind: 'bundled' } });
  });

  it('bundled without a runtime: hosted, with the reason', () => {
    expect(resolvePlan(input({ backendMode: 'bundled', bundled: { available: false, hasAgent: false } })).backend).toEqual({
      kind: 'hosted',
      reason: NO_BUNDLED_RUNTIME,
    });
  });

  it('hosted backend mode leaves the assistant choice alone', () => {
    expect(resolvePlan(input({ backendMode: 'hosted' }))).toEqual({ backend: { kind: 'hosted' }, agent: { kind: 'bundled' } });
  });

  it('a runtime without the agent: hosted assistant', () => {
    expect(resolvePlan(input({ bundled: { available: true, hasAgent: false } })).agent).toEqual({ kind: 'hosted' });
  });

  it('assistant mode hosted', () => {
    expect(resolvePlan(input({ assistantMode: 'hosted' })).agent).toEqual({ kind: 'hosted' });
  });

  it('BESSER_DESKTOP_BACKEND_URL and a custom agent URL win', () => {
    const plan = resolvePlan(
      input({ envBackendUrl: 'http://localhost:9000/besser_api/', agentWsSetting: 'ws://localhost:8765/', envAgentWsUrl: 'ws://other' }),
    );
    expect(plan).toEqual({
      backend: { kind: 'custom', url: 'http://localhost:9000/besser_api' },
      agent: { kind: 'custom', url: 'ws://localhost:8765' },
    });
    expect(resolvePlan(input({ envAgentWsUrl: 'wss://agent.example/x' })).agent).toEqual({ kind: 'custom', url: 'wss://agent.example/x' });
    expect(resolvePlan(input({ agentWsSetting: 'not a url' })).agent).toEqual({ kind: 'bundled' });
  });
});

describe('assistantNotice', () => {
  it('only for the bundled agent', () => {
    expect(assistantNotice({ agent: 'hosted', keyConfigured: false })).toEqual({});
    expect(assistantNotice({ agent: 'bundled', keyConfigured: true })).toEqual({});
    expect(assistantNotice({ agent: 'bundled', keyConfigured: false })).toEqual({
      assistantNotice: LOCAL_AGENT_NEEDS_KEY,
      canUseHostedAssistant: true,
    });
    expect(assistantNotice({ agent: 'bundled', keyConfigured: true, agentFailed: 'it crashed' }).assistantNotice).toMatch(/it crashed/);
  });
});
