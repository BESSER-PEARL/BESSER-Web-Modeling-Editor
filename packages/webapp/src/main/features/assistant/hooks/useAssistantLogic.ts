/**
 * useAssistantLogic -- thin orchestrator that composes focused sub-hooks.
 *
 * Sub-hooks:
 *  - useWebSocketConnection -- connection lifecycle & status
 *  - useStreamingResponse   -- streaming state, chunk assembly, progress
 *  - useModelInjection      -- injection handling, undo/redo, diagram switching
 *
 * This orchestrator owns:
 *  - handleSubmit (sends user messages)
 *  - handleAction (routes backend action payloads)
 *  - The main useEffect that wires up assistantClient handlers
 *  - Message list state and metadata
 *
 * The public API (return value) is identical to the pre-refactor version so
 * that AssistantWidget and AssistantWorkspaceDrawer require zero changes.
 */

import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'react-redux';
import { useTranslation } from 'react-i18next';

import { settleProgressMessage } from './settleProgressMessage';
import { generationKeyLabel } from '../components/GenerationKeyChip';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { getSpecDrivenConfig } from '../../../shared/services/specDrivenConfig';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { countModelElements } from '../../../shared/utils/modelElementCount';
import type {
  LabReviewAction,
  LabReviewActionHandler,
  Message as ChatKitMessage,
} from '@/components/chatbot-kit/ui/chat-message';
import { errorProperties, track } from '../../../shared/services/analytics/events';
import { isAssistantKeyProvider, readLlmKey } from '../../../shared/services/llmKeyStorage';
import { readAssistantAutoScroll, writeAssistantAutoScroll } from '../../../shared/services/storage/preferencesStorage';
import { markMessageSent, takeReplyLatency } from './replyLatency';
import { AT_BOTTOM_TOLERANCE_PX, followsAfterScroll } from './scrollFollow';
import { recentHistoryFrom } from './recentHistory';
import {
  messagesFromProjectConversation,
  projectConversationTurns,
  sameStoredTurns,
  sameTurns,
  toProjectConversation,
  withExchangeUsage,
} from './projectConversation';
import {
  autoFixFailedMessage,
  autoFixInProgressMessage,
  autoFixInterruptedMessage,
  autoFixRemainingMessage,
  autoFixResolvedMessage,
} from './autoFixMessages';
import { AssistantClient, getSharedAssistantClient, INJECTION_FALLBACK_MESSAGE, RESPONSE_STILL_RUNNING_MESSAGE, type AssistantActionPayload, type AssistantClientMode } from '../services';
import {
  autoFixRef,
  conversationStore,
  freshAutoFixState,
  setConversationHandlers,
  voicePlaceholderIdRef,
  wireConversationDispatchers,
} from './assistantConversationStore';
import { UML_BOT_WS_URL, bugReportRepo } from '../../../shared/constants/constant';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { RootState } from '../../../app/store/store';
import {
  updateDiagramModelThunk,
  selectActiveDiagram,
  selectActiveDiagramType,
  selectProject,
  selectProjectId,
  loadProjectThunk,
  addAndSwitchDiagramThunk,
  bumpEditorRevision,
  setProjectConversation,
  recordAssistantTurnUsage,
} from '../../../app/store/workspaceSlice';
import { BesserEditorContext } from '../../editors';
import {
  UMLModelingService,
  RateLimiterService,
  type RateLimitStatus,
  type ChatMessage,
  type InjectionCommand,
  formatErrorForUser,
} from '../services';
import { isUMLModel, type AssistantTurnUsage, type ProjectDiagram, type SupportedDiagramType } from '../../../shared/types/project';
import {
  endAssistantConversation,
  expectAssistantRequirements,
  isTraceabilityEnabled,
  loadProjectTrace,
  readLlmUsage,
  recordAssistantReply,
  recordAssistantRequest,
} from '../../../shared/traceability/traceStore';
import type { GeneratorType } from '../../../shared/types/workspace-types';
import type { GenerationResult } from '../../generation';

import { readShowTrace } from './suggestedActionRouting';
import { buildAssistantTraceDigest } from '../services/traceDigestContext';
import { readChangeTarget } from '../services/changeTarget';
import { useWebSocketConnection, type ConnectionStatus } from './useWebSocketConnection';
import { useStreamingResponse, startTimer, stopTimer } from './useStreamingResponse';
import { useModelInjection } from './useModelInjection';
import {
  useSpecDrivenTrigger,
  openByokDialog,
  readGenerationContext,
  readGenerationKey,
  readLastGeneration,
  setLastRunForProject,
  selectHasLiveSpecDrivenRun,
  unresolvedBlockerCount,
} from '../../spec-driven';
import type { TriggerSpecDrivenPayload } from '../../spec-driven';
import { openSaveToGitHub } from '../../github';
import {
  continueFromGithubRepo,
  describeOpenedRepo,
  githubRepoContext,
} from '../../../shared/services/github/continueFromGithub';
import { appVersion } from '../../../shared/constants/application-constants';
import { getGitHubAuthState, getGitHubSession, subscribeGitHubAuth } from '../../../shared/services/github/githubAuth';
import type {
  LabAction,
  LabChangeDetail,
  LabIssueRef,
  LabReviewResponse,
  LabReviewTask,
} from '../../../shared/api/lab';
import { LAB_BUILD } from '../../../shared/constants/constant';
// eslint-disable-next-line no-restricted-imports -- not in lab/index.ts: selected only when LAB_BUILD (below), so a public build drops it
import { useLabReview } from '../../lab/useLabReview';
import {
  buildIssueReport,
  buildIssueReportMarkdown,
  buildGithubIssueTitle,
  buildGithubIssueUrl,
  type IssueReportContext,
} from './buildIssueReport';

/* ------------------------------------------------------------------ */
/*  Types  (re-exported so consumers keep importing from here)         */
/* ------------------------------------------------------------------ */

export type { ConnectionStatus } from './useWebSocketConnection';

/** What the agent's "Generate the application" chip sends. */
export const GENERATE_AGAIN_PROMPT = 'generate the application';

/** The key the assistant would send, by provider only (analytics). */
function keyProperties(): { uses_own_key: boolean; provider?: string } {
  const key = readLlmKey();
  return key && isAssistantKeyProvider(key.provider)
    ? { uses_own_key: true, provider: key.provider }
    : { uses_own_key: false };
}

function trackReply(action: string, diagramType?: unknown): void {
  track('assistant_reply', {
    action,
    latency_ms: takeReplyLatency(),
    diagram_type: typeof diagramType === 'string' ? diagramType : undefined,
  });
}

export interface SuggestedAction {
  label: string;
  prompt: string;
  /**
   * Optional explicit routing hint from the backend. When set to 'open-gui'
   * the chip switches to the GUI tab instead of relaying its prompt to the
   * agent (see shouldOpenGuiTab). The current "Modify the GUI" chip works via
   * a label/prompt regex fallback even without this field.
   */
  action?: string;
  /** `show-trace` chips (the agent's `show_trace` reply): the Traceability view and artifact to open. */
  traceView?: string;
  traceArtifactId?: string;
}

export interface MessageMeta {
  /** Suggested follow-up actions shown as quick-action chips after this message. */
  suggestedActions?: SuggestedAction[];
  /** Badge type indicating the nature of the message (injection, error, generation). */
  badge?: 'injection' | 'error' | 'generation';
  /** Human-readable badge label, e.g. "Applied to ClassDiagram". */
  badgeLabel?: string;
  /**
   * True when the agent reported a rate-limit / auth error and the user can
   * recover by supplying their own API key. Surfaces render an inline
   * "Add your API key" button that opens the AssistantByokDialog.
   */
  needsApiKey?: boolean;
}

export interface UseAssistantLogicOptions {
  /** Whether the assistant panel is currently open/visible. */
  isActive: boolean;
  /**
   * Switch to a different diagram type.  Returns true on success.
   * The widget and drawer implement this differently (navigate vs callback).
   */
  switchDiagram: (targetType: string) => Promise<boolean>;
  /** Trigger code generation (optional -- not available in all contexts). */
  onGenerate?: (type: GeneratorType, config?: unknown) => Promise<GenerationResult>;
  /**
   * Which surface mounts this hook, sent with each message: the drawer is the agentic
   * interface ('workspace'), the floating bubble the small widget ('widget').
   */
  surface: AssistantClientMode;
}

/** What `handleSubmit` sends besides the composer's text. */
export interface SubmitOptions {
  experimental_attachments?: FileList;
  /** Sent instead of the composer's text. */
  overrideText?: string;
  /** BESSER Lab: the GitHub issue the change starts from (the home's issue field), sent with the run request. */
  labIssue?: LabIssueRef;
}

export interface UseAssistantLogicReturn {
  /* state */
  messages: ChatKitMessage[];
  inputValue: string;
  setInputValue: (v: string) => void;
  isGenerating: boolean;
  connectionStatus: ConnectionStatus;
  rateLimitStatus: RateLimitStatus;
  /** Per-message metadata (suggestedActions, badges) keyed by message id. */
  messageMeta: Record<string, MessageMeta>;
  /** Transient progress status from the assistant (e.g. "Generating code..."). */
  progressMessage: string;
  /**
   * Recent sequence of progress steps (most-recent last, capped to the last
   * few). Surfaces render this as an evolving step list so long operations
   * feel responsive. Clears automatically when the operation finishes.
   */
  progressSteps: string[];
  /** The last user-sent message text (for input recall via Up arrow). */
  lastSentMessage: string;
  /** The id of the message currently being streamed, or null when idle. */
  streamingMessageId: string | null;

  /* refs */
  messageListContainerRef: React.RefObject<HTMLDivElement>;

  /* scroll-follow state */
  /** True when the user has scrolled up — surfaces render a
   * "scroll to bottom" affordance instead of being force-scrolled. */
  showScrollToBottom: boolean;
  /** Smooth-scroll the message list to the bottom and re-enable
   * auto-follow. */
  scrollMessagesToBottom: () => void;
  /** Whether new messages scroll the list (a per-browser preference). */
  autoScroll: boolean;
  toggleAutoScroll: () => void;

  /* actions */
  handleSubmit: (
    event?: { preventDefault?: () => void },
    options?: SubmitOptions,
  ) => Promise<void>;
  /** New run for the project after its result expired (the run card's "Generate again"), after a confirmation. */
  generateAgain: () => void;
  /** Run id of the conversation's latest run card. */
  latestRunId: string | undefined;
  /**
   * BESSER Lab: push change `changeId` to its pull requests (a build card's "Push to the pull requests"); the chat
   * then shows them from the change's thread. Rejects with the failure, for the card to show it.
   */
  openPullRequest: (changeId: string) => Promise<void>;
  /** BESSER Lab: build the plan of change `changeId` (a plan card's "Build this plan"). */
  buildLabPlan: (changeId: string) => void;
  /** A lab plan card's "Split into N issues": makes the issues, then asks for the plan of the first part. */
  splitLabPlan: (changeId: string) => Promise<void>;
  /**
   * BESSER Lab: shows what the re-read `detail` of the open change holds that the chat does not (a teammate's message,
   * a run that ended), and follows a run of it in progress (one a teammate started). Ignored for another change.
   */
  syncLabThread: (detail: LabChangeDetail) => Promise<void>;
  /** BESSER Lab: a review card's actions (fix CI, address comments, resolve conflicts, update, close). */
  handleLabReviewAction: LabReviewActionHandler;
  /** Resume an interrupted run (the run card's "Resume"); offered when `canResumeSpecDrivenRun`. */
  resumeRun: (runId: string) => void;
  sendVoiceMessage: (audioBlob: Blob) => Promise<void>;
  stopGenerating: () => void;
  clearConversation: () => void;
  /**
   * Ask the user to confirm, then start a new chat (clears the conversation).
   * When a Spec-Driven run is in flight the confirm copy also warns that the
   * running generation will be stopped. This is the handler the "New Chat"
   * controls should call — `clearConversation` itself stays guard-free because
   * it is also invoked on project switch (where no prompt is wanted).
   */
  requestNewChat: () => void;
  /**
   * Build a privacy-safe issue report (conversation + non-secret workspace
   * context) and open a pre-filled GitHub issue on the BESSER repository in a
   * new browser tab. If the browser blocks the tab, the issue link is posted
   * into the conversation instead. NEVER includes the BYOK API key.
   */
  reportIssue: () => Promise<void>;
  /** Undo the last assistant-driven model change using the undo stack. */
  handleUndo: () => void;
  /** Whether an undo action is available. */
  canUndo: boolean;

