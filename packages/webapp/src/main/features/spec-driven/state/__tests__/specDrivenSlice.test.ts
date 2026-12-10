import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import {
  applySpecDrivenEvent,
  claimRunSlot,
  closeByokDialog,
  closePushDialog,
  consumePendingTrigger,
  extractTokenUsage,
  extractVerification,
  isSpecDrivenRunActive,
  liveRunEnded,
  liveRunEvent,
  liveRunStarted,
  openByokDialog,
  openPushDialog,
  readLiveSpecDrivenRun,
  releaseRunSlot,
  resetRun,
  selectHasLiveSpecDrivenRun,
  selectLiveSpecDrivenRun,
  setApiKeyPresent,
  setProvider,
  specDrivenReducer,
  tryClaimRunSlot,
} from '../specDrivenSlice';
import type { SpecDrivenState } from '../specDrivenSlice';
import { CHECKS_OFF_FIELD, type SpecDrivenEvent, type SpecDrivenMessageState } from '../../types';

const INITIAL: SpecDrivenState = {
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

const START_EVENT: SpecDrivenEvent = {
  event: 'start',
  runId: 'a'.repeat(32),
  provider: 'anthropic',
  llmModel: 'claude-sonnet-4-6',
  maxCost: 1.0,
  maxRuntime: 600,
};

const PENDING = {
  action: 'trigger_smart_generator' as const,
  instructions: 'build a thing',
};

function makeStore() {
  return configureStore({
    reducer: { specDriven: specDrivenReducer },
  });
}

describe('specDrivenSlice', () => {
  it('has the expected initial state', () => {
    const state = specDrivenReducer(undefined, { type: '@@init' });
    expect(state).toEqual(INITIAL);
  });

  it('openByokDialog sets the dialog open and stashes the pending trigger', () => {
    const pending = {
      action: 'trigger_smart_generator' as const,
      instructions: 'build a thing',
    };
    const next = specDrivenReducer(INITIAL, openByokDialog(pending));
    expect(next.byokDialogOpen).toBe(true);
    expect(next.pendingTrigger).toEqual(pending);
  });

  it('openByokDialog(null) opens settings mode WITHOUT discarding a pending trigger', () => {
    // The chat's "use your own API key" link opens the dialog with a null
    // payload. A run that is still waiting must survive so completing the
    // dialog continues it.
    const pending = { action: 'trigger_smart_generator' as const, instructions: 'x' };
    const dirty: SpecDrivenState = { ...INITIAL, pendingTrigger: pending };
    const next = specDrivenReducer(dirty, openByokDialog(null));
    expect(next.byokDialogOpen).toBe(true);
    expect(next.pendingTrigger).toEqual(pending);
  });

  it('closeByokDialog only flips the dialog flag and preserves the pending trigger', () => {
    // The pending trigger must survive closeByokDialog so the resume
    // effect in useSpecDrivenTrigger can fire after a successful save.
    // Cancel paths clear it explicitly via clearPendingTrigger.
    const pending = { action: 'trigger_smart_generator' as const, instructions: 'x' };
    const dirty: SpecDrivenState = {
      ...INITIAL,
      byokDialogOpen: true,
      pendingTrigger: pending,
    };
    const next = specDrivenReducer(dirty, closeByokDialog());
    expect(next.byokDialogOpen).toBe(false);
    expect(next.pendingTrigger).toEqual(pending);
  });

  it('openPushDialog stores the target run id and closePushDialog clears it', () => {
    // The app-level Push-to-GitHub dialog is Redux-driven (like the BYOK
    // dialog) so it never lives inside — and can't tear down — the drawer.
    const opened = specDrivenReducer(INITIAL, openPushDialog('run-123'));
    expect(opened.pushDialogRunId).toBe('run-123');

    const closed = specDrivenReducer(opened, closePushDialog());
    expect(closed.pushDialogRunId).toBeNull();
  });

  it('openPushDialog does not disturb byok / pending-trigger / last-run state', () => {
    const pending = { action: 'trigger_smart_generator' as const, instructions: 'x' };
    const dirty: SpecDrivenState = {
      ...INITIAL,
      byokDialogOpen: true,
      pendingTrigger: pending,
      lastRunByProject: { p1: { runId: 'r1', at: 42 } },
    };
    const next = specDrivenReducer(dirty, openPushDialog('run-9'));
    expect(next.pushDialogRunId).toBe('run-9');
    expect(next.byokDialogOpen).toBe(true);
    expect(next.pendingTrigger).toEqual(pending);
    expect(next.lastRunByProject).toEqual({ p1: { runId: 'r1', at: 42 } });
  });

  it('setProvider and setApiKeyPresent persist flags only (no raw key)', () => {
    let state = specDrivenReducer(INITIAL, setProvider('anthropic'));
    state = specDrivenReducer(state, setApiKeyPresent(true));
    expect(state.provider).toBe('anthropic');
    expect(state.apiKeyInStore).toBe(true);
    // Raw key field should not exist at all
    expect((state as unknown as Record<string, unknown>).apiKey).toBeUndefined();
  });

  it('liveRunStarted initialises an empty running card, keyed by run key', () => {
    const state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    expect(state.runs.k1).toEqual({
      phases: [],
      warnings: [],
      text: '',
      status: 'running',
    });
  });

  it('liveRunEvent applies stream events to the keyed live run', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(state, liveRunEvent({ key: 'k1', event: START_EVENT }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: { event: 'phase', phase: 'generate', message: 'running fastapi' },
      }),
    );
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: { event: 'cost', usd: 0.0123, turns: 1, elapsedSeconds: 42.5 },
      }),
    );
    const card = state.runs.k1;
    expect(card.runId).toBe('a'.repeat(32));
    expect(card.provider).toBe('anthropic');
    expect(card.model).toBe('claude-sonnet-4-6');
    expect(card.phases).toHaveLength(1);
    expect(card.phases[0].label).toBe('Running deterministic generator');
    expect(card.costUsd).toBeCloseTo(0.0123);
    expect(card.elapsedSeconds).toBeCloseTo(42.5);
    expect(card.status).toBe('running');
  });

  it('liveRunEvent keys runs independently (concurrent runs)', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(state, liveRunStarted({ key: 'k2' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({ key: 'k1', event: { event: 'text', delta: 'run one' } }),
    );
    expect(state.runs.k1.text).toBe('run one');
    expect(state.runs.k2.text).toBe('');
  });

  it('a done event finishes the card with download coords and needsDownload', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: {
          event: 'done',
          runId: 'a'.repeat(32),
          downloadUrl: `/besser_api/spec-driven/download/${'a'.repeat(32)}`,
          fileName: 'app.zip',
          isZip: true,
          recipe: { generator_used: 'fastapi_backend' },
        },
      }),
    );
    const card = state.runs.k1;
    expect(card.status).toBe('done');
    expect(card.needsDownload).toBe(true);
    expect(card.fileName).toBe('app.zip');
    expect(card.isZip).toBe(true);
    expect(card.generatorUsed).toBe('fastapi_backend');
  });

  it('a done event with a file split records the deterministic/AI percentages (honest badge)', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: {
          event: 'done',
          runId: 'a'.repeat(32),
          downloadUrl: `/besser_api/spec-driven/download/${'a'.repeat(32)}`,
          fileName: 'app.zip',
          isZip: true,
          recipe: { generator_used: 'fastapi_backend' },
          tokensUsed: 120000,
          fileSplit: {
            generator_untouched: 10,
            generator_llm_modified: 1,
            llm_authored: 1,
            total: 12,
            generator_untouched_pct: 83.3,
            generator_llm_modified_pct: 8.3,
            llm_authored_pct: 8.3,
          },
        },
      }),
    );
    const card = state.runs.k1;
    expect(card.detPct).toBe(83); // Math.round(83.3)
    expect(card.aiPct).toBe(8); // Math.round(8.3)
    expect(card.modPct).toBe(8); // Math.round(8.3) — the middle bucket
    // The raw cumulative token count is retained for the badge breakdown only.
    expect(card.tokensUsed).toBe(120000);
  });

  it('a done event surfaces the honest token breakdown from recipe.usage', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: {
          event: 'done',
          runId: 'a'.repeat(32),
          downloadUrl: `/besser_api/spec-driven/download/${'a'.repeat(32)}`,
          fileName: 'app.zip',
          isZip: true,
          recipe: {
            generator_used: 'web_app',
            usage: {
              input_tokens: 182000,
              output_tokens: 65000,
              cache_read_tokens: 2900000,
              total_tokens: 3147000,
            },
          },
        },
      }),
    );
    expect(state.runs.k1.tokenUsage).toEqual({
      input: 182000,
      output: 65000,
      cacheRead: 2900000,
      total: 3147000,
    });
  });

  it('extractTokenUsage returns undefined when the recipe carries no usage', () => {
    expect(extractTokenUsage(undefined)).toBeUndefined();
    expect(extractTokenUsage({})).toBeUndefined();
    expect(extractTokenUsage({ usage: {} })).toBeUndefined();
    expect(
      extractTokenUsage({
        usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
      }),
    ).toBeUndefined();
    // Derives total when only the parts are present.
    expect(
      extractTokenUsage({ usage: { input_tokens: 100, output_tokens: 50, cache_read_tokens: 10 } }),
    ).toEqual({ input: 100, output: 50, cacheRead: 10, total: 160 });
  });

  it('a done event with no file split leaves the deterministic percentage undefined', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: {
          event: 'done',
          runId: 'a'.repeat(32),
          downloadUrl: `/besser_api/spec-driven/download/${'a'.repeat(32)}`,
          fileName: 'app.zip',
          isZip: true,
          recipe: { generator_used: 'fastapi_backend' },
        },
      }),
    );
    const card = state.runs.k1;
    expect(card.detPct).toBeUndefined();
    expect(card.aiPct).toBeUndefined();
  });

  it('a terminal error event flips the card to error with a red notice', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: { event: 'error', code: 'INVALID_KEY', message: 'no key' },
      }),
    );
    const card = state.runs.k1;
    expect(card.status).toBe('error');
    expect(card.warnings).toEqual([
      { code: 'INVALID_KEY', message: 'no key', severity: 'error' },
    ]);
  });

  it('liveRunEnded drops the entry; events for an ended run are dropped', () => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(state, liveRunEnded({ key: 'k1' }));
    expect(state.runs.k1).toBeUndefined();
    // A straggler event never resurrects a finalized run.
    state = specDrivenReducer(
      state,
      liveRunEvent({ key: 'k1', event: { event: 'text', delta: 'late' } }),
    );
    expect(state.runs.k1).toBeUndefined();
  });

  it('resetRun releases the slot but keeps live entries for the finalize path', () => {
    let state = specDrivenReducer(INITIAL, claimRunSlot());
    state = specDrivenReducer(state, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(state, resetRun());
    expect(state.runStatus).toBe('idle');
    // The trigger hook's finalizeLiveRun snapshots the card into the chat
    // message BEFORE dispatching liveRunEnded — resetRun must not race it.
    expect(state.runs.k1).toBeDefined();
  });
});

