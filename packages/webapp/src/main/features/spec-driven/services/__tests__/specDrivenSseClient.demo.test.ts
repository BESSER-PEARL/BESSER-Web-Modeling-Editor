/**
 * What a demo run puts on the wire.
 *
 * The `sponsored` tier spends the operator's own key, so the
 * backend refuses it without the demo secret. Two failure shapes are worth
 * locking down: the secret never travelling (every demo run silently 403s),
 * and the secret travelling on runs that are not demo runs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startSpecDrivenRun } from '../specDrivenSseClient';
import * as sse from '../../../../shared/api/sseClient';

const DEMO_TOKEN = 'demo-token-abc123';

function streamOf(events: unknown[]): AsyncGenerator<any, void, void> {
  return (async function* () {
    for (const e of events) yield e;
  })();
}

async function drain(events: AsyncGenerator<any, void, void>) {
  try {
    for await (const _e of events) {
      /* body asserted from the spy, not from the events */
    }
  } catch {
    /* ignore */
  }
}

async function bodyOf(params: Record<string, unknown>) {
  const spy = vi.spyOn(sse, 'streamSse');
  spy.mockImplementation(() => streamOf([{ event: 'done', sequence: 1 }]) as any);
  const handle = startSpecDrivenRun({
    project: { id: 'p1' } as any,
    instructions: 'Build a simple web app',
    ...params,
  } as any);
  await drain(handle.events);
  return spy.mock.calls[0][1] as Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the endpoint providers', () => {
  it('sends a gateway run as itself, without a base URL', async () => {
    const body = await bodyOf({
      provider: 'pia',
      apiKey: 'sk-gateway',
      baseUrl: 'https://stale-stored-url.test/v1',
    });
    expect(body.provider).toBe('pia');
    expect(body.api_key).toBe('sk-gateway');
    expect('base_url' in body).toBe(false);
  });

  it("sends a local run as openai with the user's base URL", async () => {
    const body = await bodyOf({
      provider: 'local',
      apiKey: 'ollama',
      baseUrl: 'http://localhost:11434/v1',
    });
    expect(body.provider).toBe('openai');
    expect(body.base_url).toBe('http://localhost:11434/v1');
  });
});

describe("a run on the local engine (the desktop app's installed Claude Code)", () => {
  it('sends provider claude-code with no api_key, base_url or demo secret', async () => {
    const body = await bodyOf({
      provider: 'claude-code',
      apiKey: 'sk-should-not-travel',
      baseUrl: 'https://should-not-travel.test/v1',
      demoToken: DEMO_TOKEN,
    });
    expect(body.provider).toBe('claude-code');
    expect('api_key' in body).toBe(false);
    expect('base_url' in body).toBe(false);
    expect('demo_token' in body).toBe(false);
    expect('llm_model' in body).toBe(false);
  });
});

describe('a demo run', () => {
  it('sends the sponsored provider with the demo secret', async () => {
    const body = await bodyOf({
      provider: 'sponsored',
      apiKey: '',
      demoToken: DEMO_TOKEN,
    });
    expect(body.provider).toBe('sponsored');
    expect(body.demo_token).toBe(DEMO_TOKEN);
  });

  it('carries no api_key or base_url — the server injects both', async () => {
    const body = await bodyOf({
      provider: 'sponsored',
      apiKey: 'sk-should-not-travel',
      baseUrl: 'https://should-not-travel.test/v1',
      demoToken: DEMO_TOKEN,
    });
    expect('api_key' in body).toBe(false);
    expect('base_url' in body).toBe(false);
  });

  it('leaves the model to the server', async () => {
    const body = await bodyOf({
      provider: 'sponsored',
      apiKey: '',
      demoToken: DEMO_TOKEN,
    });
    // BESSER_SPONSORED_LLM_MODEL decides — swapping it is an env edit.
    expect('llm_model' in body).toBe(false);
  });
});

describe('every other run', () => {
  it('never carries the demo secret on the free tier', async () => {
    const body = await bodyOf({
      provider: 'free',
      apiKey: '',
      demoToken: DEMO_TOKEN,
    });
    expect('demo_token' in body).toBe(false);
    expect('api_key' in body).toBe(false);
  });

  it('never carries the demo secret on a BYOK run', async () => {
    const body = await bodyOf({
      provider: 'anthropic',
      apiKey: 'sk-ant-user-key',
      demoToken: DEMO_TOKEN,
    });
    expect('demo_token' in body).toBe(false);
    expect(body.api_key).toBe('sk-ant-user-key');
  });
});
