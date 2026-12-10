/**
 * Redux slice for the Spec-Driven Agent feature.
 *
 * Owns the UI-facing state: whether the BYOK dialog is open, which
 * provider the user picked, whether the key is currently in
 * sessionStorage, the pending trigger payload (so the dialog can resume
 * the run after the user saves their key), and — crucially — the LIVE
 * state of every in-flight run, keyed by a client-generated run key
 * (`runs`).
 *
 * LIVE RUN ARCHITECTURE: while a spec-driven run streams, its chat
 * message carries only a stub (`specDriven.liveKey`); every SSE event is
 * dispatched into `runs[liveKey]` via `liveRunEvent`, and the run card
 * (see `LiveSpecDrivenCard` in chat-message.tsx) SUBSCRIBES to that
 * entry with `useAppSelector`. Re-rendering therefore happens by
 * construction, regardless of which assistant surface (widget / drawer)
 * is mounted, remounts mid-run, or owns the SSE loop. At the run's
 * terminal point the trigger hook writes the final snapshot INTO the
 * message (history + sessionStorage persistence unchanged) and removes
 * the slice entry via `liveRunEnded`.
 *
 * The raw API key is NEVER stored in Redux. `apiKeyInStore` is a
 * boolean flag indicating whether sessionStorage currently holds one;
 * the actual key is read on demand from `features/spec-driven/storage.ts`.
 */

import { createSlice, type Dispatch, type PayloadAction } from '@reduxjs/toolkit';
import { CHECKS_OFF_FIELD } from '../types';
import type {
  SpecDrivenChecklistItem,
  SpecDrivenErrorCode,
  SpecDrivenEvent,
  SpecDrivenLabView,
  SpecDrivenMessageState,
  SpecDrivenPhase,
  SpecDrivenPhaseView,
  SpecDrivenProvider,
  SpecDrivenRunTotals,
  SpecDrivenVerificationItem,
  SpecDrivenWarningView,
  TriggerSpecDrivenPayload,
} from '../types';

/** `preparing`: the run mode is being settled (model check, question), no run card yet. */
export type SpecDrivenRunStatus = 'idle' | 'preparing' | 'running';

/** Human-readable labels for the backend's run phases. */
export const SPEC_DRIVEN_PHASE_LABELS: Record<SpecDrivenPhase, string> = {
  select: 'Selecting generator',
  generate: 'Running deterministic generator',
  gap: 'Analysing gaps',
  customize: 'Customising output',
  validate: 'Validating',
  plan: 'Planning the change',
  build: 'Building the change',
  check: 'Running the checks',
};

const VALID_PHASES: ReadonlySet<SpecDrivenPhase> = new Set<SpecDrivenPhase>([
  'select',
  'generate',
  'gap',
  'customize',
  'validate',
  'plan',
  'build',
  'check',
]);

export const isValidSpecDrivenPhase = (value: unknown): value is SpecDrivenPhase =>
  typeof value === 'string' && VALID_PHASES.has(value as SpecDrivenPhase);

/**
 * Extract the 32-hex run_id from a backend-provided downloadUrl such as
 * `/besser_api/spec-driven/download/7f3c…`. Returns `null` on failure — the
 * caller must handle that explicitly rather than silently using an
 * empty string as a sentinel.
 */