describe('specDrivenSlice — applySpecDrivenEvent (pure card reducer)', () => {
  const CARD = { phases: [], warnings: [], text: '', status: 'running' as const };

  it('starts a new note at the first text after an action', () => {
    const text = (card: SpecDrivenMessageState, delta: string) => applySpecDrivenEvent(card, { event: 'text', delta });
    const action = (card: SpecDrivenMessageState) =>
      applySpecDrivenEvent(card, { event: 'tool_call', turn: 1, tool: 'read_file', status: 'done', summary: 'a.py' });

    let card = text(text(CARD, 'Reading '), 'the code.');
    expect(card.noteStart).toBeUndefined();

    // Two actions in a row and a note in two pieces: one note, starting where the first piece does.
    card = text(text(action(action(card)), 'Now the '), 'routes.');
    expect(card.text.slice(card.noteStart)).toBe('Now the routes.');

    card = text(action(card), 'Done.');
    expect(card.text.slice(card.noteStart)).toBe('Done.');
    expect(card.text).toBe('Reading the code.Now the routes.Done.');
  });

  it('an INCOMPLETE before any phase is an info notice, after a phase a warning', () => {
    const early = applySpecDrivenEvent(CARD, {
      event: 'error',
      code: 'INCOMPLETE',
      message: 'previous generation expired — rebuilding',
    });
    expect(early.status).toBe('running');
    expect(early.warnings[0].severity).toBe('info');

    const withPhase = applySpecDrivenEvent(CARD, {
      event: 'phase',
      phase: 'generate',
      message: '',
    });
    const late = applySpecDrivenEvent(withPhase, {
      event: 'error',
      code: 'INCOMPLETE',
      message: 'loop cut short',
    });
    expect(late.warnings[0].severity).toBe('warning');
  });

  it('labels the BESSER Bootstrapped steps instead of showing their raw names', () => {
    let card = applySpecDrivenEvent(CARD, { event: 'phase', phase: 'plan', message: '' });
    card = applySpecDrivenEvent(card, { event: 'phase', phase: 'build', message: '' });
    card = applySpecDrivenEvent(card, { event: 'phase', phase: 'check', message: '' });
    expect(card.phases.map((p) => p.label)).toEqual([
      'Planning the change',
      'Building the change',
      'Running the checks',
    ]);
  });

  it('a run the server stopped ends resumable whatever its cause (frames as the backend stores them)', () => {
    // Additive `cause` (S23): the card a shutdown or a lost worker leaves is the one a restart left before.
    const restart = { event: 'error', code: 'INTERNAL', message: 'stopped', resumeAvailable: true, sequence: 7 };
    const before = applySpecDrivenEvent(CARD, restart as SpecDrivenEvent);
    for (const cause of ['shutdown', 'worker_lost'] as const) {
      const next = applySpecDrivenEvent(CARD, { ...restart, cause } as SpecDrivenEvent);
      expect(next).toEqual(before);
      expect(next.status).toBe('error');
      expect(next.resumable).toBe(true);
    }
  });

  it('COST_CAP is silent (no notice, status unchanged)', () => {
    const next = applySpecDrivenEvent(CARD, {
      event: 'error',
      code: 'COST_CAP',
      message: 'Cost cap reached ($1.01 > $1.00)',
    });
    expect(next).toEqual(CARD);
  });

  it('pairs concurrent calls across phases and tolerates replay of either frame', () => {
    const start = { event: 'tool_call', turn: 1, tool: 'read_file', status: 'executing' } as const;
    const finish = { event: 'tool_finished', turn: 1, tool: 'read_file', status: 'error', callId: 'b' } as const;
    let card = applySpecDrivenEvent(CARD, { ...start, callId: 'a', detail: 'path=a.py' });
    card = applySpecDrivenEvent(card, { ...start, callId: 'b', detail: 'path=b.py' });
    card = applySpecDrivenEvent(card, { event: 'phase', phase: 'validate', message: 'Validating' });
    card = applySpecDrivenEvent(card, finish);
    card = applySpecDrivenEvent(card, finish);
    card = applySpecDrivenEvent(card, { ...start, callId: 'b' });
    card = applySpecDrivenEvent(card, { ...finish, callId: 'a', status: 'done' });
    expect(card.phases[0].toolCalls.map(c => [c.detail, c.status])).toEqual([
      ['path=a.py', 'done'], ['path=b.py', 'error'],
    ]);
    expect(card.phases[1].toolCalls).toEqual([]);
  });

  it('a tool_call before any phase gets an implicit Working phase', () => {
    const next = applySpecDrivenEvent(CARD, {
      event: 'tool_call',
      turn: 1,
      tool: 'write_file',
      status: 'executing',
    });
    expect(next.phases).toHaveLength(1);
    expect(next.phases[0].label).toBe('Working');
    expect(next.phases[0].toolCalls).toEqual([
      { turn: 1, tool: 'write_file', summary: undefined },
    ]);
  });

  it('keeps the tool_call detail (the target the card names)', () => {
    // The backend sends the target as `detail`; `summary` is never set, so
    // dropping `detail` left the card with bare tool names.
    const next = applySpecDrivenEvent(CARD, {
      event: 'tool_call',
      turn: 4,
      tool: 'write_file',
      status: 'executing',
      detail: 'path=frontend/src/App.jsx',
    });
    expect(next.phases[0].toolCalls[0].detail).toBe('path=frontend/src/App.jsx');
  });

  it('model_update swaps the header model and adds a visible step note', () => {
    const next = applySpecDrivenEvent(CARD, {
      event: 'model_update',
      model: 'qwen3-coder:30b',
      previousModel: 'claude-sonnet-4-6',
      reason: 'primary_unavailable',
    });
    expect(next.model).toBe('qwen3-coder:30b');
    const row = next.phases.find((p) => p.phase === 'model');
    expect(row?.label).toBe('Switched to qwen3-coder:30b');
    expect(row?.message).toBe('The primary model was unavailable.');
  });

  it('model_update explains the free model usage limit without claiming it is daily', () => {
    const next = applySpecDrivenEvent(CARD, {
      event: 'model_update',
      model: 'qwen3-coder:30b',
      previousModel: 'meituan/LongCat-2.0:free',
      reason: 'quota_exhausted',
    });
    const row = next.phases.find((p) => p.phase === 'model');
    expect(row?.message).toBe(
      "The free model's usage limit was reached, so the run continued on the fallback model.",
    );
    expect(row?.message).not.toMatch(/daily/i);
  });

  it('cost events: droppedEvents is kept as a running total and absent or 0 leaves the card untouched', () => {
    const cost = (extra: object = {}) =>
      ({ event: 'cost', usd: 0.1, turns: 1, elapsedSeconds: 2, ...extra }) as SpecDrivenEvent;
    // Older backend: no field at all.
    expect(applySpecDrivenEvent(CARD, cost()).droppedEvents).toBeUndefined();
    expect(applySpecDrivenEvent(CARD, cost({ droppedEvents: 0 })).droppedEvents).toBeUndefined();
    expect(applySpecDrivenEvent(CARD, cost({ droppedEvents: null })).droppedEvents).toBeUndefined();
    let card = applySpecDrivenEvent(CARD, cost({ droppedEvents: 3 }));
    expect(card.droppedEvents).toBe(3);
    // A later tick without the field (or a lower one) never erases what was skipped.
    card = applySpecDrivenEvent(card, cost());
    card = applySpecDrivenEvent(card, cost({ droppedEvents: 1 }));
    expect(card.droppedEvents).toBe(3);
    expect(applySpecDrivenEvent(card, cost({ droppedEvents: 7 })).droppedEvents).toBe(7);
  });

  it('cost events: lostEvents is a never-shrinking running total, and an older backend leaves it unset', () => {
    const cost = (extra: object = {}) =>
      ({ event: 'cost', usd: 0.1, turns: 1, elapsedSeconds: 2, ...extra }) as SpecDrivenEvent;
    expect(applySpecDrivenEvent(CARD, cost()).lostEvents).toBeUndefined();
    expect(applySpecDrivenEvent(CARD, cost({ lostEvents: 0 })).lostEvents).toBeUndefined();
    expect(applySpecDrivenEvent(CARD, cost({ lostEvents: null })).lostEvents).toBeUndefined();
    let card = applySpecDrivenEvent(CARD, cost({ lostEvents: 2, droppedEvents: 5 }));
    expect(card.lostEvents).toBe(2);
    expect(card.droppedEvents).toBe(5);
    card = applySpecDrivenEvent(card, cost());
    card = applySpecDrivenEvent(card, cost({ lostEvents: 1 }));
    expect(card.lostEvents).toBe(2);
    expect(applySpecDrivenEvent(card, cost({ lostEvents: 6 })).lostEvents).toBe(6);
  });

  it('a context-window stop ends as an incomplete result with the backend sentence, not as success or an error', () => {
    const reason = "The customization loop stopped before all requested changes were applied: the next request does not fit the model's 32k context window; use a model with a larger window.";
    let card = applySpecDrivenEvent(CARD, { event: 'error', code: 'INCOMPLETE', message: reason } as SpecDrivenEvent);
    card = applySpecDrivenEvent(card, {
      event: 'done', downloadUrl: '/spec-driven/download/' + 'a'.repeat(32), fileName: 'app.zip', isZip: true,
      recipe: {}, incomplete: true, incompleteReason: reason, outcome: 'completed_with_blockers',
    } as SpecDrivenEvent);
    expect(card.status).toBe('done');
    expect(card.incomplete).toBe(true);
    expect(card.incompleteReason).toBe(reason);
    expect(card.warnings.some(w => w.code === 'INCOMPLETE' && w.message === reason && w.severity !== 'error')).toBe(true);
    expect(card.warnings.some(w => w.severity === 'error')).toBe(false);
  });

  it('older backend: a done event without outcome or droppedEvents still finishes cleanly', () => {
    const card = applySpecDrivenEvent(CARD, {
      event: 'done', downloadUrl: '/spec-driven/download/' + 'a'.repeat(32), fileName: 'app.zip', isZip: true, recipe: {},
    } as SpecDrivenEvent);
    expect(card.status).toBe('done');
    expect(card.incomplete).toBe(false);
    expect(card.droppedEvents).toBeUndefined();
    expect(card.lostEvents).toBeUndefined();
  });

  it('an un-numbered step or error frame (a refused resume) leaves the card it is applied to unchanged except for its own notice', () => {
    const base = applySpecDrivenEvent(CARD, { event: 'phase', phase: 'select', message: 'Selecting' } as SpecDrivenEvent);
    const stepped = applySpecDrivenEvent(base, { event: 'step', phase: 'select', message: 'Resuming from the saved checkpoint' } as SpecDrivenEvent);
    expect(stepped.step?.message).toBe('Resuming from the saved checkpoint');
    expect(stepped.phases).toEqual(base.phases);
  });
});

