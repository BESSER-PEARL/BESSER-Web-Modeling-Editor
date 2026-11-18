/**
 * A message sent inside the cooldown between two messages is waited out, not
 * refused. Regression: a reply chip ("Auto-generate") clicked as soon as the
 * agent answered came back "Please wait 1 seconds between requests" and the
 * click was lost (the full Spec-Driven e2e flow failed on it).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RateLimiterService } from '../RateLimiterService';

const local = (cooldownPeriodMs: number) =>
  new RateLimiterService({ useServerSideLimit: false, persistLocally: false, cooldownPeriodMs });

describe('RateLimiterService.checkRateLimitAfterCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('refuses a message inside the cooldown with checkRateLimit, marked as a cooldown refusal', async () => {
    const limiter = local(1000);
    expect((await limiter.checkRateLimit('hello')).allowed).toBe(true);
    vi.advanceTimersByTime(300);
    const second = await limiter.checkRateLimit('auto');
    expect(second).toMatchObject({ allowed: false, cooldown: true, retryAfter: 700 });
  });

  it('waits out the cooldown and then lets the message through', async () => {
    const limiter = local(1000);
    expect((await limiter.checkRateLimitAfterCooldown('hello')).allowed).toBe(true);
    vi.advanceTimersByTime(300);

    let settled: { allowed: boolean } | undefined;
    const pending = limiter.checkRateLimitAfterCooldown('auto').then((result) => {
      settled = result;
      return result;
    });
    await vi.advanceTimersByTimeAsync(699);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).allowed).toBe(true);
    // The cooldown still spaces messages: the next one waits again.
    expect(await limiter.checkRateLimit('again')).toMatchObject({ allowed: false, cooldown: true });
  });

  it('does not wait out a cooldown longer than maxWaitMs', async () => {
    const limiter = local(10_000);
    await limiter.checkRateLimitAfterCooldown('hello');
    const result = await limiter.checkRateLimitAfterCooldown('auto', 5000);
    expect(result).toMatchObject({ allowed: false, cooldown: true });
  });

  it('still refuses at once when the per-minute limit is reached', async () => {
    const limiter = local(1);
    // "simple" messages: 30 per minute.
    for (let i = 0; i < 30; i += 1) {
      expect((await limiter.checkRateLimit('hi')).allowed).toBe(true);
      vi.advanceTimersByTime(5);
    }
    const result = await limiter.checkRateLimitAfterCooldown('hi');
    expect(result.allowed).toBe(false);
    expect(result.cooldown).toBeUndefined();
  });

  it('waits out the server cooldown, then takes the server verdict', async () => {
    const replies = [
      {
        allowed: false,
        reason: 'Please wait 3 seconds between requests',
        retryAfter: 2500,
        status: { requestsLastMinute: 1, requestsLastHour: 1, cooldownRemaining: 2500 },
      },
      { allowed: true, status: { requestsLastMinute: 2, requestsLastHour: 2, cooldownRemaining: 3000 } },
    ];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(replies.shift()), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const limiter = new RateLimiterService({ persistLocally: false });

    const pending = limiter.checkRateLimitAfterCooldown('auto');
    await vi.advanceTimersByTimeAsync(2500);
    expect((await pending).allowed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not wait on a server per-minute refusal', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            allowed: false,
            reason: 'Rate limit exceeded: 8 requests per minute',
            retryAfter: 1200,
            status: { requestsLastMinute: 8, requestsLastHour: 8, cooldownRemaining: 0 },
          }),
          { status: 429 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const limiter = new RateLimiterService({ persistLocally: false });

    const result = await limiter.checkRateLimitAfterCooldown('auto');
    expect(result).toMatchObject({ allowed: false });
    expect(result.cooldown).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
