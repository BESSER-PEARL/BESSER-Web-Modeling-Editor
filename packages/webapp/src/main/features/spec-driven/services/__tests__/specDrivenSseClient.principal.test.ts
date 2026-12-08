/**
 * Run ownership on the run stream: generate (which mints the tab's principal
 * when it has none), resume, the events stream after a reload or a dropped
 * connection, and the JSON polling fallback all send `X-BESSER-Principal`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { followSpecDrivenRun, startSpecDrivenRun } from '../specDrivenSseClient';
import * as sse from '../../../../shared/api/sseClient';
import { BACKEND_URL } from '../../../../shared/constants/constant';

const PRINCIPAL = 'q'.repeat(43);
const RUN = 'c'.repeat(32);

function streamOf(events: unknown[]): AsyncGenerator<any, void, void> {
  return (async function* () {
    for (const e of events) yield e;
  })();
}

function failingStream(): AsyncGenerator<never, void, void> {
  return (async function* () {
    throw new TypeError('Failed to fetch');
  })();
}

async function drain(events: AsyncGenerator<any, void, void>) {
  try {
    for await (const _event of events) {
      /* drained */
    }
  } catch {
    /* the test asserts on the requests */
  }
}

const start = (params: Record<string, unknown> = {}) =>
  startSpecDrivenRun({
    project: { id: 'p1' } as any,
    instructions: 'Build a task board',
    provider: 'free' as any,
    apiKey: '',
    ...params,
  } as any);

const principalOf = (call: unknown[]) =>
  (call[2] as { headers?: Record<string, string> }).headers?.['X-BESSER-Principal'];

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('the run stream sends the run principal', () => {
  it('generate mints the principal first when the tab has none', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ principal: PRINCIPAL, kind: 'anonymous' })));
    vi.stubGlobal('fetch', fetchMock);
    const spy = vi.spyOn(sse, 'streamSse').mockImplementation(() => streamOf([{ event: 'done', sequence: 1 }]));
    await drain(start().events);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(`${BACKEND_URL}/run-principal`);
    expect(spy.mock.calls[0][0]).toMatch(/\/spec-driven\/generate$/);
    expect(principalOf(spy.mock.calls[0])).toBe(PRINCIPAL);
    // The Idempotency-Key still travels beside it.
    expect((spy.mock.calls[0][2] as { headers: Record<string, string> }).headers['Idempotency-Key']).toBeTruthy();
  });

  it('resume', async () => {
    sessionStorage.setItem('besser_run_principal', PRINCIPAL);
    const spy = vi.spyOn(sse, 'streamSse').mockImplementation(() => streamOf([{ event: 'done', sequence: 1 }]));
    await drain(start({ resumeRunId: RUN }).events);
    expect(spy.mock.calls[0][0]).toContain(`/spec-driven/resume/${RUN}`);
    expect(principalOf(spy.mock.calls[0])).toBe(PRINCIPAL);
  });

  it('the events stream a reload reattaches to, and its reconnect', async () => {
    vi.useFakeTimers();
    sessionStorage.setItem('besser_run_principal', PRINCIPAL);
    const spy = vi.spyOn(sse, 'streamSse');
    spy.mockImplementationOnce(() => failingStream());
    spy.mockImplementation(() => streamOf([{ event: 'done', sequence: 5 }]));
    const consumer = drain(followSpecDrivenRun(RUN, 0).events);
    await vi.advanceTimersByTimeAsync(30_000);
    await consumer;
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const call of spy.mock.calls) {
      expect(call[0]).toContain(`/spec-driven/runs/${RUN}/events`);
      expect(principalOf(call)).toBe(PRINCIPAL);
    }
  });

  it('the JSON polling fallback', async () => {
    vi.useFakeTimers();
    sessionStorage.setItem('besser_run_principal', PRINCIPAL);
    vi.spyOn(sse, 'streamSse').mockImplementation(() => failingStream());
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [{ sequence: 30, event: 'done', data: { event: 'done', fileCount: 2 } }],
        cursor: 30,
        hasMore: false,
        status: 'completed',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const consumer = drain(followSpecDrivenRun(RUN, 12).events);
    await vi.advanceTimersByTimeAsync(120_000);
    await consumer;
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/events.json');
    expect(new Headers(init.headers).get('X-BESSER-Principal')).toBe(PRINCIPAL);
  });
});
