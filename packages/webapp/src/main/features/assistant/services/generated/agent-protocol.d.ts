/* eslint-disable */
/**
 * The modeling agent's WebSocket protocol, version 2.2.
 * Generated from agent-protocol.schema.json by `npm run api:agent-types`; do not edit.
 */

/**
 * The WebSocket contract between the BESSER modeling agent and the Web Modeling Editor. Generated from src/protocol/wire.py by scripts/export_protocol_schema.py; do not edit.
 */
export type AgentProtocol = InboundEnvelope | UserMessagePayload | OutboundEnvelope | OutboundMessage;
/**
 * A reply frame, after unwrapping its OutboundEnvelope.
 */
export type OutboundMessage =
  | AssistantMessage
  | AgentError
  | InjectElement
  | InjectCompleteSystem
  | ModifyModel
  | CreateDiagramTab
  | TriggerGenerator
  | TriggerSmartGenerator
  | TriggerGithubImport
  | TriggerExport
  | TriggerDeploy
  | AutoGenerateGui
  | Progress
  | StreamStart
  | StreamChunk
  | StreamDone;
/**
 * Error taxonomy for the modeling agent.
 */
export type ErrorCode =
  | 'generation_error'
  | 'parse_error'
  | 'llm_failure'
  | 'validation_error'
  | 'timeout'
  | 'rate_limit'
  | 'auth_error'
  | 'context_error'
  | 'schema_error'
  | 'unsupported'
  | 'prerequisite_missing'
  | 'handler_missing'
  | 'generation_handler_error'
  | 'model_refusal'
  | 'unknown';

/**
 * BAF's frame around every inbound message.
 */
export interface InboundEnvelope {
  action: 'user_message' | 'user_voice' | 'user_set_variable';
  history?: boolean | null;
  /**
   * user_message: the JSON string of a UserMessagePayload. user_voice: base64 audio. user_set_variable: an object of session variables ({__heartbeat}, _voice_context, BYOK keys).
   */
  message:
    | string
    | {
        [k: string]: unknown;
      };
}
/**
 * The v2 payload, JSON-stringified into a ``user_message`` envelope's ``message``.
 */
export interface UserMessagePayload {
  action?: 'user_message' | 'frontend_event' | 'replay_last_response';
  /**
   * replay_last_response: the replySeq values of turnId the client already applied.
   */
  appliedSeqs?: number[] | null;
  attachments?: FileAttachmentPayload[] | null;
  clientMode?: 'widget' | 'workspace';
  context?: WorkspaceContext | null;
  /**
   * frontend_event: e.g. generator_result.
   */
  eventType?: string | null;
  /**
   * The user's message (at most 12,000 characters).
   */
  message?: string;
  /**
   * frontend_event: the action's result details.
   */
  metadata?: {
    [k: string]: unknown;
  } | null;
  /**
   * frontend_event: the action succeeded.
   */
  ok?: boolean | null;
  /**
   * The envelope generation the client speaks; any 2.x.
   */
  protocolVersion?: string;
  /**
   * Sent on the first message after a (re)connect; at most 20 turns of 4,000 characters.
   */
  recentHistory?: HistoryTurn[] | null;
  sessionId?: string | null;
  turnId?: string | null;
}
export interface FileAttachmentPayload {
  /**
   * Base64 file content.
   */
  content: string;
  filename?: string;
  mimeType?: string;
}
/**
 * ``context`` of a ``user_message``: the editor's workspace.
 */
export interface WorkspaceContext {
  activeDiagramId?: string | null;
  /**
   * Active tab's diagram type; one outside DiagramType is read as ClassDiagram.
   */
  activeDiagramType?: string | null;
  activeModel?: unknown;
  currentDiagramIndices?: {
    [k: string]: number;
  } | null;
  diagramSummaries?: DiagramSummary[] | null;
  generationKey?: GenerationKey | null;
  githubRepo?: GitHubRepo | null;
  lastGeneration?: LastGeneration | null;
  pilotParticipant?: string | null;
  /**
   * Ignored; derived from projectSnapshot.
   */
  projectMetadata?: ProjectMetadata | null;
  /**
   * Ignored; the agent reads projectSnapshot.name.
   */
  projectName?: string | null;
  /**
   * Full project: diagrams maps each diagram type to an array of tabs {id, title, model}; a model may be v3 {elements, relationships} or v4 {nodes, edges}.
   */
  projectSnapshot?: {
    [k: string]: unknown;
  } | null;
  /**
   * Legacy place of the payload's sessionId.
   */
  sessionId?: string | null;
}
export interface DiagramSummary {
  diagramId?: string | null;
  diagramType?: string | null;
  title?: string | null;
}
/**
 * What the next Spec-Driven run would use; never the key itself.
 */
export interface GenerationKey {
  model?: string | null;
  provider?: string | null;
  tier: 'own' | 'free' | 'none';
}
/**
 * The GitHub repo the project is linked to.
 */
export interface GitHubRepo {
  /**
   * owner/repo, validated against GitHub's name rules.
   */
  fullName: string;
  /**
   * The repo holds an app a run continues from.
   */
  hasCode?: boolean;
  /**
   * Where that app stands, in chat markdown (read up to 4,000 characters).
   */
  recap?: string;
}
/**
 * The editor's last Spec-Driven run of this project.
 */
export interface LastGeneration {
  at?: string | null;
  expired?: boolean;
  /**
   * The text the run was started with (read up to 4,000 characters).
   */
  request?: string | null;
  runId?: string | null;
}
/**
 * Counts the editor derives from the project; the agent ignores them.
 */
export interface ProjectMetadata {
  diagramTypes?: string[] | null;
  totalDiagrams?: number | null;
}
export interface HistoryTurn {
  content: string;
  role: 'user' | 'assistant';
}
/**
 * BAF's frame around every outbound reply.
 */
