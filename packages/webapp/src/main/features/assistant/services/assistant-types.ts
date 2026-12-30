import type { TraceDigest } from '../../../shared/traceability/traceDigest';
import type { GuiFocus } from '../../../shared/services/guiFocus';
import type { GenerationKey, LastGeneration } from '../../spec-driven';

export type AssistantClientMode = 'widget' | 'workspace';



export interface DiagramSummary {
  type: string;
  diagramId?: string;
  title?: string;
  empty?: boolean;
  elementCount?: number;
  relationshipCount?: number;
  elementsByType?: Record<string, string[]>;
  classNames?: string[];
}

export interface ProjectMetadata {
  totalDiagrams: number;
  diagramTypes: string[];
}

export interface AssistantWorkspaceContext {
  activeDiagramType: string;
  activeDiagramId?: string;
  /**
   * The active diagram's live model (UMLModel / GrapesJSProjectData /
   * QuantumCircuitData depending on diagram type), read straight from the
   * editor/modeling service when available so it never lags a render behind
   * a just-applied change. Consumers narrow by diagram type before use.
   */
  activeModel?: unknown;
  projectSnapshot?: any;
  projectName?: string;
  diagramSummaries?: DiagramSummary[];
  projectMetadata?: ProjectMetadata;
  currentDiagramIndices?: Record<string, number>;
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
  /** This editor can take back the assistant's last change (`undo_last_change`); the agent sends the action only then. */
  supportsUndo?: boolean;
  /** This editor generates the agent from the project's agent diagram, also while another diagram is open. */
  generatesStoredAgent?: boolean;
  /** What the next Spec-Driven run would use; never the key. */
  generationKey?: GenerationKey;
  /** The page and element open in the GUI editor, while it is the open editor. */
  guiFocus?: GuiFocus;
  /** The project's last Spec-Driven run known to this browser. */
  lastGeneration?: LastGeneration;
  /** Where the next change goes, the generated app or the model; only while the project has a generated app. */
  changeTarget?: 'app' | 'model';
}

export interface AssistantGitHubRepo {
  fullName: string;
  /** The repo holds an app a run continues from, not only a saved model. */
  hasCode: boolean;
  /** Where that app stands, in the chat's markdown, already escaped. Empty when unknown. */
  recap: string;
}

export interface AssistantClientOptions {
  clientMode?: AssistantClientMode;
  sessionId?: string;
  /** `message` is the text about to be sent (absent for a voice message, whose transcript is not known yet). */
  contextProvider?: (message?: string) => AssistantWorkspaceContext | undefined;
}

export type AssistantActionName =
  | 'assistant_message'
  | 'inject_element'
  | 'inject_complete_system'
  | 'modify_model'
  | 'switch_diagram'
  | 'create_diagram_tab'
  | 'trigger_generator'
  | 'trigger_smart_generator'
  | 'trigger_github_import'
  | 'trigger_export'
  | 'trigger_deploy'
  | 'trigger_github_save'
  | 'auto_generate_gui'
  | 'agent_error'
  | 'progress'
  | 'stream_start'
  | 'stream_chunk'
  | 'stream_done'
  | 'show_trace'
  | 'undo_last_change';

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
  action: 'inject_element' | 'inject_complete_system' | 'modify_model';
  element?: any;
  systemSpec?: any;
  modification?: any;
  modifications?: any[];
  model?: any;
  message: string;
  /** An edit of the GUI: the ids of the pages it changed. `model` carries the whole GUI. */
  changedPages?: string[];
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
