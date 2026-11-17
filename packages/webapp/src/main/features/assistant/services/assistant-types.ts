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
  /** What the next Spec-Driven run would use; never the key. */
  generationKey?: GenerationKey;
  /** The project's last Spec-Driven run known to this browser. */
  lastGeneration?: LastGeneration;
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
  contextProvider?: () => AssistantWorkspaceContext | undefined;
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
  | 'auto_generate_gui'
  | 'agent_error'
  | 'progress'
  | 'stream_start'
  | 'stream_chunk'
  | 'stream_done';

export interface AssistantActionPayload {
  action: AssistantActionName | string;
  message?: string;
  /** Echo of the user_message's turnId (agents that support turn-scoped replay). */
  turnId?: string;
  /** Per-turn frame sequence number, set alongside turnId. */
  replySeq?: number;
  [key: string]: unknown;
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
  diagramType?: string;
  diagramId?: string;
  replaceExisting?: boolean;
  /** Echo of the user_message's turnId (agents that support turn-scoped replay). */
  turnId?: string;
}

export type MessageHandler = (message: ChatMessage) => void;
export type ConnectionHandler = (connected: boolean) => void;
export type TypingHandler = (typing: boolean) => void;
export type InjectionHandler = (command: InjectionCommand) => void;
export type ActionHandler = (payload: AssistantActionPayload) => void;

export type SendStatus = 'sent' | 'queued' | 'error';
