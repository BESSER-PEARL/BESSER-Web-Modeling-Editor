import { describe, expect, it } from 'vitest';

import { coalesced } from '../src/backend/coalesce';

const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('coalesced', () => {
  it('never runs twice at once; calls during a run share one more run', async () => {
    const gates: Array<ReturnType<typeof deferred>> = [];
    let active = 0;
    let maxActive = 0;
    let runs = 0;
    const run = coalesced(async () => {
      runs += 1;
      active += 1;
      maxActive = Math.max(maxActive, active);
      const gate = deferred();
      gates.push(gate);
      await gate.promise;
      active -= 1;
      return runs;
    });

    const a = run();
    const b = run();
    const c = run();
    expect(b).toBe(c);
    expect(runs).toBe(1);
    gates[0].resolve();
    expect(await a).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(runs).toBe(2);
    gates[1].resolve();
    expect(await b).toBe(2);
    expect(maxActive).toBe(1);

    // Idle again: the next call starts at once.
    const d = run();
    expect(runs).toBe(3);
    gates[2].resolve();
    expect(await d).toBe(3);
  });

  it('a failed run rejects its callers and does not block the next', async () => {
    const gate = deferred();
    let calls = 0;
    const run = coalesced(async () => {
      calls += 1;
      if (calls === 1) {
        await gate.promise;
        throw new Error('boom');
      }
      return 'ok';
    });
    const first = run();
    const second = run();
    gate.resolve();
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe('ok');
  });
});
