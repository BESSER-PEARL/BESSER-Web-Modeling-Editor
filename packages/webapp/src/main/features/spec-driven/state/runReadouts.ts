/**
 * Pure readers of the Spec-Driven stream's payloads (token usage, the verification report, checks switched off, the checklist) and
 * of a finished run's numbers (unresolved blockers, per-phase stats). Split out of `specDrivenSlice.ts`.
 */
import type {
  SpecDrivenChecklistItem,
  SpecDrivenMessageState,
  SpecDrivenPhaseView,
  SpecDrivenRunTotals,
  SpecDrivenVerificationItem,
} from '../types';

/**
 * Pull the honest token breakdown out of the done event's recipe (the backend's
 * `usage`, from UsageTracker.summary()). `input_tokens` is fresh input NET of
 * cache, `cache_read_tokens` is context served from cache, `output_tokens` is
 * the real produced work. Undefined when the recipe carries no usable usage.
 */
export function extractTokenUsage(recipe: unknown): SpecDrivenMessageState['tokenUsage'] {
  if (!recipe || typeof recipe !== 'object') return undefined;
  const usage = (recipe as Record<string, unknown>).usage;
  if (!usage || typeof usage !== 'object') return undefined;
  const u = usage as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  const input = num(u.input_tokens);
  const output = num(u.output_tokens);
  const cacheRead = num(u.cache_read_tokens);
  const total = num(u.total_tokens) || input + output + cacheRead;
  // Nothing meaningful to show if the provider reported no token counts at all.
  if (input === 0 && output === 0 && cacheRead === 0 && total === 0) {
    return undefined;
  }
  return { input, output, cacheRead, total };
}

const VERIFICATION_KINDS: ReadonlySet<string> = new Set(['requirement', 'ocl_constraint', 'api_workflow', 'check']);

const readVerificationItems = (raw: unknown): SpecDrivenVerificationItem[] => {
  if (!Array.isArray(raw)) return [];
  const items: SpecDrivenVerificationItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const what = typeof e.what === 'string' ? e.what.trim() : '';
    // An item with nothing to say is worse than no row: it reads as a
    // finding the user cannot act on. Drop it.
    if (!what) continue;
    const kind =
      typeof e.kind === 'string' && VERIFICATION_KINDS.has(e.kind)
        ? (e.kind as SpecDrivenVerificationItem['kind'])
        : 'check';
    items.push({
      kind,
      id: typeof e.id === 'string' ? e.id : '',
      traceRef: typeof e.traceRef === 'string' && e.traceRef ? e.traceRef : undefined,
      what,
      how: typeof e.how === 'string' && e.how.trim() ? e.how.trim() : undefined,
      why: typeof e.why === 'string' && e.why.trim() ? e.why.trim() : undefined,
    });
  }
  return items;
};

/**
 * Normalise the done event's `verification` report into what the card
 * renders. The four lists are CAPPED by the backend while `counts` carries
 * the true totals, so a count below its own list length is a backend bug —
 * clamp up rather than render "showing 12 of 3".
 *
 * Returns `undefined` when the report is absent or says nothing (older
 * backends, interrupted runs): the card then falls back to its existing
 * blocker-count summary instead of rendering an empty shell.
 */
export function extractVerification(raw: unknown): SpecDrivenMessageState['verification'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const verified = readVerificationItems(r.verified);
  // Absent from backends that still list source citations under verified.
  const foundInCode = Array.isArray(r.foundInCode) ? readVerificationItems(r.foundInCode) : undefined;
  const notVerified = readVerificationItems(r.notVerified);
  const shippedUnenforced = readVerificationItems(r.shippedUnenforced);
  // Absent from backends that list a failed test workflow under notVerified.
  const failed = Array.isArray(r.failed) ? readVerificationItems(r.failed) : undefined;
  const rawCounts = r.counts && typeof r.counts === 'object' ? (r.counts as Record<string, unknown>) : {};
  const count = (key: string, listed: number): number => {
    const value = rawCounts[key];
    const n = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
    return Math.max(n, listed);
  };
  const counts = {
    verified: count('verified', verified.length),
    ...(foundInCode && { foundInCode: count('foundInCode', foundInCode.length) }),
    notVerified: count('notVerified', notVerified.length),
    shippedUnenforced: count('shippedUnenforced', shippedUnenforced.length),
    ...(failed && { failed: count('failed', failed.length) }),
  };
  if (
    counts.verified === 0 &&
    !counts.foundInCode &&
    counts.notVerified === 0 &&
    counts.shippedUnenforced === 0 &&
    !counts.failed
  ) {
    return undefined;
  }
  return {
    verified,
    ...(foundInCode && { foundInCode }),
    notVerified,
    shippedUnenforced,
    ...(failed && { failed }),
    counts,
  };
}

