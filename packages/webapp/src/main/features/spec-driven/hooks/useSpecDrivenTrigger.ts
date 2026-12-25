/**
 * useSpecDrivenTrigger
 *
 * Handles the `trigger_smart_generator` action emitted by the modeling
 * agent (see `handlers/smart_generation_handler.py` in modeling-agent).
 *
 * Flow:
 *   1. Modeling agent emits `trigger_smart_generator` via WebSocket.
 *   2. `useAssistantLogic.handleAction` hands the payload to
 *      `useSpecDrivenTrigger().handleTrigger(payload)` (fire-and-forget —
 *      the run is long and must not block the action queue).
 *   3. If sessionStorage has no BYOK key, `openByokDialog` stashes the
 *      payload in Redux; the modal fires `handleTrigger` again after
 *      the user saves a key.
 *   4. Fetches `/besser_api/spec-driven/generate` with the project payload,
 *      instructions, provider, and BYOK key.
 *   5. Appends ONE stub card message to the shared assistant chat
 *      (carrying a client-generated `liveKey`), then dispatches EVERY
 *      SSE event into the Redux spec-driven slice (`liveRunEvent`,
 *      keyed by `liveKey`). The run card subscribes to the slice entry
 *      directly (see `LiveSpecDrivenCard`), so live progress re-renders
 *      by construction — independent of which assistant surface is
 *      mounted, remounts mid-run, or owns this hook instance. If the
 *      card message disappears mid-run (New Chat on another surface, a
 *      project-switch race), the next event UPSERTS it back instead of
 *      silently no-oping.
 *   6. At the run's terminal point (`done`, terminal error, abort,
 *      stream cut) the final card state is snapshotted from the slice
 *      INTO the chat message and the slice entry is removed — history
 *      and the sessionStorage conversation persistence therefore work
 *      exactly as before (running cards stay excluded from persistence).
 *   7. `COST_CAP`, `TIMEOUT`, and `INCOMPLETE` are non-terminal
 *      warnings — they annotate the stream but wait for the `done`
 *      event. `COST_CAP` / `TIMEOUT` only ever arrive at the very end
 *      of a run, so they additionally arm a failsafe timeout in case
 *      the backend never sends `done`. `INCOMPLETE` can arrive mid-run
 *      (e.g. the base-expired "rebuilding from scratch" notice at the
 *      START of a modify run), so it must NOT arm the failsafe — that
 *      would kill legitimate rebuilds 45s in.
 *
 * Concurrency: only ONE spec-driven run is allowed at a time — GLOBALLY,
 * across all mounted hook instances (AssistantWidget and
 * AssistantWorkspaceDrawer both mount one). The per-instance
 * `isRunningRef` is backed by `specDriven.runStatus` in the store,
 * claimed/consumed synchronously via the `tryClaimRunSlot` /
 * `consumePendingTrigger` thunks. A second `handleTrigger` call while a
 * run is active appends a warning message and returns without starting
 * anything.
 *
 * Non-goals:
 *   - The hook never touches the WebSocket, the modeling agent, or any
 *     modeling state. It only appends messages and consumes the SSE.
 *   - The BYOK key is read on demand from sessionStorage. It is never
 *     stored in any React state or Redux action payload.
 */

import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import i18n from '../../../shared/i18n';
import { track, type SpecRunStopReason, type SpecRunTier } from '../../../shared/services/analytics/events';
import { catalogModelIds, runProperties, trackRunFinished, type RunAnalytics, type RunFinishDetails } from '../runAnalytics';

import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { cancelSpecDrivenRun, wasSpecDrivenRunCancelAccepted } from '../../../shared/api/specDriven';
import type { BesserProject } from '../../../shared/types/project';
import { buildProjectPayloadForBackend } from '../../../shared/utils/projectExportUtils';
import { isTraceabilityEnabled, projectRequirements, traceActorName } from '../../../shared/traceability/traceStore';
import { addPlannedDiagram } from '../plannedArchitecture';
import { newRunTraceState, noteRunEvent, recordRunInTrace, type RunTraceState } from '../runTrace';
import { getProjectGitHubLink, modelContentFingerprint, modelFingerprint } from '../../../shared/services/storage/projectGitHubLink';
import { recordProjectRunRequest, recordRunSeedModel, withoutPlannedDiagrams } from '../../../shared/services/storage/specDrivenRunRecords';
import {
  SseHttpError,
  SseStallError,
} from '../../../shared/api/sseClient';

import {
  claimRunSlot,
  consumePendingTrigger,
  extractSpecDrivenRunId,
  isSpecDrivenRunActive,
  isValidSpecDrivenPhase,
  liveRunEnded,
  liveRunEvent,
  liveRunStarted,
  openByokDialog,
  readLiveSpecDrivenRun,
  releaseRunSlot,
  resetRun,
  setApiKeyPresent,
  setLastRunForProject,
  tryClaimRunSlot,
  unresolvedBlockerCount,
} from '../state/specDrivenSlice';
import { resolveLinkedRepoBase, type LinkedRepoBase } from '../linkedRepoBase';
import { loadProjectThunk } from '../../../app/store/workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  claimSpecDrivenProjectRun,
  claimSpecDrivenRunOwnership,
  clearActiveSpecDrivenRun,
  readActiveSpecDrivenRun,
  readProjectLastRun,
  writeActiveSpecDrivenRun,
  writeProjectLastRun,
} from '../storage';
import {
  clearLlmKey,
  isLlmProviderId,
  readFreeTierModel,
  readFreeTierSelected,
  readLlmBudget,
  writeFreeTierSelected,
} from '../../../shared/services/llmKeyStorage';
import {
  followSpecDrivenRun,
  startSpecDrivenRun,
  type SpecDrivenRunHandle,
  type StartSpecDrivenRunParams,
} from '../services/specDrivenSseClient';
import {
  archiveTtlSeconds,
  getSpecDrivenConfig,
  peekServerSpecDrivenConfig,
  resolveFreeRunModel,
} from '../../../shared/services/specDrivenConfig';
import { resolveRunMode } from '../runModeDecision';
import { readRunTier } from '../generationKey';
import { announceRunFinished } from '../runFinishNotice';
import { announceRunSucceeded } from '../runSucceeded';
import type { RunModeDecision } from '../runModeDecision';
import { isPilotSession } from '@/main/shared/services/telemetry/pilotTelemetry';
import type {
  SpecDrivenEvent,
  SpecDrivenMessageState,
  SpecDrivenMode,
  SpecDrivenProvider,
  TriggerSpecDrivenPayload,
} from '../types';

// Longest we're willing to wait after a COST_CAP or TIMEOUT warning
// before we give up on the backend sending a `done` event and
// finalise the run ourselves. 45 seconds gives the orchestrator plenty
// of time to write its recipe file and zip the output even on a slow
// disk, while still freeing the user promptly if the backend hangs.
const COST_TIMEOUT_FAILSAFE_MS = 45_000;

// Incremental modify window used when the server's
// `download_ttl_seconds` is unavailable. Mirrors the backend default
// (BESSER_LLM_DOWNLOAD_TTL_SECONDS = 1800s / 30 min): after this the
// backend has garbage-collected the run's output, so a rebuild is forced.
const DEFAULT_DOWNLOAD_TTL_SECONDS = 1800;

const isNonTerminalErrorEvent = (event: SpecDrivenEvent): boolean =>
  event.event === 'error' &&
  (event.code === 'COST_CAP' ||
    event.code === 'TIMEOUT' ||
    event.code === 'INCOMPLETE');