describe('specDrivenSlice — global runStatus guard', () => {
  it('claimRunSlot / releaseRunSlot toggle runStatus', () => {
    let state = specDrivenReducer(INITIAL, claimRunSlot());
    expect(state.runStatus).toBe('running');
    state = specDrivenReducer(state, releaseRunSlot());
    expect(state.runStatus).toBe('idle');
  });

  it('a done event and resetRun release the slot', () => {
    let state = specDrivenReducer(INITIAL, claimRunSlot());
    state = specDrivenReducer(state, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: {
          event: 'done',
          downloadUrl: `/dl/${'a'.repeat(32)}`,
          fileName: 'x.zip',
          isZip: true,
          recipe: {},
        },
      }),
    );
    expect(state.runStatus).toBe('idle');

    state = specDrivenReducer(state, claimRunSlot());
    state = specDrivenReducer(state, resetRun());
    expect(state.runStatus).toBe('idle');
  });

  it('terminal errors release the slot, non-terminal warnings do not', () => {
    let state = specDrivenReducer(INITIAL, claimRunSlot());
    state = specDrivenReducer(state, liveRunStarted({ key: 'k1' }));
    const errorEvent = (code: 'COST_CAP' | 'TIMEOUT' | 'INCOMPLETE' | 'INTERNAL') =>
      liveRunEvent({ key: 'k1', event: { event: 'error', code, message: 'x' } });
    // Non-terminal warnings — stream continues, slot stays claimed.
    state = specDrivenReducer(state, errorEvent('COST_CAP'));
    expect(state.runStatus).toBe('running');
    state = specDrivenReducer(state, errorEvent('TIMEOUT'));
    expect(state.runStatus).toBe('running');
    state = specDrivenReducer(state, errorEvent('INCOMPLETE'));
    expect(state.runStatus).toBe('running');
    // Terminal error — slot released.
    state = specDrivenReducer(state, errorEvent('INTERNAL'));
    expect(state.runStatus).toBe('idle');
  });
});

