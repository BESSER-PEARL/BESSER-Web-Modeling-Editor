import { describe, expect, it } from 'vitest';

import { backoffDelay, DEFAULT_BACKOFF, RestartTracker } from '../src/backend/backoff';

describe('backoffDelay', () => {
  it('doubles from the initial delay up to the cap', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => backoffDelay(n))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it('treats negative attempts as the first', () => {
    expect(backoffDelay(-3)).toBe(DEFAULT_BACKOFF.initialDelayMs);
  });
});

describe('RestartTracker', () => {
  const policy = { initialDelayMs: 100, factor: 2, maxDelayMs: 1000, maxRestarts: 3, stableAfterMs: 10_000 };

  it('backs off and gives up after maxRestarts consecutive crashes', () => {
    let now = 0;
    const tracker = new RestartTracker(policy, () => now);
    const decisions = [];
    for (let i = 0; i < 4; i++) {
      tracker.started();
      now += 50;
      decisions.push(tracker.crashed());
    }
    expect(decisions).toEqual([
      { restart: true, delayMs: 100, attempt: 1 },
      { restart: true, delayMs: 200, attempt: 2 },
      { restart: true, delayMs: 400, attempt: 3 },
      { restart: false, attempts: 3 },
    ]);
  });

  it('forgets earlier crashes once a run was stable', () => {
    let now = 0;
    const tracker = new RestartTracker(policy, () => now);
    tracker.started();
    tracker.crashed();
    tracker.started();
    tracker.crashed();
    tracker.started();
    now += 20_000;
    expect(tracker.crashed()).toEqual({ restart: true, delayMs: 100, attempt: 1 });
  });

  it('reset clears the count', () => {
    const tracker = new RestartTracker(policy, () => 0);
    tracker.started();
    tracker.crashed();
    tracker.reset();
    expect(tracker.restarts).toBe(0);
  });
});