/** The non-empty names in a done event's list of checks switched off, or undefined. */
export const readChecksOff = (raw: unknown): string[] | undefined => {
  const names = Array.isArray(raw)
    ? raw.filter((name): name is string => typeof name === 'string' && name.trim() !== '').map((name) => name.trim())
    : [];
  return names.length > 0 ? names : undefined;
};

/**
 * The unresolved blockers of a finished run. On a run that is not incomplete
 * the backend's `blockerCount` is padded for released editors (findings not
 * confirmed, notes of checks switched off, classes of checks that never ran),
 * so its own `unresolvedBlockerCount` is read there. A backend without it gets
 * the findings not confirmed subtracted; undefined when even that is unknown.
 */
export function unresolvedBlockerCount(run: {
  incomplete?: boolean;
  blockerCount?: number;
  notConfirmedCount?: number;
  unresolvedBlockerCount?: number;
  unverified?: boolean;
}): number | undefined {
  if (run.incomplete) return run.blockerCount ?? 0;
  if (typeof run.unresolvedBlockerCount === 'number') return run.unresolvedBlockerCount;
  if (typeof run.notConfirmedCount !== 'number' || run.unverified) return undefined;
  return Math.max(0, (run.blockerCount ?? 0) - run.notConfirmedCount);
}

/** A phase event's run totals at its start, or undefined from an older backend. */
const CHECKLIST_STATES: ReadonlySet<string> = new Set(['open', 'done', 'blocked', 'dropped']);

/** The well-formed items of a `checklist` event. */
export const readChecklist = (raw: unknown): SpecDrivenChecklistItem[] =>
  Array.isArray(raw)
    ? raw.filter(
        (item): item is SpecDrivenChecklistItem =>
          !!item &&
          typeof item === 'object' &&
          typeof item.id === 'number' &&
          typeof item.text === 'string' &&
          CHECKLIST_STATES.has(item.state),
      )
    : [];

export const readRunTotals = (event: {
  usd?: number | null;
  turns?: number | null;
  elapsedSeconds?: number | null;
}): SpecDrivenRunTotals | undefined => {
  const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
  const elapsedSeconds = n(event.elapsedSeconds);
  if (elapsedSeconds === undefined) return undefined;
  return { usd: n(event.usd) ?? 0, turns: n(event.turns) ?? 0, elapsedSeconds };
};

/**
 * What one phase row cost: the difference between its start and the next
 * stamped row's start, or, for the last stamped row, the run's latest totals
 * (the final `cost` event once the run has ended). Undefined when the row has
 * no stamp (older backend, or a client-side row such as a model switch).
 */
export function phaseStats(
  phases: SpecDrivenPhaseView[],
  index: number,
  latest: { costUsd?: number; turns?: number; elapsedSeconds?: number },
): SpecDrivenRunTotals | undefined {
  const start = phases[index]?.startedAt;
  if (!start) return undefined;
  let end: SpecDrivenRunTotals | undefined;
  for (let i = index + 1; i < phases.length && !end; i++) end = phases[i].startedAt;
  if (!end) {
    if (typeof latest.elapsedSeconds !== 'number') return undefined;
    end = {
      usd: latest.costUsd ?? start.usd,
      turns: latest.turns ?? start.turns,
      elapsedSeconds: latest.elapsedSeconds,
    };
  }
  return {
    usd: Math.max(0, end.usd - start.usd),
    turns: Math.max(0, end.turns - start.turns),
    elapsedSeconds: Math.max(0, end.elapsedSeconds - start.elapsedSeconds),
  };
}
