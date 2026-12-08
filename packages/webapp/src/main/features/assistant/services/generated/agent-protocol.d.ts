/* eslint-disable */
/**
 * The modeling agent's WebSocket protocol, version 2.7.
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
  | TriggerGithubSave
  | ShowTrace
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
  | 'output_truncated'
  | 'input_too_long'
  | 'usage_cap'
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
  /**
   * Where the user's next change goes, from the editor's "Changes go to" indicator, sent only while the project has a generated app (2.5). Any other value is ignored.
   */
  changeTarget?: ('app' | 'model') | null;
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
  traceDigest?: TraceDigest | null;
  /**
   * The project records traces (opt-in); anything but true reads as off.
   */
  traceabilityEnabled?: boolean | null;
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
  /**
   * The local engine's name, as the server labels it (tier local).
   */
  label?: string | null;
  model?: string | null;
  provider?: string | null;
  /**
   * own: the user's key; free: the keyless tier; none: no key and no free tier; local: an engine on the user's computer (the desktop app's installed CLI, 2.6).
   */
  tier: 'own' | 'free' | 'none' | 'local';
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
/**
 * Sent only while trace recording is on and a trace exists (caps: ``agent_config.TRACE_DIGEST_*``).
 */
export interface TraceDigest {
  counts?: TraceCounts | null;
  focus?: TraceFocus[] | null;
  generations?: TraceGeneration[] | null;
  outOfDate?: TraceOutOfDate[] | null;
  recentOperations?: TraceOperation[] | null;
  recording?: boolean;
  requirements?: TraceRequirement[] | null;
  schemaVersion?: number;
}
export interface TraceCounts {
  artifacts?: number | null;
  links?: number | null;
  operations?: TraceOperationCounts | null;
  outOfDateLinks?: number | null;
  /**
   * The project's current requirement rows; more than the requirements sent means the rest were cut (counted as not shown).
   */
  requirements?: number | null;
}
export interface TraceOperationCounts {
  CodeGeneration?: number | null;
  Conversation?: number | null;
  ModelingSession?: number | null;
  RequirementExtraction?: number | null;
}
export interface TraceFocus {
  /**
   * The only id a show_trace reply may name.
   */
  artifactId: string;
  derived?: TraceDerived[] | null;
  derivedFrom?: TraceSource[] | null;
  elementType?: string | null;
  history?: TraceChange[] | null;
  name: string;
}
export interface TraceDerived {
  lines?: string | null;
  outOfDate?: ('SOURCE_CHANGED' | 'TARGET_CHANGED' | 'UPSTREAM_CHANGED')[] | null;
  path?: string | null;
}
export interface TraceSource {
  evidence?: string | null;
  name?: string | null;
  type?: string | null;
}
export interface TraceChange {
  at?: string | null;
  by?: string | null;
  feature?: string | null;
  kind: 'CREATED' | 'UPDATED' | 'DELETED';
  new?: string | null;
  old?: string | null;
  via?: string | null;
}
export interface TraceGeneration {
  at?: string | null;
  files?: number | null;
  generator?: string | null;
  outOfDateFiles?: number | null;
}
export interface TraceOutOfDate {
  generation?: string | null;
  reasons?: ('SOURCE_CHANGED' | 'TARGET_CHANGED' | 'UPSTREAM_CHANGED')[] | null;
  source?: string | null;
  target?: string | null;
}
export interface TraceOperation {
  by?: string[] | null;
  id?: string | null;
  startedAt?: string | null;
  status?: string | null;
  summary?: string | null;
  tools?: string[] | null;
  type?: ('ModelingSession' | 'CodeGeneration' | 'RequirementExtraction' | 'Conversation') | null;
}
export interface TraceRequirement {
  covered?: boolean | null;
  id?: string | null;
  kind?: string | null;
  quote?: string | null;
  realizedBy?: string[] | null;
  text?: string | null;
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
  llmUsage?: LlmUsage | null;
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
 * The turn's LLM totals so far, on its terminal replies once it made a call.
 */
export interface LlmUsage {
  /**
   * The part of inputTokens read from a prompt cache (2.4).
   */
  cachedTokens?: number | null;
  /**
   * Estimated cost in USD at the agent's rates (2.4). Absent when a call had no price, and on turns the assistant engine ran (the engine's own plan pays).
   */
  costUsd?: number | null;
  inputTokens: number;
  /**
   * The model that used the most tokens this turn.
   */
  model: string;
  /**
   * Each model's own totals, when more than one model served the turn (2.4).
   */
  models?: LlmModelUsage[] | null;
  outputTokens: number;
  /**
   * openai (the server), the user's own key's provider, or the assistant engine (claude-code, codex).
   */
  provider: string;
}
/**
 * One model's LLM totals in a turn.
 */
export interface LlmModelUsage {
  /**
   * The part of inputTokens read from a prompt cache (2.4).
   */
  cachedTokens?: number | null;
  /**
   * Estimated cost in USD at the agent's rates (2.4). Absent when a call had no price, and on turns the assistant engine ran (the engine's own plan pays).
   */
  costUsd?: number | null;
  inputTokens: number;
  model: string;
  outputTokens: number;
  /**
   * openai (the server), the user's own key's provider, or the assistant engine (claude-code, codex).
   */
  provider: string;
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
  llmUsage?: LlmUsage | null;
  message?: string;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  /**
   * usage_cap only: seconds until the sender is under the chat caps again (2.7).
   */
  retryAfterSeconds?: number | null;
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
 * No longer sent since 2.4 (the single-element path is gone: every add is a
 * ``modify_model`` or a complete system); kept so an editor still reads an older agent.
 */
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
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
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
   * Sent with requirements.
   */
  realizations?: Realization[] | null;
  replaceExisting?: boolean | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  /**
   * Class diagram only: the requirements the request states, recorded in the project trace.
   */
  requirements?: ExtractedRequirement[] | null;
  /**
   * Sent with requirements: the LLM that extracted them.
   */
  requirementsModel?: RequirementsModel | null;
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
export interface Realization {
  elements: RealizingElement[];
  requirement: string;
}
export interface RealizingElement {
  name: string;
  owner?: string | null;
  type: 'Class' | 'Enumeration' | 'Property' | 'EnumerationLiteral' | 'Method' | 'BinaryAssociation' | 'Constraint';
}
export interface ExtractedRequirement {
  /**
   * R1, R2, ... in order.
   */
  id: string;
  kind:
    | 'data'
    | 'uniqueness'
    | 'validation'
    | 'rule'
    | 'computed'
    | 'transition'
    | 'action'
    | 'ui'
    | 'integration'
    | 'quality'
    | 'technical';
  /**
   * The words of the user's message that state it.
   */
  quote: string;
  text: string;
}
export interface RequirementsModel {
  name: string;
  provider: string;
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
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
  message?: string;
  mode?: 'generate' | null;
  /**
   * The run is driven by the class diagram; sent to BESSER as primary_kind_override (2.7).
   */
  primaryKindOverride?: 'class' | null;
  /**
   * The agent's PROTOCOL_VERSION, on the first frame (replySeq 1) of a turn.
   */
  protocolVersion?: string | null;
  provider?: string | null;
  /**
   * Sent only as false: the last later-request section states nothing new; do not keep it.
   */
  remember_newest?: false | null;
  /**
   * Per-turn frame counter, from 1.
   */
  replySeq?: number | null;
  suggestedActions?: SuggestedAction[] | null;
  /**
   * BESSER's generator for the run, skipping its own choice; sent as target_generator_override (2.7).
   */
  targetGeneratorOverride?: 'generate_web_app' | null;
  /**
   * Echo of the request's turnId.
   */
  turnId?: string | null;
  [k: string]: unknown;
}
export interface TriggerGithubImport {
  action: 'trigger_github_import';
  branch?: string | null;
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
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
/**
 * Open the editor's Save to GitHub (the last generated app, else the model).
 */
export interface TriggerGithubSave {
  action: 'trigger_github_save';
  llmUsage?: LlmUsage | null;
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
/**
 * After a streamed answer to a trace question: open the Traceability page.
 */
export interface ShowTrace {
  action: 'show_trace';
  /**
   * Only ever a context.traceDigest.focus artifactId.
   */
  artifactId?: string | null;
  llmUsage?: LlmUsage | null;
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
  view: 'lineage' | 'coverage' | 'timeline';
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
  llmUsage?: LlmUsage | null;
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
  llmUsage?: LlmUsage | null;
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