const createMessageId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `smart-gen-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

// Initial stub state for a fresh spec-driven run card. The chat message
// carries only this stub (plus the `liveKey` linking it to the Redux
// slice entry); the LIVE state the card renders is owned by
// `specDriven.runs[liveKey]` and updated on every SSE event.
const emptyCard = (liveKey: string): SpecDrivenMessageState => ({
  liveKey,
  phases: [],
  warnings: [],
  text: '',
  status: 'running',
});

/**
 * The request of this page's latest run, kept in memory only, so an
 * interrupted run can be resumed: the server accepts a resume only with the
 * run's own instructions and model, which the editor does not store.
 */
let resumableRun: { runId: string; projectId: string; params: StartSpecDrivenRunParams } | null = null;

/** What this page's latest run was asked, kept in memory only: a run that failed can be sent again exactly. */
let latestRequest: { messageId: string; projectId: string; payload: TriggerSpecDrivenPayload } | null = null;

/** The request behind the run card `messageId`, while this page still has it. */
export const requestOfRunCard = (messageId: string, projectId: string | undefined): TriggerSpecDrivenPayload | undefined =>
  latestRequest?.messageId === messageId && latestRequest.projectId === projectId ? latestRequest.payload : undefined;

/** Whether this page can resume run `runId` (its card must also say the server kept it). */
export const canResumeSpecDrivenRun = (runId: string | undefined): boolean =>
  !!runId && resumableRun?.runId === runId;

/**
 * Whether the user's Stop ended the run, so its output is partial: the server
 * says so on `done`; an older server only tells by this tab's accepted stop
 * request together with an incomplete result.
 */
export function wasStoppedByUser(event: Extract<SpecDrivenEvent, { event: 'done' }>, runId: string | undefined): boolean {
  if (typeof event.cancelled === 'boolean') return event.cancelled && event.reason !== 'abandoned';
  return !!runId && wasSpecDrivenRunCancelAccepted(runId) && event.incomplete === true;
}

/** The tier and provider this tab runs on now: for a run reattached after a reload, the best guess. */
function currentRunTier(): { tier: SpecRunTier; provider: string } {
  const choice = readRunTier(false);
  if (choice.tier === 'sponsored') return { tier: 'sponsored', provider: 'sponsored' };
  if (choice.tier === 'free') return { tier: 'free', provider: 'free' };
  return { tier: 'own_key', provider: choice.tier === 'own_key' ? choice.key.provider : 'unknown' };
}

/**
 * Terminal outcome of a spec-driven run, reported exactly once per run
 * via `onRunFinished` — used by the assistant orchestrator to close
 * the agent loop (`generator_result` frontend event).
 */
export interface SpecDrivenRunResult {
  ok: boolean;
  runId?: string;
  errorCode?: string;
  fileName?: string;
  costUsd?: number;
  generatorUsed?: string;
  /** What the run did, from its done event: "modify" when it edited an existing app. */
  mode?: 'create' | 'modify';
  /** Set on a successful run that was nonetheless cut short — the output
   * may be missing requested changes. Carried so the modeling agent can
   * report the outcome honestly instead of an unqualified success. */
  incomplete?: boolean;
  incompleteReason?: string;
  /** The user's Stop ended the run (see `wasStoppedByUser`). */
  stoppedByUser?: boolean;
  /** Unresolved blocker-severity issues left by a run whose loop
   * COMPLETED (0 / undefined for genuinely cut-short runs). Lets the
   * agent report "finished with N unresolved issues" instead of the
   * misleading "stopped early". */
  blockerCount?: number;
  /** From the done event, absent from older backends: findings not confirmed
   * (counted in a complete run's `blockerCount`), and whether a whole class of
   * checks left no evidence, with the sentence that says which. */
  notConfirmedCount?: number;
  /** The backend's real unresolved blockers, on every run; absent from older backends. */
  unresolvedBlockerCount?: number;
  unverified?: boolean;
  unverifiedReason?: string;
  /** TRUE totals from the done event's verification report — what the run
   * ran, only found in the code, could not verify, and delivered UNENFORCED.
   * `blockerCount` is the same evidence collapsed to one number;
   * `shippedUnenforced` is the one the agent must not round off to "success". */
  verificationCounts?: {
    verified: number;
    /** Absent when the backend does not report this state. */
    foundInCode?: number;
    notVerified: number;
    shippedUnenforced: number;
    /** Test workflows that ran and failed; absent when the backend does not report them. */
    failed?: number;
  };
}

/** What the run built, in the backend's words, when that is not a web app (a library, a bot, a command line tool). */
const nonWebProduct = (recipe?: Record<string, unknown>): string | undefined => {
  const target = recipe?.target as { kind?: unknown; description?: unknown } | null | undefined;
  if (!target || target.kind === 'web_app' || typeof target.description !== 'string') return undefined;
  return target.description.trim() || undefined;
};

/**
 * The backend's own sentence from a rejected run start (FastAPI `{"detail": "..."}`,
 * e.g. the 422 for an Idempotency-Key reused with a different request), or
 * undefined when the error is not an HTTP answer or carries no readable detail.
 */
function httpErrorDetail(err: unknown): string | undefined {
  if (!(err instanceof SseHttpError)) return undefined;
  try {
    const detail = (JSON.parse(err.body) as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.trim()) return detail.trim();
    if (Array.isArray(detail)) {
      const msgs = detail.map((d) => (d as { msg?: unknown })?.msg).filter((m): m is string => typeof m === 'string');
      if (msgs.length) return msgs.join('; ');
    }
  } catch {
    /* not JSON: fall back to the generic message */
  }
  return undefined;
}

export interface UseSpecDrivenTriggerOptions {
  currentProjectRef: React.MutableRefObject<BesserProject | null | undefined>;
  setMessages: React.Dispatch<React.SetStateAction<ChatKitMessage[]>>;
  setIsGenerating: React.Dispatch<React.SetStateAction<boolean>>;
  /**
   * Invoked EXACTLY ONCE per run at its terminal point: after the
   * download attempt on `done` (ok = download success), on a terminal
   * error event, or on user abort (errorCode 'CANCELLED').
   */
  onRunFinished?: (result: SpecDrivenRunResult) => void;
}

export interface UseSpecDrivenTriggerReturn {
  handleTrigger: (payload: TriggerSpecDrivenPayload) => Promise<void>;
  abortActive: () => void;
  /** Stop the run because its project is left; its end is shown when the project is opened again. */
  leaveActive: () => void;
  /** Resume an interrupted run this page started; offered when `canResumeSpecDrivenRun`. */
  resumeRun: (runId: string) => void;
  /** Follow a run whose card says `connectionLost`. */
  reconnectRun: (runId: string) => void;
}

export function useSpecDrivenTrigger(
  options: UseSpecDrivenTriggerOptions,
): UseSpecDrivenTriggerReturn {
  const dispatch = useAppDispatch();
  const { currentProjectRef, setMessages, setIsGenerating } = options;

  // Exactly one spec-driven run is allowed at a time. We guard against
  // accidental double-triggers (two rapid agent actions, double-save in
  // the BYOK modal, etc.).
  const isRunningRef = useRef(false);
  const abortRef = useRef<(() => void) | null>(null);
  // Set to `true` by `abortActive`; read by `handleSseEvent` to skip
  // expensive follow-up work (download fetch) after the user has
  // asked to stop. Can't use isRunningRef for this because that's
  // flipped to false by the finally block *after* the for-await loop
  // exits, not mid-event.
  const abortRequestedRef = useRef(false);

  // Timeout handle for the COST_CAP/TIMEOUT failsafe. Cleared when
  // the `done` event finally arrives, or when the stream finishes
  // naturally, or on abort.
  const failsafeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- onRunFinished bookkeeping ----
  // The callback is kept in a ref so an inline arrow passed by the
  // caller doesn't thrash the useCallback dep chains below.
  const onRunFinishedRef = useRef(options.onRunFinished);
  onRunFinishedRef.current = options.onRunFinished;
  // `true` until a run starts, then flipped back to `true` at the first
  // terminal report — guaranteeing exactly-once semantics even when
  // overlapping terminal paths fire (e.g. abortActive + AbortError catch).
  const runFinishedReportedRef = useRef(true);
  // Latest runId / cost observed on the stream, for terminal reports.
  const currentRunIdRef = useRef<string | undefined>(undefined);
  const lastCostRef = useRef<number | undefined>(undefined);
  /** What the project trace records of the run under way (see `runTrace.ts`). */
  const runTraceRef = useRef<RunTraceState>(newRunTraceState());
  const activeRunStartedAtRef = useRef<number>(0);
  const lastSequenceRef = useRef<number>(0);
  // The active run's live key + card message id, so `abortActive` can
  // finalize the card immediately (a hung stream may never surface the
  // AbortError that would otherwise drive the finalize path).
  const activeCardRef = useRef<{ liveKey: string; streamingId: string } | null>(
    null,
  );

  // The run's analytics set-up, for its one terminal event.
  const runAnalyticsRef = useRef<RunAnalytics | null>(null);
  // The run's project name, for the finish notification.
  const runProjectNameRef = useRef<string | undefined>(undefined);

  const reportRunFinished = useCallback((result: SpecDrivenRunResult, details?: RunFinishDetails) => {
    if (runFinishedReportedRef.current) return;
    runFinishedReportedRef.current = true;
    trackRunFinished(runAnalyticsRef.current, result, details);
    runAnalyticsRef.current = null;
    // A run the user stopped needs no announcement.
    if (result.errorCode !== 'CANCELLED' && !result.stoppedByUser) {
      announceRunFinished(
        runProjectNameRef.current,
        !result.ok
          ? 'failed'
          : result.incomplete
            ? 'incomplete'
            : (result.unresolvedBlockerCount ?? 0) > 0
              ? 'unresolved'
              : 'success',
      );
    }
    try {
      onRunFinishedRef.current?.(result);
    } catch (err) {
      console.error('[useSpecDrivenTrigger] onRunFinished callback failed', err);
    }
  }, []);

  // Track mount state — used ONLY to skip the per-surface
  // `setIsGenerating` after unmount. The run itself deliberately keeps
  // streaming past an unmount: all its state lives outside React (the
  // Redux slice + the shared conversation store), so the card keeps
  // updating and the run finalizes correctly even if the owning surface
  // unmounts or remounts mid-run.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const pendingTrigger = useAppSelector((s) => s.specDriven.pendingTrigger);
  const apiKeyInStore = useAppSelector((s) => s.specDriven.apiKeyInStore);
  const byokDialogOpen = useAppSelector((s) => s.specDriven.byokDialogOpen);

  const appendAssistantMessage = useCallback(
    (content: string, extras?: Partial<ChatKitMessage>): string => {
      const id = createMessageId();
      setMessages((prev) => [
        ...prev,
        {
          id,
          role: 'assistant',
          content,
          createdAt: new Date(),
          ...extras,
        } as ChatKitMessage,
      ]);
      return id;
    },
    [setMessages],
  );

  /**
   * Write `card` into the run's chat message — updating it in place when
   * the message exists, and RECREATING it when it doesn't (upsert), so
   * run state stays visible even if something removed the card message
   * from the conversation in between.
   */
  const upsertCardMessage = useCallback(
    (
      messageId: string,
      card: SpecDrivenMessageState,
      opts: { stopStreaming?: boolean } = {},
    ) => {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === messageId);
        if (idx === -1) {
          return [
            ...prev,
            {
              id: messageId,
              role: 'assistant',
              content: '',
              createdAt: new Date(),
              isStreaming: opts.stopStreaming ? false : true,
              specDriven: card,
            } as ChatKitMessage,
          ];
        }
        const current = prev[idx];
        const updated: ChatKitMessage = {
          ...current,
          specDriven: card,
          isStreaming: opts.stopStreaming ? false : current.isStreaming,
        };
        return [...prev.slice(0, idx), updated, ...prev.slice(idx + 1)];
      });
    },
    [setMessages],
  );

  /**
   * Upsert path for live events: make sure the run's card message exists
   * in the conversation. If something removed it mid-run (New Chat fired
   * from a surface that doesn't own this run, a project-switch race),
   * recreate the stub — the card itself renders from the Redux slice, so
   * a recreated stub immediately shows the full live state again.
   */
  const ensureCardMessage = useCallback(
    (messageId: string, liveKey: string) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === messageId)) return prev;
        return [
          ...prev,
          {
            id: messageId,
            role: 'assistant',
            content: '',
            createdAt: new Date(),
            isStreaming: true,
            specDriven: emptyCard(liveKey),
          } as ChatKitMessage,
        ];
      });
    },
    [setMessages],
  );

  const appendErrorToChat = useCallback(
    (content: string) => {
      appendAssistantMessage(content, { isError: true });
    },
    [appendAssistantMessage],
  );

  const clearFailsafeTimer = useCallback(() => {
    if (failsafeTimerRef.current !== null) {
      clearTimeout(failsafeTimerRef.current);
      failsafeTimerRef.current = null;
    }
  }, []);

  /**
   * Tell the BACKEND to stop the live run so the user's BYOK budget stops
   * accruing server-side. The local `abort()` only closes the browser's SSE
   * reader — without this POST the orchestrator keeps running (and billing)
   * until it finishes on its own, orphaning the run. Fire-and-forget,
   * best-effort: cancellation must never throw into a teardown path.
   *
   * Only ever called with THIS session's own runId (`currentRunIdRef`), so a
   * run owned by another tab / user is never cancelled. A keepalive fetch,
   * which outlives the page on unload and, unlike `navigator.sendBeacon`,
   * carries the run principal header.
   */
  const cancelRunOnServer = useCallback(
    (runId: string | undefined) => {
      if (!runId) return;
      cancelSpecDrivenRun(runId);
    },
    [],
  );

  // Page unload (tab close, refresh, navigating away from the editor) would
  // otherwise ORPHAN a running Spec-Driven generation on the server — it keeps
  // running and billing the user's key with no one watching. Signal the backend
  // to cancel with a keepalive fetch (a normal fetch is aborted when the
  // document tears down). Guarded on THIS session's own active run, so another
  // run is never touched.
  // IMPORTANT: we deliberately do NOT auto-cancel a running generation on
  // pagehide/beforeunload. Those events fire on a plain REFRESH — which is
  // exactly what a user does after a transient "network error" — and cannot
  // be told apart from a genuine tab close, so cancelling here would destroy
  // healthy in-progress runs on refresh. On the free tier
  // there is no key/billing to protect, so the orphan-billing rationale does
  // not apply at all; an abandoned run simply completes (bounded by the cost
  // cap). Explicit cancels (the Stop button and New Chat -> abortActive) still
  // stop a run on real user intent. Durable replay now reattaches after a refresh.
  void cancelRunOnServer;  // retained for the explicit-cancel paths

  /**
   * Terminal point for a run's LIVE state. Reads the final card from the
   * Redux slice, removes the slice entry, and writes the snapshot INTO
   * the chat message (upserting if the message is gone) with streaming
   * flipped off and the `liveKey` dropped — so history and the
   * sessionStorage conversation persistence work on the plain message
   * exactly as before (running cards stay excluded from persistence;
   * the finalized snapshot is persisted).
   *
   * Idempotent: the first caller wins; once the slice entry is gone
   * every later call is a no-op. `statusIfRunning` maps a card that is
   * still 'running' at finalize time (user abort, stream cut, failsafe)
   * to its terminal status; `done`/`error` statuses set by the event
   * reducer are never overwritten. Returns whether this call ended the run.
   */
  const finalizeLiveRun = useCallback(
    (
      liveKey: string,
      messageId: string,
      opts: { statusIfRunning?: 'done' | 'error'; finishedAt?: number; stoppedByUser?: boolean; connectionLost?: boolean } = {},
    ): boolean => {
      const live = dispatch(readLiveSpecDrivenRun(liveKey));
      if (!live) return false;
      dispatch(liveRunEnded({ key: liveKey }));
      const snapshot: SpecDrivenMessageState = {
        ...live,
        ...(opts.finishedAt ? { finishedAt: opts.finishedAt } : {}),
        ...(opts.stoppedByUser ? { stoppedByUser: true } : {}),
        ...(opts.connectionLost ? { connectionLost: true } : {}),
        liveKey: undefined,
        status:
          live.status === 'running'
            ? (opts.statusIfRunning ?? 'done')
            : live.status,
      };
      upsertCardMessage(messageId, snapshot, { stopStreaming: true });
      return true;
    },
    [dispatch, upsertCardMessage],
  );

  /**
   * Process one SSE event. STATE FIRST: every event is dispatched into
   * the Redux slice (`liveRunEvent` — the single write path for what the
   * run card renders), and the card message is upserted so the live card
   * always has a home in the chat. The switch below then performs the
   * per-event SIDE EFFECTS only (refs, toasts, terminal chat messages,
   * the run-outcome report, the failsafe timer).
   */
  const handleSseEvent = useCallback(
    async (
      event: SpecDrivenEvent,
      run: { liveKey: string; streamingId: string; projectId: string; mode?: SpecDrivenMode },
    ): Promise<void> => {
      if (abortRequestedRef.current) return;
      // A finalized run accepts no more events: once its slice entry is
      // gone (failsafe fired, user aborted) the message already holds
      // the terminal snapshot — never resurrect it. This drop is silent
      // by design for the finalized case, but it must IDENTIFY itself:
      // if it ever fires for a run the user still sees as live, every
      // subsequent event vanishes here and the card freezes with no
      // signal — exactly the failure mode a Report-issue console log
      // needs to name.
      if (!dispatch(readLiveSpecDrivenRun(run.liveKey))) {
        console.error(
          '[useSpecDrivenTrigger] dropping SSE event — no live slice entry for this run key',
          { liveKey: run.liveKey, event: event.event, runId: currentRunIdRef.current },
        );
        return;
      }

      // STATE FIRST — and never let one bad event kill a long stream: a
      // reducer throw would propagate out of the for-await loop and error
      // the whole run. Log it loudly instead (the slice state
      // is unchanged on a reducer throw, so skipping is safe) and keep
      // consuming.
      try {
        dispatch(liveRunEvent({ key: run.liveKey, event }));
        ensureCardMessage(run.streamingId, run.liveKey);
      } catch (applyError) {
        console.error(
          '[useSpecDrivenTrigger] failed to apply SSE event to the live run card',
          { liveKey: run.liveKey, event: event.event, runId: currentRunIdRef.current },
          applyError,
        );
        return;
      }

      if (event.event === 'start') currentRunIdRef.current = event.runId;
      noteRunEvent(runTraceRef.current, event);
      // A run that ended is recorded in the project trace: from the trace its `done` event carries, else from
      // what its stream said. A warning (COST_CAP, TIMEOUT, INCOMPLETE) is not an end.
      if (event.event === 'done' || (event.event === 'error' && !['COST_CAP', 'TIMEOUT', 'INCOMPLETE'].includes(event.code))) {
        const endedRunId =
          (event.event === 'done' ? event.runId || extractSpecDrivenRunId(event.downloadUrl) : undefined) ||
          currentRunIdRef.current;
        if (endedRunId && run.projectId) {
          try {
            recordRunInTrace(run.projectId, endedRunId, runTraceRef.current, event);
          } catch (traceError) {
            console.warn('[useSpecDrivenTrigger] the run could not be recorded in the project trace', traceError);
          }
        }
      }
      if (
        typeof event.sequence === 'number' &&
        Number.isFinite(event.sequence) &&
        event.sequence > 0
      ) {
        lastSequenceRef.current = Math.trunc(event.sequence);
      }
      const durableRunId = currentRunIdRef.current;
      // Avoid synchronous localStorage writes for every text delta. Start
      // guarantees the pointer exists; phase/cost updates checkpoint it at a
      // low cadence while the live reconnect still consumes every sequence.
      const shouldPersistCursor =
        event.event === 'start' ||
        event.event === 'phase' ||
        event.event === 'cost';
      if (
        shouldPersistCursor &&
        durableRunId &&
        run.projectId &&
        lastSequenceRef.current > 0
      ) {
        writeActiveSpecDrivenRun({
          runId: durableRunId,
          projectId: run.projectId,
          lastSequence: lastSequenceRef.current,
          startedAt: activeRunStartedAtRef.current || Date.now(),
        });
      }

      switch (event.event) {
        case 'start': {
          if (!isLlmProviderId(event.provider)) {
            console.warn('[useSpecDrivenTrigger] start event with invalid provider', event);
          }
          currentRunIdRef.current = event.runId;
          return;
        }
        case 'phase': {
          if (!isValidSpecDrivenPhase(event.phase)) {
            console.warn('[useSpecDrivenTrigger] phase event with unknown phase', event);
          }
          return;
        }
        case 'phase_update':
        case 'step':
        case 'checklist':
        case 'tool_call':
        case 'tool_finished':
        case 'findings':
        case 'text':
        case 'model_update': {
          // Pure card-state events — fully handled by the slice reducer.
          return;
        }
        case 'architecture': {
          // At the start of the run, so the user can look at the plan and stop the run when it is wrong.
          const runId = currentRunIdRef.current;
          if (runId && run.projectId) void dispatch(addPlannedDiagram(run.projectId, runId, event.plan, event.diagram));
          return;
        }
        case 'cost': {
          lastCostRef.current = event.usd;
          return;
        }
        case 'done': {
          clearFailsafeTimer();
          if (abortRequestedRef.current) return;
          const doneRunId =
            event.runId || extractSpecDrivenRunId(event.downloadUrl) || undefined;
          if (doneRunId) currentRunIdRef.current = doneRunId;
          clearActiveSpecDrivenRun(doneRunId);
          // The deterministic Phase-1 generator BESSER ran (e.g. `fastapi`,
          // `django`, `web_app`). It's the only reliable "what was generated"
          // signal available client-side — a richer summary (file count, full
          // stack) would need a dedicated backend field on the done event.
          const generatorUsed =
            typeof event.recipe?.generator_used === 'string'
              ? event.recipe.generator_used
              : undefined;
          // Concrete "what was generated" facts from the backend done event.
          const fileCount =
            typeof event.fileCount === 'number' && event.fileCount > 0
              ? event.fileCount
              : undefined;
          const topLevel = Array.isArray(event.topLevel) ? event.topLevel : [];
          const product = nonWebProduct(event.recipe);
          // Unresolved blocker-severity issues left by a run whose loop
          // COMPLETED. When > 0 the run did NOT "stop early" — it
          // finished, with issues — and the copy must say so.
          const blockerCount =
            typeof event.blockerCount === 'number' && event.blockerCount > 0
              ? event.blockerCount
              : 0;
          // Rules the run CHECKED and found missing from the delivered code.
          // Independent of `incomplete` and of `blockerCount`: a run can
          // finish clean, report zero blockers, and still ship an app that
          // does not enforce what the user asked for.
          const vCounts = event.verification?.counts;
          const verificationCounts = vCounts
            ? {
                verified: Math.max(0, Math.round(vCounts.verified ?? 0)),
                foundInCode:
                  typeof vCounts.foundInCode === 'number'
                    ? Math.max(0, Math.round(vCounts.foundInCode))
                    : undefined,
                notVerified: Math.max(0, Math.round(vCounts.notVerified ?? 0)),
                shippedUnenforced: Math.max(
                  0,
                  Math.round(vCounts.shippedUnenforced ?? 0),
                ),
                ...(typeof vCounts.failed === 'number' && {
                  failed: Math.max(0, Math.round(vCounts.failed)),
                }),
              }
            : undefined;
          const unenforcedCount = verificationCounts?.shippedUnenforced ?? 0;
          const incomplete = dispatch(readLiveSpecDrivenRun(run.liveKey))?.incomplete === true;
          // Absent from older backends, whose blockerCount keeps its old meaning.
          const notConfirmedCount =
            typeof event.notConfirmedCount === 'number'
              ? Math.max(0, Math.round(event.notConfirmedCount))
              : undefined;
          // The backend's real blockers; its blockerCount is padded for released editors.
          const realBlockerCount =
            typeof event.unresolvedBlockerCount === 'number'
              ? Math.max(0, Math.round(event.unresolvedBlockerCount))
              : undefined;
          const unverified = event.unverified === true && !incomplete;
          const unverifiedReason =
            unverified && typeof event.unverifiedReason === 'string' && event.unverifiedReason.trim()
              ? event.unverifiedReason.trim()
              : undefined;
          const stoppedByUser = wasStoppedByUser(event, doneRunId);
          const finishedAt = Date.now();
          // Record this output as the base for a future
          // incremental modify of the SAME project — both in the
          // slice (same-session fast path) and localStorage (survives a
          // reload). The next `startRun` reads this back and, while still
          // within the download TTL, sends `mode:'modify'` + base_run_id.
          // A run the user stopped is a base too: its files are kept and the next edit builds on them.
          if (doneRunId && run.projectId) {
            dispatch(
              setLastRunForProject({ projectId: run.projectId, runId: doneRunId, at: finishedAt }),
            );
            writeProjectLastRun(run.projectId, doneRunId, finishedAt);
          }
          // For a run whose `architecture` event this editor missed; otherwise the diagram was handed over then.
          if (doneRunId && event.architecture) {
            void dispatch(addPlannedDiagram(run.projectId, doneRunId, event.architecture));
          }
          // A whole result of a project: a linked one may push it to GitHub.
          if (doneRunId && run.projectId && !stoppedByUser && !incomplete) {
            announceRunSucceeded({ projectId: run.projectId, runId: doneRunId });
          }
          // The slice reducer already flipped the card to 'done' with
          // `needsDownload` — we deliberately do NOT auto-save the file
          // to the user's disk without consent; the card surfaces an explicit
          // Download button instead, and the backend keeps the file for
          // ~30 min. Snapshot the finished card into the chat message
          // and drop the live entry.
          finalizeLiveRun(run.liveKey, run.streamingId, { finishedAt, stoppedByUser });
          {
            // Concrete "what was generated" summary from the backend done
            // event: how many files, which generator, and the top-level
            // entries. The download itself is a small inline button on the
            // compact run card — no big card, no "to your device" verbosity.
            const filesPhrase = fileCount
              ? `**${fileCount}** file${fileCount === 1 ? '' : 's'}`
              : `your ${product ? 'code' : 'application code'}`;
            const withGen = generatorUsed
              ? ` with BESSER's \`${generatorUsed}\` generator`
              : '';
            // An edit of an existing app says what it changed, not what it generated.
            const edited = event.mode === 'modify';
            const ownedNoun = product ? 'project' : 'application';
            const changed = event.changedFileCount;
            const whatPhrase = !edited
              ? `Generated ${filesPhrase}${withGen}`
              : typeof changed !== 'number'
                ? `Updated your ${ownedNoun}`
                : changed === 0
                  ? `Changed no files of your ${ownedNoun}`
                  : `Updated **${changed}** file${changed === 1 ? '' : 's'} of your ${ownedNoun}`;
            // Only list top-level entries when they actually say something —
            // "Top level: .gitignore, web_app" is noise. Drop the phrase when it
            // would just echo a wrapper dir and dotfiles.
            const _informativeTop = topLevel.filter(
              (e) => typeof e === 'string' && !e.startsWith('.'),
            );
            const topPhrase =
              _informativeTop.length > 1
                ? ` Top level: ${_informativeTop
                    .slice(0, 8)
                    .map((e) => `\`${e}\``)
                    .join(', ')}${_informativeTop.length > 8 ? ', …' : ''}.`
                : '';
            const readme = topLevel.find((e) => typeof e === 'string' && /^readme(\.\w+)?$/i.test(e));
            const productPhrase = product
              ? ` ${i18n.t('assistant.runCard.productBuilt', { product })}${
                  readme ? ` ${i18n.t('assistant.runCard.productReadme', { readme })}` : ''
                }`
              : '';
            // File provenance is separate from the validation verdict. A high
            // unchanged-scaffold share does not imply requirement coverage.
            const split = event.fileSplit;
            const untouchedPct =
              split && typeof split.total === 'number' && split.total > 0
                ? Math.round(split.generator_untouched_pct ?? 0)
                : undefined;
            const splitPhrase =
              untouchedPct !== undefined && untouchedPct > 0
                ? ` **${untouchedPct}%** of files were unchanged from the scaffold in this run. This measures file provenance, not correctness or requirements coverage.`
                : '';
            const appNoun = `${edited ? 'updated' : 'generated'} ${product ? 'code' : 'app'}`;
            // Three outcomes, three honest messages:
            //   - clean success;
            //   - the loop COMPLETED but left blocker-severity issues
            //     (blockerCount > 0) — the run did not "stop early", it
            //     finished with unresolved issues;
            //   - the loop was genuinely cut short (turn cap, provider
            //     error, cancellation) — "stopped early" is accurate.
            const incompleteMessage =
              blockerCount > 0
                ? `⚠️ ${whatPhrase}, but the run **finished with ${blockerCount} unresolved implementation or verification issue${blockerCount === 1 ? '' : 's'}**. The ${appNoun} is **not verified complete**.${productPhrase}${topPhrase} Start a follow-up ${edited ? 'run' : 'generation'} to address ${blockerCount === 1 ? 'it' : 'them'}, or use the **Download** button on the run card to save the code as-is.`
                : `⚠️ ${whatPhrase}, but the run **stopped early — the output may be incomplete**.${event.incompleteReason ? ` ${event.incompleteReason}` : ``}${productPhrase}${topPhrase} Start another ${edited ? 'run' : 'generation'} to finish the remaining changes, or use the **Download** button on the run card to save it.`;
            // Stated separately from the blocker count: the app was
            // delivered and these rules are NOT in it.
            const unenforcedPhrase =
              unenforcedCount > 0
                ? `**${unenforcedCount} rule${unenforcedCount === 1 ? '' : 's'} you asked for ${unenforcedCount === 1 ? 'is' : 'are'} not enforced in the delivered code** — the run card lists ${unenforcedCount === 1 ? 'it' : 'each of them'} and why.`
                : '';
            // An older backend's complete-run blockerCount is findings it could not verify.
            const legacyPhrase =
              notConfirmedCount === undefined && !incomplete && blockerCount > 0
                ? ` ${blockerCount} check${blockerCount === 1 ? '' : 's'} could not be verified.`
                : '';
            const unresolved = incomplete
              ? 0
              : unresolvedBlockerCount({ blockerCount, notConfirmedCount, unresolvedBlockerCount: realBlockerCount, unverified }) ?? 0;
            const unresolvedPhrase = `**${unresolved} unresolved implementation or verification issue${unresolved === 1 ? '' : 's'}** remain${unresolved === 1 ? 's' : ''}.`;
            const notConfirmedPhrase =
              !incomplete && !unverified && (notConfirmedCount ?? 0) > 0
                ? ` ${notConfirmedCount} check${notConfirmedCount === 1 ? '' : 's'} could not be confirmed.`
                : '';
            const checksPhrase = `${unresolved > 0 ? ` ${unresolvedPhrase}` : ''}${notConfirmedPhrase}${legacyPhrase}`;
            const reasonPhrase = unverifiedReason ? ` ${unverifiedReason}` : '';
            appendAssistantMessage(
              incomplete
                ? `${incompleteMessage}${unenforcedPhrase ? ` ${unenforcedPhrase}` : ''}`
                : unenforcedCount > 0
                  ? `⚠️ ${whatPhrase}, but ${unenforcedPhrase}${checksPhrase}${unverified ? ` The ${appNoun} is also **not verified**.${reasonPhrase}` : ''}${productPhrase}${topPhrase} Use the **Download** button on the run card to save the code as-is.`
                  : unverified
                    ? `⚠️ ${whatPhrase}, but the ${appNoun} is **not verified**.${reasonPhrase}${unresolved > 0 ? ` ${unresolvedPhrase}` : ''}${productPhrase}${topPhrase} Use the **Download** button on the run card to save the code as-is.`
                    : unresolved > 0
                      ? `⚠️ ${whatPhrase}, but ${unresolvedPhrase}${notConfirmedPhrase}${productPhrase}${topPhrase} Use the **Download** button on the run card to save the code as-is.`
                      : `✅ ${whatPhrase}.${checksPhrase}${splitPhrase}${productPhrase}${topPhrase} Use the **Download** button on the run card to save it.`,
            );
            if (unenforcedCount > 0) {
              toast.warning(
                `Delivered — ${unenforcedCount} rule${unenforcedCount === 1 ? '' : 's'} not enforced`,
              );
            } else if (unverified) {
              toast.warning(`${edited ? 'Update' : 'Generation'} not verified — output available to inspect`);
            } else if (incomplete) {
              toast.warning(`${edited ? 'Update' : 'Generation'} incomplete — output available to inspect`);
            } else if (realBlockerCount !== undefined && unresolved > 0) {
              toast.warning(
                `${edited ? 'Update' : 'Generation'} finished with ${unresolved} unresolved blocker${unresolved === 1 ? '' : 's'} — output available to inspect`,
              );
            } else {
              toast.success('Spec-Driven Agent finished -- ready to download');
            }
          }
          // ok means output is available, not that the app is verified.
          // Preserve incomplete separately for the modeling agent's verdict.
          reportRunFinished({
            ok: true,
            runId: doneRunId,
            fileName: event.fileName,
            costUsd: lastCostRef.current,
            generatorUsed,
            mode: event.mode,
            incomplete,
            incompleteReason: event.incompleteReason,
            stoppedByUser,
            blockerCount: blockerCount > 0 ? blockerCount : undefined,
            notConfirmedCount,
            unresolvedBlockerCount: realBlockerCount,
            unverified: unverified || undefined,
            unverifiedReason,
            verificationCounts,
          }, {
            stats: {
              fileCount,
              changedFileCount: event.changedFileCount,
              tokensUsed: event.tokensUsed,
              isZip: event.isZip,
            },
          });
          return;
        }
        case 'error': {
          if (
            event.code === 'COST_CAP' ||
            event.code === 'TIMEOUT' ||
            event.code === 'INCOMPLETE'
          ) {
            track('spec_run_warning', { code: event.code });
            // Non-terminal — the stream continues; the `done` event will
            // follow. The slice reducer already recorded the notice on
            // the card (COST_CAP deliberately silently: its message
            // quotes dollar estimates we don't consider reliable enough
            // to show; an INCOMPLETE before any phase renders as info).
            //
            // Failsafe: COST_CAP / TIMEOUT only ever arrive at the very
            // end of a run, so `done` should follow within seconds — if
            // it doesn't, finalise ourselves after 45s. INCOMPLETE must
            // NOT arm this: it can arrive mid-run (the base-expired
            // notice at the START of a modify run) when the run still
            // has many minutes of legitimate work ahead.
            if (
              (event.code === 'COST_CAP' || event.code === 'TIMEOUT') &&
              failsafeTimerRef.current === null
            ) {
              const warningCode = event.code;
              failsafeTimerRef.current = setTimeout(() => {
                if (!isRunningRef.current || abortRequestedRef.current) return;
                console.error(
                  '[useSpecDrivenTrigger] no done event within failsafe window',
                  { runId: currentRunIdRef.current, lastWarning: warningCode },
                );
                finalizeLiveRun(run.liveKey, run.streamingId, {
                  statusIfRunning: 'error',
                });
                appendErrorToChat(
                  `The run ended unexpectedly before reporting a result. ` +
                    `You can retry the run; if this keeps happening, the ` +
                    `model provider may be temporarily unavailable.`,
                );
                reportError('Spec-Driven Agent run ended without a result');
                reportRunFinished({
                  ok: false,
                  runId: currentRunIdRef.current,
                  errorCode: warningCode,
                  costUsd: lastCostRef.current,
                }, { stage: 'no_result' });
                abortActiveInternal();
              }, COST_TIMEOUT_FAILSAFE_MS);
            }
            return;
          }
          // A key of the server (free tier, demo link) is not the user's to lose.
          const usedProvider = dispatch(readLiveSpecDrivenRun(run.liveKey))?.provider;
          const ownKeyRefused =
            event.code === 'INVALID_KEY' && usedProvider !== 'free' && usedProvider !== 'sponsored';
          if (ownKeyRefused) {
            clearLlmKey();
            dispatch(setApiKeyPresent(false));
          }
          clearFailsafeTimer();
          clearActiveSpecDrivenRun(currentRunIdRef.current);
          // The slice reducer marked the card terminally errored (red
          // status pill + red notice) — snapshot it into the message so
          // the user can see the run failed without scrolling to the toast.
          finalizeLiveRun(run.liveKey, run.streamingId);
          if (event.code === 'CANCELLED' && event.reason === 'abandoned') {
            const what = run.mode === 'modify' ? 'Update' : 'Generation';
            appendAssistantMessage(`⏹ ${what} stopped after disconnect. ${event.message}`);
            toast.warning(`${what} stopped after the disconnect grace period`);
          } else {
            const nextRun = peekServerSpecDrivenConfig()?.free_tier.available ? 'keyRefusedNextFree' : 'keyRefusedNextAsk';
            appendErrorToChat(
              `❌ ${i18n.t('assistant.runCard.failed')} ${
                ownKeyRefused
                  ? `${i18n.t('assistant.runCard.keyRefused')} ${i18n.t(`assistant.runCard.${nextRun}`)}`
                  : event.message
              }`,
            );
            reportError(i18n.t('assistant.runCard.failed'));
          }
          reportRunFinished({
            ok: false,
            runId: currentRunIdRef.current,
            errorCode: event.code,
            costUsd: lastCostRef.current,
          }, { stage: 'server', cancelReason: event.reason === 'abandoned' ? 'abandoned' : 'user' });
          return;
        }
        default: {
          // Unknown event — log for schema-drift visibility during
          // development. Never throws on the stream.
          if (typeof console !== 'undefined') {
            console.warn('[useSpecDrivenTrigger] unknown SSE event', event);
          }
          return;
        }
      }
    },
    // `abortActiveInternal` is declared below via a ref so it doesn't
    // need to be in the deps array.
    [
      appendAssistantMessage,
      appendErrorToChat,
      clearFailsafeTimer,
      dispatch,
      ensureCardMessage,
      finalizeLiveRun,
      reportRunFinished,
    ],
  );

  // Declared via a ref so `handleSseEvent`'s failsafe timer can invoke
  // it without creating a circular useCallback dep.
  const abortActiveInternalRef = useRef<() => void>(() => {
    /* initialised below */
  });

  const abortActiveInternal = useCallback(() => {
    abortActiveInternalRef.current();
  }, []);

  /**
   * Show a run the server already holds on a new card, until it ends: one that
   * survived a page reload (`open` replays its events) or an interrupted one
   * the user resumes (`open` posts the resume; `resumed` is its request).
   */
  const followRun = useCallback(
    async (
      saved: { runId: string; projectId: string; startedAt: number },
      open: () => SpecDrivenRunHandle,
      resumed?: StartSpecDrivenRunParams,
    ) => {
      const releaseOwnership = await claimSpecDrivenRunOwnership(saved.runId, {
        ifAvailable: true,
      });
      if (!releaseOwnership) {
        if (resumed) {
          appendErrorToChat(
            'Spec-Driven Agent is already running on this project in another tab — please wait for it to finish there.',
          );
        }
        return;
      }
      // The adopted run is this project's run: no other tab starts one meanwhile.
      const releaseProject = await claimSpecDrivenProjectRun(saved.projectId);
      if (
        isRunningRef.current ||
        currentProjectRef.current?.id !== saved.projectId ||
        !dispatch(tryClaimRunSlot())
      ) {
        releaseOwnership();
        releaseProject?.();
        return;
      }
      // Another tab started a run on this project while this one reloaded:
      // adopting this run too would make two runs the project's base.
      if (!releaseProject) {
        dispatch(releaseRunSlot());
        releaseOwnership();
        appendErrorToChat(
          'Spec-Driven Agent is already running on this project in another tab — please wait for it to finish there.',
        );
        return;
      }

      const liveKey = createMessageId();
      dispatch(liveRunStarted({ key: liveKey }));
      const streamingId = appendAssistantMessage('', {
        isStreaming: true,
        specDriven: emptyCard(liveKey),
      });

      isRunningRef.current = true;
      abortRequestedRef.current = false;
      runFinishedReportedRef.current = false;
      currentRunIdRef.current = saved.runId;
      activeRunStartedAtRef.current = saved.startedAt;
      runProjectNameRef.current = currentProjectRef.current?.name;
      // After a reload only the tab's current tier choice is known, not the run's own set-up.
      const tier = currentRunTier();
      runAnalyticsRef.current = {
        properties: runProperties({ ...tier, explicitMode: false, reattached: true }),
        startedAt: saved.startedAt,
      };
      runTraceRef.current = newRunTraceState((resumed?.requirements ?? []).map((r) => r.id));
      lastCostRef.current = undefined;
      if (!resumed) {
        track('spec_run_reattached', { ...runAnalyticsRef.current.properties, age_ms: Date.now() - saved.startedAt });
      }
      // The running card itself is intentionally not persisted. Replay from the
      // beginning so the new card reconstructs every phase and tool entry.
      lastSequenceRef.current = 0;
      activeCardRef.current = { liveKey, streamingId };
      setIsGenerating(false);

      const handle = open();
      abortRef.current = handle.abort;
      const runCtx = {
        liveKey,
        streamingId,
        projectId: saved.projectId,
        mode: resumed?.mode,
      };
      let terminalEventSeen = false;
      try {
        for await (const event of handle.events) {
          if (abortRequestedRef.current) break;
          terminalEventSeen =
            terminalEventSeen ||
            event.event === 'done' ||
            (event.event === 'error' && !isNonTerminalErrorEvent(event));
          await handleSseEvent(event, runCtx);
        }
        if (!abortRequestedRef.current && !terminalEventSeen) {
          const message = 'The saved generation run ended without a final result.';
          dispatch(
            liveRunEvent({
              key: liveKey,
              event: { event: 'error', code: 'INTERNAL', message },
            }),
          );
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error' });
          appendErrorToChat(message);
          reportRunFinished({
            ok: false,
            runId: saved.runId,
            errorCode: 'INTERNAL',
            costUsd: lastCostRef.current,
          }, { stage: 'stream_ended_early' });
        }
      } catch (error) {
        const isAbort = error instanceof DOMException && error.name === 'AbortError';
        if (!isAbort) {
          const unknownToServer = error instanceof SseHttpError && (error.status === 404 || error.status === 410);
          if (unknownToServer) clearActiveSpecDrivenRun(saved.runId);
          const gone = unknownToServer && !resumed;
          const reason = error instanceof Error ? error.message : String(error);
          const message = gone ? i18n.t('assistant.runCard.resultGone') : reason;
          dispatch(
            liveRunEvent({
              key: liveKey,
              event: { event: 'error', code: 'INTERNAL', message },
            }),
          );
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error', connectionLost: !unknownToServer });
          appendErrorToChat(
            gone ? message : `Could not ${resumed ? 'resume' : 'reconnect to'} generation ${saved.runId.slice(0, 8)}: ${message}`,
          );
          reportError(resumed ? 'Could not resume the generation' : 'Could not reconnect to the active generation', { error });
          reportRunFinished({
            ok: false,
            runId: saved.runId,
            errorCode: 'INTERNAL',
            costUsd: lastCostRef.current,
          }, { stage: 'reattach', error });
        }
      } finally {
        abortRef.current = null;
        isRunningRef.current = false;
        clearFailsafeTimer();
        finalizeLiveRun(liveKey, streamingId);
        activeCardRef.current = null;
        dispatch(releaseRunSlot());
        releaseOwnership();
        releaseProject();
        if (mountedRef.current) setIsGenerating(false);
      }
    },
    [
      appendAssistantMessage,
      appendErrorToChat,
      clearFailsafeTimer,
      currentProjectRef,
      dispatch,
      finalizeLiveRun,
      handleSseEvent,
      reportRunFinished,
      setIsGenerating,
    ],
  );

  const recoveryProjectId = currentProjectRef.current?.id;

  // A page reload destroys React state and the old fetch reader, but the
  // backend worker now continues independently; a project switch stops the run
  // and leaves its end unread (`leaveActive`). Recreate a live card and
  // replay its durable event log. Two assistant surfaces mount this hook;
  // the global run-slot claim ensures exactly one becomes the subscriber.
  // The pointer is shared by every tab, so the run is adopted only when no
  // live tab still owns it (a reload or a closed tab releases ownership).
  useEffect(() => {
    const saved = readActiveSpecDrivenRun(recoveryProjectId);
    if (!saved || !recoveryProjectId || saved.projectId !== recoveryProjectId) return;
    if (isRunningRef.current) return;
    void followRun(saved, () => followSpecDrivenRun(saved.runId, 0));
  }, [followRun, recoveryProjectId]);

  /**
   * Resume the interrupted run `runId` on a new card (see
   * `canResumeSpecDrivenRun`), sending the request it was started with.
   */
  const resumeRun = useCallback(
    (runId: string) => {
      const resumable = resumableRun;
      if (resumable?.runId !== runId) return;
      if (isRunningRef.current || dispatch(isSpecDrivenRunActive())) {
        appendErrorToChat(
          'Spec-Driven Agent is already running — please wait for it to finish or click Stop.',
        );
        return;
      }
      // The new card carries the run from here; the old one stops offering Resume.
      setMessages((prev) =>
        prev.map((m) =>
          m.specDriven?.runId === runId && m.specDriven.resumable
            ? { ...m, specDriven: { ...m.specDriven, resumable: false } }
            : m,
        ),
      );
      void followRun(
        { runId, projectId: resumable.projectId, startedAt: Date.now() },
        () => startSpecDrivenRun({ ...resumable.params, onRunAccepted: undefined, resumeRunId: runId }),
        resumable.params,
      );
    },
    [appendErrorToChat, dispatch, followRun, setMessages],
  );

  /** Follow a run whose connection was lost: its events, replayed on a new card, take the place of the old one. */
  const reconnectRun = useCallback(
    (runId: string) => {
      const projectId = currentProjectRef.current?.id;
      if (!projectId || isRunningRef.current || dispatch(isSpecDrivenRunActive())) return;
      setMessages((prev) => prev.filter((m) => !(m.specDriven?.connectionLost && m.specDriven.runId === runId)));
      const saved = readActiveSpecDrivenRun(projectId);
      void followRun(
        saved?.runId === runId ? saved : { runId, projectId, startedAt: Date.now() },
        () => followSpecDrivenRun(runId, 0),
      );
    },
    [currentProjectRef, dispatch, followRun, setMessages],
  );

  /**
   * Do the actual SSE run after we know we have a key. Kept separate so
   * both the direct trigger path and the "resume after BYOK save" path
   * call the same implementation.
   */
  const startRun = useCallback(
    async (payload: TriggerSpecDrivenPayload) => {
      if (!payload.planApproved) {
        dispatch(openByokDialog(payload));
        return;
      }
      // Guard against BOTH a re-entrant call on this instance
      // (isRunningRef) and a run owned by the OTHER mounted hook
      // instance (global runStatus, read synchronously from the live
      // store — a useAppSelector value could be stale in this commit).
      if (isRunningRef.current || dispatch(isSpecDrivenRunActive())) {
        track('spec_run_blocked', { reason: 'already_running' });
        appendErrorToChat(
          'Spec-Driven Agent is already running — please wait for it to finish or click Stop.',
        );
        return;
      }

      // The keyless free tier authorises a run without a BYOK key. When it's
      // selected, `key` may be null and we take the free path below (provider
      // 'free', no api_key/model/base_url — the server injects them).
      // A demo tab (`?demo=<token>`) runs on the server-paid tier, so it
      // authorises a run on its own — same as the keyless free tier, but the
      // spend is ours. Checked first so it wins over a stale stored key.
      const tierChoice = readRunTier(false);
      const demoToken = tierChoice.tier === 'sponsored' ? tierChoice.demoToken : null;
      const freeSelected = tierChoice.tier === 'free';
      const key = tierChoice.tier === 'own_key' ? tierChoice.key : null;
      if (tierChoice.tier === 'none') {
        track('spec_run_blocked', { reason: 'needs_key' });
        dispatch(openByokDialog(payload));
        return;
      }

      const project = currentProjectRef.current;
      if (!project) {
        track('spec_run_blocked', { reason: 'no_project' });
        appendErrorToChat('Spec-Driven Agent needs an open project.');
        reportError('Spec-Driven Agent needs an open project');
        return;
      }
      const runProject = {
        id: project.id,
        name: project.name?.trim() || undefined,
      };

      // Resolve the provider with runtime validation — never trust
      // untyped payload fields to match the StartSpecDrivenRunParams
      // union without checking.
      //
      // IMPORTANT priority order: the provider stored alongside the
      // BYOK key in sessionStorage wins over any hint in the trigger
      // payload. The agent's ``payload.provider`` is just a
      // suggestion; the BYOK dropdown is the authoritative source of
      // which provider to use because it's tied to the key the user
      // actually pasted. The agent's default hint is ``anthropic``, so
      // reversing this would send e.g. an OpenAI key to Anthropic (401).
      const rawProvider: unknown = demoToken
        ? 'sponsored'
        : freeSelected
          ? 'free'
          : (key?.provider ?? payload.provider);
      if (!isLlmProviderId(rawProvider)) {
        track('spec_run_blocked', { reason: 'invalid_provider' });
        appendErrorToChat(
          `Spec-Driven Agent: unknown provider ${String(rawProvider)}. Please save a valid key.`,
        );
        reportError('Spec-Driven Agent: invalid provider');
        return;
      }
      const provider: SpecDrivenProvider = rawProvider;

      // Route the project through the same normaliser the existing
      // deterministic ``/generate-output-from-project`` path uses.
      // This strips empty diagrams, normalises the project name, and
      // otherwise mirrors the payload shape the backend already
      // expects — so a spec-driven run of project X behaves identically
      // to a deterministic run of project X at the payload-level.
      let normalisedProject = buildProjectPayloadForBackend(project);
      // The model this run starts from: a later push of the run must not
      // silently replace edits made on the canvas after this point.
      let seedModel = modelFingerprint(project);
      let seedProject: BesserProject = project;
      const seedContext = () => ({
        baseCommitSha: getProjectGitHubLink(seedProject.id)?.baseCommitSha,
        content: modelContentFingerprint(seedProject),
        ...(project.settings?.planArchitecture === true && {
          withoutPlan: modelFingerprint(withoutPlannedDiagrams(seedProject)),
        }),
      });

      // Reserve the GLOBAL run slot as `preparing`. All code from the guard
      // at the top of this function down to here is synchronous, so two
      // instances racing in the same commit resolve deterministically — the
      // first dispatch claims, the second sees it taken and backs off.
      if (!dispatch(tryClaimRunSlot('preparing'))) {
        track('spec_run_blocked', { reason: 'already_running' });
        appendErrorToChat(
          'Spec-Driven Agent is already running — please wait for it to finish or click Stop.',
        );
        return;
      }
      // Held until this run ends or the tab closes: another tab's run on this
      // project would start from the same base.
      const releaseProject = await claimSpecDrivenProjectRun(project.id);
      if (!releaseProject) {
        dispatch(releaseRunSlot());
        track('spec_run_blocked', { reason: 'already_running' });
        appendErrorToChat(
          'Spec-Driven Agent is already running on this project in another tab — please wait for it to finish there.',
        );
        return;
      }

      // Settle the run mode before any run card, so the model-change question
      // never sits under "Starting…". The typing indicator and its Stop
      // button cover this step; Stop aborts the check and closes the question.
      const runTier: SpecRunTier = demoToken ? 'sponsored' : freeSelected ? 'free' : 'own_key';
      // User-chosen run budget from the BYOK dialog (sessionStorage).
      // When absent the fields stay undefined and the backend applies
      // its own defaults — the SSE client only serialises set values.
      const budget = readLlmBudget();
      const runSetup = {
        tier: runTier,
        provider,
        explicitMode: payload.mode !== undefined,
        maxCostUsd: budget?.maxCostUsd,
        maxRuntimeSeconds: budget?.maxRuntimeSeconds,
        targetGenerator: payload.targetGeneratorOverride,
        primaryKind: payload.primaryKindOverride,
        skipDeterministic: payload.skipDeterministicGenerator,
      };
      runAnalyticsRef.current = { properties: runProperties(runSetup), startedAt: Date.now() };

      abortRequestedRef.current = false;
      const check = new AbortController();
      abortRef.current = () => check.abort();
      setIsGenerating(true);
      // `getSpecDrivenConfig` is cached and never rejects (resolves to the
      // fallback), so the values below are always defined.
      const cfg = await getSpecDrivenConfig();
      // Incremental modify decision. Look up the previous successful
      // run for THIS project and, if the backend can still edit it,
      // edit that app in place (`mode:'modify'` +
      // baseRunId) instead of rebuilding. The decision is automatic; an
      // explicit `mode` on the trigger payload overrides it.
      let runDecision: RunModeDecision | null = null;
      let stoppedMessage: string | undefined;
      let stopReason: SpecRunStopReason | undefined;
      try {
        if (!check.signal.aborted) {
          const ttlSeconds = cfg.download_ttl_seconds || DEFAULT_DOWNLOAD_TTL_SECONDS;
          let lastRun = readProjectLastRun(project.id);
          // Another project opened during the import: this request was about the one it left.
          const isStillOpen = () => currentProjectRef.current?.id === project.id;
          const repoBase: LinkedRepoBase = payload.mode === undefined
            ? await resolveLinkedRepoBase({ project, lastRun, nowMs: Date.now(), ttlSeconds, signal: check.signal, isStillOpen })
            : { outcome: 'none' };
          if (repoBase.outcome === 'continue') {
            ({ lastRun } = repoBase);
            dispatch(setLastRunForProject({ projectId: project.id, ...repoBase.lastRun }));
          }
          if (repoBase.outcome === 'stopped') {
            stoppedMessage = repoBase.message;
            stopReason = repoBase.reason;
          } else {
            // Said now: a Stop further on still leaves the pull explained.
            if (repoBase.message) appendAssistantMessage(repoBase.message);
            if (repoBase.pulled) {
              try {
                await dispatch(loadProjectThunk(project.id)).unwrap();
                const pulled = ProjectStorageRepository.loadProject(project.id);
                if (pulled) {
                  normalisedProject = buildProjectPayloadForBackend(pulled);
                  seedModel = modelFingerprint(pulled);
                  seedProject = pulled;
                }
              } catch (error) {
                reportError(
                  i18n.t('github.linkedRun.badModel', { defaultValue: 'The model in this repository could not be loaded.' }),
                  { error },
                );
                stopReason = 'bad_model';
              }
            }
          }
          if (repoBase.outcome !== 'stopped' && !stopReason && isStillOpen()) {
            runDecision = await resolveRunMode(
              {
                lastRun,
                nowMs: Date.now(),
                ttlSeconds,
                // An edit from a run's download does not know the GitHub commit it started from.
                baseTtlSeconds: getProjectGitHubLink(project.id) ? ttlSeconds : archiveTtlSeconds(cfg),
                explicitMode: payload.mode,
                explicitBaseRunId: payload.baseRunId,
              },
              { project: normalisedProject, instructions: payload.instructions, signal: check.signal },
            );
          }
        }
      } finally {
        abortRef.current = null;
        // Stopped (or failed) before the run: free the slot in every exit path.
        if (!runDecision || check.signal.aborted) {
          dispatch(releaseRunSlot());
          releaseProject();
          if (mountedRef.current) setIsGenerating(false);
        }
      }
      if (!runDecision || check.signal.aborted) {
        // Nothing was started; the agent still learns the user cancelled.
        if (stoppedMessage) appendAssistantMessage(stoppedMessage);
        runFinishedReportedRef.current = false;
        reportRunFinished({ ok: false, errorCode: 'CANCELLED' }, { stage: 'mode_check', cancelReason: stopReason });
        return;
      }
      // Point of no return: the slot now holds a running run.
      dispatch(claimRunSlot());

      // Worded from the mode settled above, not from the agent's banner: the
      // agent sends the trigger before this decision is made.
      appendAssistantMessage(
        i18n.t(runDecision.mode === 'modify' ? 'assistant.runCard.introModify' : 'assistant.runCard.introGenerate'),
      );
      // Client-generated run key: created BEFORE the backend assigns its
      // run id, it links the card message (`specDriven.liveKey`) to the
      // Redux slice entry every SSE event updates. Register the slice
      // entry first so the card's store subscription finds it on its
      // very first paint.
      const liveKey = createMessageId();
      dispatch(
        liveRunStarted({
          key: liveKey,
          // Said on the run card rather than as a chat line, so it never
          // repeats what the assistant's own confirmation already said.
          notice: runDecision.baseExpired
            ? { code: 'BASE_EXPIRED', severity: 'info', message: i18n.t('assistant.runCard.rebuildAfterExpiry') }
            : undefined,
        }),
      );
      const streamingId = appendAssistantMessage('', {
        isStreaming: true,
        specDriven: emptyCard(liveKey),
      });
      latestRequest = { messageId: streamingId, projectId: project.id, payload };

      isRunningRef.current = true;
      abortRequestedRef.current = false;
      runFinishedReportedRef.current = false;
      currentRunIdRef.current = undefined;
      lastCostRef.current = undefined;
      activeRunStartedAtRef.current = Date.now();
      runProjectNameRef.current = runProject.name;
      lastSequenceRef.current = 0;
      activeCardRef.current = { liveKey, streamingId };
      // The run card is the progress surface from here on — CLEAR the
      // chat's typing indicator instead of pinning it for the whole run.
      setIsGenerating(false);

      // Model-selection priority:
      //   1. User's explicit choice from the BYOK dialog (sessionStorage) —
      //      ALWAYS wins. This is what the user picked in the dropdown,
      //      so it must be honored.
      //   2. Agent's ``payload.llmModel`` hint — only if it's for the
      //      SAME provider as the effective run. If the user overrode
      //      the provider (e.g. picked OpenAI while the agent hinted
      //      Anthropic), the hint names an Anthropic model that OpenAI
      //      would reject with ``model_not_found`` (HTTP 404). Drop it.
      //   3. ``undefined`` — lets the backend's
      //      ``_DEFAULT_MODELS[provider]`` pick a safe default.
      // Free tier: the server pins the model, with ONE exception — the user
      // may explicitly pick the server's advertised non-default free model
      // (see below, after the config is available).
      // Demo: the server's BESSER_SPONSORED_LLM_MODEL decides, so swapping
      // the model is an env edit, not a frontend release.
      let llmModel: string | undefined =
        demoToken || freeSelected ? undefined : key?.model;
      if (!demoToken && !freeSelected && !llmModel) {
        llmModel =
          payload.provider !== undefined && payload.provider !== provider
            ? undefined
            : payload.llmModel;
      }

      // Free tier model: send the stored explicit choice only when the
      // server currently advertises it as a non-default free model. The
      // default (or any stale/unknown stored id) omits llm_model — the
      // identical wire shape to a run without any model choice.
      if (!demoToken && freeSelected) {
        llmModel = resolveFreeRunModel(
          cfg.free_tier, readFreeTierModel(), isPilotSession(),
        );
      }

      // This tab's claim on the run (see claimSpecDrivenRunOwnership). An
      // object, so TS does not narrow away the assignment made in the callback.
      const ownership: { claim?: Promise<(() => void) | null> } = {};
      // The requirements the assistant extracted (recorded in the project trace): the run judges these,
      // so its verdicts name the same requirements the trace links to the model.
      // Their ids are the RequirementArtifact ids, so the run's requirement -> code links join them in the trace.
      const requirements = (await projectRequirements(project)).map((r) => ({ id: r.id, text: r.name, kind: r.kind }));
      runTraceRef.current = newRunTraceState(requirements.map((r) => r.id));
      const runParams: StartSpecDrivenRunParams = {
        project: normalisedProject,
        instructions: payload.instructions,
        requirements,
        ...(isTraceabilityEnabled(project) ? { actorName: traceActorName(project) } : {}),
        traceabilityEnabled: isTraceabilityEnabled(project),
        planArchitecture: project.settings?.planArchitecture === true,
        provider,
        apiKey: demoToken || freeSelected ? '' : (key?.apiKey ?? ''),
        llmModel,
        baseUrl: demoToken || freeSelected ? undefined : key?.baseUrl,
        demoToken: demoToken ?? undefined,
        maxCostUsd: budget?.maxCostUsd,
        maxRuntimeSeconds: budget?.maxRuntimeSeconds,
        mode: runDecision.mode,
        baseRunId: runDecision.baseRunId,
        primaryKindOverride: payload.primaryKindOverride,
        targetGeneratorOverride: payload.targetGeneratorOverride,
        skipDeterministicGenerator: payload.skipDeterministicGenerator,
        followupStatesNothingNew: payload.rememberNewest === false,
        onRunAccepted: (runId) => {
          currentRunIdRef.current = runId;
          resumableRun = { runId, projectId: project.id, params: runParams };
          recordRunSeedModel(runId, seedModel, seedContext());
          ownership.claim = claimSpecDrivenRunOwnership(runId);
          writeActiveSpecDrivenRun({
            runId,
            projectId: project.id,
            lastSequence: 0,
            startedAt: activeRunStartedAtRef.current || Date.now(),
          });
        },
      };

      runAnalyticsRef.current = {
        properties: runProperties({ ...runSetup, llmModel, catalogModels: catalogModelIds(cfg), runMode: runDecision.mode }),
        startedAt: activeRunStartedAtRef.current,
      };
      track('spec_run_started', runAnalyticsRef.current.properties);

      // Kept from the start, so a run that fails, is stopped or outlives the
      // tab still leaves the application's description behind.
      recordProjectRunRequest(project.id, payload.instructions, payload.rememberNewest !== false);

      let handle;
      resumableRun = null;
      try {
        handle = startSpecDrivenRun(runParams);
      } catch (err) {
        const message = `Spec-Driven Agent failed to start: ${err instanceof Error ? err.message : String(err)}`;
        dispatch(
          liveRunEvent({
            key: liveKey,
            event: { event: 'error', code: 'INTERNAL', message },
          }),
        );
        finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error' });
        appendErrorToChat(message);
        reportError('Spec-Driven Agent failed to start', { error: err });
        isRunningRef.current = false;
        activeCardRef.current = null;
        setIsGenerating(false);
        dispatch(releaseRunSlot());
        releaseProject();
        reportRunFinished({ ok: false, errorCode: 'INTERNAL' }, { stage: 'start', error: err });
        return;
      }

      abortRef.current = handle.abort;

      const runCtx = { liveKey, streamingId, projectId: runProject.id, mode: runDecision.mode };
      let terminalEventSeen = false;
      let eventsReceived = 0;
      try {
        // NOTE: the loop deliberately does NOT stop when this hook's
        // surface unmounts. All run state lives outside React (the Redux
        // slice + the shared conversation store), so the stream keeps
        // being consumed and the card keeps updating even if the owning
        // surface unmounts or remounts mid-run. `mountedRef` only guards
        // the per-surface `setIsGenerating` below.
        for await (const event of handle.events) {
          if (abortRequestedRef.current) break;
          eventsReceived += 1;
          if (event.event === 'done' || (event.event === 'error' && !isNonTerminalErrorEvent(event))) {
            terminalEventSeen = true;
          }
          await handleSseEvent(event, runCtx);
        }
        if (!abortRequestedRef.current && !terminalEventSeen) {
          const message = `The ${runDecision.mode === 'modify' ? 'update' : 'generation'} stream closed before reporting a final result.`;
          // Synthetic terminal event through the SAME single write path
          // as real SSE errors — the card gets the red status + notice.
          dispatch(
            liveRunEvent({
              key: liveKey,
              event: { event: 'error', code: 'INTERNAL', message },
            }),
          );
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error', connectionLost: !!currentRunIdRef.current });
          appendErrorToChat(`Spec-Driven Agent stream ended early: ${message}`);
          reportError('Spec-Driven Agent stream ended early');
          reportRunFinished({
            ok: false,
            runId: currentRunIdRef.current,
            errorCode: 'INTERNAL',
            costUsd: lastCostRef.current,
          }, { stage: 'stream_ended_early', eventsReceived });
        }
      } catch (err) {
        // Expected: user-triggered abort surfaces as an AbortError.
        // Treat it as a soft stop (no toast) so the chat doesn't look
        // like an error occurred.
        const isAbort =
          err instanceof DOMException && err.name === 'AbortError';
        if (isAbort) {
          // `abortActive` has already closed the card and said so in the chat.
          reportRunFinished({
            ok: false,
            runId: currentRunIdRef.current,
            errorCode: 'CANCELLED',
            costUsd: lastCostRef.current,
          }, { stage: 'stream' });
        } else {
          // A stalled stream (SseStallError) is a DEAD TRANSPORT, not a
          // failed run: the backend may well still be generating. Name
          // the condition honestly, in the card AND on the
          // console (Report-issue picks up the chat copy; the console
          // line carries the run id for server-side correlation).
          const isStall = err instanceof SseStallError;
          // Cast defeats TS's flow narrowing: it pins `.current` to the
          // `undefined` assigned at run start and can't see the mutation
          // inside `handleSseEvent`, so `.slice` would type as `never`.
          const stallRunId = currentRunIdRef.current as string | undefined;
          const msg = isStall
            ? `the live progress stream went quiet (no events for ${Math.round((err as SseStallError).silentMs / 1000)}s) and was closed. ` +
              `The run may still be finishing on the server — retry in a minute, or start the run again.` +
              (stallRunId ? ` (run ${stallRunId.slice(0, 8)})` : '')
            : httpErrorDetail(err) ?? (err instanceof Error ? err.message : String(err));
          if (isStall) {
            console.error('[useSpecDrivenTrigger] SSE stream stalled — closing the run card', {
              runId: currentRunIdRef.current,
              liveKey,
              eventsReceived,
              silentMs: (err as SseStallError).silentMs,
            });
          }
          dispatch(
            liveRunEvent({
              key: liveKey,
              event: { event: 'error', code: 'INTERNAL', message: msg },
            }),
          );
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error', connectionLost: !!currentRunIdRef.current });
          appendErrorToChat(`Spec-Driven Agent stream error: ${msg}`);
          reportError(
            isStall
              ? 'Spec-Driven Agent: live progress stream went quiet'
              : 'Spec-Driven Agent stream error', { error: err },
          );
          reportRunFinished({
            ok: false,
            runId: currentRunIdRef.current,
            errorCode: 'INTERNAL',
            costUsd: lastCostRef.current,
          }, { stage: isStall ? 'stall' : 'stream', error: err, eventsReceived });
        }
      } finally {
        // Reader-exit trace: names HOW the event loop ended and how many
        // events it saw, so a frozen-card report can be told apart from a
        // clean run at a glance in the browser console.
        console.debug('[useSpecDrivenTrigger] SSE event loop ended', {
          runId: currentRunIdRef.current,
          liveKey,
          eventsReceived,
          terminalEventSeen,
          abortRequested: abortRequestedRef.current,
        });
        abortRef.current = null;
        isRunningRef.current = false;
        clearFailsafeTimer();
        // Belt-and-braces: any exit path that skipped the terminal
        // handling above (e.g. the abort break without an AbortError)
        // still snapshots the card into the message and drops the live
        // entry — finalizeLiveRun is idempotent.
        finalizeLiveRun(liveKey, streamingId);
        activeCardRef.current = null;
        // Release the global run slot in EVERY exit path — including a
        // stream that simply ends without a `done` event (backend
        // closed early), which dispatches nothing else.
        dispatch(releaseRunSlot());
        void ownership.claim?.then((release) => release?.());
        releaseProject();
        if (mountedRef.current) setIsGenerating(false);
      }
    },
    [
      appendAssistantMessage,
      appendErrorToChat,
      clearFailsafeTimer,
      currentProjectRef,
      dispatch,
      finalizeLiveRun,
      handleSseEvent,
      reportRunFinished,
      setIsGenerating,
    ],
  );

  /**
   * Main entry point called from `useAssistantLogic.handleAction`.
   * Decides whether to open the BYOK modal or start the run immediately.
   */
  const handleTrigger = useCallback(
    async (payload: TriggerSpecDrivenPayload) => {
      // Check the per-instance ref AND the global run flag (fresh from
      // the store) — the run may be owned by the other mounted instance.
      if (isRunningRef.current || dispatch(isSpecDrivenRunActive())) {
        track('spec_run_blocked', { reason: 'already_running' });
        appendErrorToChat(
          'Spec-Driven Agent is already running — please wait for it to finish or click Stop.',
        );
        return;
      }
      // Already authorised — a BYOK key is stored, or the free tier was
      // opted into on a previous run: start directly. `planApproved` is set
      // here because there is no separate plan-review step.
      const stored = readRunTier(false).tier;
      if (stored === 'own_key' || stored === 'free') {
        await startRun({ ...payload, planApproved: true });
        return;
      }
      // First run, no key: DON'T interrupt with the BYOK popup. Default to
      // the keyless free tier and run immediately — the run's chat note
      // (see `startRun`) tells the user they can add their own API key for
      // higher-quality results. Only fall back to the dialog when the server
      // doesn't actually offer the free tier (old backend / offline →
      // config.free_tier.available === false).
      const cfg = await getSpecDrivenConfig();
      if (cfg.free_tier.available) {
        writeFreeTierSelected(true);
        await startRun({ ...payload, planApproved: true });
        return;
      }
      track('spec_run_blocked', { reason: 'needs_key' });
      dispatch(openByokDialog(payload));
    },
    [appendErrorToChat, dispatch, startRun],
  );

  /**
   * If there's a pending trigger AND the user just saved a key (the
   * dialog is closed and `apiKeyInStore` flipped to true), resume the
   * run automatically.
   *
   * BOTH always-mounted hook instances (AssistantWidget +
   * AssistantWorkspaceDrawer) run this effect in the same React commit
   * with the same closure-captured `pendingTrigger`. Consumption MUST
   * therefore go through `consumePendingTrigger`, which reads the LIVE
   * store state and clears the trigger in one synchronous dispatch —
   * only the first instance gets a non-null trigger, so only one paid
   * run can ever start.
   */
  useEffect(() => {
    if (!pendingTrigger) return;
    if (byokDialogOpen) return;
    // Resume when the run is authorised: a BYOK key was saved, OR the keyless
    // free tier was opted into (which sets no apiKeyInStore — without this the
    // free run would silently never start).
    if (!apiKeyInStore && !readFreeTierSelected()) return;
    if (isRunningRef.current) return;
    const trigger = dispatch(consumePendingTrigger());
    if (!trigger) return;
    void startRun(trigger);
  }, [pendingTrigger, apiKeyInStore, byokDialogOpen, dispatch, startRun]);

  /** Close this page's stream of the run; what `abortActive` and `leaveActive` share. */
  const closeStream = useCallback(() => {
    abortRequestedRef.current = true;
    clearFailsafeTimer();
    try {
      abortRef.current?.();
    } catch {
      /* ignore */
    }
    abortRef.current = null;
  }, [clearFailsafeTimer]);

  const abortActive = useCallback(() => {
    closeStream();
    // Only reset run state if a run was actually in progress. We
    // intentionally do NOT close the BYOK dialog here — the user may
    // have it open for a different future run, and forcibly closing
    // it would disrupt that flow.
    if (isRunningRef.current) {
      // Stop the run SERVER-SIDE too, not just the local SSE reader — this is
      // what keeps New Chat / Stop from orphaning a run that keeps billing the
      // user's key. Only ever this session's own runId.
      cancelRunOnServer(currentRunIdRef.current);
      clearActiveSpecDrivenRun(currentRunIdRef.current);
      isRunningRef.current = false;
      setIsGenerating(false);
      dispatch(resetRun());
      // Snapshot the card into the message NOW — a hung stream may never
      // surface the AbortError that would otherwise drive the finalize
      // path in startRun's catch/finally (both of which stay idempotent
      // no-ops after this). The line goes with it: a moment later the chat may
      // show another project. The failsafe closed its card itself: no line then.
      if (activeCardRef.current) {
        const stopped = finalizeLiveRun(
          activeCardRef.current.liveKey,
          activeCardRef.current.streamingId,
          { stoppedByUser: true },
        );
        if (stopped) appendAssistantMessage('⏹ Spec-Driven Agent run stopped by user.');
        activeCardRef.current = null;
      }
      // User-initiated stop is a terminal outcome — report it (the
      // exactly-once guard in reportRunFinished absorbs the AbortError
      // catch in startRun firing right after this).
      reportRunFinished({
        ok: false,
        runId: currentRunIdRef.current,
        errorCode: 'CANCELLED',
        costUsd: lastCostRef.current,
      }, { stage: 'stream' });
    }
  }, [appendAssistantMessage, cancelRunOnServer, closeStream, dispatch, finalizeLiveRun, reportRunFinished, setIsGenerating]);

  /**
   * The project of the running run is being replaced: stop the run on the server, but do not guess
   * its end. The card leaves the chat and the saved pointer stays, so opening the project again
   * follows the run to its real end (the effect above), with its files and as the next edit's base.
   */
  const leaveActive = useCallback(() => {
    const runId = currentRunIdRef.current;
    const card = activeCardRef.current;
    // Before the server named the run there is nothing to come back to.
    if (!isRunningRef.current || !runId || !card) {
      abortActive();
      return;
    }
    closeStream();
    cancelRunOnServer(runId);
    isRunningRef.current = false;
    // Told when the end is read, as after a reload.
    runFinishedReportedRef.current = true;
    runAnalyticsRef.current = null;
    activeCardRef.current = null;
    setMessages((prev) => prev.filter((m) => m.id !== card.streamingId));
    dispatch(liveRunEnded({ key: card.liveKey }));
    dispatch(resetRun());
    setIsGenerating(false);
  }, [abortActive, cancelRunOnServer, closeStream, dispatch, setIsGenerating, setMessages]);

  // Wire up the internal ref so the failsafe timer callback can
  // invoke the same abort logic without circular deps.
  abortActiveInternalRef.current = abortActive;

  return { handleTrigger, abortActive, leaveActive, resumeRun, reconnectRun };
}
