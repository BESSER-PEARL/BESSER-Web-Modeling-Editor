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
 *     modeling state. It only appends messages and consumes the SSE (a
 *     BESSER Lab run's result goes to the lab feature's `handleLabDone`).
 *   - The BYOK key is read on demand from sessionStorage. It is never
 *     stored in any React state or Redux action payload.
 */

import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { getGitHubAuthState } from '../../../shared/services/github/githubAuth';
import i18n from '../../../shared/i18n';
import { track, type SpecRunStopReason, type SpecRunTier } from '../../../shared/services/analytics/events';
import { catalogModelIds, runProperties, trackRunFinished, type RunAnalytics, type RunFinishDetails } from '../runAnalytics';

import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { cancelSpecDrivenRun, wasSpecDrivenRunCancelAccepted } from '../../../shared/api/specDriven';
import type { LabAction, LabDone, LabIssueRef, LabReviewTask } from '../../../shared/api/lab';
import { LAB_BUILD } from '../../../shared/constants/constant';
import type { BesserProject } from '../../../shared/types/project';
import { buildProjectPayloadForBackend } from '../../../shared/utils/projectExportUtils';
import { isTraceabilityEnabled, projectRequirements, traceActorName } from '../../../shared/traceability/traceStore';
import { newRunTraceState, noteRunEvent, recordRunInTrace, type RunTraceState } from '../runTrace';
import { getProjectGitHubLink, modelContentFingerprint, modelFingerprint } from '../../../shared/services/storage/projectGitHubLink';
import { recordProjectRunRequest, recordRunSeedModel } from '../../../shared/services/storage/specDrivenRunRecords';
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
  requestTestApp,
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
  readLlmKey,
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
  SpecDrivenWarningView,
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

/**
 * A Spec-Driven Agent run (`/spec-driven/generate`) or a BESSER Lab run
 * (`/lab/message`). Both stream the same events into the same run card and
 * reattach after a reload the same way; a lab run has no project trace and
 * reports to nobody.
 */
type RunKind = 'spec' | 'lab';

/** A chat line of a lab run's lifecycle, translated; a Spec-Driven run's lines stay in English. */
const labLine = (key: string, defaultValue: string, values: Record<string, unknown> = {}): string =>
  i18n.t(`lab.chat.${key}`, { defaultValue, ...values });

/** The lab's API, loaded on demand: only the lab build sends lab runs, so public builds never fetch it. */
let labApi: Promise<typeof import('../../../shared/api/lab')> | null = null;
const loadLabApi = () => (labApi ??= import('../../../shared/api/lab'));

/**
 * Why the lab refused a run before it started: a lab refusal (`{detail: {code, message}}`, e.g. `change_busy`
 * naming who runs the change) in the server's words; otherwise the status, with the server's text where it says more.
 */
/** How many times one lab message follows its run again after the stream was cut (a 40-minute run behind a
 * proxy that cuts streams every few minutes needs several). */
const LAB_REFOLLOW_LIMIT = 8;

async function labRefusalLine(error: SseHttpError): Promise<string> {
  const refusal = (await loadLabApi()).labRefusal(error);
  if (refusal.code !== 'unknown') return refusal.message;
  const detail = refusal.message;
  switch (error.status) {
    case 401:
      return labLine('refused.sessionExpired', 'Your GitHub session has expired. Sign in again, then send your message again.');
    case 403:
      return labLine('refused.notAllowed', 'Your GitHub login is not allowed to use BESSER Bootstrapped on this instance.');
    case 409:
      return labLine(
        'refused.busy',
        'BESSER Bootstrapped is busy with another run or change action. Send your message again when it has finished.',
      );
    case 503:
      return labLine('refused.unavailable', 'BESSER Bootstrapped is not available on this server: {{detail}}', { detail });
    default:
      return detail;
  }
}

/** The run whose events are being consumed: its kind, live card and project. */
interface RunContext {
  kind: RunKind;
  liveKey: string;
  streamingId: string;
  projectId: string;
  /** Called with the run id of the `start` event. */
  onStart?: (runId: string) => void;
  /** A lab run: the model of its change the request carried; absent when none or not known (after a reload). */
  labSentModel?: unknown;
  /** A lab run: the lab user's session, which the lab's cancel route needs. */
  githubSession?: string;
  /** What a Spec-Driven run does ("modify" edits an existing app), for the card's wording; absent when unknown. */
  mode?: SpecDrivenMode;
}

/**
 * Set while the page unloads (a reload, a tab close): a lab stream cut then is not a failed
 * run, and the reloaded page follows the run again. `beforeunload` comes before the browser
 * cuts the page's requests; a leave prompt the user answers with "stay" clears the flag.
 */
