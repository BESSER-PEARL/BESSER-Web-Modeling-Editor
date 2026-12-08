import type { TraceDigest } from '../../../shared/traceability/traceDigest';
import type { GenerationKey } from '../../spec-driven';
import type {
  DiagramSummary as WireDiagramSummary,
  GitHubRepo as WireGitHubRepo,
  InjectCompleteSystem,
  InjectElement,
  LastGeneration as WireLastGeneration,
  ModifyModel,
  OutboundMessage,
  UserMessagePayload,
  WorkspaceContext as WireWorkspaceContext,
} from './generated/agent-protocol';

/*
 * The editor's side of the modeling agent's WebSocket protocol. The wire types
 * are generated from the agent's JSON Schema (`generated/agent-protocol.d.ts`,
 * `npm run api:agent-types`); the types here derive from them where the editor
 * sends or reads exactly that, and say where they add to it.
 */
export type {
  AgentError,
  AssistantMessage as WireAssistantMessage,
  ErrorCode as AgentErrorCode,
  FileAttachmentPayload,
  HistoryTurn,
  OutboundMessage,
  SuggestedAction,
  UserMessagePayload,
} from './generated/agent-protocol';
import { AGENT_PROTOCOL_VERSION } from './generated/agent-protocol-version';

export { AGENT_PROTOCOL_VERSION };

/**
 * The `protocolVersion` the editor writes on every message it sends.
 *
 * Not AGENT_PROTOCOL_VERSION (the schema version the generated types describe):
 * released agents (8.1.x) unwrap the double-encoded v2 envelope only when it says
 * exactly "2.0", and newer agents accept any 2.x. A minor version only adds
 * fields, so "2.0" stays correct on the wire until a new major.
 */
export const WIRE_PROTOCOL_VERSION = '2.0';

const majorOf = (version: string): string => version.split('.')[0];

/**
 * Whether an agent announcing `agentVersion` speaks a protocol this editor can
 * talk to: the same major as the generated types. A different minor only adds
 * fields, so it is compatible.
 */
export const isCompatibleAgentProtocol = (agentVersion: string): boolean =>
  majorOf(agentVersion.trim()) === majorOf(AGENT_PROTOCOL_VERSION);

export type AssistantClientMode = NonNullable<UserMessagePayload['clientMode']>;

/** A field of a wire type as the editor holds it: absent rather than null. */
type Present<T> = { [K in keyof T]?: Exclude<T[K], null> };

/**
 * One diagram tab of the project, for the agent's overview. `diagramType`,
 * `diagramId` and `title` are the wire fields the agent reads; the counts and
 * names are editor extras the agent ignores (its DiagramSummary is open).
 */
export interface DiagramSummary extends Present<WireDiagramSummary> {
  diagramType: string;
  empty?: boolean;
  elementCount?: number;
  relationshipCount?: number;
  elementsByType?: Record<string, string[]>;
  classNames?: string[];
}

/** Editor extra the agent ignores (not in its WorkspaceContext). */
export interface ProjectMetadata {
  totalDiagrams: number;
  diagramTypes: string[];
}

/** The GitHub repo the project is linked to; the editor always sends every field. */
export type AssistantGitHubRepo = Required<WireGitHubRepo>;

/** The project's last Spec-Driven run, as sent: `at` is an ISO 8601 time. */
export type AssistantLastGeneration = Present<WireLastGeneration>;

export interface AssistantWorkspaceContext
  extends Omit<
    Present<WireWorkspaceContext>,
    | 'activeDiagramType'
    | 'diagramSummaries'
    | 'githubRepo'
    | 'generationKey'
    | 'lastGeneration'
    | 'projectSnapshot'
    | 'traceDigest'
    | 'traceabilityEnabled'
  > {
  activeDiagramType: string;
  /** The agent reads the active model from here (`currentDiagramIndices` picks the tab). */
  projectSnapshot?: any;
  diagramSummaries?: DiagramSummary[];
  /**
   * Research-telemetry participant label, present only when the tab was
   * opened with a `?pilot=<label>` link. The modeling agent
   * attaches it to its research-telemetry events; it is never a name/email.
   */
  pilotParticipant?: string;
  /** The GitHub repo the project is linked to, so the agent can tell an app is already there. */
  githubRepo?: AssistantGitHubRepo;
  /** A bounded summary of the project's trace (`context.traceDigest`, contract section 3). Present only when
   *  the project records traces and has recorded something. */
  traceDigest?: TraceDigest;
  /** The project records traces (opt-in). The agent extracts a request's requirements only then: the trace is
   *  the one place they go. */
  traceabilityEnabled?: boolean;
  /** What the next Spec-Driven run would use; never the key. */
  generationKey?: GenerationKey;
  /** The project's last Spec-Driven run known to this browser. */
  lastGeneration?: AssistantLastGeneration;
  /**
   * Where the next change goes, the generated app or the model; only while the project has a generated app.
   * The agent reads it (`context.changeTarget`) although protocol 2.4 does not type it yet.
   */
  changeTarget?: 'app' | 'model';
  /** Editor extras the agent ignores. */
  projectName?: string;
  projectMetadata?: ProjectMetadata;
}