export interface OutboundEnvelope {
  action: 'agent_reply_str';
  history?: boolean | null;
  /**
   * The JSON string of an OutboundMessage.
   */
  message: string;
}
/**
 * A text reply; with ``error`` set, a structured error.
 */
export interface AssistantMessage {
  action: 'assistant_message';
  diagramType?: string | null;
  error?: boolean | null;
  errorCode?: ErrorCode | null;
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  retryable?: boolean | null;
  suggestedActions?: SuggestedAction[] | null;
  suggestedRecovery?: string | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
/**
 * A quick-reply chip: clicking it sends ``prompt`` as the next message.
 */
export interface SuggestedAction {
  label: string;
  prompt: string;
}
export interface AgentError {
  action: 'agent_error';
  /**
   * The engine engineStatus is about.
   */
  engine?: ('claude-code' | 'codex') | null;
  /**
   * Set when the assistant engine (the user's installed AI CLI) needs the user: show the engine's own action (install it, sign it in, wait for its limit), not "Add your API key". errorCode stays auth_error / rate_limit for older editors.
   */
  engineStatus?: ('not-installed' | 'needs-sign-in' | 'rate-limited') | null;
  errorCode?: ErrorCode | null;
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  retryable?: boolean | null;
  suggestedActions?: SuggestedAction[] | null;
  suggestedRecovery?: string | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface InjectElement {
  action: 'inject_element';
  diagramId?: string | null;
  diagramType:
    | 'ClassDiagram'
    | 'ObjectDiagram'
    | 'StateMachineDiagram'
    | 'AgentDiagram'
    | 'GUINoCodeDiagram'
    | 'QuantumCircuitDiagram'
    | 'BPMN'
    | 'UserDiagram'
    | 'ComponentDiagram'
    | 'DeploymentDiagram';
  element?: {
    [k: string]: unknown;
  } | null;
  message?: string;
  /**
   * Quantum Circuit / GUI: the editor model itself.
   */
  model?: {
    [k: string]: unknown;
  } | null;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface InjectCompleteSystem {
  action: 'inject_complete_system';
  createNewTab?: boolean | null;
  diagramId?: string | null;
  diagramType:
    | 'ClassDiagram'
    | 'ObjectDiagram'
    | 'StateMachineDiagram'
    | 'AgentDiagram'
    | 'GUINoCodeDiagram'
    | 'QuantumCircuitDiagram'
    | 'BPMN'
    | 'UserDiagram'
    | 'ComponentDiagram'
    | 'DeploymentDiagram';
  message?: string;
  /**
   * Quantum Circuit / GUI: the editor model itself.
   */
  model?: {
    [k: string]: unknown;
  } | null;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  replaceExisting?: boolean | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * The handler's simple format, per diagram type.
   */
  systemSpec?: {
    [k: string]: unknown;
  } | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface ModifyModel {
  action: 'modify_model';
  diagramId?: string | null;
  diagramType:
    | 'ClassDiagram'
    | 'ObjectDiagram'
    | 'StateMachineDiagram'
    | 'AgentDiagram'
    | 'GUINoCodeDiagram'
    | 'QuantumCircuitDiagram'
    | 'BPMN'
    | 'UserDiagram'
    | 'ComponentDiagram'
    | 'DeploymentDiagram';
  message?: string;
  /**
   * Quantum Circuit / GUI: the editor model itself.
   */
  model?: {
    [k: string]: unknown;
  } | null;
  modification?: {
    [k: string]: unknown;
  } | null;
  modifications?:
    | {
        [k: string]: unknown;
      }[]
    | null;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface CreateDiagramTab {
  action: 'create_diagram_tab';
  diagramType:
    | 'ClassDiagram'
    | 'ObjectDiagram'
    | 'StateMachineDiagram'
    | 'AgentDiagram'
    | 'GUINoCodeDiagram'
    | 'QuantumCircuitDiagram'
    | 'BPMN'
    | 'UserDiagram'
    | 'ComponentDiagram'
    | 'DeploymentDiagram';
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface TriggerGenerator {
  action: 'trigger_generator';
  config?: {
    [k: string]: unknown;
  } | null;
  generatorType: string;
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface TriggerSmartGenerator {
  action: 'trigger_smart_generator';
  /**
   * Required non-empty: the editor aborts on an empty value.
   */
  instructions: string;
  message?: string;
  mode?: 'generate' | null;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  provider?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface TriggerGithubImport {
  action: 'trigger_github_import';
  branch?: string | null;
  message?: string;
  owner: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  repo: string;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface TriggerExport {
  action: 'trigger_export';
  format?: string | null;
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface TriggerDeploy {
  action: 'trigger_deploy';
  config?: {
    [k: string]: unknown;
  } | null;
  message?: string;
  platform?: string | null;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface AutoGenerateGui {
  action: 'auto_generate_gui';
  diagramType?:
    | (
        | 'ClassDiagram'
        | 'ObjectDiagram'
        | 'StateMachineDiagram'
        | 'AgentDiagram'
        | 'GUINoCodeDiagram'
        | 'QuantumCircuitDiagram'
        | 'BPMN'
        | 'UserDiagram'
        | 'ComponentDiagram'
        | 'DeploymentDiagram'
      )
    | null;
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface Progress {
  action: 'progress';
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  step?: number;
  total?: number;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface StreamStart {
  action: 'stream_start';
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  streamId: string;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface StreamChunk {
  action: 'stream_chunk';
  chunk: string;
  done?: boolean;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  streamId: string;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface StreamDone {
  action: 'stream_done';
  done?: boolean;
  fullText?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  streamId: string;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