  /* services (exposed for edge cases) */
  assistantClient: AssistantClient;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const UML_DIAGRAM_TYPES = new Set(['ClassDiagram', 'ObjectDiagram', 'StateMachineDiagram', 'AgentDiagram', 'UserDiagram']);
const isUmlDiagramType = (t?: string): boolean => (t ? UML_DIAGRAM_TYPES.has(t) : false);

const createMessageId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

/** Wait for the conversation to settle before writing it to the project. */
export const PROJECT_CONVERSATION_WRITE_DEBOUNCE_MS = 1500;

const toKitMessage = (
  role: 'user' | 'assistant',
  content: string,
  extras?: Partial<Pick<ChatKitMessage, 'isProgress' | 'progressStep' | 'progressTotal' | 'isError' | 'isStreaming' | 'injectionType'>>,
): ChatKitMessage => ({
  id: createMessageId(),
  role,
  content,
  createdAt: new Date(),
  ...extras,
});

const sanitizeForDisplay = (text: string): string =>
  text.replace(/</g, '&lt;').replace(/>/g, '&gt;');

const safeName = (name: string): string => name.replace(/[<>"'&]/g, '_');

const toAssistantText = (message: unknown): string => {
  if (typeof message === 'string') return message;
  try {
    return JSON.stringify(message, null, 2);
  } catch {
    return String(message);
  }
};

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const readBlobAsBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** A ref-shaped, read-only live view: `.current` reads the value on access. */
const liveRef = <T,>(read: () => T): React.MutableRefObject<T> => ({
  get current() {
    return read();
  },
  set current(_value: T) {
    // Read-only: the store is the source of truth.
  },
});

const SPEC_DRIVEN_KEY_CANCELLED_TEXT =
  'No API key set, so the Spec-Driven Agent did not run. Add a key ' +
  '(OpenAI, Anthropic, or Mistral — or a Local / PIA model) in the ' +
  'key box, then say "generate" again. Your key stays in your browser.';

// Both surfaces (widget + drawer) mount this hook, but the conversation is
// shared, so the explanation must be appended once per event: one module-level
// listener, ref-counted so it lives exactly as long as some surface does.
const onSpecDrivenKeyCancelled = () => {
  conversationStore.setMessages((prev) => [
    ...prev,
    toKitMessage('assistant', SPEC_DRIVEN_KEY_CANCELLED_TEXT),
  ]);
};
let keyCancelledSubscribers = 0;

// BESSER Lab modules, loaded on demand: only the lab build (LAB_BUILD) reaches them, so a public build never
// fetches them and its main chunk holds none of them.
/** `load` run once: every caller shares the one module promise. */
const once = <T>(load: () => Promise<T>): (() => Promise<T>) => {
  let loaded: Promise<T> | null = null;
  return () => (loaded ??= load());
};
const loadLabApi = once(() => import('../../../shared/api/lab'));
const loadLabSession = once(() => import('../../../shared/services/labSession'));
// Not in lab/index.ts: only the lab build loads it.
const loadLabThread = once(() => import('../../lab/labThread'));
type LabThreadModule = Awaited<ReturnType<typeof loadLabThread>>;

const NO_REVIEW = { review: null, error: null };
/** The open change's review polling: `useLabReview` in the lab build, nothing at all in a public build. */
const useOpenChangeReview: typeof useLabReview = LAB_BUILD ? useLabReview : () => NO_REVIEW;

/** What the conversation's latest lab run card produced: the step a typed reply continues. */
const latestLabResult = (messages: ChatKitMessage[]) => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const lab = messages[index].specDriven?.lab;
    if (lab) return lab;
  }
  return undefined;
};

const waitForSwitchRender = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });

/* ------------------------------------------------------------------ */
/*  Hook                                                               */
/* ------------------------------------------------------------------ */