describe('specDrivenSlice — live-run selectors and reads', () => {
  it('selectLiveSpecDrivenRun / selectHasLiveSpecDrivenRun reflect the runs map', () => {
    const empty = { specDriven: specDrivenReducer(undefined, { type: '@@init' }) };
    expect(selectHasLiveSpecDrivenRun(empty)).toBe(false);
    expect(selectLiveSpecDrivenRun(empty, 'k1')).toBeUndefined();

    const withRun = {
      specDriven: specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' })),
    };
    expect(selectHasLiveSpecDrivenRun(withRun)).toBe(true);
    expect(selectLiveSpecDrivenRun(withRun, 'k1')?.status).toBe('running');
  });

  it('readLiveSpecDrivenRun reads the live store state, null once ended', () => {
    const store = makeStore();
    store.dispatch(liveRunStarted({ key: 'k1' }));
    expect(store.dispatch(readLiveSpecDrivenRun('k1'))).not.toBeNull();
    store.dispatch(liveRunEnded({ key: 'k1' }));
    expect(store.dispatch(readLiveSpecDrivenRun('k1'))).toBeNull();
  });
});

describe('specDrivenSlice — atomic thunks', () => {
  it('consumePendingTrigger returns the trigger once and null afterwards', () => {
    const store = makeStore();
    store.dispatch(openByokDialog(PENDING));

    const first = store.dispatch(consumePendingTrigger());
    expect(first).toEqual(PENDING);
    expect(store.getState().specDriven.pendingTrigger).toBeNull();

    // Second consumer (the other mounted hook instance) gets nothing.
    const second = store.dispatch(consumePendingTrigger());
    expect(second).toBeNull();
  });

  it('consumePendingTrigger returns null while a run is active and keeps the trigger', () => {
    const store = makeStore();
    store.dispatch(openByokDialog(PENDING));
    store.dispatch(claimRunSlot());

    expect(store.dispatch(consumePendingTrigger())).toBeNull();
    // Trigger remains pending for after the active run finishes.
    expect(store.getState().specDriven.pendingTrigger).toEqual(PENDING);
  });

  it('tryClaimRunSlot claims exactly once until released', () => {
    const store = makeStore();
    expect(store.dispatch(tryClaimRunSlot())).toBe(true);
    expect(store.dispatch(tryClaimRunSlot())).toBe(false);
    expect(store.dispatch(isSpecDrivenRunActive())).toBe(true);
    store.dispatch(releaseRunSlot());
    expect(store.dispatch(isSpecDrivenRunActive())).toBe(false);
    expect(store.dispatch(tryClaimRunSlot())).toBe(true);
  });

  it('a preparing slot is busy for every other claimer until it runs or is released', () => {
    const store = makeStore();
    store.dispatch(openByokDialog(PENDING));
    expect(store.dispatch(tryClaimRunSlot('preparing'))).toBe(true);
    expect(store.getState().specDriven.runStatus).toBe('preparing');
    expect(store.dispatch(isSpecDrivenRunActive())).toBe(true);
    expect(store.dispatch(tryClaimRunSlot('preparing'))).toBe(false);
    expect(store.dispatch(tryClaimRunSlot())).toBe(false);
    expect(store.dispatch(consumePendingTrigger())).toBeNull();
    store.dispatch(claimRunSlot());
    expect(store.getState().specDriven.runStatus).toBe('running');
    store.dispatch(releaseRunSlot());
    expect(store.dispatch(tryClaimRunSlot('preparing'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/*  extractVerification — the three states a blocker count collapses   */
/* ------------------------------------------------------------------ */

describe('extractVerification', () => {
  const BASE_CARD = {
    phases: [],
    warnings: [],
    text: '',
    status: 'running' as const,
  };
  const ITEM = {
    kind: 'ocl_constraint',
    id: 'noDoubleBooking',
    what: "OCL invariant 'noDoubleBooking' on Booking",
    why: 'the OCL converter rejected it, so it never reached the generated code',
  };

  it('returns undefined when the report is absent or says nothing', () => {
    expect(extractVerification(undefined)).toBeUndefined();
    expect(extractVerification(null)).toBeUndefined();
    expect(extractVerification('nope')).toBeUndefined();
    expect(
      extractVerification({
        verified: [],
        notVerified: [],
        shippedUnenforced: [],
        counts: { verified: 0, notVerified: 0, shippedUnenforced: 0 },
      }),
    ).toBeUndefined();
  });

  it('keeps the true totals from counts, not the capped list lengths', () => {
    const report = extractVerification({
      verified: [],
      notVerified: [],
      shippedUnenforced: [ITEM],
      counts: { verified: 11, notVerified: 4, shippedUnenforced: 23 },
    });
    expect(report?.counts).toEqual({
      verified: 11,
      notVerified: 4,
      shippedUnenforced: 23,
    });
    expect(report?.shippedUnenforced).toHaveLength(1);
  });

  it('keeps what was only found in the code apart from what was run', () => {
    const cited = {
      kind: 'requirement',
      id: 'R3',
      what: 'an order total is never negative',
      how: 'implementation cited and re-checked against the delivered source: backend/app/orders.py:42',
    };
    const report = extractVerification({
      verified: [],
      foundInCode: [cited],
      notVerified: [],
      shippedUnenforced: [],
      counts: { verified: 0, foundInCode: 6, notVerified: 0, shippedUnenforced: 0 },
    });
    expect(report?.foundInCode).toEqual([{ ...cited, why: undefined }]);
    expect(report?.counts.foundInCode).toBe(6);
    expect(report?.verified).toEqual([]);
  });

  it('leaves the found-in-code state out for a backend that does not send it', () => {
    // That backend still lists source citations under verified.
    const report = extractVerification({
      verified: [ITEM],
      counts: { verified: 1 },
    });
    expect(report).toBeDefined();
    expect(report).not.toHaveProperty('foundInCode');
    expect(report?.counts).not.toHaveProperty('foundInCode');
  });

  it('clamps a count UP to its own list length rather than under-reporting', () => {
    const report = extractVerification({
      shippedUnenforced: [ITEM, { ...ITEM, id: 'other' }],
      counts: { shippedUnenforced: 0 },
    });
    expect(report?.counts.shippedUnenforced).toBe(2);
  });

  it('drops items with nothing to say and normalises an unknown kind', () => {
    const report = extractVerification({
      notVerified: [
        { kind: 'requirement', id: 'R1', what: '   ' },
        { kind: 'not_a_kind', id: 'R2', what: 'a thing', why: '  ' },
        'garbage',
      ],
      counts: { notVerified: 2 },
    });
    expect(report?.notVerified).toEqual([
      { kind: 'check', id: 'R2', what: 'a thing', how: undefined, why: undefined },
    ]);
  });

  it('lands on the card when the done event carries it', () => {
    const card = applySpecDrivenEvent(BASE_CARD, {
      event: 'done',
      runId: 'c'.repeat(32),
      downloadUrl: '/besser_api/spec-driven/download/' + 'c'.repeat(32),
      fileName: 'app.zip',
      isZip: true,
      recipe: {},
      blockerCount: 21,
      verification: {
        verified: [],
        notVerified: [],
        shippedUnenforced: [ITEM],
        counts: { verified: 9, notVerified: 3, shippedUnenforced: 2 },
      },
    } as unknown as SpecDrivenEvent);
    expect(card.verification?.counts.shippedUnenforced).toBe(2);
    expect(card.verification?.shippedUnenforced[0].id).toBe('noDoubleBooking');
  });

  it('leaves the card untouched for an older backend that sends no report', () => {
    const card = applySpecDrivenEvent(BASE_CARD, {
      event: 'done',
      runId: 'd'.repeat(32),
      downloadUrl: '/besser_api/spec-driven/download/' + 'd'.repeat(32),
      fileName: 'app.zip',
      isZip: true,
      recipe: {},
    } as unknown as SpecDrivenEvent);
    expect(card.verification).toBeUndefined();
    expect(card.status).toBe('done');
  });
});

describe('specDrivenSlice — what a run changed', () => {
  const CARD = { phases: [], warnings: [], text: '', status: 'running' as const };
  const DONE = {
    event: 'done',
    runId: 'a'.repeat(32),
    downloadUrl: `/besser_api/spec-driven/download/${'a'.repeat(32)}`,
    fileName: 'app.zip',
    isZip: true,
    recipe: {},
  } as const;

  it('carries an update run\'s model and code changes onto the card', () => {
    const card = applySpecDrivenEvent(CARD, {
      ...DONE,
      mode: 'modify',
      changedFiles: ['backend/main_api.py', 'frontend/src/App.tsx'],
      changedFileCount: 2,
      modelChanges: ['Added class Review'],
    });
    expect(card).toMatchObject({
      runMode: 'modify',
      changedFiles: ['backend/main_api.py', 'frontend/src/App.tsx'],
      changedFileCount: 2,
      modelChanges: ['Added class Review'],
    });
  });

  it('leaves the fields unset for an older backend that does not send them', () => {
    const card = applySpecDrivenEvent(CARD, DONE);
    expect(card.runMode).toBeUndefined();
    expect(card.changedFiles).toBeUndefined();
  });
});

describe('a done event that tells findings not confirmed and missing evidence apart', () => {
  const finish = (fields: Record<string, unknown>) => {
    let state = specDrivenReducer(INITIAL, liveRunStarted({ key: 'k1' }));
    state = specDrivenReducer(
      state,
      liveRunEvent({
        key: 'k1',
        event: {
          event: 'done',
          runId: 'a'.repeat(32),
          downloadUrl: `/besser_api/spec-driven/download/${'a'.repeat(32)}`,
          fileName: 'app.zip',
          isZip: true,
          recipe: {},
          incomplete: false,
          blockerCount: 2,
          ...fields,
        } as SpecDrivenEvent,
      }),
    );
    return state.runs.k1;
  };

  it('keeps the count not confirmed, whether the run is not verified, and why', () => {
    const card = finish({
      notConfirmedCount: 1,
      unresolvedBlockerCount: 0,
      unverified: true,
      unverifiedReason: ' The app was generated, but its frontend was never built or type-checked (the build did not run). ',
    });
    expect(card).toMatchObject({
      notConfirmedCount: 1,
      unresolvedBlockerCount: 0,
      unverified: true,
      unverifiedReason: 'The app was generated, but its frontend was never built or type-checked (the build did not run).',
    });
  });

  it('adds nothing for an older backend', () => {
    const card = finish({});
    for (const key of ['notConfirmedCount', 'unresolvedBlockerCount', 'unverified', 'unverifiedReason', 'checksOff']) {
      expect(card).not.toHaveProperty(key);
    }
  });

  it('reads the checks switched off on the server from their one field name', () => {
    expect(finish({ [CHECKS_OFF_FIELD]: ['build', ' requirements ', '', 3] }).checksOff).toEqual([
      'build',
      'requirements',
    ]);
    expect(finish({ [CHECKS_OFF_FIELD]: [] })).not.toHaveProperty('checksOff');
  });
});
