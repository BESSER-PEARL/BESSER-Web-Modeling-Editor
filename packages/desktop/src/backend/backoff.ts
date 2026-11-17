/** Restart policy for the local backend: exponential backoff with a cap and a give-up point. */

export interface BackoffPolicy {
  /** Delay before the first restart. */
  initialDelayMs: number;
  factor: number;
  maxDelayMs: number;
  /** Consecutive crashes after which the app stops restarting and falls back. */
  maxRestarts: number;
  /** A process that stayed up this long resets the crash count. */
  stableAfterMs: number;
}

export const DEFAULT_BACKOFF: BackoffPolicy = {
  initialDelayMs: 1_000,
  factor: 2,
  maxDelayMs: 30_000,
  maxRestarts: 5,
  stableAfterMs: 60_000,
};

/** Delay before restart number `attempt` (0-based). */
export function backoffDelay(attempt: number, policy: BackoffPolicy = DEFAULT_BACKOFF): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const delay = policy.initialDelayMs * Math.pow(policy.factor, safeAttempt);
  return Math.min(policy.maxDelayMs, delay);
}

export type RestartDecision =
  | { restart: true; delayMs: number; attempt: number }
  | { restart: false; attempts: number };

/** Counts consecutive crashes and decides whether and when to restart. */
export class RestartTracker {
  private attempts = 0;
  private startedAt: number | null = null;

  constructor(
    private readonly policy: BackoffPolicy = DEFAULT_BACKOFF,
    private readonly now: () => number = Date.now,
  ) {}

  /** Call when the process is spawned. */
  started(): void {
    this.startedAt = this.now();
  }

  /** Call when the process exits unexpectedly. */
  crashed(): RestartDecision {
    const uptime = this.startedAt === null ? 0 : this.now() - this.startedAt;
    this.startedAt = null;
    if (uptime >= this.policy.stableAfterMs) this.attempts = 0;
    if (this.attempts >= this.policy.maxRestarts) return { restart: false, attempts: this.attempts };
    const delayMs = backoffDelay(this.attempts, this.policy);
    this.attempts += 1;
    return { restart: true, delayMs, attempt: this.attempts };
  }

  /** Call after a manual restart or a settings change. */
  reset(): void {
    this.attempts = 0;
    this.startedAt = null;
  }

  get restarts(): number {
    return this.attempts;
  }
}