export const extractSpecDrivenRunId = (downloadUrl: string): string | null => {
  if (typeof downloadUrl !== 'string' || downloadUrl.length === 0) return null;
  // Canonical form: the backend writes `run_id = uuid.uuid4().hex` so
  // it's always exactly 32 lowercase hex chars. Match on that.
  const hexMatch = downloadUrl.match(/([a-f0-9]{32})(?:[/?#]|$)/i);
  if (hexMatch) return hexMatch[1].toLowerCase();
  return null;
};

/**
 * PURE per-event reducer for a live run card: apply one SSE event to the
 * card state and return the next state. This is the single place that
 * turns stream events into what the run card renders — the Redux reducer
 * below delegates to it, and tests exercise it directly.
 *
 * Event semantics (ported verbatim from the old in-hook updaters):
 *  - `phase_update` attaches details to the most recent phase entry that
 *    matches the event's phase name; if none exists yet (out-of-order
 *    events) it is skipped — the chevron only opens when there's
 *    something to show.
 *  - `step` replaces the card's current step when it names the phase
 *    running now; a new phase or the run's terminal event clears it.
 *  - `tool_call` before any phase gets an implicit "Working" phase so
 *    the row still has a home in the timeline.
 *  - `model_update` swaps the header model and adds a visible step note.
 *  - `error` with COST_CAP is silent (its message quotes dollar
 *    estimates we don't consider reliable enough to show); TIMEOUT /
 *    INCOMPLETE are non-terminal notices — an INCOMPLETE that arrives
 *    before any phase is a run-SETUP note rendered as info, not a
 *    warning banner. Every other code is terminal: status → 'error'.
 */
/**
 * Pull the honest token breakdown out of the done event's recipe (the backend's
 * `usage`, from UsageTracker.summary()). `input_tokens` is fresh input NET of
 * cache, `cache_read_tokens` is context served from cache, `output_tokens` is
 * the real produced work. Undefined when the recipe carries no usable usage.
 */
export function extractTokenUsage(
  recipe: unknown,
): SpecDrivenMessageState['tokenUsage'] {
  if (!recipe || typeof recipe !== 'object') return undefined;
  const usage = (recipe as Record<string, unknown>).usage;
  if (!usage || typeof usage !== 'object') return undefined;
  const u = usage as Record<string, unknown>;
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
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

const VERIFICATION_KINDS: ReadonlySet<string> = new Set([
  'requirement',
  'ocl_constraint',
  'api_workflow',
  'check',
]);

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
export function extractVerification(
  raw: unknown,
): SpecDrivenMessageState['verification'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const verified = readVerificationItems(r.verified);
  // Absent from backends that still list source citations under verified.
  const foundInCode = Array.isArray(r.foundInCode)
    ? readVerificationItems(r.foundInCode)
    : undefined;
  const notVerified = readVerificationItems(r.notVerified);
  const shippedUnenforced = readVerificationItems(r.shippedUnenforced);
  // Absent from backends that list a failed test workflow under notVerified.
  const failed = Array.isArray(r.failed) ? readVerificationItems(r.failed) : undefined;
  const rawCounts =
    r.counts && typeof r.counts === 'object'
      ? (r.counts as Record<string, unknown>)
      : {};
  const count = (key: string, listed: number): number => {
    const value = rawCounts[key];
    const n =
      typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? Math.round(value)
        : 0;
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

const labRecords = (raw: unknown): Record<string, unknown>[] =>
  Array.isArray(raw)
    ? raw.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    : [];
const labText = (v: unknown): string => (typeof v === 'string' ? v : '');
const labTexts = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string' && s.trim() !== '') : [];

/**
 * The done event's `lab` payload as the card keeps it, or undefined when the
 * run is not a lab run. Malformed entries are dropped rather than rendered;
 * the proposed model is left out (it is applied to the project, not stored
 * in the chat history).
 */
export function extractLabRun(raw: unknown): SpecDrivenLabView | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (r.step !== 'plan' && r.step !== 'build') return undefined;
  const plan = r.plan && typeof r.plan === 'object' ? (r.plan as Record<string, unknown>) : null;
  return {
    step: r.step === 'plan' ? 'plan' : 'build',
    changeId: labText(r.changeId),
    title: labText(r.title),
    kind: labText(r.kind),
    plan: plan
      ? {
          kind: labText(plan.kind),
          title: labText(plan.title),
          summary: labText(plan.summary),
          steps: labTexts(plan.steps),
          repos: labTexts(plan.repos),
          questions: labTexts(plan.questions),
          parts: labRecords(plan.parts)
            .filter((part) => typeof part.title === 'string' && part.title)
            .map((part) => ({
              title: part.title as string,
              summary: labText(part.summary),
              steps: labTexts(part.steps),
              repos: labTexts(part.repos),
            })),
        }
      : null,
    repoChanges: labRecords(r.repoChanges)
      .filter((c) => typeof c.repo === 'string' && c.repo)
      .map((c) => ({
        repo: c.repo as string,
        branch: labText(c.branch),
        base: labText(c.base),
        files: labRecords(c.files)
          .filter((f) => typeof f.path === 'string' && f.path)
          .map((f) => ({ path: f.path as string, status: labText(f.status) })),
      })),
    checks: labRecords(r.checks)
      .filter((c) => typeof c.title === 'string' && c.title)
      .map((c) => ({
        id: labText(c.id),
        repo: labText(c.repo),
        title: c.title as string,
        passed: c.passed === true,
        skipped: c.skipped === true,
        summary: labText(c.summary),
        ...(typeof c.durationSeconds === 'number' && Number.isFinite(c.durationSeconds) && c.durationSeconds >= 0
          ? { durationSeconds: c.durationSeconds }
          : {}),
      })),
    checklist: labRecords(r.checklist)
      .filter((c) => typeof c.text === 'string' && c.text)
      .map((c) => ({
        id: labText(c.id),
        text: c.text as string,
        done: typeof c.done === 'boolean' ? c.done : null,
      })),
    summary: labText(r.summary),
    stopReason: labText(r.stopReason),
    finalText: labText(r.finalText),
  };
}

/** The non-empty names in a done event's list of checks switched off, or undefined. */
const readChecksOff = (raw: unknown): string[] | undefined => {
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

const CHECKLIST_STATES: ReadonlySet<string> = new Set(['open', 'done', 'blocked', 'dropped']);

/** The well-formed items of a `checklist` event. */
const readChecklist = (raw: unknown): SpecDrivenChecklistItem[] =>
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

/** A phase event's run totals at its start, or undefined from an older backend. */
const readRunTotals = (event: {
  usd?: number | null;
  turns?: number | null;
  elapsedSeconds?: number | null;
}): SpecDrivenRunTotals | undefined => {
  const n = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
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

export function applySpecDrivenEvent(
  card: SpecDrivenMessageState,
  event: SpecDrivenEvent,
): SpecDrivenMessageState {
  switch (event.event) {
    case 'start': {
      return {
        ...card,
        runId: event.runId,
        provider: event.provider,
        model: event.llmModel,
        maxCost: event.maxCost,
        maxRuntime: event.maxRuntime,
      };
    }
    case 'phase': {
      const valid = isValidSpecDrivenPhase(event.phase);
      const defaultLabel = valid
        ? SPEC_DRIVEN_PHASE_LABELS[event.phase]
        : String(event.phase);
      // A seeded modify/fix run reuses the `select` phase key but sends a
      // truthful message ("Loading your app") because it selects no
      // generator. Prefer that message as the row label so the card never
      // reads "Selecting generator" when nothing is being selected.
      // First-generation runs send message === the default label, so this
      // is a no-op for them (and the `— message` suffix stays suppressed).
      const label =
        valid &&
        event.phase === 'select' &&
        typeof event.message === 'string' &&
        event.message.length > 0
          ? event.message
          : defaultLabel;
      return {
        ...card,
        step: undefined,
        phases: [
          ...card.phases,
          {
            phase: String(event.phase),
            label,
            message: event.message,
            toolCalls: [],
            startedAt: readRunTotals(event),
          },
        ],
      };
    }
    case 'phase_update': {
      const phases = [...card.phases];
      for (let i = phases.length - 1; i >= 0; i--) {
        if (phases[i].phase === event.phase) {
          phases[i] = {
            ...phases[i],
            details: event.details,
            message:
              typeof event.message === 'string' && event.message.length > 0
                ? event.message
                : phases[i].message,
          };
          break;
        }
      }
      return { ...card, phases };
    }
    case 'step': {
      // A step belongs to the phase running now (the latest backend row, past
      // client-side rows such as a model switch); one naming another is stale.
      const current = [...card.phases].reverse().find((p) => isValidSpecDrivenPhase(p.phase));
      if (current?.phase !== event.phase) return card;
      const startedAt =
        typeof event.elapsedSeconds === 'number' && Number.isFinite(event.elapsedSeconds)
          ? event.elapsedSeconds
          : undefined;
      return {
        ...card,
        step: {
          message: event.message,
          startedAt,
          toolCallsBefore: card.phases.reduce((n, p) => n + p.toolCalls.length, 0),
          textBefore: card.text.length,
        },
      };
    }
    case 'checklist': {
      return { ...card, checklist: readChecklist(event.items) };
    }
    case 'tool_finished':
    case 'tool_call': {
      if (event.callId) {
        for (const [phaseIndex, phase] of card.phases.entries()) {
          const index = phase.toolCalls.findIndex(call => call.callId === event.callId);
          if (index < 0) continue;
          if (event.event === 'tool_call' || phase.toolCalls[index].status === event.status) return card;
          const toolCalls = [...phase.toolCalls];
          toolCalls[index] = { ...toolCalls[index], status: event.status };
          const phases = [...card.phases];
          phases[phaseIndex] = { ...phase, toolCalls };
          return { ...card, phases };
        }
      }
      const phases = [...card.phases];
      if (phases.length === 0) {
        phases.push({ phase: 'working', label: 'Working', message: '', toolCalls: [] });
      }
      const last = phases[phases.length - 1];
      phases[phases.length - 1] = {
        ...last,
        toolCalls: [
          ...last.toolCalls,
          {
            turn: event.turn, tool: event.tool,
            ...(event.callId && { callId: event.callId, status: event.status }),
            ...(event.event === 'tool_call' && { summary: event.summary, detail: event.detail }),
          },
        ],
      };
      return { ...card, phases, noteBreak: true };
    }
    case 'text': {
      const noteStart = card.noteBreak ? card.text.length : card.noteStart;
      return { ...card, text: card.text + event.delta, noteStart, noteBreak: false };
    }
    case 'model_update': {
      const note = event.reason === 'quota_exhausted'
        ? "The free model's usage limit was reached, so the run continued on the fallback model."
        : event.reason === 'primary_unavailable'
          ? 'The primary model was unavailable.'
          : 'The serving model changed mid-run.';
      return {
        ...card,
        model: event.model,
        phases: [
          ...card.phases,
          { phase: 'model', label: `Switched to ${event.model}`, message: note, toolCalls: [] },
        ],
      };
    }
    case 'cost': {
      return {
        ...card,
        costUsd: event.usd,
        elapsedSeconds: event.elapsedSeconds,
        turns: typeof event.turns === 'number' ? event.turns : card.turns,
        // A running total from the backend; never shrinks, absent or 0 shows nothing.
        ...(typeof event.droppedEvents === 'number' && event.droppedEvents > (card.droppedEvents ?? 0)
          && { droppedEvents: Math.trunc(event.droppedEvents) }),
        ...(typeof event.lostEvents === 'number' && event.lostEvents > (card.lostEvents ?? 0)
          && { lostEvents: Math.trunc(event.lostEvents) }),
      };
    }
    case 'findings': {
      // Rounds belong to the validate row; its tool calls after a round are the
      // next fix attempt. No validate row yet (out of order): nothing to attach to.
      const phases = [...card.phases];
      for (let i = phases.length - 1; i >= 0; i--) {
        if (phases[i].phase !== 'validate') continue;
        const blockers = Array.isArray(event.blockers)
          ? event.blockers.filter((b): b is string => typeof b === 'string')
          : [];
        // The list is capped, the counts are totals: a count below its own list is a backend bug.
        const blockerCount = Math.max(event.blockerCount ?? 0, blockers.length);
        phases[i] = {
          ...phases[i],
          findings: [
            ...(phases[i].findings ?? []),
            {
              attempt: typeof event.attempt === 'number' ? event.attempt : 0,
              blockers,
              blockerCount,
              issueCount: Math.max(event.issueCount ?? 0, blockerCount),
              restored: event.restored === true,
              afterToolCalls: phases[i].toolCalls.length,
            },
          ],
        };
        break;
      }
      return { ...card, phases };
    }
    case 'done': {
      const checksOff = readChecksOff(event[CHECKS_OFF_FIELD]);
      return {
        ...card,
        runId: event.runId || extractSpecDrivenRunId(event.downloadUrl) || card.runId,
        downloadUrl: event.downloadUrl,
        fileName: event.fileName,
        isZip: event.isZip,
        // The backend's flag is authoritative: blockerCount also counts
        // unverified findings, which do not make a run incomplete. Derive
        // only when an older backend omitted the flag.
        incomplete: event.incomplete ?? ((event.blockerCount ?? 0) > 0 || card.warnings.some(
          (warning) => warning.code === 'INCOMPLETE' && warning.severity !== 'info',
        )),
        incompleteReason: event.incompleteReason ?? undefined,
        blockerCount: event.blockerCount,
        // Additive: an older backend sends none of these, and its card keeps none.
        ...(typeof event.notConfirmedCount === 'number' && {
          notConfirmedCount: Math.max(0, Math.round(event.notConfirmedCount)),
        }),
        ...(typeof event.unresolvedBlockerCount === 'number' && {
          unresolvedBlockerCount: Math.max(0, Math.round(event.unresolvedBlockerCount)),
        }),
        ...(event.unverified === true && {
          unverified: true,
          ...(typeof event.unverifiedReason === 'string' &&
            event.unverifiedReason.trim() && { unverifiedReason: event.unverifiedReason.trim() }),
        }),
        ...(checksOff && { checksOff }),
        ...(event.finishedEarly === true && { finishedEarly: true }),
        generatorUsed:
          typeof event.recipe?.generator_used === 'string'
            ? event.recipe.generator_used
            : undefined,
        fileCount:
          typeof event.fileCount === 'number' && event.fileCount > 0
            ? event.fileCount
            : undefined,
        tokensUsed:
          typeof event.tokensUsed === 'number' && event.tokensUsed > 0
            ? event.tokensUsed
            : undefined,
        // File provenance, not requirements coverage or token savings.
        // Only trust the split when the backend reported a non-empty
        // total (older backends omit fileSplit entirely).
        detPct:
          typeof event.fileSplit?.total === 'number' &&
          event.fileSplit.total > 0 &&
          typeof event.fileSplit.generator_untouched_pct === 'number'
            ? Math.round(event.fileSplit.generator_untouched_pct)
            : undefined,
        aiPct:
          typeof event.fileSplit?.total === 'number' &&
          event.fileSplit.total > 0 &&
          typeof event.fileSplit.llm_authored_pct === 'number'
            ? Math.round(event.fileSplit.llm_authored_pct)
            : undefined,
        modPct:
          typeof event.fileSplit?.total === 'number' &&
          event.fileSplit.total > 0 &&
          typeof event.fileSplit.generator_llm_modified_pct === 'number'
            ? Math.round(event.fileSplit.generator_llm_modified_pct)
            : undefined,
        // Honest token breakdown from the run recipe's usage summary
        // (input net of cache / output / cache_read). Lets the card show
        // "active = fresh input + output" as the real cost, with cached
        // context as a secondary throughput number — instead of the
        // misleading cumulative total that re-counts re-sent context.
        tokenUsage: extractTokenUsage(event.recipe),
        // The four states the blocker count collapses. Undefined for older
        // backends — the card keeps its blocker-count summary then.
        verification: extractVerification(event.verification),
        runMode: event.mode,
        changedFiles: Array.isArray(event.changedFiles) ? event.changedFiles : undefined,
        changedFileCount: typeof event.changedFileCount === 'number' ? event.changedFileCount : undefined,
        modelChanges: Array.isArray(event.modelChanges) ? event.modelChanges : undefined,
        lab: extractLabRun(event.lab),
        ...(event.updatedModel && Array.isArray(event.updatedModel.changes) && {
          updatedModel: { changes: event.updatedModel.changes.filter((change) => typeof change === 'string') },
        }),
        status: 'done',
        step: undefined,
        // The run never auto-saves the artifact (consent fix) — the card
        // surfaces an explicit Download button instead.
        needsDownload: true,
      };
    }
    case 'error': {
      if (event.code === 'COST_CAP') return card;
      if (event.code === 'TIMEOUT' || event.code === 'INCOMPLETE') {
        return {
          ...card,
          warnings: [
            ...card.warnings,
            {
              code: event.code,
              message: event.message,
              severity:
                event.code === 'INCOMPLETE' && card.phases.length === 0
                  ? ('info' as const)
                  : ('warning' as const),
            },
          ],
        };
      }
      return {
        ...card,
        status: 'error',
        step: undefined,
        // Only a run the server lost (restart) or gave up on (disconnect) carries it.
        ...(event.resumeAvailable === true ? { resumable: true } : {}),
        warnings: [
          ...card.warnings,
          { code: event.code, message: event.message, severity: 'error' as const },
        ],
      };
    }
    default:
      return card;
  }
}

export interface SpecDrivenState {
  byokDialogOpen: boolean;
  /**
   * Run id whose "Push to GitHub" dialog is currently open, or ``null`` when
   * the dialog is closed. Like ``byokDialogOpen``, this drives an APP-LEVEL
   * dialog (mounted a sibling of the assistant drawer, not inside it) so
   * opening/closing the push dialog never touches the drawer's own lifecycle —
   * pressing Escape to dismiss the push dialog no longer closes the drawer and
   * loses the chat.
   */
  pushDialogRunId: string | null;
  provider: SpecDrivenProvider | null;
  apiKeyInStore: boolean;
  pendingTrigger: TriggerSpecDrivenPayload | null;
  /**
   * LIVE state of every in-flight run, keyed by the client-generated run
   * key (`liveKey`) that the run's chat-message stub carries. Every SSE
   * event updates the entry (`liveRunEvent`); the run card subscribes by
   * key via `selectLiveSpecDrivenRun`. Entries are removed at the run's
   * terminal point (`liveRunEnded`) after the final snapshot has been
   * written into the chat message. Keyed — never a single-run field — so
   * simultaneous runs each drive their own card.
   */
  runs: Record<string, SpecDrivenMessageState>;
  /**
   * GLOBAL single-run guard. The per-instance `isRunningRef` in
   * `useSpecDrivenTrigger` only protects one mounted hook instance —
   * AssistantWidget and AssistantWorkspaceDrawer each mount their own.
   * This flag lives in the (single) store so every instance can check
   * and claim the run slot synchronously via `tryClaimRunSlot`.
   */
  runStatus: SpecDrivenRunStatus;
  /**
   * Per-project record of the most recent SUCCESSFUL run, keyed by
   * project id. Drives incremental modify: a follow-up run reuses
   * the recorded `runId` as `base_run_id` while it's still fresh. Mirrored
   * to localStorage (see `localStorageSpecDrivenLastRunPrefix`) so it also
   * survives a reload; this in-memory copy is the same-session fast path.
   */
  lastRunByProject: Record<string, { runId: string; at: number }>;
  /**
   * The project's test app as the shell publishes it, so a run card can offer
   * "Try the app" (no app yet) or "Update the test app anyway"; null while
   * test links are off.
   */
  testApp: { hasApp: boolean } | null;
  /** A finished run's app to deploy as the test app, until the shell takes it. */
  testAppRequest: TestAppRequest | null;
}

/**
 * Deploy run `runId`'s app as the test app. `automatic`: sent by every finished
 * run; the shell updates an existing test app with it only when the run was
 * `clean` (no blockers, not incomplete), and never creates the first one, whose
 * public link must come from a click. Otherwise a click on the run card.
 */
export interface TestAppRequest {
  runId: string;
  automatic: boolean;
  clean: boolean;
  /** The run's project (automatic requests); a click is for the open project. */
  projectId?: string;
}

/** Initial card state for a freshly started live run. */
const EMPTY_CARD: SpecDrivenMessageState = {
  phases: [],
  warnings: [],
  text: '',
  status: 'running',
};

const initialState: SpecDrivenState = {
  byokDialogOpen: false,
  pushDialogRunId: null,
  provider: null,
  apiKeyInStore: false,
  pendingTrigger: null,
  runs: {},
  runStatus: 'idle',
  lastRunByProject: {},
  testApp: null,
  testAppRequest: null,
};

/** Error codes that are non-terminal warnings — the stream continues. */
const NON_TERMINAL_ERROR_CODES: ReadonlySet<SpecDrivenErrorCode> = new Set<SpecDrivenErrorCode>([
  'COST_CAP',
  'TIMEOUT',
  'INCOMPLETE',
]);

const specDrivenSlice = createSlice({
  name: 'specDriven',
  initialState,
  reducers: {
    openByokDialog(
      state,
      action: PayloadAction<TriggerSpecDrivenPayload | null>,
    ) {
      state.byokDialogOpen = true;
      // A null payload opens the dialog in settings mode (e.g. the chat's
      // "use your own API key" link) WITHOUT discarding a trigger that is
      // still waiting to run — completing the dialog then continues that
      // run. A non-null payload replaces the pending trigger.
      if (action.payload !== null) {
        state.pendingTrigger = action.payload;
      }
    },
    closeByokDialog(state) {
      // Only flip the dialog flag — pendingTrigger is preserved so the
      // resume effect in useSpecDrivenTrigger can fire after the user saves
      // their key. Cancel paths must dispatch clearPendingTrigger explicitly.
      state.byokDialogOpen = false;
    },
    approvePendingTrigger(
      state,
      action: PayloadAction<TriggerSpecDrivenPayload>,
    ) {
      state.pendingTrigger = action.payload;
      state.byokDialogOpen = false;
    },
    /**
     * Open the app-level "Push to GitHub" dialog for a finished run. Stores
     * the run id so the single app-level dialog instance knows what to push;
     * the connect-first / linked-repo logic lives in useSpecDrivenGithubPush.
     */
    openPushDialog(state, action: PayloadAction<string>) {
      state.pushDialogRunId = action.payload;
    },
    /** Close the app-level "Push to GitHub" dialog. */
    closePushDialog(state) {
      state.pushDialogRunId = null;
    },
    setProvider(state, action: PayloadAction<SpecDrivenProvider | null>) {
      state.provider = action.payload;
    },
    setApiKeyPresent(state, action: PayloadAction<boolean>) {
      state.apiKeyInStore = action.payload;
    },
    /** Consume and return the pending trigger (used by the trigger hook). */
    clearPendingTrigger(state) {
      state.pendingTrigger = null;
    },
    /**
     * Synchronously claim the global run slot (`running` by default).
     * Dispatched by `tryClaimRunSlot`, which checks and claims in one
     * synchronous step, so two hook instances can never both start; the
     * owner of a `preparing` slot dispatches it again to start the run.
     */
    claimRunSlot(state, action: PayloadAction<'preparing' | 'running' | undefined>) {
      state.runStatus = action.payload ?? 'running';
    },
    /** Release the global run slot (paired with claimRunSlot). */
    releaseRunSlot(state) {
      state.runStatus = 'idle';
    },
    /**
     * A live run started: create its slice entry BEFORE the card message
     * is appended, so the card's store subscription finds it on first
     * paint. Keyed by the client-generated run key the message carries.
     */
    /** `notice` is shown on the card from its first paint (how the run was set up). */
    liveRunStarted(
      state,
      action: PayloadAction<{ key: string; notice?: SpecDrivenWarningView; isLabRun?: boolean }>,
    ) {
      const { key, notice, isLabRun } = action.payload;
      state.runs[key] = { ...EMPTY_CARD, warnings: notice ? [notice] : [], ...(isLabRun ? { isLabRun } : {}) };
    },
    /**
     * Apply ONE SSE event (or a synthetic terminal event from the trigger
     * hook, e.g. `INTERNAL` on a stream cut) to a live run. This is the
     * single write path for everything the run card renders while
     * streaming. Events for a run that has already been finalized
     * (entry removed) are dropped — a finalized run never resurrects.
     *
     * Also owns the early global-slot release the old `completeRun` /
     * `setRunError` reducers provided: `done` and terminal errors free
     * `runStatus` immediately (the trigger hook's `finally` releases it
     * again — idempotent) while non-terminal warnings keep it claimed.
     */
    liveRunEvent(
      state,
      action: PayloadAction<{ key: string; event: SpecDrivenEvent }>,
    ) {
      const { key, event } = action.payload;
      const card = state.runs[key];
      if (card) {
        state.runs[key] = applySpecDrivenEvent(card, event);
      }
      if (event.event === 'done') {
        state.runStatus = 'idle';
      } else if (
        event.event === 'error' &&
        !NON_TERMINAL_ERROR_CODES.has(event.code)
      ) {
        state.runStatus = 'idle';
      }
    },
    /**
     * Drop a live run's slice entry. Dispatched by the trigger hook's
     * finalize path AFTER the final snapshot has been written into the
     * chat message — the card then renders the message snapshot instead.
     */
    liveRunEnded(state, action: PayloadAction<{ key: string }>) {
      delete state.runs[action.payload.key];
    },
    /**
     * Release the global run slot on a user abort. Live-run entries are
     * NOT cleared here — the trigger hook's finalize path writes each
     * run's final snapshot into its chat message first, then removes the
     * entry via `liveRunEnded`.
     */
    resetRun(state) {
      state.runStatus = 'idle';
    },
    /**
     * Record the most recent successful run for a project (incremental
     * modify). Dispatched from `useSpecDrivenTrigger`'s `done` handler
     * alongside the localStorage mirror. Ignores empty ids defensively.
     */
    setLastRunForProject(
      state,
      action: PayloadAction<{ projectId: string; runId: string; at: number }>,
    ) {
      const { projectId, runId, at } = action.payload;
      if (!projectId || !runId) return;
      state.lastRunByProject[projectId] = { runId, at };
    },
    setTestApp(state, action: PayloadAction<SpecDrivenState['testApp']>) {
      state.testApp = action.payload;
    },
    requestTestApp(state, action: PayloadAction<TestAppRequest>) {
      state.testAppRequest = action.payload;
    },
    clearTestAppRequest(state) {
      state.testAppRequest = null;
    },
  },
});

export const {
  openByokDialog,
  closeByokDialog,
  approvePendingTrigger,
  openPushDialog,
  closePushDialog,
  setProvider,
  setApiKeyPresent,
  clearPendingTrigger,
  claimRunSlot,
  releaseRunSlot,
  liveRunStarted,
  liveRunEvent,
  liveRunEnded,
  resetRun,
  setLastRunForProject,
  setTestApp,
  requestTestApp,
  clearTestAppRequest,
} = specDrivenSlice.actions;

export const specDrivenReducer = specDrivenSlice.reducer;
export default specDrivenSlice.reducer;

/* ------------------------------------------------------------------ */
/*  Synchronous thunks (atomic reads against the LIVE store state)     */
/* ------------------------------------------------------------------ */

/**
 * Minimal state shape these thunks need — kept structural (instead of
 * importing the app `RootState`) to avoid a circular import with the
 * store module and so per-test stores type-check too.
 */
type SpecDrivenSliceState = { specDriven: SpecDrivenState };

/**
 * Atomically consume the pending trigger.
 *
 * Reads the LIVE store state via `getState()` (never a possibly-stale
 * selector snapshot). Returns `null` when there is no pending trigger
 * or a run is already active; otherwise clears the trigger in the same
 * synchronous dispatch and returns it. Because Redux dispatch is
 * synchronous, when two mounted hook instances' resume effects fire in
 * the same React commit only the FIRST call gets the trigger — the
 * second sees `pendingTrigger === null` and backs off. This is the fix
 * for the double-paid-run race.
 */
export function consumePendingTrigger() {
  return (
    dispatch: Dispatch,
    getState: () => SpecDrivenSliceState,
  ): TriggerSpecDrivenPayload | null => {
    const s = getState().specDriven;
    if (!s.pendingTrigger || s.runStatus !== 'idle') return null;
    const trigger = s.pendingTrigger;
    dispatch(specDrivenSlice.actions.clearPendingTrigger());
    return trigger;
  };
}

/**
 * Atomically claim the global run slot. Returns `true` when this caller
 * now owns the slot; `false` when another run is preparing or active.
 */
export function tryClaimRunSlot(status: 'preparing' | 'running' = 'running') {
  return (dispatch: Dispatch, getState: () => SpecDrivenSliceState): boolean => {
    if (getState().specDriven.runStatus !== 'idle') return false;
    dispatch(specDrivenSlice.actions.claimRunSlot(status));
    return true;
  };
}

/**
 * Synchronous fresh-state read of the global run guard (unlike a
 * `useAppSelector` value, which can be stale within the same commit).
 * True while a run is preparing or running.
 */
export function isSpecDrivenRunActive() {
  return (_dispatch: Dispatch, getState: () => SpecDrivenSliceState): boolean =>
    getState().specDriven.runStatus !== 'idle';
}

/**
 * Synchronous fresh-state read of a live run's card state, or `null`
 * when the run doesn't exist (never started, or already finalized).
 * Used by the trigger hook's finalize path to snapshot the run into its
 * chat message, and as the "is this run still live?" gate.
 */
export function readLiveSpecDrivenRun(key: string) {
  return (
    _dispatch: Dispatch,
    getState: () => SpecDrivenSliceState,
  ): SpecDrivenMessageState | null => getState().specDriven.runs[key] ?? null;
}

/* ------------------------------------------------------------------ */
/*  Selectors                                                          */
/* ------------------------------------------------------------------ */

/**
 * The live card state for one run, by its client run key. The run card
 * subscribes with this — every SSE event dispatched via `liveRunEvent`
 * re-renders the card by construction, whatever surface it lives in.
 */
export const selectLiveSpecDrivenRun = (
  state: SpecDrivenSliceState,
  key: string,
): SpecDrivenMessageState | undefined => state.specDriven.runs[key];

/**
 * Whether ANY spec-driven run is currently live. The assistant surfaces
 * use this to suppress the chat's "Typing" indicator while a run card is
 * showing its own progress.
 */
export const selectHasLiveSpecDrivenRun = (state: SpecDrivenSliceState): boolean => {
  for (const _key in state.specDriven.runs) return true;
  return false;
};