export function useAssistantLogic({
  isActive,
  switchDiagram,
  onGenerate,
  surface,
}: UseAssistantLogicOptions): UseAssistantLogicReturn {
  const { t } = useTranslation();

  /* ---- core state (owned by orchestrator) ---- */
  // Conversation lives in a SHARED external store so the floating widget and the
  // workspace drawer render IDENTICAL content (one client, one session, one
  // conversation). The store mutators are setState-compatible, so every existing
  // setMessages/setMessageMeta call site below works unchanged.
  const messages = useSyncExternalStore(conversationStore.subscribe, conversationStore.getMessages);
  const setMessages = conversationStore.setMessages;
  const messageMeta = useSyncExternalStore(conversationStore.subscribe, conversationStore.getMessageMeta);
  const setMessageMeta = conversationStore.setMessageMeta;
  const [inputValue, setInputValue] = useState('');
  const [rateLimitStatus, setRateLimitStatus] = useState<RateLimitStatus>({
    requestsLastMinute: 0,
    requestsLastHour: 0,
    cooldownRemaining: 0,
  });
  const [lastSentMessage, setLastSentMessage] = useState('');

  const messageListContainerRef = useRef<HTMLDivElement>(null);
  const operationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const isSendingRef = useRef(false);
  /** Each agent turn's last usage report, so a report arriving after its exchange is gone still counts once. */
  const reportedTurnsRef = useRef(new Map<string, AssistantTurnUsage>());

  /**
   * Id of the optimistic "🎤 Transcribing…" user bubble appended the moment a
   * voice message is sent. It exists so the drawer's welcome→chat split (gated
   * on `messages.length > 0`) flips to the chat view immediately, exactly like
   * the text path does. When the agent's transcription echo (an incoming
   * `isUser` message carrying the spoken text) arrives, we replace this bubble
   * in place rather than appending a second one — see the onMessage handler.
   * Lives in the conversation store (`voicePlaceholderIdRef`): the echo may be
   * handled by the other surface.
   */

  /* ---- external deps ---- */
  const dispatch = useAppDispatch();
  const { editor } = useContext(BesserEditorContext);
  // Project/diagram state is only read inside callbacks, so read it from the
  // store on demand instead of subscribing: every model edit would otherwise
  // re-render both assistant surfaces. Only the project id drives rendering.
  const store = useStore<RootState>();
  const currentProjectId = useAppSelector(selectProjectId);
  // True while a Spec-Driven generation run is in flight (global run slot or a
  // live run card). Drives the "…the running generation will be stopped" half
  // of the New Chat confirmation copy.
  const hasActiveSpecRun = useAppSelector(
    (s) => s.specDriven.runStatus === 'running' || selectHasLiveSpecDrivenRun(s),
  );
  // BESSER Lab (the lab build): the chat is the open change's thread and talks to the lab agent.
  const [openLabChange, setOpenLabChangeState] = useState<string | null>(null);
  const githubSession = useSyncExternalStore(subscribeGitHubAuth, getGitHubSession);

  /* ---- stable refs for callbacks ---- */
  const modelingServiceRef = useRef<UMLModelingService | null>(null);
  const editorRef = useRef(editor);
  const onGenerateRef = useRef(onGenerate);
  const switchDiagramRef = useRef(switchDiagram);
  const [{ currentProjectRef, currentDiagramTypeRef, currentModelRef }] = useState(() => ({
    currentProjectRef: liveRef(() => selectProject(store.getState())),
    currentDiagramTypeRef: liveRef(() => selectActiveDiagramType(store.getState())),
    currentModelRef: liveRef<any>(() => selectActiveDiagram(store.getState())?.model),
  }));

  editorRef.current = editor;
  onGenerateRef.current = onGenerate;
  switchDiagramRef.current = switchDiagram;

  // Validate-and-repair loop state: one automatic repair attempt per user
  // message ('attempted'), and whether the modify currently being applied
  // IS that repair ('fixInFlight' — gates the success/failure follow-up).
  // `progressMessageId` is the id of the "fixing it now…" status line, so the
  // outcome REPLACES it instead of being appended below it. Progress messages
  // render with a live spinner and never get removed, so appending left a row
  // spinning forever next to a second row saying the work had finished.
  // Shared via the conversation store (`autoFixRef`): the surface that sends
  // resets it, the dispatch winner that applies the model reads it.

  /**
   * Settle the auto-fix status line: swap its text for the outcome and stop
   * the spinner. Falls back to appending if the row is already gone (the user
   * cleared the conversation mid-repair).
   */
  const settleAutoFixProgress = useCallback((text: string, isError = false) => {
    const id = autoFixRef.current.progressMessageId;
    autoFixRef.current.progressMessageId = null;
    setMessages((prev) =>
      settleProgressMessage(
        prev,
        id,
        text,
        (body, err) => toKitMessage('assistant', body, err ? { isError: true } : undefined),
        isError,
      ),
    );
  }, []);

  // The digest is built synchronously from the loaded trace: load it as soon as a recording project is open.
  useEffect(() => {
    const project = currentProjectRef.current;
    if (project && isTraceabilityEnabled(project)) void loadProjectTrace(project.id);
  }, [currentProjectId, currentProjectRef]);

  /* ---- singleton services ---- */

  // Shared singleton: the floating widget and the workspace drawer use ONE
  // client (one socket, one session id) so they share the same conversation
  // instead of opening two sockets with the same id (BAF reply collision).
  const [assistantClient] = useState(() =>
    getSharedAssistantClient(UML_BOT_WS_URL, {
      clientMode: 'workspace',
      contextProvider: buildWorkspaceContext,
    }),
  );

  // Keep the shared client's context provider pointed at THIS mounted surface's
  // live workspace state (the singleton only captured the first surface's).
  useEffect(() => {
    assistantClient.setContextProvider(buildWorkspaceContext);
  }, [assistantClient, buildWorkspaceContext]);

  // The conversation is module-level (shared by both surfaces), so the history
  // the client sends after a reconnect reads it straight from the store.
  useEffect(() => {
    assistantClient.setHistoryProvider((current) => recentHistoryFrom(conversationStore.getMessages(), current));
  }, [assistantClient]);

  const [rateLimiter] = useState(
    () =>
      new RateLimiterService({
        maxRequestsPerMinute: 15,
        maxRequestsPerHour: 250,
        // See the default in RateLimiterService: 1000 blocked a pasted stack
        // trace or specification, which is a primary way people use the
        // assistant.
        maxMessageLength: 64000,
        cooldownPeriodMs: 1000,
      }),
  );

  const [modelingService, setModelingService] = useState<UMLModelingService | null>(null);

  /* ---- editor / model sync ---- */

  useEffect(() => {
    if (editor && dispatch && !modelingService) {
      const service = new UMLModelingService(editor, dispatch);
      modelingServiceRef.current = service;
      setModelingService(service);
    } else if (editor && modelingService) {
      modelingService.updateEditorReference(editor);
      modelingServiceRef.current = modelingService;
    }
  }, [dispatch, editor, modelingService]);

  useEffect(() => {
    if (!modelingService) return;
    let lastModel: unknown;
    const syncModel = () => {
      const model = selectActiveDiagram(store.getState())?.model;
      if (model === lastModel) return;
      lastModel = model;
      // The stored model is v4, the same format the modeling service works on.
      if (model && isUMLModel(model)) modelingService.updateCurrentModel(model as any);
    };
    syncModel();
    return store.subscribe(syncModel);
  }, [store, modelingService]);

  /* ---- auto-scroll on new messages (only while following the bottom) ---- */

  // Streaming runs mutate `messages` on every SSE/WS delta; forcing
  // scrollTop on each one made it impossible to scroll up and read
  // while a generation was running. Follow the bottom only while the
  // user is already there (within a small tolerance) and has not turned
  // following off (BESSER#854); otherwise leave their position alone and
  // surface a "scroll to bottom" button.
  const isAtBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [autoScroll, setAutoScroll] = useState(readAssistantAutoScroll);
  const autoScrollRef = useRef(autoScroll);
  autoScrollRef.current = autoScroll;
  // The surfaces (widget / drawer) attach the container ref in their
  // own JSX, possibly after mount — so the listeners are attached
  // lazily from the messages effect, re-attaching if the element changes.
  const scrollListenerTargetRef = useRef<HTMLDivElement | null>(null);

  const followBottom = useCallback(() => {
    const el = messageListContainerRef.current;
    if (!el) return;
    if (autoScrollRef.current && isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_TOLERANCE_PX;
    isAtBottomRef.current = atBottom;
    setShowScrollToBottom(!atBottom);
  }, []);

  // A live Spec-Driven run card grows from the store, not from `messages`:
  // follow the content's height too. The content element changes when the
  // widget swaps its empty state for the list, so it is re-observed.
  const contentObserverRef = useRef<ResizeObserver | null>(null);
  const observedContentRef = useRef<Element | null>(null);
  useEffect(() => () => contentObserverRef.current?.disconnect(), []);

  const ensureScrollListener = useCallback(() => {
    const el = messageListContainerRef.current;
    if (!el) return;
    const content = el.firstElementChild;
    if (content && content !== observedContentRef.current && typeof ResizeObserver !== 'undefined') {
      contentObserverRef.current ??= new ResizeObserver(followBottom);
      contentObserverRef.current.disconnect();
      contentObserverRef.current.observe(content);
      observedContentRef.current = content;
    }
    if (scrollListenerTargetRef.current === el) return;
    scrollListenerTargetRef.current = el;
    let lastScrollTop = el.scrollTop;
    const onScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_TOLERANCE_PX;
      const scrolledUp = el.scrollTop < lastScrollTop;
      lastScrollTop = el.scrollTop;
      isAtBottomRef.current = followsAfterScroll({ following: isAtBottomRef.current, atBottom, scrolledUp });
      setShowScrollToBottom(!isAtBottomRef.current);
      // Our scroll landed short because content grew in the same frame: finish it.
      if (isAtBottomRef.current && !atBottom && autoScrollRef.current) el.scrollTop = el.scrollHeight;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
  }, [followBottom]);

  const scrollMessagesToBottom = useCallback(() => {
    const el = messageListContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    isAtBottomRef.current = true;
    setShowScrollToBottom(false);
  }, []);

  const toggleAutoScroll = useCallback(() => {
    const on = !autoScrollRef.current;
    autoScrollRef.current = on;
    setAutoScroll(on);
    writeAssistantAutoScroll(on);
    if (on) scrollMessagesToBottom();
  }, [scrollMessagesToBottom]);

  // Sending a message brings the chat back to the bottom, wherever the user
  // had scrolled; so does opening the surface (BESSER#854).
  const lastUserMessageIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    ensureScrollListener();
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUserMessage && lastUserMessage.id !== lastUserMessageIdRef.current) {
      lastUserMessageIdRef.current = lastUserMessage.id;
      isAtBottomRef.current = true;
    }
    followBottom();
  }, [messages, ensureScrollListener, followBottom]);

  useEffect(() => {
    if (!isActive) return;
    isAtBottomRef.current = true;
    const frame = requestAnimationFrame(followBottom);
    return () => cancelAnimationFrame(frame);
  }, [isActive, followBottom]);

  // When the user dismisses the API-key box (clicks outside / Cancel) without
  // a key while a Spec-Driven run was pending, the run cannot start — the
  // dialog fires this event so we explain why instead of leaving an empty chat.
  useEffect(() => {
    if (keyCancelledSubscribers++ === 0) {
      window.addEventListener('wme:specdriven-key-cancelled', onSpecDrivenKeyCancelled);
    }
    return () => {
      if (--keyCancelledSubscribers === 0) {
        window.removeEventListener('wme:specdriven-key-cancelled', onSpecDrivenKeyCancelled);
      }
    };
  }, []);

  // The free-tier run note ("use your own API key") fires this event via the
  // markdown renderer. Open the Spec-Driven Agent key dialog in settings mode
  // (no pending trigger) so the user can add a key for their next run.
  useEffect(() => {
    const onOpenByok = () => {
      dispatch(openByokDialog(null));
    };
    window.addEventListener('wme:specdriven-open-byok', onOpenByok);
    return () =>
      window.removeEventListener('wme:specdriven-open-byok', onOpenByok);
  }, [dispatch]);

  /* ================================================================ */
  /*  Sub-hooks                                                        */
  /* ================================================================ */

  const connection = useWebSocketConnection({ assistantClient, isActive });

  const streaming = useStreamingResponse();

  const injection = useModelInjection({
    dispatch,
    editor,
    modelingServiceRef,
    currentModelRef,
    currentProjectRef,
    currentDiagramTypeRef,
    switchDiagramRef,
    setMessages,
    setMessageMeta,
    setProgressMessage: streaming.setProgressMessage,
    onModelApplied: handleModelApplied,
    onModelApplyFailed: handleModelApplyFailed,
  });

  /* ---- post-injection validate-and-repair loop ---- */

  // After an agent-applied ClassDiagram update lands on the canvas, run the
  // backend validator silently. On errors or contract warnings, send ONE machine-tagged repair
  // request back to the agent — the '[auto-fix]' marker routes it
  // deterministically to the modify flow — then re-validate the repaired
  // model. One attempt per user message (never a loop); any failure in the
  // check itself (including a `failure` result) fails open, sends nothing and
  // leaves the model exactly as applied.
  // Function declaration (hoisted) so the injection hook above can reference it.
  function handleModelApplied(info: { action: string; diagramType: string; model: any }) {
    void (async () => {
      try {
        if (info.diagramType !== 'ClassDiagram') return;
        if (info.action !== 'inject_complete_system' && info.action !== 'modify_model') return;
        const { validateDiagram } = await import('../../../shared/services/validation/validateDiagram');
        const result: any = await validateDiagram(null, currentProjectRef.current?.name || 'Diagram', {
          ...info.model,
          _suppressToasts: true,
        });
        // The check itself could not run (timed out, request failed): its
        // 'errors' are not model defects, so never spend a paid repair on them.
        // A repair in flight is settled with its original issues, unverified.
        if (result?.checkFailed || result?.failure) {
          console.warn('[auto-fix] validation could not run; no repair sent:', result.failure);
          if (autoFixRef.current.fixInFlight) {
            autoFixRef.current.fixInFlight = false;
            settleAutoFixProgress(autoFixInterruptedMessage(autoFixRef.current.issues));
          }
          return;
        }
        // Errors, and the warnings code generation blocks on (a mandatory creation
        // cycle, names that differ only in case): legal UML, so only warnings here,
        // but no edit of the generated code can repair them later.
        const contractWarnings: string[] = Array.isArray(result?.contract_warnings)
          ? result.contract_warnings.map((warning: { message: string }) => warning.message)
          : [];
        const errors: string[] = [...(Array.isArray(result?.errors) ? result.errors : []), ...contractWarnings];
        const wasRepair = autoFixRef.current.fixInFlight;
        if (errors.length === 0) {
          if (wasRepair) {
            autoFixRef.current.fixInFlight = false;
            settleAutoFixProgress(autoFixResolvedMessage(autoFixRef.current.issues));
          }
          return;
        }
        if (autoFixRef.current.attempted) {
          // This message's repair attempt is already spent — report and stop.
          autoFixRef.current.fixInFlight = false;
          settleAutoFixProgress(autoFixRemainingMessage(errors), true);
          return;
        }
        autoFixRef.current.attempted = true;
        autoFixRef.current.fixInFlight = true;
        autoFixRef.current.issues = errors;
        const progressMessage = toKitMessage('assistant', autoFixInProgressMessage(errors), { isProgress: true });
        autoFixRef.current.progressMessageId = progressMessage.id;
        setMessages((prev) => [...prev, progressMessage]);
        const context = workspaceContextWithoutDigest();
        const repairRequest =
          '[auto-fix] The last change left the diagram with validation errors. ' +
          'Fix exactly these, changing only what is necessary:\n' +
          errors.map((e) => `- ${e}`).join('\n');
        // Pass the just-applied model explicitly — the store refs can lag one
        // render behind right after an injection.
        const sent = assistantClient.sendMessage(repairRequest, 'ClassDiagram', {
          ...context,
          activeDiagramType: 'ClassDiagram',
          activeModel: info.model,
        });
        if (sent === 'error') {
          autoFixRef.current.fixInFlight = false;
          settleAutoFixProgress(autoFixFailedMessage(errors), true);
          return;
        }
        void recordAssistantRequest(currentProjectRef.current, repairRequest);
        autoFixRef.current.turnId = sent === 'sent' ? assistantClient.turnId : null;
      } catch (loopError) {
        console.warn('[auto-fix] validation loop skipped:', loopError);
      }
    })();
  }

  // A frame answers the repair when it carries the repair's turnId, or no
  // turnId at all (an agent that stamps none).
  function isRepairTurn(turnId: unknown): boolean {
    const repairTurn = autoFixRef.current.turnId;
    return !repairTurn || typeof turnId !== 'string' || turnId === repairTurn;
  }

  // A repair whose model the editor could not apply never reaches
  // handleModelApplied; it is reported here, not as "try rephrasing".
  function handleModelApplyFailed(info: { action: string; diagramType?: string; turnId?: string }): boolean {
    if (!autoFixRef.current.fixInFlight || !isRepairTurn(info.turnId)) return false;
    autoFixRef.current.fixInFlight = false;
    settleAutoFixProgress(autoFixFailedMessage(autoFixRef.current.issues), true);
    return true;
  }

  /* ---- Spec-Driven Agent trigger handler ---- */

  // Pass stable React state setters directly — wrapping them in an
  // arrow function creates a new identity on every render, thrashing
  // the downstream useCallback deps in `useSpecDrivenTrigger`.
  // (`onRunFinished` is exempt: the hook stores it in a ref, so the
  // inline arrow's changing identity is harmless.)
  // Set once `splitLabPlan` is defined below; the trigger's lab callback reads it.
  const splitLabPlanRef = useRef<(changeId: string) => Promise<void>>(async () => {});
  const specDriven = useSpecDrivenTrigger({
    currentProjectRef,
    setMessages,
    setIsGenerating: streaming.setIsGenerating,
    // The user accepted the plan's split in a message: open the issues as the plan card's button does.
    onLabDone: (lab) => {
      if (lab.step === 'plan' && lab.plan?.splitAccepted && lab.plan.parts.length > 0) {
        void splitLabPlanRef.current(lab.changeId);
      }
    },
    onRunFinished: (result) => {
      // Close the agent loop: report the spec-driven run outcome back to the
      // modeling agent exactly like the deterministic trigger_generator
      // path does, so the agent can react ("the build failed because…")
      // instead of staying blind to the run's outcome.
      try {
        if (!assistantClient) return;
        // Rules the run checked and found MISSING from the delivered code.
        // Reported separately from blockerCount so the agent can never
        // summarise such a run as an unqualified success.
        const unenforced = result.verificationCounts?.shippedUnenforced ?? 0;
        const unenforcedNote =
          unenforced > 0
            ? ` ${unenforced} rule${unenforced === 1 ? '' : 's'} the user asked for ${unenforced === 1 ? 'is' : 'are'} NOT enforced in the delivered code; the run card lists ${unenforced === 1 ? 'it' : 'them'} with the reason.`
            : '';
        // The real blockers of a complete run of a newer backend (its blockerCount is padded).
        const unresolved = unresolvedBlockerCount(result) ?? 0;
        const readyFor = result.fileName ? `; ${result.fileName} is ready for the user to download` : '';
        const messageText = result.ok
          ? result.incomplete
            ? typeof result.blockerCount === 'number' && result.blockerCount > 0
              ? // The run COMPLETED its loop but left blocker-severity
                // issues — it did not "stop early", and the copy must
                // not say it did.
                `Spec-Driven Agent produced output, but ${result.blockerCount} unresolved implementation or verification issue${result.blockerCount === 1 ? '' : 's'} remain${result.blockerCount === 1 ? 's' : ''}${result.incompleteReason ? ` (${result.incompleteReason})` : ''}. The generated app is not verified complete. The user can resume the run to address ${result.blockerCount === 1 ? 'it' : 'them'} or download the output as-is.`
              : `Spec-Driven Agent produced output, but the run stopped early so it may be incomplete${result.incompleteReason ? `: ${result.incompleteReason}` : ''}.`
            : result.unverified
              ? // A whole class of checks left no evidence: not a success.
                `Spec-Driven Agent ${result.mode === 'modify' ? 'updated the app, but the update' : 'generated the app, but it'} is NOT verified${readyFor}.${result.unverifiedReason ? ` ${result.unverifiedReason}` : ''}${
                  unresolved > 0
                    ? ` ${unresolved} unresolved implementation or verification issue${unresolved === 1 ? '' : 's'} remain${unresolved === 1 ? 's' : ''}.`
                    : ''
                }`
              : typeof result.notConfirmedCount !== 'number'
                ? `Spec-Driven Agent finished successfully${result.fileName ? ` — ${result.fileName} is ready for the user to download` : ''}.${
                    typeof result.blockerCount === 'number' && result.blockerCount > 0
                      ? ` ${result.blockerCount} check${result.blockerCount === 1 ? '' : 's'} could not be verified.`
                      : ''
                  }`
                : `${
                    unresolved > 0
                      ? `Spec-Driven Agent produced output, but ${unresolved} unresolved implementation or verification issue${unresolved === 1 ? '' : 's'} remain${unresolved === 1 ? 's' : ''}${readyFor}.`
                      : `Spec-Driven Agent finished successfully${result.fileName ? ` — ${result.fileName} is ready for the user to download` : ''}.`
                  }${
                    result.notConfirmedCount > 0
                      ? ` ${result.notConfirmedCount} check${result.notConfirmedCount === 1 ? '' : 's'} could not be confirmed.`
                      : ''
                  }`
          : result.errorCode === 'CANCELLED'
            ? 'Spec-Driven Agent run was cancelled by the user.'
            : `Spec-Driven Agent failed (${result.errorCode ?? 'UNKNOWN'}).`;
        assistantClient.sendFrontendEvent('generator_result', {
          ok: result.ok,
          message: result.ok ? `${messageText}${unenforcedNote}` : messageText,
          metadata: {
            smart: true,
            runId: result.runId,
            costUsd: result.costUsd,
            generator_used: result.generatorUsed,
            mode: result.mode,
            errorCode: result.errorCode,
            incomplete: result.incomplete,
            incompleteReason: result.incompleteReason,
            blockerCount: result.blockerCount,
            notConfirmedCount: result.notConfirmedCount,
            unresolvedBlockerCount: result.unresolvedBlockerCount,
            unverified: result.unverified,
            unverifiedReason: result.unverifiedReason,
            verification: result.verificationCounts,
          },
        });
      } catch (error) {
        console.error('[useAssistantLogic] failed to report spec-driven result', error);
      }
    },
  });

  /* ---- workspace context builder ---- */

  /** The workspace context the client sends with a message (its context provider), with the trace digest built
   *  from that message (its focus, else the elements selected on the canvas); the digest is left out unless the
   *  project records traces and has recorded something. */
  function buildWorkspaceContext(message?: string) {
    const traceDigest = buildAssistantTraceDigest(currentProjectRef.current, message, selectedElementIds());
    return { ...workspaceContextWithoutDigest(), traceDigest };
  }

  /** The ids of the elements and relationships selected on the UML canvas, or none when another editor is shown. */
  function selectedElementIds(): string[] {
    if (!isUmlDiagramType(currentDiagramTypeRef.current)) return [];
    return editorRef.current?.getSelectedElements() ?? [];
  }

  /** The context a send passes as its override: without the digest, which the client's provider builds once, from the
   *  message being sent (also when a queued message is sent later); an override's digest would replace it. */
  function workspaceContextWithoutDigest() {
    const project = currentProjectRef.current;
    const activeType = currentDiagramTypeRef.current || 'ClassDiagram';
    const diagrams = project?.diagrams?.[activeType as keyof typeof project.diagrams];
    const activeIndex = project?.currentDiagramIndices?.[activeType as keyof typeof project.currentDiagramIndices] ?? 0;
    const currentDiag = Array.isArray(diagrams) ? diagrams[activeIndex] : undefined;
    const projectModel = currentDiag?.model;
    const editorModel = isUMLModel(currentModelRef.current) ? currentModelRef.current : undefined;
    const activeModel = isUmlDiagramType(activeType)
      ? modelingServiceRef.current?.getCurrentModel() || editorModel || projectModel
      : projectModel;

    const diagramSummaries = project
      ? Object.entries(project.diagrams).flatMap(([diagramType, diagramArr]) => {
          if (!Array.isArray(diagramArr)) return [];
          return (diagramArr as ProjectDiagram[]).map((d) => ({
            type: diagramType,
            diagramId: d.id,
            title: d.title,
          }));
        })
      : [];

    const projectMetadata = project
      ? {
          totalDiagrams: Object.values(project.diagrams).flat().length,
          diagramTypes: Object.keys(project.diagrams).filter(
            (type) => (project.diagrams as Record<string, any[]>)[type]?.length > 0,
          ),
        }
      : undefined;

    return {
      activeDiagramType: activeType,
      activeDiagramId: currentDiag?.id,
      activeModel,
      projectSnapshot: project || undefined,
      projectName: project?.name,
      diagramSummaries,
      projectMetadata,
      currentDiagramIndices: project?.currentDiagramIndices,
      githubRepo: githubRepoContext(project?.id),
      traceabilityEnabled: isTraceabilityEnabled(project),
      ...readGenerationContext(project?.id),
      changeTarget: readChangeTarget(project)?.target,
    };
  }

  /* ---- task queue (serialises async operations) ---- */

  const enqueueAssistantTask = (task: () => Promise<void> | void) => {
    operationQueueRef.current = operationQueueRef.current
      .then(async () => { await task(); })
      .catch((error) => {
        console.error('[useAssistantLogic] task queue error:', error);
        streaming.setIsGenerating(false);
        streaming.setProgressMessage('');
        reportError(formatErrorForUser(error), { error });
      });
  };

  /* ---- meta helpers ---- */

  const attachMetaFromPayload = (messageId: string, payload: Record<string, unknown>, badge?: MessageMeta['badge'], badgeLabel?: string) => {
    const suggested = payload.suggestedActions;
    const hasSuggested = Array.isArray(suggested) && suggested.length > 0;
    if (hasSuggested || badge) {
      setMessageMeta((prev) => ({
        ...prev,
        [messageId]: {
          ...prev[messageId],
          ...(hasSuggested ? { suggestedActions: suggested as SuggestedAction[] } : {}),
          ...(badge ? { badge, badgeLabel } : {}),
        },
      }));
    }
  };

  /* ================================================================ */
  /*  handleAction                                                     */
  /* ================================================================ */

  /** Record an agent reply in the project trace: a progress step, an answer (a message or a finished stream), or the
   *  agent's error (an `agent_error` frame comes only as an action), each with the turn's model and tokens. */
  const recordReply = (payload: AssistantActionPayload) => {
    const project = currentProjectRef.current;
    if (payload.action === 'progress' && typeof payload.message === 'string') {
      const { step, total } = payload as { step?: unknown; total?: unknown };
      const label = typeof step === 'number' && typeof total === 'number' ? `[${step}/${total}] ${payload.message}` : payload.message;
      recordAssistantReply(project, 'progress', label);
    } else if (payload.action === 'assistant_message' && typeof payload.message === 'string') {
      recordAssistantReply(project, 'answer', payload.message, readLlmUsage(payload.llmUsage));
    } else if (payload.action === 'stream_done' && typeof payload.fullText === 'string') {
      recordAssistantReply(project, 'answer', payload.fullText, readLlmUsage(payload.llmUsage));
    } else if (payload.action === 'agent_error') {
      const message = typeof payload.message === 'string' && payload.message.trim() ? payload.message : t('assistant.errors.genericAgentError');
      recordAssistantReply(project, 'error', message, readLlmUsage(payload.llmUsage));
    } else if (payload.llmUsage !== undefined) {
      // Another terminal reply of the turn (a generation, an export) with the turn's model and tokens.
      recordAssistantReply(project, 'answer', '', readLlmUsage(payload.llmUsage));
    }
  };

  /** Keep a terminal reply's `llmUsage` on its exchange of the project conversation and in the project's total,
   *  whether or not the project records traces. */
  const recordUsage = (raw: unknown, turnId: unknown) => {
    const usage = readLlmUsage(raw);
    const project = selectProject(store.getState());
    if (!usage || !project || project.id !== conversationStore.getProjectId()) return;
    const id = typeof turnId === 'string' ? turnId : undefined;
    const { messages, previous } = withExchangeUsage(conversationStore.getMessages(), id, usage, id ? reportedTurnsRef.current.get(id) : undefined);
    if (id) reportedTurnsRef.current.set(id, usage);
    setMessages(messages);
    dispatch(recordAssistantTurnUsage({ projectId: project.id, previous, usage, at: new Date().toISOString() }));
  };

  const handleAction = async (payload: AssistantActionPayload) => {
    recordReply(payload);
    recordUsage(payload.llmUsage, payload.turnId);
    // Let the streaming sub-hook handle streaming/progress actions first
    if (streaming.handleStreamingAction(payload, setMessages)) {
      if (payload.action === 'stream_done') trackReply('stream', payload.diagramType);
      return;
    }
    if (payload.action !== 'agent_error') trackReply(payload.action, payload.diagramType);

    // A repair answered without a model never reaches handleModelApplied, so its
    // "fixing…" line is settled here; a model reply comes as an injection, never
    // as one of these two actions (BESSER#744). A late reply to an earlier turn
    // (another diagram of a multi-diagram plan) is not the repair's answer.
    if (
      autoFixRef.current.fixInFlight &&
      isRepairTurn(payload.turnId) &&
      (payload.action === 'assistant_message' || payload.action === 'agent_error')
    ) {
      autoFixRef.current.fixInFlight = false;
      settleAutoFixProgress(autoFixFailedMessage(autoFixRef.current.issues), true);
    }

    // assistant_message is rendered by onMessage, which also attaches its
    // suggestedActions (carried on the ChatMessage) to that very message.
    if (payload.action === 'assistant_message') {
      return;
    }
    if (
      payload.action === 'inject_element' ||
      payload.action === 'inject_complete_system' ||
      payload.action === 'modify_model'
    ) {
      return;
    }

    // The agent's answer about the trace comes with a button that opens the Traceability page. It is shown
    // under the answer like any suggested action and never navigates by itself. Not a model edit.
    if (payload.action === 'show_trace') {
      const chip = readShowTrace(payload as Record<string, unknown>, t('assistant.chat.openTrace'));
      if (!chip) return;
      const lastAssistant = [...conversationStore.getMessages()].reverse().find((m) => m.role === 'assistant');
      if (!lastAssistant) return;
      setMessageMeta((prev) => {
        const existing = prev[lastAssistant.id]?.suggestedActions ?? [];
        const same = (a: SuggestedAction) => a.action === chip.action && a.traceView === chip.traceView && a.traceArtifactId === chip.traceArtifactId;
        if (existing.some(same)) return prev; // a replayed reply
        return { ...prev, [lastAssistant.id]: { ...prev[lastAssistant.id], suggestedActions: [...existing, chip] } };
      });
      return;
    }

    if (payload.action === 'create_diagram_tab') {
      const diagramType = typeof payload.diagramType === 'string' ? payload.diagramType : '';
      if (!diagramType) return;

      try {
        await injection.ensureTargetDiagramReady(diagramType);

        // Use the combined add+switch thunk so the
        // BesserEditor is reinitialized exactly once for a single
        // user-visible create-tab action (previously add + switch
        // produced two reinits in a tight render window).
        const title = typeof payload.title === 'string' ? payload.title : undefined;
        await dispatch(addAndSwitchDiagramThunk({
          diagramType: diagramType as SupportedDiagramType,
          title,
          traceSource: 'assistant',
        })).unwrap();
        await waitForSwitchRender();
      } catch (error) {
        console.error('[useAssistantLogic] Failed to create diagram tab:', error);
        const errorMsg = error instanceof Error ? error.message : t('assistant.errors.unknownError');
        reportError(t('assistant.errors.createTabFailed', { error: errorMsg }), { error });
      }
      return;
    }

    if (payload.action === 'switch_diagram') {
      const diagramType = typeof payload.diagramType === 'string' ? payload.diagramType : '';
      if (!diagramType) return;
      const switched = await injection.ensureTargetDiagramReady(diagramType);
      if (!switched) {
        setMessages((prev) => [...prev, toKitMessage('assistant', t('assistant.errors.switchFailed', { type: diagramType }))]);
      } else {
        const reason = payload.reason;
        if (typeof reason === 'string' && reason.trim()) {
          setMessages((prev) => [...prev, toKitMessage('assistant', reason)]);
        }
      }
      return;
    }

    if (payload.action === 'trigger_generator') {
      const generatorType = payload.generatorType;
      const handler = onGenerateRef.current;
      if (!handler || typeof generatorType !== 'string') {
        setMessages((prev) => [...prev, toKitMessage('assistant', t('assistant.errors.generationUnavailable'))]);
        return;
      }
      // Clear any streamed "progress steps" the moment generation is triggered
      // (deterministic generation is instant and shows its own result card).
      // Clearing this only AFTER the await let the step popup linger visibly for
      // the whole request; do it up front so it's gone while the code generates.
      streaming.setProgressMessage('');
      const result = await handler(generatorType as GeneratorType, payload.config);
      streaming.setProgressMessage('');
      // Deterministic generation renders in the SAME card as the Spec-Driven
      // Agent — one step, a manual Download button, and a "0 tokens" badge —
      // instead of silently auto-downloading (deterministic transparency).
      if (result.ok && result.blob) {
        setMessages((prev) => [
          ...prev,
          {
            ...toKitMessage('assistant', ''),
            specDriven: {
              status: 'done',
              phases: [
                { phase: 'generate', label: 'Generated deterministically', message: '', toolCalls: [] },
              ],
              warnings: [],
              text: '',
              generatorUsed: generatorType,
              fileName: result.filename,
              deterministic: true,
              deterministicBlob: result.blob,
            },
          },
        ]);
      }
      assistantClient.sendFrontendEvent('generator_result', {
        ok: result.ok,
        // Don't echo the "Starting…" trigger text (it reads as "starting" after
        // completion). Let the agent send a generator-specific "done" line; on
        // failure, pass the real error through.
        message: result.ok ? undefined : result.error,
        // On failure, why (e.g. `warnings_declined`: the user chose to fix the
        // validation warnings first), so the agent need not read the English text.
        metadata: result.ok
          ? result.filename ? { filename: result.filename, generatorType } : undefined
          : result.reason ? { generatorType, reason: result.reason } : undefined,
      });
      return;
    }

    if (payload.action === 'trigger_github_import') {
      // Chat path for "continue from github.com/owner/repo": the agent
      // extracted owner/repo/branch; we import the BESSER-created repo as
      // a modify seed, load the project, and prime baseRunId — from then
      // on it behaves exactly like a run generated in this conversation.
      const ghOwner = typeof payload.owner === 'string' ? payload.owner.trim() : '';
      const ghRepo = typeof payload.repo === 'string' ? payload.repo.trim() : '';
      const ghBranch =
        typeof payload.branch === 'string' && payload.branch.trim()
          ? payload.branch.trim()
          : undefined;
      if (typeof payload.message === 'string' && payload.message) {
        setMessages((prev) => [...prev, toKitMessage('assistant', payload.message as string)]);
      }
      if (!ghOwner || !ghRepo) {
        setMessages((prev) => [
          ...prev,
          toKitMessage(
            'assistant',
            'I could not read the repository owner/name from that message — ' +
              'try the full URL, e.g. github.com/owner/repo.',
            { isError: true },
          ),
        ]);
        track('github_repo_open_failed', { source: 'assistant', reason: 'invalid_link' });
        return;
      }
      const ghSession = getGitHubSession();
      if (!ghSession) {
        track('github_repo_open_failed', { source: 'assistant', reason: 'not_signed_in' });
        setMessages((prev) => [
          ...prev,
          toKitMessage(
            'assistant',
            'You are not signed in with GitHub in this tab. Open the Project Hub ' +
              '(File → Open) → GitHub tab to sign in, then ask me again.',
            { isError: true },
          ),
        ]);
        return;
      }
      void (async () => {
        const result = await continueFromGithubRepo({
          owner: ghOwner,
          repo: ghRepo,
          branch: ghBranch,
          githubSession: ghSession,
          source: 'assistant',
        });
        if (result.ok && result.projectId) {
          await dispatch(loadProjectThunk(result.projectId)).unwrap();
          if (result.runId) {
            dispatch(
              setLastRunForProject({
                projectId: result.projectId,
                runId: result.runId,
                at: Date.now(),
              }),
            );
          }
          setMessages((prev) => [...prev, toKitMessage('assistant', describeOpenedRepo(result))]);
        } else {
          setMessages((prev) => [
            ...prev,
            toKitMessage('assistant', result.error ?? 'Import failed.', {
              isError: true,
            }),
          ]);
        }
      })();
      return;
    }

    if (payload.action === 'trigger_smart_generator') {
      // Emitted by the modeling agent when the user's request is a
      // complex custom build ("full-stack FastAPI + JWT + Postgres").
      // The Spec-Driven Agent runs server-side with the user's BYOK key
      // and streams its progress back into this chat.
      const smartPayload: TriggerSpecDrivenPayload = {
        action: 'trigger_smart_generator',
        instructions:
          typeof payload.instructions === 'string' ? payload.instructions : '',
        provider:
          payload.provider === 'anthropic' ||
          payload.provider === 'openai' ||
          payload.provider === 'mistral'
            ? payload.provider
            : undefined,
        llmModel: typeof payload.llmModel === 'string' ? payload.llmModel : undefined,
        message: typeof payload.message === 'string' ? payload.message : undefined,
        mode:
          payload.mode === 'generate' || payload.mode === 'modify'
            ? payload.mode
            : undefined,
        baseRunId: typeof payload.baseRunId === 'string' ? payload.baseRunId : undefined,
        primaryKindOverride:
          payload.primaryKindOverride === 'class' ||
          payload.primaryKindOverride === 'gui' ||
          payload.primaryKindOverride === 'agent' ||
          payload.primaryKindOverride === 'state_machine' ||
          payload.primaryKindOverride === 'object' ||
          payload.primaryKindOverride === 'quantum' ||
          payload.primaryKindOverride === 'bpmn' ||
          payload.primaryKindOverride === 'nn'
            ? payload.primaryKindOverride
            : undefined,
        targetGeneratorOverride:
          typeof payload.targetGeneratorOverride === 'string' &&
          payload.targetGeneratorOverride.trim()
            ? payload.targetGeneratorOverride.trim()
            : undefined,
        rememberNewest: payload.remember_newest === false ? false : undefined,
      };
      if (!smartPayload.instructions) {
        setMessages((prev) => [
          ...prev,
          toKitMessage(
            'assistant',
            'Spec-Driven Agent: missing instructions from the modeling agent.',
            { isError: true },
          ),
        ]);
        return;
      }
      // Fire-and-forget: a spec-driven run can take 5-15 minutes, and the
      // action queue serialises handleAction calls. Awaiting here would
      // block every other incoming WebSocket action (modeling agent
      // stream chunks, injections, progress markers) for the duration.
      // The hook manages its own streaming lifecycle independently.
      // Explicit .catch so an unhandled rejection can't poison the
      // React root — the hook already handles user-facing errors
      // internally, but a thrown Redux / dispatch error would otherwise
      // surface as an unhandled promise rejection.
      specDriven.handleTrigger(smartPayload).catch((err) => {
        console.error('[useAssistantLogic] specDriven.handleTrigger rejected', err);
      });
      return;
    }

    if (payload.action === 'trigger_export') {
      const format = typeof payload.format === 'string' ? payload.format : 'json';
      const msg = typeof payload.message === 'string' && payload.message.trim() ? payload.message : t('assistant.exportingProject', { format: format.toUpperCase() });
      setMessages((prev) => [...prev, toKitMessage('assistant', msg)]);
      window.dispatchEvent(new CustomEvent('wme:assistant-export-project', { detail: { format } }));
      return;
    }

    if (payload.action === 'trigger_deploy') {
      const msg = typeof payload.message === 'string' && payload.message.trim() ? payload.message : t('assistant.startingDeployment');
      setMessages((prev) => [...prev, toKitMessage('assistant', msg)]);
      window.dispatchEvent(new CustomEvent('wme:assistant-deploy-app', {
        detail: {
          platform: payload.platform ?? 'render',
          config: payload.config ?? {},
        },
      }));
      return;
    }

    if (payload.action === 'trigger_github_save') {
      const msg = typeof payload.message === 'string' && payload.message.trim()
        ? payload.message
        : t('assistant.openingGitHubSave', { defaultValue: 'Opening Save to GitHub.' });
      setMessages((prev) => [...prev, toKitMessage('assistant', msg)]);
      openSaveToGitHub(dispatch, selectProjectId(store.getState()) ?? null);
      return;
    }

    /* ---- structured agent_error ---- */

    if (payload.action === 'agent_error') {
      const errorMsg = typeof payload.message === 'string' ? payload.message : t('assistant.errors.genericAgentError');
      const errorCode = typeof (payload as any).errorCode === 'string' ? (payload as any).errorCode as string : undefined;
      const suggestedRecovery = typeof (payload as any).suggestedRecovery === 'string' ? (payload as any).suggestedRecovery as string : undefined;
      const retryable = (payload as any).retryable === true;

      // If a voice transcription was still pending, the run failed before the
      // echo arrived — drop the stuck "🎤 Transcribing…" placeholder bubble.
      const stuckVoicePlaceholderId = voicePlaceholderIdRef.current;
      voicePlaceholderIdRef.current = null;

      const errMsg = toKitMessage('assistant', errorMsg, { isError: true });
      setMessages((prev) => {
        const cleaned = stuckVoicePlaceholderId
          ? prev.filter((m) => m.id !== stuckVoicePlaceholderId)
          : prev;
        return [...cleaned, errMsg];
      });

      const meta: MessageMeta = { badge: 'error', badgeLabel: errorCode ? t('assistant.errors.errorWithCode', { code: errorCode }) : t('assistant.errors.error') };
      // A rate-limit or auth error is recoverable by the user supplying their
      // own API key — flag it so the surface shows an inline "Add your API
      // key" button that opens the AssistantByokDialog.
      if (errorCode === 'rate_limit' || errorCode === 'auth_error') {
        meta.needsApiKey = true;
      }
      if (retryable && suggestedRecovery) {
        meta.suggestedActions = [{ label: t('assistant.tryAgain'), prompt: suggestedRecovery }];
      }
      takeReplyLatency();
      track('assistant_error', {
        error_code: errorCode ?? 'unknown',
        retryable,
        needs_api_key: meta.needsApiKey === true,
      });
      setMessageMeta((prev) => ({ ...prev, [errMsg.id]: { ...prev[errMsg.id], ...meta } }));

      streaming.setIsGenerating(false);
      return;
    }

    if (payload.action === 'auto_generate_gui') {
      const diagramReady = await injection.ensureTargetDiagramReady('GUINoCodeDiagram');
      if (!diagramReady) {
        setMessages((prev) => [...prev, toKitMessage('assistant', t('assistant.errors.guiSwitchFailed'))]);
        return;
      }
      const editorReady = await new Promise<boolean>((resolve) => {
        if ((window as any).__WME_GUI_EDITOR_READY__) { resolve(true); return; }
        const timeout = setTimeout(() => {
          window.removeEventListener('wme:gui-editor-ready', onReady);
          resolve((window as any).__WME_GUI_EDITOR_READY__ === true);
        }, 8000);
        const onReady = () => {
          clearTimeout(timeout);
          window.removeEventListener('wme:gui-editor-ready', onReady);
          resolve(true);
        };
        window.addEventListener('wme:gui-editor-ready', onReady);
      });
      if (!editorReady) {
        setMessages((prev) => [...prev, toKitMessage('assistant', t('assistant.errors.guiNotReady'))]);
        return;
      }
      setMessages((prev) => [...prev, toKitMessage('assistant', t('assistant.generatingGui'))]);
      const result = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        const timeout = setTimeout(() => {
          window.removeEventListener('wme:assistant-auto-generate-gui-done', onDone);
          resolve({ ok: false, error: t('assistant.errors.timedOut') });
        }, 30_000);
        const onDone = (event: Event) => {
          clearTimeout(timeout);
          window.removeEventListener('wme:assistant-auto-generate-gui-done', onDone);
          resolve((event as CustomEvent).detail ?? { ok: false, error: t('assistant.errors.noResponse') });
        };
        window.addEventListener('wme:assistant-auto-generate-gui-done', onDone);
        window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui'));
      });
      if (result.ok) {
        const guiMsg = toKitMessage('assistant',
          typeof payload.message === 'string' && payload.message.trim()
            ? payload.message
            : t('assistant.guiGenerated'));
        setMessages((prev) => [...prev, guiMsg]);
        // Mirror inject_complete_system: render any suggestedActions from the
        // payload as quick-action buttons below the message.
        attachMetaFromPayload(guiMsg.id, payload as Record<string, unknown>);
      } else {
        setMessages((prev) => [
          ...prev,
          toKitMessage('assistant', t('assistant.errors.guiGenerateFailed', { error: sanitizeForDisplay(result.error || t('assistant.errors.unknownError')) })),
        ]);
      }
      return;
    }
  };

  /* ================================================================ */
  /*  Wire up assistantClient handlers                                 */
  /* ================================================================ */

  useEffect(() => {
    /* ---- SHARED single-dispatch handlers (run ONCE per event) ----
     * These append to the SHARED conversation store and apply real diagram
     * side-effects, so they must run exactly once -- NOT once per mounted
     * surface (else messages double-append and injections double-apply).
     * setConversationHandlers points the single wired dispatchers at this
     * surface's handlers (last writer wins; the handlers are equivalent across
     * surfaces); wireConversationDispatchers attaches them to the shared client
     * exactly once. The generating/progress clear lives in the PER-SURFACE
     * handler below since that is local UI state owned per surface. */
    const appendIncomingMessage = (
      message: ChatMessage,
      responseTiming: string | null,
      totalTiming: string | null,
    ) => {
      const role = message.isUser ? 'user' : 'assistant';

      // Voice transcription echo: the backend transcribes the audio (whisper)
      // and sends it back as an incoming USER message. If we optimistically
      // added a "🎤 Transcribing…" placeholder in sendVoiceMessage, replace it
      // in place with the real transcribed text instead of appending a second
      // user bubble (which would leave a duplicate). This keeps exactly ONE
      // user bubble for the voice message.
      // A transcribed voice message is the user's request. The agent's replies, its errors included, are recorded
      // from the action handler, which also sees those that are not displayed; an `agent_error` that comes as a
      // message is the client's own (a reply it could not read): it ends the turn in error, and carries no usage.
      // The "still running" notice is not a failure: the reply can still come.
      if (message.isUser) void recordAssistantRequest(currentProjectRef.current, toAssistantText(message.message));
      else if (message.action === 'agent_error' && message.message !== RESPONSE_STILL_RUNNING_MESSAGE) {
        recordAssistantReply(currentProjectRef.current, 'error', toAssistantText(message.message));
      }

      if (message.isUser && voicePlaceholderIdRef.current) {
        const placeholderId = voicePlaceholderIdRef.current;
        voicePlaceholderIdRef.current = null;
        const transcribedText = toAssistantText(message.message);
        setMessages((prev) => {
          let replaced = false;
          const next = prev.map((m) => {
            if (m.id === placeholderId) {
              replaced = true;
              return { ...m, content: transcribedText };
            }
            return m;
          });
          // Defensive: if the placeholder was cleared (e.g. New Chat) before
          // the echo arrived, fall back to appending so the user still sees
          // their transcription rather than losing it silently.
          return replaced ? next : [...next, toKitMessage(role, transcribedText)];
        });
        return;
      }

      // Voice placeholder is still pending but an ASSISTANT error/timeout
      // arrived (no transcription echo is coming). Drop the stuck
      // "🎤 Transcribing…" bubble so the user isn't left with a frozen
      // placeholder — the error message itself explains what happened.
      if (
        !message.isUser &&
        voicePlaceholderIdRef.current &&
        (message as unknown as { action?: string }).action === 'agent_error'
      ) {
        const placeholderId = voicePlaceholderIdRef.current;
        voicePlaceholderIdRef.current = null;
        setMessages((prev) => prev.filter((m) => m.id !== placeholderId));
      }

      const kitMsg = toKitMessage(role, toAssistantText(message.message));
      setMessages((prev) => [...prev, kitMsg]);
      // `assistant_message` replies are counted in handleAction, `agent_error` as errors.
      const replyAction = (message as unknown as { action?: string }).action;
      if (!message.isUser && replyAction !== 'assistant_message' && replyAction !== 'agent_error') {
        trackReply('text', message.diagramType);
      }

      if (responseTiming || totalTiming) {
        const timingText = [responseTiming, totalTiming].filter(Boolean).join(' \u00b7 ');
        setMessages((prev) => [...prev, toKitMessage('assistant', timingText, { isProgress: true })]);
      }

      const raw = message as unknown as Record<string, unknown>;
      const suggested = raw.suggestedActions ?? (typeof raw.message === 'object' && raw.message !== null ? (raw.message as Record<string, unknown>).suggestedActions : undefined);
      if (Array.isArray(suggested) && suggested.length > 0) {
        setMessageMeta((prev) => ({
          ...prev,
          [kitMsg.id]: { ...prev[kitMsg.id], suggestedActions: suggested as SuggestedAction[] },
        }));
      }
    };

    const onMessage = (message: ChatMessage) => {
      const responseTiming = stopTimer('response');
      const totalTiming = stopTimer('total');
      if (message.isUser) {
        appendIncomingMessage(message, responseTiming, totalTiming);
        return;
      }
      // An agent reply joins the same queue as injections and actions, so it
      // is shown in arrival order. Appended directly, a message that follows an
      // injection overtakes the injection's own message (which posts only after
      // the model is converted, laid out and rendered), and its suggested
      // actions land on a message that is no longer the last one — hidden.
      enqueueAssistantTask(() => appendIncomingMessage(message, responseTiming, totalTiming));
    };

    const onInjection = (command: InjectionCommand) => {
      const usage = readLlmUsage(command.llmUsage);
      recordUsage(command.llmUsage, command.turnId);
      if (typeof command.message === 'string' && command.message !== INJECTION_FALLBACK_MESSAGE) {
        recordAssistantReply(currentProjectRef.current, 'answer', command.message, usage);
      } else if (usage) {
        recordAssistantReply(currentProjectRef.current, 'answer', '', usage);
      }
      // Before the edits apply: they are recorded with the requirements they realize.
      if (command.action === 'inject_complete_system') expectAssistantRequirements(currentProjectRef.current, command);
      trackReply(command.action, command.diagramType);
      enqueueAssistantTask(() => injection.handleInjection(command));
    };
    const onAction = (payload: AssistantActionPayload) => {
      enqueueAssistantTask(() => handleAction(payload));
    };

    setConversationHandlers({ onMessage, onInjection, onAction });
    wireConversationDispatchers(assistantClient);

    /* ---- PER-SURFACE handlers (run for EACH mounted surface) ----
     * Clearing the generating/progress indicator is local UI state owned by
     * this surface's useStreamingResponse, so it must fire for BOTH surfaces
     * (widget and drawer), not just the single-dispatch winner. The backend
     * always sends a final message (success or error) — and a 45s synthetic
     * timeout message — so receiving ANY message means generation is done. The
     * typing handler likewise mirrors the shared client's typing broadcast into
     * this surface's isGenerating. Both are idempotent UI side-effects. */
    const unsubGenClear = assistantClient.onMessage(() => {
      streaming.setIsGenerating(false);
      streaming.setProgressMessage('');
    });
    const unsubTyping = streaming.registerTypingHandler(assistantClient);

    // Progress frames are ALSO per-surface UI state: the SHARED single-
    // dispatch action handler is last-writer-wins across surfaces, so
    // progress ("Designing your screens…") only ever updated the winning
    // surface's label — the drawer showed a frozen "Thinking…" through
    // every long generation. Mirror 'progress' payloads into THIS surface's
    // streaming state; the setState is idempotent, so the dispatch-winning
    // surface receiving it twice is harmless.
    const unsubProgress = assistantClient.onAction((payload) => {
      if (payload?.action === 'progress') {
        streaming.handleStreamingAction(payload, setMessages);
      }
    });

    return () => {
      unsubGenClear();
      unsubTyping?.();
      unsubProgress();
    };
    // NOTE: connection lifecycle (connect/disconnect/onConnection) is handled by
    // useWebSocketConnection. The SHARED message/injection/action dispatchers are
    // wired once on the shared client and intentionally persist across a single
    // surface unmounting (the other surface still needs them); only this
    // surface's per-surface handlers are torn down here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistantClient]);

  /* ================================================================ */
  /*  handleSubmit                                                     */
  /* ================================================================ */

  const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

  const labSignInPrompt = useCallback(
    () =>
      setMessages((prev) => [
        ...prev,
        toKitMessage(
          'assistant',
          t('lab.chat.signInPrompt', {
            defaultValue: 'Sign in with GitHub to use BESSER Bootstrapped, then send your message again.',
          }),
        ),
      ]),
    [setMessages, t],
  );

  // BESSER Lab: the change the conversation shows, and the change of the run this tab follows.
  const labConversationChangeRef = useRef<string | null>(null);
  const labRunChangeRef = useRef<string | null>(null);

  /** Shows change `changeId`'s conversation: when it showed another change, it is emptied first. */
  const showLabChange = (changeId: string | null) => {
    if (labConversationChangeRef.current === changeId) return;
    labConversationChangeRef.current = changeId;
    setMessages([]);
    setMessageMeta({});
  };

  /** Adds what `detail`'s thread holds that the conversation does not show yet. */
  const showLabThread = (thread: LabThreadModule, detail: LabChangeDetail) => {
    const fromThread = thread.threadToMessages(detail.thread, getGitHubAuthState().username);
    setMessages((prev) => thread.mergeThreadMessages(fromThread, prev));
  };

  /** Follows `detail`'s run in progress in this chat, if it has one and it is still the conversation's change. */
  const followLabRunOf = async (thread: LabThreadModule, detail: LabChangeDetail): Promise<void> => {
    const running = thread.labRunInProgress(detail.thread);
    const session = getGitHubSession();
    if (!running || !session || labConversationChangeRef.current !== detail.changeId) return;
    labRunChangeRef.current = detail.changeId;
    await specDriven.followLabRun({ runId: running.runId, startedAt: running.startedAt, githubSession: session });
  };

  /**
   * Reads change `changeId`'s thread and shows it, with what this tab added that the thread does not hold yet.
   * Returns the change, or null when it could not be read (the chat says why) or another change opened meanwhile.
   */
  const reloadLabThread = async (changeId: string): Promise<LabChangeDetail | null> => {
    const session = getGitHubSession();
    if (!session) {
      labSignInPrompt();
      return null;
    }
    const [{ getLabChange, labRefusal }, thread] = await Promise.all([loadLabApi(), loadLabThread()]);
    try {
      const detail = await getLabChange(session, changeId);
      if (labConversationChangeRef.current !== changeId) return null;
      showLabThread(thread, detail);
      return detail;
    } catch (error) {
      console.warn(`[useAssistantLogic] the thread of change ${changeId} could not be read`, error);
      if (labConversationChangeRef.current === changeId) {
        const line = t('lab.chat.threadFailed', {
          defaultValue: "This change's conversation could not be read: {{reason}}",
          reason: labRefusal(error).message,
        });
        setMessages((prev) => [...prev, toKitMessage('assistant', line, { isError: true })]);
      }
      return null;
    }
  };

  /** Closes change `changeId` (its pull requests merged or closed); the server writes the notice into its thread. */
  const closeLabChangeNow = async (changeId: string): Promise<void> => {
    const session = getGitHubSession();
    if (!session) throw new Error(t('lab.chat.signInPrompt', { defaultValue: 'Sign in with GitHub to use BESSER Bootstrapped, then send your message again.' }));
    const { closeLabChange } = await loadLabApi();
    await closeLabChange(session, changeId);
    await reloadLabThread(changeId);
  };
  const labActionsRef = useRef({ reloadLabThread, closeLabChangeNow, showLabThread, followLabRunOf });
  labActionsRef.current = { reloadLabThread, closeLabChangeNow, showLabThread, followLabRunOf };

  /**
   * BESSER Lab: the user's text goes to the open change (or the one `explicit` names) as one run, or the chat
   * answers why it cannot: no change is open, or no one is signed in. Typed after a plan card, it revises that plan
   * (`plan`); building it is the card's button.
   */
  const sendToLab = async (
    message: string,
    explicit?: { action?: LabAction; changeId?: string; review?: LabReviewTask; issue?: LabIssueRef },
  ): Promise<void> => {
    const state = store.getState();
    if (state.specDriven.runStatus !== 'idle' || selectHasLiveSpecDrivenRun(state)) {
      // Refused before the message is shown or the composer cleared: the text stays to send later.
      reportError(
        t('lab.chat.alreadyRunning', {
          defaultValue: 'BESSER Bootstrapped is already running — please wait for it to finish or click Stop.',
        }),
      );
      return;
    }
    const changeId = explicit?.changeId ?? (await loadLabSession()).getOpenLabChange();
    if (changeId) showLabChange(changeId);
    const latest = latestLabResult(conversationStore.getMessages());
    const action = explicit?.action ?? (latest?.step === 'plan' ? 'plan' : 'auto');
    setMessages((prev) => [...prev, toKitMessage('user', message)]);
    setInputValue('');
    setLastSentMessage(message);
    if (!changeId) {
      setMessages((prev) => [
        ...prev,
        toKitMessage('assistant', t('lab.chat.noOpenChange', { defaultValue: 'Open a change or start a new one first.' })),
      ]);
      return;
    }
    const githubSession = getGitHubSession();
    if (!githubSession) {
      labSignInPrompt();
      return;
    }
    labRunChangeRef.current = changeId;
    // Fire-and-forget like a Spec-Driven run: the hook owns the run's lifecycle and its errors.
    specDriven
      .handleLabMessage({ message, githubSession, action, changeId, review: explicit?.review, issue: explicit?.issue })
      .catch((err) => {
        console.error('[useAssistantLogic] specDriven.handleLabMessage rejected', err);
      });
  };
  const sendToLabRef = useRef(sendToLab);
  sendToLabRef.current = sendToLab;

  // BESSER Lab: the change open in this tab (the one in the URL), from the lab session.
  useEffect(() => {
    if (!LAB_BUILD) return undefined;
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    void loadLabSession().then(({ getOpenLabChange, subscribeOpenLabChange }) => {
      if (cancelled) return;
      setOpenLabChangeState(getOpenLabChange());
      unsubscribe = subscribeOpenLabChange(setOpenLabChangeState);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Another change opened: the conversation becomes its thread, and a run of it in progress is followed here.
  useEffect(() => {
    if (!LAB_BUILD) return;
    // A run of the change left behind goes on; that change's chat follows it again from its thread.
    if (labRunChangeRef.current !== openLabChange) specDriven.detachActive();
    showLabChange(openLabChange);
    if (!openLabChange) return;
    const changeId = openLabChange;
    void (async () => {
      const detail = await labActionsRef.current.reloadLabThread(changeId);
      if (detail) await labActionsRef.current.followLabRunOf(await loadLabThread(), detail);
    })();
    // `specDriven` and `showLabChange` change every render; the open change alone decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openLabChange]);

  // BESSER Lab: what is new on the open change's pull requests becomes a review card in the chat; a change whose
  // pull requests all merged closes itself.
  const labAutoClosedRef = useRef(new Set<string>());
  const onLabReviewUpdate = useCallback(
    (review: LabReviewResponse) => {
      if (review.changeId !== labConversationChangeRef.current) return;
      setMessages((prev) => [
        ...prev,
        { ...toKitMessage('assistant', ''), labReview: { changeId: review.changeId, review } },
      ]);
      if (review.lifecycle !== 'merged' || !review.closable || labAutoClosedRef.current.has(review.changeId)) return;
      labAutoClosedRef.current.add(review.changeId);
      labActionsRef.current.closeLabChangeNow(review.changeId).catch((error: unknown) => {
        console.warn(`[useAssistantLogic] change ${review.changeId} merged but could not be closed`, error);
        void loadLabApi().then(({ labRefusal }) => {
          const line = t('lab.chat.closeFailed', {
            defaultValue: 'The change was merged, but the lab could not close it: {{reason}}',
            reason: labRefusal(error).message,
          });
          setMessages((prev) => [...prev, toKitMessage('assistant', line, { isError: true })]);
        });
      });
    },
    [setMessages, t],
  );
  useOpenChangeReview(openLabChange, githubSession, onLabReviewUpdate);

  const syncLabThread = useCallback(
    async (detail: LabChangeDetail): Promise<void> => {
      if (labConversationChangeRef.current !== detail.changeId) return;
      const thread = await loadLabThread();
      if (labConversationChangeRef.current !== detail.changeId) return;
      labActionsRef.current.showLabThread(thread, detail);
      // A run this tab drives or already follows goes on as it is.
      const state = store.getState();
      if (state.specDriven.runStatus !== 'idle' || selectHasLiveSpecDrivenRun(state)) return;
      await labActionsRef.current.followLabRunOf(thread, detail);
    },
    [store],
  );

  const handleSubmit = async (event?: { preventDefault?: () => void }, options?: SubmitOptions) => {
    event?.preventDefault?.();
    const normalizedInput = (options?.overrideText ?? inputValue).trim();
    const attachedFiles = options?.experimental_attachments;
    const hasFiles = attachedFiles && attachedFiles.length > 0;

    if ((!normalizedInput && !hasFiles) || streaming.isGenerating) return;
    if (isSendingRef.current) return;
    isSendingRef.current = true;

    try {
      if (LAB_BUILD) {
        if (hasFiles) {
          reportError(
            t('lab.chat.noAttachments', {
              defaultValue: 'BESSER Bootstrapped reads text only: describe the change in your message.',
            }),
          );
          return;
        }
        await sendToLab(normalizedInput, options?.labIssue && { issue: options.labIssue });
        return;
      }

      // --- File size validation ---
      if (hasFiles) {
        for (const file of Array.from(attachedFiles!)) {
          if (file.size > MAX_FILE_SIZE) {
            track('assistant_message_blocked', { reason: 'file_too_large' });
            reportError(t('assistant.errors.fileTooLarge', { name: safeName(file.name) }));
            return;
          }
        }
      }

      // --- Rate limit check ---
      const messageText = normalizedInput || (hasFiles ? t('assistant.convertFileToDiagram') : '');
      const rateLimitCheck = await rateLimiter.checkRateLimit(messageText);
      setRateLimitStatus(rateLimiter.getRateLimitStatus());
      if (!rateLimitCheck.allowed) {
        track('assistant_message_blocked', { reason: 'rate_limited' });
        reportError(rateLimitCheck.reason || t('assistant.errors.rateLimit'));
        return;
      }

      const displayText = hasFiles
        ? `${normalizedInput || t('assistant.convertThisFile')} \ud83d\udcce ${Array.from(attachedFiles!).map((f) => safeName(f.name)).join(', ')}`
        : normalizedInput;

      // Build attachment previews for the message bubble
      let messageAttachments: Array<{ name: string; contentType: string; url: string }> | undefined;
      if (hasFiles) {
        messageAttachments = await Promise.all(
          Array.from(attachedFiles!).map(async (file) => {
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(file);
            });
            return { name: file.name, contentType: file.type || 'application/octet-stream', url: dataUrl };
          }),
        );
      }

      setMessages((prev) => [
        ...prev,
        { ...toKitMessage('user', displayText), experimental_attachments: messageAttachments },
      ]);
      setInputValue('');
      if (normalizedInput) setLastSentMessage(normalizedInput);

      // Every real user message grants a fresh automatic repair attempt. A
      // repair still in flight is no longer tracked, so its spinner stops here.
      if (autoFixRef.current.progressMessageId) {
        settleAutoFixProgress(autoFixInterruptedMessage(autoFixRef.current.issues));
      }
      autoFixRef.current = freshAutoFixState();

      // Clear any displayed quick-action buttons
      setMessageMeta((prev) => {
        const updated = { ...prev };
        for (const key of Object.keys(updated)) {
          if (updated[key]?.suggestedActions) {
            updated[key] = { ...updated[key], suggestedActions: undefined };
          }
        }
        return updated;
      });

      let attachments: Array<{ filename: string; content: string; mimeType: string }> | undefined;
      if (hasFiles) {
        try {
          attachments = await Promise.all(
            Array.from(attachedFiles!).map(async (file) => ({
              filename: file.name,
              content: await readFileAsBase64(file),
              mimeType: file.type || 'application/octet-stream',
            })),
          );
        } catch (error) {
          console.error('Failed to read attached files:', error);
          track('assistant_message_blocked', { reason: 'attachment_read_failed', ...errorProperties(error) });
          reportError(t('assistant.errors.readFileFailed'), { error });
          return;
        }
      }

      const context = workspaceContextWithoutDigest();
      const modelSnapshot = modelingServiceRef.current?.getCurrentModel() || context.activeModel;
      startTimer('response', 'Agent response time');
      startTimer('total', 'Total round-trip (response + render)');
      const sendResult = assistantClient.sendMessage(messageText, context.activeDiagramType, context, attachments, surface);
      if (sendResult !== 'error') {
        void recordAssistantRequest(currentProjectRef.current, displayText);
        markMessageSent();
      }

      const activeModel = modelSnapshot as any;
      // Accept either v4 (nodes/edges) or legacy v3 (elements/relationships)
      // shape — everything is v4-native now, but stale stored models may
      // still be v3 until the storage migration touches them.
      const elementsCount = Array.isArray(activeModel?.nodes)
        ? countModelElements(activeModel)
        : activeModel?.elements
        ? Object.keys(activeModel.elements).length
        : 0;
      const relationshipsCount = Array.isArray(activeModel?.edges)
        ? activeModel.edges.length
        : activeModel?.relationships
        ? Object.keys(activeModel.relationships).length
        : 0;
      track('assistant_message', {
        input: 'text',
        send_result: sendResult,
        diagram_type: context.activeDiagramType,
        message_length: messageText.length,
        elements_count: elementsCount,
        relationships_count: relationshipsCount,
        total_size: elementsCount + relationshipsCount,
        attachment_count: attachments?.length ?? 0,
        attachment_types: attachments?.map((file) => file.mimeType),
        ...keyProperties(),
      });

      setRateLimitStatus(rateLimiter.getRateLimitStatus());

      if (sendResult === 'queued') {
        toast.info(t('assistant.reconnectingMessage'));
        connection.setConnectionStatus('connecting');
        assistantClient.connect().catch(() => connection.setConnectionStatus('disconnected'));
      } else if (sendResult === 'error') {
        reportError(t('assistant.errors.sendFailed'));
      }
    } catch (error) {
      track('assistant_message_blocked', { reason: 'exception', ...errorProperties(error) });
      throw error;
    } finally {
      isSendingRef.current = false;
    }
  };

  /** Remove the optimistic voice placeholder bubble (failure/cleanup paths). */
  const removeVoicePlaceholder = () => {
    const placeholderId = voicePlaceholderIdRef.current;
    if (!placeholderId) return;
    voicePlaceholderIdRef.current = null;
    setMessages((prev) => prev.filter((m) => m.id !== placeholderId));
  };

  const sendVoiceMessage = async (audioBlob: Blob): Promise<void> => {
    if (isSendingRef.current || streaming.isGenerating) return;
    // Speech is transcribed by the modeling agent, which a lab message never reaches.
    if (LAB_BUILD) {
      setMessages((prev) => [
        ...prev,
        toKitMessage(
          'assistant',
          t('lab.chat.voiceUnavailable', {
            defaultValue: 'BESSER Bootstrapped does not take voice messages: type the change instead.',
          }),
          { isError: true },
        ),
      ]);
      return;
    }

    isSendingRef.current = true;
    try {
      const rateLimitCheck = await rateLimiter.checkRateLimit('voice message');
      setRateLimitStatus(rateLimiter.getRateLimitStatus());
      if (!rateLimitCheck.allowed) {
        track('assistant_message_blocked', { reason: 'rate_limited' });
        reportError(rateLimitCheck.reason || t('assistant.errors.rateLimit'));
        return;
      }

      const audioBase64 = await readBlobAsBase64(audioBlob);

      // Optimistically append a placeholder user bubble so the drawer's
      // welcome->chat split (gated on messages.length > 0) flips to the chat
      // view immediately, matching the text path. The transcription echo
      // replaces this bubble in place (see onMessage). Cleaned up on the
      // error path below so a failed send doesn't leave it lingering.
      const voicePlaceholder = toKitMessage('user', '\ud83c\udfa4 Transcribing\u2026');
      voicePlaceholderIdRef.current = voicePlaceholder.id;
      setMessages((prev) => [...prev, voicePlaceholder]);

      const context = workspaceContextWithoutDigest();
      const mimeType = audioBlob.type || 'audio/wav';
      const sendResult = assistantClient.sendVoiceMessage(
        audioBase64,
        mimeType,
        context.activeDiagramType,
        context,
        surface,
      );
      if (sendResult !== 'error') markMessageSent();
      track('assistant_message', {
        input: 'voice',
        send_result: sendResult,
        diagram_type: context.activeDiagramType,
        audio_bytes: audioBlob.size,
        attachment_types: [mimeType],
        ...keyProperties(),
      });

      setRateLimitStatus(rateLimiter.getRateLimitStatus());

      if (sendResult === 'queued') {
        // Keep the placeholder: the message will be sent on reconnect and its
        // transcription echo will replace the bubble in place.
        toast.info(t('assistant.reconnectingVoice'));
        connection.setConnectionStatus('connecting');
        assistantClient.connect().catch(() => connection.setConnectionStatus('disconnected'));
      } else if (sendResult === 'error') {
        // Send failed outright - no echo is coming, so drop the placeholder.
        removeVoicePlaceholder();
        reportError(t('assistant.errors.sendVoiceFailed'));
      }
    } catch (error) {
      console.error('Error sending voice message:', error);
      track('assistant_message_blocked', { reason: 'exception', ...errorProperties(error) });
      removeVoicePlaceholder();
      reportError(t('assistant.errors.voiceProcessFailed'), { error });
    } finally {
      isSendingRef.current = false;
    }
  };

  const stopGenerating = () => {
    // Also abort any in-flight spec-driven run so the SSE stream
    // disconnects and the user stops paying for LLM tokens.
    specDriven.abortActive();
    // Reliably tear down the whole "generating/processing" UI state so a
    // stuck modeling-agent op (e.g. lingering "Updating model…") can be
    // dismissed by the user. We can't truly cancel an in-flight WebSocket
    // op on the backend, but we stop the UI from waiting on it: clear the
    // generating flag, the progress label, and any in-progress streaming
    // message id. Any late server response still lands in the chat
    // normally (onMessage re-clears these), so this is safe to call.
    streaming.setIsGenerating(false);
    streaming.setProgressMessage('');
    streaming.setStreamingMessageId(null);
  };

  // Stop this tab's turn: shared by a new chat and a project switch.
  const resetTurnState = () => {
    // Abort any in-flight spec-driven run first so the user's BYOK
    // budget stops draining. NOTE: this only aborts a run owned by THIS
    // hook instance — a run owned by the other mounted surface keeps
    // streaming, and its next SSE event deliberately UPSERTS its card
    // back into the cleared list (see useSpecDrivenTrigger) so live
    // progress is never silently dropped.
    specDriven.abortActive();
    // Drop any pending voice placeholder tracking — the bubble is wiped with
    // the rest of the list, so a late transcription echo should append fresh
    // rather than try to replace a now-gone id.
    voicePlaceholderIdRef.current = null;
    streaming.setIsGenerating(false);
    setInputValue('');
    streaming.setProgressMessage('');
    streaming.setStreamingMessageId(null);
    // Start a fresh backend conversation session too. The agent keys its
    // conversation memory on the sessionId, so without this a "new chat" or a
    // project switch would reuse the old memory — the agent then "remembers"
    // a previous project and hallucinates from it.
    assistantClient.resetSession();
  };

  const clearConversation = () => {
    // A new chat ends the conversation in the project trace too (a project switch keeps it).
    endAssistantConversation(currentProjectRef.current);
    resetTurnState();
    conversationStore.clear();
  };

  // New Chat is destructive (it discards the current conversation and, via
  // clearConversation → specDriven.abortActive, cancels a running Spec-Driven
  // generation). Guard it behind an explicit confirm so an accidental click
  // can't wipe an in-progress run. The confirm is ONLY on this user-facing
  // control — clearConversation stays guard-free for the project-switch path.
  const requestNewChat = () => {
    const confirmFn =
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm.bind(window)
        : null;
    if (confirmFn) {
      const message = hasActiveSpecRun
        ? t(
            'assistant.chat.newChatConfirmWithRun',
            'Start a new chat? Your current conversation will be cleared and the running generation will be stopped.',
          )
        : t(
            'assistant.chat.newChatConfirm',
            'Start a new chat? Your current conversation will be cleared.',
          );
      if (!confirmFn(message)) return;
    }
    track('assistant_new_chat', { had_spec_run: hasActiveSpecRun, message_count: messages.length });
    clearConversation();
  };

  /* ================================================================ */
  /*  reportIssue — open a pre-filled GitHub issue for the team        */
  /* ================================================================ */

  // Builds the non-secret context block. Reuses buildWorkspaceContext but
  // DELIBERATELY drops the heavy/sensitive parts (activeModel,
  // projectSnapshot) — we only keep diagram-type counts, the project name,
  // and the active diagram type. The BYOK API key lives in the
  // spec-driven Redux state / localStorage and is never touched here.
  const buildIssueReportContext = (): IssueReportContext => {
    const project = currentProjectRef.current;
    const activeType = currentDiagramTypeRef.current || undefined;

    const diagramCounts: Record<string, number> = {};
    if (project) {
      for (const [type, arr] of Object.entries(project.diagrams)) {
        if (Array.isArray(arr) && arr.length > 0) diagramCounts[type] = arr.length;
      }
    }
    const diagramTypes = Object.keys(diagramCounts);
    const totalDiagrams = Object.values(diagramCounts).reduce((sum, n) => sum + n, 0);

    return {
      activeDiagramType: activeType,
      projectName: project?.name,
      diagramTypes: diagramTypes.length > 0 ? diagramTypes : undefined,
      totalDiagrams: project ? totalDiagrams : undefined,
      diagramCounts: diagramTypes.length > 0 ? diagramCounts : undefined,
    };
  };

  const reportIssue = async (): Promise<void> => {
    try {
      const report = buildIssueReport({
        messages,
        messageMeta,
        connectionStatus: connection.connectionStatus,
        context: buildIssueReportContext(),
        appVersion: typeof appVersion === 'string' ? appVersion : undefined,
      });

      const markdown = buildIssueReportMarkdown(report);

      // Latest spec-driven run in this conversation, if any — its id,
      // provider and model are the first things needed to triage a run issue.
      let runInfo: { runId?: string; provider?: string; model?: string } = {};
      for (let i = messages.length - 1; i >= 0; i--) {
        const sd = messages[i].specDriven;
        if (sd?.runId) {
          runInfo = { runId: sd.runId, provider: sd.provider, model: sd.model };
          break;
        }
      }

      const { url, logsTruncated } = buildGithubIssueUrl({
        repoSlug: bugReportRepo,
        title: buildGithubIssueTitle(report),
        environment: {
          pageUrl: window.location.href,
          userAgent: navigator.userAgent,
          appVersion: typeof appVersion === 'string' ? appVersion : undefined,
          ...runInfo,
        },
        logs: markdown,
      });
      if (logsTruncated) {
        console.info('[useAssistantLogic] issue report log truncated to fit the GitHub URL limit');
      }

      // Deliberately NOT passing "noopener" in the features string: that
      // makes window.open return null even on success, which would hide
      // popup blocking. The opener reference is severed manually instead.
      const issueWindow = window.open(url, '_blank');
      if (issueWindow) {
        try {
          issueWindow.opener = null;
        } catch {
          // Some browsers restrict this on cross-origin windows; the tab is open either way.
        }
        track('assistant_issue_reported', { logs_truncated: logsTruncated });
        toast.success('Opened a pre-filled GitHub issue in a new tab. Review it there and submit.');
      } else {
        track('assistant_issue_report_failed', { reason: 'popup_blocked' });
        // Popup blocked — surface the link in the conversation so the report is never lost.
        setMessages((prev) => [
          ...prev,
          toKitMessage(
            'assistant',
            `Your issue report is ready, but the browser blocked the new tab. [Open the pre-filled GitHub issue](${url}) to review and submit it.`,
          ),
        ]);
      }
    } catch (error) {
      console.error('[useAssistantLogic] failed to build issue report', error);
      track('assistant_issue_report_failed', { reason: 'exception', ...errorProperties(error) });
      reportError('Could not prepare the issue report. Please try again.', { error });
    }
  };

  /* ================================================================ */
  /*  The open project's conversation                                  */
  /* ================================================================ */

  // The conversation belongs to the project: opening one shows its saved
  // conversation (another tab's included), so it never bleeds across projects.
  // Two copies are kept: the full one in this browser (assistantConversationStore)
  // and a text one on the project (BESSER#745), written to its GitHub repo,
  // which restores a chat this browser has not kept.
  const restoreProjectConversation = () => {
    const project = selectProject(store.getState());
    const legacy = conversationStore.takeLegacyConversation();
    if (conversationStore.getMessages().length > 0) return;
    // The per-tab copy kept before v8.9.3 moves to the project it was about:
    // one whose text copy matches it, or that has none yet.
    const saved = project?.assistantConversation;
    if (legacy?.messages.length && (!saved || sameTurns(projectConversationTurns(legacy.messages), saved.turns))) {
      setMessages(legacy.messages);
      setMessageMeta(legacy.messageMeta);
      assistantClient.sendHistoryWithNextMessage();
      return;
    }
    const restored = messagesFromProjectConversation(saved, (role, content) => toKitMessage(role, content));
    if (restored.length === 0) return;
    setMessages(restored);
    // The agent's session for this chat is new: give it the history.
    assistantClient.sendHistoryWithNextMessage();
  };

  // The widget and the drawer each stop their own turn (a Spec-Driven run, the
  // streaming state) on a project switch, so each keeps the project it last
  // saw; the conversation store they share is opened once.
  const surfaceProjectIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    // A lab conversation is its change's thread, read from the server; nothing of it is stored in the browser.
    if (LAB_BUILD || currentProjectId === undefined) return;
    const previousHere = surfaceProjectIdRef.current;
    surfaceProjectIdRef.current = currentProjectId;
    if (previousHere !== undefined && previousHere !== currentProjectId) resetTurnState();
    if (conversationStore.getProjectId() !== currentProjectId) {
      conversationStore.openProject(currentProjectId);
      if (conversationStore.getMessages().length > 0) assistantClient.sendHistoryWithNextMessage();
    }
    restoreProjectConversation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentProjectId]);

  // A pull from GitHub ("Load the repository model", "Get latest") replaces the
  // open project's saved conversation without a project switch: show it when
  // this chat is empty (the restore keeps a chat that has messages).
  const savedConversation = useAppSelector((s) => selectProject(s)?.assistantConversation);
  useEffect(() => {
    if (currentProjectId !== undefined && conversationStore.getProjectId() === currentProjectId) {
      restoreProjectConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedConversation]);

  // Another tab added turns or started a new chat: this session's agent memory is stale.
  useEffect(
    () => conversationStore.onRemoteTurns(() => assistantClient.restartWithHistoryOnNextMessage()),
    [assistantClient],
  );

  useEffect(() => {
    if (LAB_BUILD) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const writeToProject = () => {
      timer = null;
      const project = selectProject(store.getState());
      // Only the project this conversation belongs to (a switch rebinds it first).
      if (!project || project.id !== conversationStore.getProjectId()) return;
      const turns = projectConversationTurns(conversationStore.getMessages());
      if (sameStoredTurns(turns, project.assistantConversation?.turns)) return;
      dispatch(setProjectConversation({ projectId: project.id, conversation: toProjectConversation(turns) }));
    };
    const unsubscribe = conversationStore.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(writeToProject, PROJECT_CONVERSATION_WRITE_DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [dispatch, store]);

  // "Generate again" on a run card whose result expired, once the user agreed
  // to what it uses: the project's last request through the normal run start
  // (the user's key and tier apply), else the generate request the agent's
  // suggestion chips send.
  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;
  const handleTriggerRef = useRef(specDriven.handleTrigger);
  handleTriggerRef.current = specDriven.handleTrigger;
  const generateAgain = useCallback(() => {
    void (async () => {
      await getSpecDrivenConfig();
      const key = readGenerationKey();
      const request = readLastGeneration(currentProjectRef.current?.id)?.request;
      const confirmed = await globalConfirm({
        title: t('assistant.generateAgain.title'),
        description: t(request ? 'assistant.generateAgain.fromRequest' : 'assistant.generateAgain.askAssistant', {
          key: key ? generationKeyLabel(key, t) : t('assistant.generateAgain.unknownKey'),
        }),
        confirmLabel: t('assistant.runCard.generateAgain'),
      });
      if (!confirmed) return;
      if (request) {
        await handleTriggerRef.current({ action: 'trigger_smart_generator', instructions: request });
        return;
      }
      await handleSubmitRef.current(undefined, { overrideText: GENERATE_AGAIN_PROMPT });
    })();
  }, [currentProjectRef, t]);

  // A lab build card's "Push to the pull requests", for that card's change. Stable, so memoised chat messages skip
  // re-rendering. A failure rejects: the card shows it in place until the next attempt, with "Sign in again" on a 401.
  const openPullRequest = useCallback(async (changeId: string): Promise<void> => {
    const session = getGitHubSession();
    if (!session) {
      labSignInPrompt();
      return;
    }
    const { openLabPullRequests } = await loadLabApi();
    const opened = await openLabPullRequests(session, changeId);
    if (opened.pullRequests.length === 0) {
      setMessages((prev) => [
        ...prev,
        toKitMessage(
          'assistant',
          t('lab.chat.noPullRequests', { defaultValue: 'No pull request was opened: the change has no changed files.' }),
        ),
      ]);
      return;
    }
    // The server wrote the pull requests into the change's thread, for every viewer.
    await labActionsRef.current.reloadLabThread(changeId);
  }, [labSignInPrompt, setMessages, t]);

  // A lab plan card's "Build this plan": an explicit build of that card's change.
  const buildLabPlan = useCallback(
    (changeId: string): void =>
      void sendToLabRef.current(t('lab.runCard.buildPlanMessage', { defaultValue: 'Build this plan.' }), {
        action: 'build',
        changeId,
      }),
    [t],
  );

  // A lab plan card's "Split into N issues": the server opens one issue per part; the change then goes on with the
  // first, whose plan is asked for here (the issue carries the part's steps).
  const splitLabPlan = useCallback(
    async (changeId: string): Promise<void> => {
      const session = getGitHubSession();
      if (!session) {
        labSignInPrompt();
        return;
      }
      const { splitLabChange, labRefusal } = await loadLabApi();
      try {
        const { issues } = await splitLabChange(session, changeId);
        await labActionsRef.current.reloadLabThread(changeId);
        const [first, ...later] = issues;
        if (!first) return;
        const text = t('lab.runCard.splitMessage', {
          defaultValue: 'Plan only the first part of the split: issue #{{number}}, "{{title}}". The other parts ({{others}}) are separate issues and stay out of this change.',
          number: first.number,
          title: first.title,
          others: later.map((issue) => `#${issue.number}`).join(', '),
        });
        await sendToLabRef.current(text, {
          action: 'plan',
          changeId,
          issue: { repo: first.repo, number: first.number },
        });
      } catch (error) {
        const line = t('lab.chat.splitFailed', {
          defaultValue: 'The change could not be split: {{reason}}',
          reason: labRefusal(error).message,
        });
        setMessages((prev) => [...prev, toKitMessage('assistant', line, { isError: true })]);
      }
    },
    [labSignInPrompt, setMessages, t],
  );
  splitLabPlanRef.current = splitLabPlan;

  // A lab review card's actions. A build step goes as a lab message whose `review` the server turns into the agent's
  // task; updating and closing change the change on the server, which writes a notice into its thread.
  const handleLabReviewAction = useCallback(
    async (changeId: string, action: LabReviewAction): Promise<void> => {
      if (action.kind === 'close') return labActionsRef.current.closeLabChangeNow(changeId);
      const { repo } = action;
      const repoWords = t(`lab.repos.${repo}`, { defaultValue: repo });
      const task = (review: LabReviewTask, text: string) =>
        sendToLabRef.current(text, { changeId, action: 'auto', review });
      switch (action.kind) {
        case 'fixCi':
          return task(
            { task: 'fix_ci', repo },
            t('lab.chat.fixCiMessage', { defaultValue: 'Fix the failing checks of the {{repo}} pull request.', repo: repoWords }),
          );
        case 'addressComments':
          return task(
            { task: 'address_comments', repo, commentIds: action.commentIds },
            t('lab.chat.addressCommentsMessage', {
              defaultValue: 'Address the {{count}} selected review comments on the {{repo}} pull request.',
              defaultValue_one: 'Address the selected review comment on the {{repo}} pull request.',
              count: action.commentIds.length,
              repo: repoWords,
            }),
          );
        case 'resolveConflicts':
          return task(
            { task: 'resolve_conflicts', repo },
            t('lab.chat.resolveConflictsMessage', { defaultValue: 'Resolve the merge conflicts in {{repo}}.', repo: repoWords }),
          );
        case 'updateFromBase': {
          const session = getGitHubSession();
          if (!session) {
            throw new Error(t('lab.chat.signInPrompt', { defaultValue: 'Sign in with GitHub to use BESSER Bootstrapped, then send your message again.' }));
          }
          const { updateLabChangeFromBase } = await loadLabApi();
          await updateLabChangeFromBase(session, changeId, repo);
          await labActionsRef.current.reloadLabThread(changeId);
          return;
        }
      }
    },
    [t],
  );

  // Only the latest run's card offers "Generate again": on an older card it
  // would rebuild over the newer result.
  const latestRunId = (() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const runId = messages[index].specDriven?.runId;
      if (runId) return runId;
    }
    return undefined;
  })();

  /* ================================================================ */
  /*  Public API (unchanged)                                           */
  /* ================================================================ */

  return {
    messages,
    inputValue,
    setInputValue,
    isGenerating: streaming.isGenerating,
    connectionStatus: connection.connectionStatus,
    rateLimitStatus,
    messageMeta,
    progressMessage: streaming.progressMessage,
    progressSteps: streaming.progressSteps,
    lastSentMessage,
    streamingMessageId: streaming.streamingMessageId,
    messageListContainerRef: messageListContainerRef as React.RefObject<HTMLDivElement>,
    showScrollToBottom,
    scrollMessagesToBottom,
    autoScroll,
    toggleAutoScroll,
    handleSubmit,
    generateAgain,
    latestRunId,
    openPullRequest,
    buildLabPlan,
    splitLabPlan,
    syncLabThread,
    handleLabReviewAction,
    resumeRun: specDriven.resumeRun,
    sendVoiceMessage,
    stopGenerating,
    clearConversation,
    requestNewChat,
    reportIssue,
    handleUndo: injection.handleUndo,
    canUndo: injection.undoAvailable,
    assistantClient,
  };
}
