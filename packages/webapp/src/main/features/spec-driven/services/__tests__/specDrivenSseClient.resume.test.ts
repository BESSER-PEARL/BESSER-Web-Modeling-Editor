/**
 * A resume sends the run's own request to `/spec-driven/resume/<id>` (the
 * backend's `resume_smart_gen` takes the same body as `/spec-driven/generate`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startSpecDrivenRun } from '../specDrivenSseClient';
import * as sse from '../../../../shared/api/sseClient';
import { SMART_GEN_ENDPOINT } from '../../../../shared/constants/constant';

const RUN = 'a'.repeat(32);

async function urlAndBodyOf(params: Record<string, unknown>) {
  const spy = vi.spyOn(sse, 'streamSse');
  spy.mockImplementation(() =>
    (async function* () {
      yield { event: 'done', sequence: 1 } as any;
    })(),
  );
  const handle = startSpecDrivenRun({
    project: { id: 'p1' } as any,
    instructions: 'Build a task board',
    provider: 'anthropic',
    apiKey: 'sk-test',
    ...params,
  } as any);
  for await (const _event of handle.events) {
    /* drained */
  }
  return { url: spy.mock.calls[0][0], body: spy.mock.calls[0][1] as Record<string, unknown> };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('resuming a run', () => {
  it('posts the same request to the resume endpoint of that run', async () => {
    const started = await urlAndBodyOf({});
    vi.restoreAllMocks();
    const resumed = await urlAndBodyOf({ resumeRunId: RUN });

    expect(started.url).toBe(SMART_GEN_ENDPOINT);
    expect(resumed.url).toBe(SMART_GEN_ENDPOINT.replace(/\/generate$/, `/resume/${RUN}`));
    expect(resumed.body).toEqual(started.body);
  });
});