export interface AssistantClientOptions {
  clientMode?: AssistantClientMode;
  sessionId?: string;
  /** `message` is the text about to be sent (absent for a voice message, whose transcript is not known yet). */
  contextProvider?: (message?: string) => AssistantWorkspaceContext | undefined;
}

/** Every action the agent sends (protocol 2.2 removed `switch_diagram`; the editor ignores it). */
export type AssistantActionName = OutboundMessage['action'];

export interface AssistantActionPayload {
  action: AssistantActionName | string;
  message?: string;
  /** Echo of the user_message's turnId (agents that support turn-scoped replay). */
  turnId?: string;
  /** Per-turn frame sequence number, set alongside turnId. */
  replySeq?: number;
  /** On a terminal reply of a turn: the totals of the turn's LLM calls. Untrusted; read by `readLlmUsage`. */
  llmUsage?: AssistantLlmUsage | unknown;
  [key: string]: unknown;
}

/** The LLM a turn ran and the tokens it used, as the modeling agent reports them on a terminal reply
 *  (`llmUsage`; the cross-repo traceability contract, section 3). Recorded on the turn in the project trace. */
export interface AssistantLlmUsage {
  model: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  /** Absent when a call of the turn had no price. */
  costUsd?: number;
}

export interface ChatMessage {
  id: string;
  action: string;
  message: string | object;
  isUser: boolean;
  timestamp: Date;
  diagramType?: string;
  /** Quick-reply chips the agent attached to this message (assistant_message). */
  suggestedActions?: unknown[];
}

export interface AgentResponse {
  action: string;
  message: string | object;
  diagramType?: string;
  [key: string]: unknown;
}

export interface InjectionCommand {
  action: (InjectElement | InjectCompleteSystem | ModifyModel)['action'];
  element?: any;
  systemSpec?: any;
  modification?: any;
  modifications?: any[];
  model?: any;
  message: string;
  diagramType?: string;
  diagramId?: string;
  replaceExisting?: boolean;
  /** `inject_complete_system` of a class diagram: the requirements the assistant extracted, what realizes
   *  them and the LLM that extracted them. Untrusted; read by `readAssistantRequirements`
   *  (`shared/traceability/assistantRequirements.ts`). */
  requirements?: unknown;
  realizations?: unknown;
  requirementsModel?: unknown;
  /** Echo of the user_message's turnId (agents that support turn-scoped replay). */
  turnId?: string;
  /** The turn's LLM and tokens (see {@link AssistantLlmUsage}). Untrusted. */
  llmUsage?: unknown;
}

export type MessageHandler = (message: ChatMessage) => void;
export type ConnectionHandler = (connected: boolean) => void;
export type TypingHandler = (typing: boolean) => void;
export type InjectionHandler = (command: InjectionCommand) => void;
export type ActionHandler = (payload: AssistantActionPayload) => void;

export type SendStatus = 'sent' | 'queued' | 'error';

/*
 * Compile-time drift checks: what the editor sends must fit the agent's
 * schema. A regenerated schema that drops or retypes a field the editor sets
 * fails the type check here.
 */
type Fits<T extends U, U> = T;
export type _ContextFitsWire = Fits<AssistantWorkspaceContext, WireWorkspaceContext>;
export type _SummaryFitsWire = Fits<DiagramSummary, WireDiagramSummary>;
export type _ClientModeFitsWire = Fits<AssistantClientMode, NonNullable<UserMessagePayload['clientMode']>>;