let pageUnloading = false;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (event) => {
    pageUnloading = true;
    // Runs once every listener has answered: a prompt the user stayed on leaves the page alive.
    setTimeout(() => {
      if (event.defaultPrevented || event.returnValue) pageUnloading = false;
    }, 0);
  });
  window.addEventListener('pagehide', () => {
    pageUnloading = true;
  });
  window.addEventListener('pageshow', () => {
    pageUnloading = false;
  });
}

/**
 * Whether `error` ended a lab stream only because the page is unloading (a browser may cut
 * it as a network error or as an abort; the caller rules out the user's own Stop).
 */
const cutByUnload = (error: unknown): boolean =>
  pageUnloading && !(error instanceof SseHttpError) && !(error instanceof SseStallError);

/** A run to follow through its durable event log: after a reload, or one the lab says is in progress. */
interface FollowedRun {
  runId: string;
  projectId: string;
  /** Milliseconds since the epoch. */
  startedAt: number;
  kind: RunKind;
  /** A lab run's session for its routes, when the caller has it; else the tab's sign-in. */
  githubSession?: string;
}

/** `events`, noting a 409 refusal of the request before rethrowing it. */
async function* noteBusyRefusal<E>(events: AsyncGenerator<E, void, void>, onBusy: () => void): AsyncGenerator<E, void, void> {
  try {
    yield* events;
  } catch (error) {
    if (error instanceof SseHttpError && error.status === 409) onBusy();
    throw error;
  }
}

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

/** Whether this page can resume run `runId` (its card must also say the server kept it). */
export const canResumeSpecDrivenRun = (runId: string | undefined): boolean =>
  !!runId && resumableRun?.runId === runId;

/**
 * Whether the user's Stop ended the run, so its output is partial: the server
 * says so on `done`; an older server only tells by this tab's accepted stop
 * request together with an incomplete result.
 */
export function wasStoppedByUser(event: Extract<SpecDrivenEvent, { event: 'done' }>, runId: string | undefined): boolean {
  if (typeof event.cancelled === 'boolean') return event.cancelled;
  return !!runId && wasSpecDrivenRunCancelAccepted(runId) && event.incomplete === true;
}

/**
 * Hand a lab run's result to the lab feature, which puts a proposed model into
 * the project. Loaded on demand: only a BESSER Lab instance ever needs it.
 */
async function applyLabDone(lab: LabDone, sentModel: unknown): Promise<void> {
  try {
    const { handleLabDone } = await import('../../lab');
    await handleLabDone(lab, sentModel);
  } catch (error) {
    reportError(
      i18n.t('lab.errors.applyResult', {
        defaultValue: 'The result of the lab run could not be applied to the project.',
      }),
      { error },
    );
  }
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
  /**
   * A lab run this tab started finished while the tab followed it, its cut stream followed again included. Not for
   * a teammate's run, another tab's, or one read back after a reload: only the sender acts on the result.
   */
  onLabDone?: (lab: LabDone) => void;
}

/** One chat message for BESSER Lab. */
export interface LabMessageParams {
  message: string;
  /** The session of the signed-in GitHub user (`X-GitHub-Session`). */
  githubSession: string;
  action?: LabAction;
  /** The change the message goes to: the one open in the tab. */
  changeId: string;
  /** A task on the change's pull requests (fix CI, address comments, resolve conflicts); it forces a build. */
  review?: LabReviewTask;
  /** The GitHub issue the change starts from. */
  issue?: LabIssueRef;
}

/** A lab run in progress to follow in the chat (its change's thread names it). */
export interface LabRunToFollow {
  runId: string;
  /** Milliseconds since the epoch. */
  startedAt: number;
  githubSession: string;
}

export interface UseSpecDrivenTriggerReturn {
  handleTrigger: (payload: TriggerSpecDrivenPayload) => Promise<void>;
  /**
   * Send a message to BESSER Lab and drive its run in the chat: the same run
   * slot, live card and event loop as a Spec-Driven run, without the key
   * dialog, the run-mode decision or the report to the modeling agent.
   */
  handleLabMessage: (params: LabMessageParams) => Promise<void>;
  /** Follow a lab run in progress through its durable event log: a live card that ends as the run does. */
  followLabRun: (run: LabRunToFollow) => Promise<void>;
  abortActive: () => void;
  /** Resume an interrupted run this page started; offered when `canResumeSpecDrivenRun`. */
  resumeRun: (runId: string) => void;
  /**
   * Stop following the run in progress here without stopping it on the server, and drop its live card: the lab's
   * open change changed, and the run goes on for its own change's chat.
   */
  detachActive: () => void;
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
  /** The current lab run's session for the run routes (`labRunHeaders`); null for any other run. */
  const labSessionRef = useRef<string | null>(null);
  /** Set by `detachActive`: the stream was closed here, the run goes on; nothing is said about it in this chat. */
  const detachedRef = useRef(false);

  // Timeout handle for the COST_CAP/TIMEOUT failsafe. Cleared when
  // the `done` event finally arrives, or when the stream finishes
  // naturally, or on abort.
  const failsafeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- onRunFinished bookkeeping ----
  // The callback is kept in a ref so an inline arrow passed by the
  // caller doesn't thrash the useCallback dep chains below.
  const onRunFinishedRef = useRef(options.onRunFinished);
  onRunFinishedRef.current = options.onRunFinished;
  const onLabDoneRef = useRef(options.onLabDone);
  onLabDoneRef.current = options.onLabDone;
  /** The lab runs this tab started, by run id: `onLabDone` is for these alone. */
  const labRunsSentRef = useRef(new Set<string>());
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
  // A lab stream that was cut (a proxy, the network) while its run may still go on the server: the lab message
  // path then follows the run again instead of leaving an error card.
  const labStreamCutRef = useRef(false);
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
      cancelSpecDrivenRun(runId, { githubSession: labSessionRef.current });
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
   * reducer are never overwritten.
   */
  const finalizeLiveRun = useCallback(
    (
      liveKey: string,
      messageId: string,
      opts: { statusIfRunning?: 'done' | 'error'; finishedAt?: number; stoppedByUser?: boolean } = {},
    ) => {
      const live = dispatch(readLiveSpecDrivenRun(liveKey));
      if (!live) return;
      dispatch(liveRunEnded({ key: liveKey }));
      const snapshot: SpecDrivenMessageState = {
        ...live,
        ...(opts.finishedAt ? { finishedAt: opts.finishedAt } : {}),
        ...(opts.stoppedByUser ? { stoppedByUser: true } : {}),
        liveKey: undefined,
        status:
          live.status === 'running'
            ? (opts.statusIfRunning ?? 'done')
            : live.status,
      };
      upsertCardMessage(messageId, snapshot, { stopStreaming: true });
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
    async (event: SpecDrivenEvent, run: RunContext): Promise<void> => {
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
      // what its stream said. A warning (COST_CAP, TIMEOUT, INCOMPLETE) is not an end. A lab run changes
      // BESSER's own code, not the project, so it is not part of the project's trace.
      if (
        run.kind === 'spec' &&
        (event.event === 'done' || (event.event === 'error' && !['COST_CAP', 'TIMEOUT', 'INCOMPLETE'].includes(event.code)))
      ) {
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
          ...(run.kind === 'lab' ? { kind: 'lab' as const } : {}),
        });
      }

      switch (event.event) {
        case 'start': {
          if (!isLlmProviderId(event.provider)) {
            console.warn('[useSpecDrivenTrigger] start event with invalid provider', event);
          }
          currentRunIdRef.current = event.runId;
          run.onStart?.(event.runId);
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
        case 'cost': {
          lastCostRef.current = event.usd;
          return;
        }
        case 'done': {
          clearFailsafeTimer();
          if (abortRequestedRef.current) return;
          if (run.kind === 'lab') {
            // The card shows the plan or the build; there is no download and no app to announce.
            clearActiveSpecDrivenRun(event.runId || currentRunIdRef.current);
            finalizeLiveRun(run.liveKey, run.streamingId, { finishedAt: Date.now() });
            if (event.lab) {
              const lab = event.lab;
              // Loaded here so the lab card stays out of the public main chunk.
              const { labRunDetails } = await import('@/components/chatbot-kit/ui/lab-run-result');
              setMessages((prev) => {
                // The change's plans so far, as its thread numbers them (first plan 1).
                const planVersion =
                  lab.step === 'plan'
                    ? 1 +
                      prev.filter(
                        (m) =>
                          m.id !== run.streamingId &&
                          m.specDriven?.lab?.step === 'plan' &&
                          m.specDriven.lab.changeId === lab.changeId,
                      ).length
                    : null;
                return prev.map((m) => (m.id === run.streamingId ? { ...m, labRun: labRunDetails(lab, planVersion) } : m));
              });
              await applyLabDone(lab, run.labSentModel);
              if (labRunsSentRef.current.has(event.runId || currentRunIdRef.current || '')) onLabDoneRef.current?.(lab);
            }
            return;
          }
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
            // The shell updates the project's test app with this run's app, if it has one and the run is clean.
            dispatch(
              requestTestApp({
                runId: doneRunId,
                projectId: run.projectId,
                automatic: true,
                // The run card's own count where the backend tells them apart: `blockerCount` also holds
                // findings that are only not confirmed.
                clean:
                  !incomplete &&
                  (unresolvedBlockerCount({ blockerCount, notConfirmedCount, unresolvedBlockerCount: realBlockerCount, unverified }) ??
                    blockerCount) === 0,
              }),
            );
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
              : 'your application code';
            const withGen = generatorUsed
              ? ` with BESSER's \`${generatorUsed}\` generator`
              : '';
            // An edit of an existing app says what it changed, not what it generated.
            const edited = event.mode === 'modify';
            const changed = event.changedFileCount;
            const whatPhrase = !edited
              ? `Generated ${filesPhrase}${withGen}`
              : typeof changed !== 'number'
                ? 'Updated your application'
                : changed === 0
                  ? 'Changed no files of your application'
                  : `Updated **${changed}** file${changed === 1 ? '' : 's'} of your application`;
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
            // Three outcomes, three honest messages:
            //   - clean success;
            //   - the loop COMPLETED but left blocker-severity issues
            //     (blockerCount > 0) — the run did not "stop early", it
            //     finished with unresolved issues;
            //   - the loop was genuinely cut short (turn cap, provider
            //     error, cancellation) — "stopped early" is accurate.
            const incompleteMessage =
              blockerCount > 0
                ? `⚠️ ${whatPhrase}, but the run **finished with ${blockerCount} unresolved implementation or verification issue${blockerCount === 1 ? '' : 's'}**. The ${edited ? 'updated' : 'generated'} app is **not verified complete**.${topPhrase} Start a follow-up ${edited ? 'run' : 'generation'} to address ${blockerCount === 1 ? 'it' : 'them'}, or use the **Download** button on the run card to save the code as-is.`
                : `⚠️ ${whatPhrase}, but the run **stopped early — the output may be incomplete**.${event.incompleteReason ? ` ${event.incompleteReason}` : ``}${topPhrase} Start another ${edited ? 'run' : 'generation'} to finish the remaining changes, or use the **Download** button on the run card to save it.`;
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
            const appNoun = `${edited ? 'updated' : 'generated'} app`;
            const reasonPhrase = unverifiedReason ? ` ${unverifiedReason}` : '';
            appendAssistantMessage(
              incomplete
                ? `${incompleteMessage}${unenforcedPhrase ? ` ${unenforcedPhrase}` : ''}`
                : unenforcedCount > 0
                  ? `⚠️ ${whatPhrase}, but ${unenforcedPhrase}${checksPhrase}${unverified ? ` The ${appNoun} is also **not verified**.${reasonPhrase}` : ''}${topPhrase} Use the **Download** button on the run card to save the code as-is.`
                  : unverified
                    ? `⚠️ ${whatPhrase}, but the ${appNoun} is **not verified**.${reasonPhrase}${unresolved > 0 ? ` ${unresolvedPhrase}` : ''}${topPhrase} Use the **Download** button on the run card to save the code as-is.`
                    : unresolved > 0
                      ? `⚠️ ${whatPhrase}, but ${unresolvedPhrase}${notConfirmedPhrase}${topPhrase} Use the **Download** button on the run card to save the code as-is.`
                      : `✅ ${whatPhrase}.${checksPhrase}${splitPhrase}${topPhrase} Use the **Download** button on the run card to save it.`,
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
            if (run.kind === 'spec') track('spec_run_warning', { code: event.code });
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
          // A lab run uses the server's key, never the user's.
          if (event.code === 'INVALID_KEY' && run.kind === 'spec') {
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
          } else if (run.kind === 'lab') {
            const line = labLine('runError', 'BESSER Bootstrapped error ({{code}}): {{message}}', {
              code: event.code,
              message: event.message,
            });
            appendErrorToChat(`❌ ${line}`);
            reportError(line);
          } else {
            appendErrorToChat(
              `❌ Spec-Driven Agent error (${event.code}): ${event.message}`,
            );
            reportError(`Spec-Driven Agent: ${event.code}`);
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
      setMessages,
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

  const recoveryProjectId = currentProjectRef.current?.id;

  /**
   * Show a run the server already holds on a new card, until it ends: one that survived a page reload, a lab run
   * followed from its change's thread, or an interrupted run the user resumes. `open` opens its stream (by default
   * the run's events replayed from the start); `resumed` is a resumed run's request. The run is adopted only when
   * no live tab still owns it (a reload or a closed tab releases ownership) and the run slot is free: two assistant
   * surfaces mount this hook, and exactly one becomes the subscriber.
   */
  const followRun = useCallback(
    async (target: FollowedRun, open?: () => SpecDrivenRunHandle, resumed?: StartSpecDrivenRunParams): Promise<void> => {
      const isLab = target.kind === 'lab';
      const releaseOwnership = await claimSpecDrivenRunOwnership(target.runId, {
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
      // The adopted run is this project's run: no other tab starts one meanwhile. A lab run belongs to its change,
      // on which the lab itself refuses a second run.
      const releaseProject = isLab ? () => undefined : await claimSpecDrivenProjectRun(target.projectId);
      if (
        isRunningRef.current ||
        (currentProjectRef.current?.id ?? '') !== target.projectId ||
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
      dispatch(liveRunStarted({ key: liveKey, isLabRun: isLab }));
      const streamingId = appendAssistantMessage('', {
        isStreaming: true,
        specDriven: isLab ? { ...emptyCard(liveKey), isLabRun: true } : emptyCard(liveKey),
      });

      isRunningRef.current = true;
      abortRequestedRef.current = false;
      detachedRef.current = false;
      // A lab run reports to nobody, reattached or not.
      runFinishedReportedRef.current = isLab;
      currentRunIdRef.current = target.runId;
      activeRunStartedAtRef.current = target.startedAt;
      runProjectNameRef.current = currentProjectRef.current?.name;
      if (!isLab) {
        // After a reload only the tab's current tier choice is known, not the run's own set-up.
        const tier = currentRunTier();
        runAnalyticsRef.current = {
          properties: runProperties({ ...tier, explicitMode: false, reattached: true }),
          startedAt: target.startedAt,
        };
        if (resumed) {
          runTraceRef.current = newRunTraceState((resumed.requirements ?? []).map((r) => r.id));
        } else {
          track('spec_run_reattached', { ...runAnalyticsRef.current.properties, age_ms: Date.now() - target.startedAt });
        }
      }
      // The running card itself is intentionally not persisted. Replay from the
      // beginning so the new card reconstructs every phase and tool entry.
      lastSequenceRef.current = 0;
      activeCardRef.current = { liveKey, streamingId };
      setIsGenerating(false);

      // A lab's run routes need the lab user's session; it is known while the sign-in is still checked.
      labSessionRef.current = isLab ? target.githubSession ?? getGitHubAuthState().session : null;
      const session = labSessionRef.current;
      const handle = open ? open() : session ? followSpecDrivenRun(target.runId, 0, session) : followSpecDrivenRun(target.runId, 0);
      abortRef.current = handle.abort;
      const runCtx: RunContext = {
        kind: target.kind,
        liveKey,
        streamingId,
        projectId: target.projectId,
        mode: resumed?.mode,
      };
      let terminalEventSeen = false;
      // As in `driveRun`: a stream the unloading page cut is followed again after the reload.
      let leftToReload = false;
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
          const message = isLab
            ? labLine('streamClosed', 'The lab run stream closed before reporting a result.')
            : 'The saved generation run ended without a final result.';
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
            runId: target.runId,
            errorCode: 'INTERNAL',
            costUsd: lastCostRef.current,
          }, { stage: 'stream_ended_early' });
        }
      } catch (error) {
        const isAbort = error instanceof DOMException && error.name === 'AbortError';
        leftToReload = isLab && !abortRequestedRef.current && cutByUnload(error);
        if (!isAbort && !leftToReload) {
          if (
            error instanceof SseHttpError &&
            (error.status === 404 || error.status === 410)
          ) {
            clearActiveSpecDrivenRun(target.runId);
          }
          const message = error instanceof Error ? error.message : String(error);
          dispatch(
            liveRunEvent({
              key: liveKey,
              event: { event: 'error', code: 'INTERNAL', message },
            }),
          );
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error' });
          if (isLab && !(error instanceof SseHttpError)) {
            labStreamCutRef.current = true;
            appendAssistantMessage(
              labLine('streamCut', 'The connection to the run was cut ({{error}}). Reconnecting to it if it is still running.', { error: message }),
            );
          } else if (isLab) {
            const line = labLine('streamError', 'BESSER Bootstrapped stream error: {{error}}', { error: message });
            appendErrorToChat(line);
            reportError(line, { error });
          } else {
            appendErrorToChat(`Could not ${resumed ? 'resume' : 'reconnect to'} generation ${target.runId.slice(0, 8)}: ${message}`);
            reportError(resumed ? 'Could not resume the generation' : 'Could not reconnect to the active generation', { error });
          }
          reportRunFinished({
            ok: false,
            runId: target.runId,
            errorCode: 'INTERNAL',
            costUsd: lastCostRef.current,
          }, { stage: 'reattach', error });
        }
      } finally {
        abortRef.current = null;
        isRunningRef.current = false;
        clearFailsafeTimer();
        if (!leftToReload) finalizeLiveRun(liveKey, streamingId);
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

  // A page reload destroys React state and the old fetch reader, but the
  // backend worker continues independently: follow the run the saved
  // pointer names. The pointer is shared by every tab (see `followRun`).
  useEffect(() => {
    // The lab follows a run from its change's thread instead (`followLabRun`).
    if (LAB_BUILD) return;
    const saved = readActiveSpecDrivenRun(recoveryProjectId);
    if (!saved || !recoveryProjectId || saved.projectId !== recoveryProjectId) return;
    if (isRunningRef.current) return;
    void followRun({
      runId: saved.runId,
      projectId: saved.projectId,
      startedAt: saved.startedAt,
      kind: saved.version === 2 && saved.kind === 'lab' ? 'lab' : 'spec',
    });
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
        { runId, projectId: resumable.projectId, startedAt: Date.now(), kind: 'spec' },
        () => startSpecDrivenRun({ ...resumable.params, onRunAccepted: undefined, resumeRunId: runId }),
        resumable.params,
      );
    },
    [appendErrorToChat, dispatch, followRun, setMessages],
  );

  /**
   * Open a run's live card and reset the per-run refs. The caller holds the
   * run slot. Client-generated run key: created BEFORE the backend assigns
   * its run id, it links the card message (`specDriven.liveKey`) to the
   * Redux slice entry every SSE event updates. The slice entry is registered
   * first so the card's store subscription finds it on its very first paint.
   */
  const beginRun = useCallback(
    (opts: {
      kind: RunKind;
      projectId: string;
      projectName?: string;
      introText?: string;
      notice?: SpecDrivenWarningView;
      mode?: SpecDrivenMode;
    }): RunContext => {
      if (opts.introText) appendAssistantMessage(opts.introText);
      const liveKey = createMessageId();
      const isLabRun = opts.kind === 'lab';
      dispatch(liveRunStarted({ key: liveKey, notice: opts.notice, isLabRun }));
      const streamingId = appendAssistantMessage('', {
        isStreaming: true,
        specDriven: isLabRun ? { ...emptyCard(liveKey), isLabRun } : emptyCard(liveKey),
      });

      isRunningRef.current = true;
      abortRequestedRef.current = false;
      detachedRef.current = false;
      // A lab run reports to nobody: no run analytics, no finish notice and
      // no `generator_result` to the modeling agent.
      runFinishedReportedRef.current = opts.kind === 'lab';
      currentRunIdRef.current = undefined;
      lastCostRef.current = undefined;
      activeRunStartedAtRef.current = Date.now();
      runProjectNameRef.current = opts.projectName;
      lastSequenceRef.current = 0;
      activeCardRef.current = { liveKey, streamingId };
      // The run card is the progress surface from here on — CLEAR the
      // chat's typing indicator instead of pinning it for the whole run.
      setIsGenerating(false);
      return { kind: opts.kind, liveKey, streamingId, projectId: opts.projectId, mode: opts.mode };
    },
    [appendAssistantMessage, dispatch, setIsGenerating],
  );

  /**
   * Open the run's stream and consume it to its end: every event goes
   * through `handleSseEvent`; a stream that fails to open, ends without a
   * result, stalls or is aborted is finalized here. Every exit path
   * finalizes the card and releases the run slot; `onEnded` runs then too.
   */
  const driveRun = useCallback(
    async (run: RunContext, open: () => SpecDrivenRunHandle, onEnded?: () => void): Promise<void> => {
      const { liveKey, streamingId } = run;
      const isLab = run.kind === 'lab';
      labSessionRef.current = isLab ? run.githubSession ?? null : null;
      let handle: SpecDrivenRunHandle;
      try {
        handle = open();
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const message = isLab
          ? labLine('startFailed', 'BESSER Bootstrapped failed to start: {{error}}', { error: reason })
          : `Spec-Driven Agent failed to start: ${reason}`;
        dispatch(
          liveRunEvent({
            key: liveKey,
            event: { event: 'error', code: 'INTERNAL', message },
          }),
        );
        finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error' });
        appendErrorToChat(message);
        reportError(isLab ? message : 'Spec-Driven Agent failed to start', { error: err });
        isRunningRef.current = false;
        activeCardRef.current = null;
        setIsGenerating(false);
        dispatch(releaseRunSlot());
        reportRunFinished({ ok: false, errorCode: 'INTERNAL' }, { stage: 'start', error: err });
        return;
      }

      abortRef.current = handle.abort;

      let terminalEventSeen = false;
      let eventsReceived = 0;
      // The page is unloading: the card stays live (unsaved) and the reloaded page follows the run.
      let leftToReload = false;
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
          await handleSseEvent(event, run);
        }
        if (!abortRequestedRef.current && !terminalEventSeen) {
          const message = isLab
            ? labLine('streamClosed', 'The lab run stream closed before reporting a result.')
            : `The ${run.mode === 'modify' ? 'update' : 'generation'} stream closed before reporting a final result.`;
          // Synthetic terminal event through the SAME single write path
          // as real SSE errors — the card gets the red status + notice.
          dispatch(
            liveRunEvent({
              key: liveKey,
              event: { event: 'error', code: 'INTERNAL', message },
            }),
          );
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error' });
          if (isLab) {
            appendErrorToChat(message);
            reportError(message);
          } else {
            appendErrorToChat(`Spec-Driven Agent stream ended early: ${message}`);
            reportError('Spec-Driven Agent stream ended early');
          }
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
        if (isLab && !abortRequestedRef.current && cutByUnload(err)) {
          leftToReload = true;
        } else if (detachedRef.current) {
          // Detached: the run goes on for its own change's chat.
        } else if (isAbort) {
          finalizeLiveRun(liveKey, streamingId);
          appendAssistantMessage(
            `⏹ ${isLab ? labLine('stopped', 'BESSER Bootstrapped run stopped by user.') : 'Spec-Driven Agent run stopped by user.'}`,
          );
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
          // A lab request the server refused (busy, signed out, not allowed) says why, not a status code.
          const refusal = isLab && err instanceof SseHttpError ? await labRefusalLine(err) : null;
          const msg = refusal
            ? refusal
            : isLab && isStall
            ? labLine(
                'stalled',
                'the live progress stream went quiet (no events for {{seconds}} s) and was closed. The run may still be going on the server.',
                { seconds: Math.round((err as SseStallError).silentMs / 1000) },
              )
            : isStall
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
          finalizeLiveRun(liveKey, streamingId, { statusIfRunning: 'error' });
          if (isLab && !refusal) {
            labStreamCutRef.current = true;
            appendAssistantMessage(
              labLine('streamCut', 'The connection to the run was cut ({{error}}). Reconnecting to it if it is still running.', { error: msg }),
            );
          } else if (isLab) {
            appendErrorToChat(refusal as string);
            reportError(refusal as string, { error: err });
          } else {
            appendErrorToChat(`Spec-Driven Agent stream error: ${msg}`);
            reportError(
              isStall
                ? 'Spec-Driven Agent: live progress stream went quiet'
                : 'Spec-Driven Agent stream error', { error: err },
            );
          }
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
        if (!leftToReload) finalizeLiveRun(liveKey, streamingId);
        activeCardRef.current = null;
        // Release the global run slot in EVERY exit path — including a
        // stream that simply ends without a `done` event (backend
        // closed early), which dispatches nothing else.
        dispatch(releaseRunSlot());
        onEnded?.();
        if (mountedRef.current) setIsGenerating(false);
      }
    },
    [
      appendAssistantMessage,
      appendErrorToChat,
      clearFailsafeTimer,
      dispatch,
      finalizeLiveRun,
      handleSseEvent,
      reportRunFinished,
      setIsGenerating,
    ],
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

      const run = beginRun({
        kind: 'spec',
        projectId: runProject.id,
        projectName: runProject.name,
        // Worded from the mode settled above, not from the agent's banner: the
        // agent sends the trigger before this decision is made.
        introText: i18n.t(runDecision.mode === 'modify' ? 'assistant.runCard.introModify' : 'assistant.runCard.introGenerate'),
        mode: runDecision.mode,
        // Said on the run card rather than as a chat line, so it never
        // repeats what the assistant's own confirmation already said.
        notice: runDecision.baseExpired
          ? { code: 'BASE_EXPIRED', severity: 'info', message: i18n.t('assistant.runCard.rebuildAfterExpiry') }
          : undefined,
      });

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

      resumableRun = null;
      await driveRun(run, () => startSpecDrivenRun(runParams), () => {
        void ownership.claim?.then((release) => release?.());
        releaseProject();
      });
    },
    [
      appendAssistantMessage,
      appendErrorToChat,
      beginRun,
      currentProjectRef,
      dispatch,
      driveRun,
      reportRunFinished,
      setIsGenerating,
    ],
  );

  /** BESSER Lab: follow a run in progress of the open change, as its thread names it. */
  const followLabRun = useCallback(
    ({ runId, startedAt, githubSession }: LabRunToFollow): Promise<void> =>
      followRun({ runId, startedAt, githubSession, kind: 'lab', projectId: currentProjectRef.current?.id ?? '' }),
    [currentProjectRef, followRun],
  );

  /**
   * BESSER Lab: run one step (plan or build) of change `changeId` for the user's
   * message. The request carries the class diagram the lab proposed for the
   * change (pending or kept), which a build step reads as the model of the
   * extension; never another diagram of the project.
   */
  const handleLabMessage = useCallback(
    async ({ message, githubSession, action, changeId, review, issue }: LabMessageParams) => {
      const project = currentProjectRef.current;
      let projectPayload: Record<string, unknown> | null = null;
      if (project) {
        // Loaded on demand like `applyLabDone`: only a BESSER Lab instance needs the lab feature.
        const { labChangeModelPayload } = await import('../../lab');
        projectPayload = labChangeModelPayload(project, changeId);
      }
      const labApi = await loadLabApi();
      if (isRunningRef.current || !dispatch(tryClaimRunSlot())) {
        appendErrorToChat(
          labLine('alreadyRunning', 'BESSER Bootstrapped is already running — please wait for it to finish or click Stop.'),
        );
        return;
      }
      const projectId = project?.id ?? '';
      // This tab's claim on the run, as for a Spec-Driven run, so another tab does not adopt it.
      const ownership: { claim?: Promise<(() => void) | null> } = {};
      const sentDiagrams = (projectPayload?.diagrams as { ClassDiagram?: Array<{ model?: unknown }> } | undefined)?.ClassDiagram;
      const run: RunContext = {
        ...beginRun({ kind: 'lab', projectId, projectName: project?.name }),
        onStart: (runId) => {
          ownership.claim = claimSpecDrivenRunOwnership(runId);
          labRunsSentRef.current.add(runId);
        },
        // What the revised proposal is based on: an edit made after it is not in the revision.
        labSentModel: sentDiagrams?.[0]?.model,
        githubSession,
      };
      let busy = false;
      labStreamCutRef.current = false;
      await driveRun(
        run,
        () => {
          const handle = labApi.startLabRun<SpecDrivenEvent>({
            message,
            action,
            project: projectPayload,
            githubSession,
            changeId,
            review,
            issue,
            // The user's own key when one is saved; without one the run is on the lab's key.
            llm: labApi.labLlmKey(readLlmKey()),
          });
          return {
            ...handle,
            events: noteBusyRefusal(handle.events, () => {
              busy = true;
            }),
          };
        },
        () => {
          void ownership.claim?.then((release) => release?.());
        },
      );
      // Refused because the change has a run in progress (a teammate's, or one this tab lost on a reload
      // elsewhere), or the stream was cut while the run went on: follow it here, so its result and its Stop are
      // in this chat. A stream cut again is followed again while the server still runs it, a bounded number of
      // times (a proxy that cuts long streams cuts each one).
      await ownership.claim?.catch(() => null);
      for (let attempt = 0; attempt < LAB_REFOLLOW_LIMIT && (busy || labStreamCutRef.current); attempt += 1) {
        busy = false;
        labStreamCutRef.current = false;
        if (detachedRef.current || abortRequestedRef.current) return;
        let inProgress: Awaited<ReturnType<typeof labApi.getLabChange>>['run'] = null;
        try {
          inProgress = (await labApi.getLabChange(githubSession, changeId)).run;
        } catch (error) {
          console.warn(`[useSpecDrivenTrigger] the run in progress on change ${changeId} could not be read`, error);
        }
        if (!inProgress) return;
        await followRun({
          runId: inProgress.runId,
          projectId,
          startedAt: inProgress.startedAt * 1000,
          kind: 'lab',
          githubSession,
        });
      }
    },
    [appendErrorToChat, beginRun, currentProjectRef, dispatch, driveRun, followRun],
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

  const abortActive = useCallback(() => {
    abortRequestedRef.current = true;
    clearFailsafeTimer();
    if (abortRef.current) {
      try {
        abortRef.current();
      } catch {
        /* ignore */
      }
      abortRef.current = null;
    }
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
      // no-ops after this).
      if (activeCardRef.current) {
        finalizeLiveRun(
          activeCardRef.current.liveKey,
          activeCardRef.current.streamingId,
        );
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
  }, [cancelRunOnServer, clearFailsafeTimer, dispatch, finalizeLiveRun, reportRunFinished, setIsGenerating]);

  const detachActive = useCallback(() => {
    if (!isRunningRef.current) return;
    detachedRef.current = true;
    abortRequestedRef.current = true;
    clearFailsafeTimer();
    // The card goes with the conversation it was in; the run's own chat shows it again from the thread.
    if (activeCardRef.current) {
      dispatch(liveRunEnded({ key: activeCardRef.current.liveKey }));
      activeCardRef.current = null;
    }
    try {
      abortRef.current?.();
    } catch {
      /* the stream is closing anyway */
    }
    abortRef.current = null;
  }, [clearFailsafeTimer, dispatch]);

  // Wire up the internal ref so the failsafe timer callback can
  // invoke the same abort logic without circular deps.
  abortActiveInternalRef.current = abortActive;

  return { handleTrigger, handleLabMessage, followLabRun, abortActive, detachActive, resumeRun };
}
