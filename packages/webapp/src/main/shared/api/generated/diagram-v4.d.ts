/* eslint-disable */
/**
 * BESSER's v4 diagram model (React Flow `{nodes, edges}`), schema version 1.4.0.
 * Generated from diagram-v4.schema.json by `npm run api:diagram-types`; do not edit.
 */

/**
 * One v4 UML diagram model, as ``ProjectDiagram.model`` / ``DiagramInput.model`` holds it.
 */
export type BESSERUMLDiagramModelV4 =
  | ClassDiagram
  | ObjectDiagram
  | StateMachineDiagram
  | AgentDiagram
  | UserDiagram
  | NNDiagram
  | BPMNDiagram
  | ComponentDiagram
  | DeploymentDiagram;

export interface ClassDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (AssociationEdge | ClassLinkEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (ClassNode | PackageNode | OCLConstraintNode | NoteNode)[];
  size?: Size | null;
  timestamp?: string | null;
  title?: string | null;
  type: 'ClassDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
/**
 * ``ClassUnidirectional`` is legacy input, read as a bidirectional association whose source end is
 * not navigable; the backend writes ``ClassBidirectional`` / ``ClassComposition``.
 */
export interface AssociationEdge {
  data?: AssociationData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'ClassBidirectional' | 'ClassUnidirectional' | 'ClassAggregation' | 'ClassComposition' | 'ClassDependency';
  [k: string]: unknown;
}
export interface AssociationData {
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  points?: Point[];
  sourceMultiplicity?: string | null;
  sourceNavigable?: boolean | null;
  sourceRole?: string | null;
  sourceTimestamp?: string | null;
  targetMultiplicity?: string | null;
  targetNavigable?: boolean | null;
  targetRole?: string | null;
  targetTimestamp?: string | null;
  timestamp?: string | null;
  [k: string]: unknown;
}
export interface Point {
  x: number;
  y: number;
  [k: string]: unknown;
}
export interface ClassLinkEdge {
  data?: AssociationData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'ClassInheritance' | 'ClassRealization' | 'ClassOCLLink' | 'ClassLinkRel';
  [k: string]: unknown;
}
export interface CommentLinkEdge {
  data?: EdgeData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'CommentLink';
  [k: string]: unknown;
}
/**
 * ``data`` of an edge: the label and the bend points.
 */
export interface EdgeData {
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  points?: Point[];
  [k: string]: unknown;
}
export interface ClassNode {
  data: ClassData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'class';
  width?: number | null;
  [k: string]: unknown;
}
export interface ClassData {
  assessmentNote?: string | null;
  attributes?: ClassifierMember[];
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  icon?: string | null;
  methods?: ClassifierMember[];
  name: string;
  oclConstraints?: OCLConstraintRow[] | null;
  /**
   * null for a class, else 'Abstract', 'Interface' or 'Enumeration' (read case-insensitively).
   */
  stereotype?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  timestamp?: string | null;
  uri?: string | null;
  [k: string]: unknown;
}
/**
 * An attribute row, a method row or an enumeration literal of a ``class`` node.
 */
export interface ClassifierMember {
  /**
   * 'str', 'int', 'float', 'bool', 'date', 'datetime', 'time', 'any' or a type name; on a method row the return type ('any' = untyped).
   */
  attributeType?: string | null;
  code?: string | null;
  defaultValue?: {
    [k: string]: unknown;
  };
  id: string;
  implementationType?: ('none' | 'code' | 'bal' | 'state_machine' | 'quantum_circuit' | 'neural_network') | null;
  isDerived?: boolean | null;
  isExternalId?: boolean | null;
  isId?: boolean | null;
  isOptional?: boolean | null;
  name: string;
  neuralNetworkId?: string | null;
  parameters?: MethodParameter[] | null;
  quantumCircuitId?: string | null;
  returnType?: string | null;
  stateMachineId?: string | null;
  timestamp?: string | null;
  visibility?: ('public' | 'private' | 'protected' | 'package') | null;
  [k: string]: unknown;
}
export interface MethodParameter {
  defaultValue?: {
    [k: string]: unknown;
  };
  id: string;
  name: string;
  parameterType?: string | null;
  [k: string]: unknown;
}
export interface OCLConstraintRow {
  constraintName?: string | null;
  expression: string;
  id: string;
  kind?: ('invariant' | 'precondition' | 'postcondition') | null;
  name?: string | null;
  targetMethodId?: string | null;
  [k: string]: unknown;
}
/**
 * React Flow's measured size; either side may be missing.
 */
export interface Measured {
  height?: number | null;
  width?: number | null;
  [k: string]: unknown;
}
export interface PackageNode {
  data: _NamedData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'package';
  width?: number | null;
  [k: string]: unknown;
}
export interface _NamedData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  name: string;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface OCLConstraintNode {
  data: OCLConstraintData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'ClassOCLConstraint';
  width?: number | null;
  [k: string]: unknown;
}
export interface OCLConstraintData {
  assessmentNote?: string | null;
  constraintName?: string | null;
  description?: string | null;
  /**
   * The full 'context ...' OCL text.
   */
  expression?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  kind?: ('invariant' | 'precondition' | 'postcondition') | null;
  name?: string | null;
  strokeColor?: string | null;
  targetMethodId?: string | null;
  textColor?: string | null;
  timestamp?: string | null;
  [k: string]: unknown;
}
/**
 * A free note (``comment``, linked to elements by ``CommentLink`` edges) or one of the editor's
 * title / colour-legend boxes, which the backend ignores.
 */
export interface NoteNode {
  data?: NoteData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'comment' | 'colorDescription' | 'titleAndDesctiption';
  width?: number | null;
  [k: string]: unknown;
}
export interface NoteData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  name?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface Size {
  height: number;
  width: number;
  [k: string]: unknown;
}
export interface ObjectDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (ObjectLinkEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (ObjectNode | NoteNode)[];
  /**
   * The ClassDiagram model the objects instantiate.
   */
  referenceDiagramData?: {
    [k: string]: unknown;
  } | null;
  size?: Size | null;
  title?: string | null;
  type: 'ObjectDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface ObjectLinkEdge {
  data?: ObjectLinkData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'ObjectLink' | 'UserModelLink';
  [k: string]: unknown;
}
export interface ObjectLinkData {
  associationId?: string | null;
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  points?: Point[];
  sourceMultiplicity?: string | null;
  sourceRole?: string | null;
  targetMultiplicity?: string | null;
  targetRole?: string | null;
  [k: string]: unknown;
}
/**
 * An object (``objectName``) or a user-model object (``UserModelName``); the object processor
 * reads both.
 */
export interface ObjectNode {
  data: ObjectData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'objectName' | 'UserModelName';
  width?: number | null;
  [k: string]: unknown;
}
export interface ObjectData {
  assessmentNote?: string | null;
  attributes?: ObjectSlot[];
  /**
   * Id of the class node in the referenced ClassDiagram.
   */
  classId?: string | null;
  className?: string | null;
  description?: string | null;
  /**
   * UserDiagram: header shown instead of the name (attribute palette chips).
   */
  displayLabel?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  icon?: string | null;
  methods?: ObjectSlot[];
  name: string;
  /**
   * UserDiagram: profile-level rules (on the root ``User`` box) or box-level rules.
   */
  personalization?: PersonalizationSpec | null;
  /**
   * UserDiagram, root ``User`` box: every rule of the profile, captured before the editor merges boxes; read instead of walking the boxes when present.
   */
  profilePersonalizationRules?: ProfilePersonalizationRule[] | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface ObjectSlot {
  attributeId?: string | null;
  /**
   * UserDiagram rows; the backend writes '=='.
   */
  attributeOperator?: string | null;
  attributeType?: string | null;
  defaultValue?: {
    [k: string]: unknown;
  };
  id: string;
  name: string;
  /**
   * UserDiagram rows: rules that apply when this criterion matches.
   */
  personalization?: PersonalizationSpec | null;
  value?: {
    [k: string]: unknown;
  };
  visibility?: ('public' | 'private' | 'protected' | 'package') | null;
  [k: string]: unknown;
}
/**
 * UserDiagram personalization rules of a profile box or an attribute row. Each part is an open
 * object of the editor's choices (e.g. ``presentation.language``, ``presentation.conversationalTone``,
 * ``modality.outputModalities``, ``content.adaptContentToUserProfile``, ``gui.modality.readAloud``).
 */
export interface PersonalizationSpec {
  content?: {
    [k: string]: unknown;
  } | null;
  gui?: {
    [k: string]: unknown;
  } | null;
  modality?: {
    [k: string]: unknown;
  } | null;
  presentation?: {
    [k: string]: unknown;
  } | null;
  [k: string]: unknown;
}
/**
 * One rule set of a ``User`` profile, captured by the editor before it merges boxes.
 */
export interface ProfilePersonalizationRule {
  /**
   * source 'attribute' only: the row's text.
   */
  attribute?: string | null;
  className?: string | null;
  /**
   * Id of the box or row the rules were set on.
   */
  elementId?: string | null;
  rules?: PersonalizationSpec | null;
  source?: ('profile' | 'box' | 'attribute') | null;
  [k: string]: unknown;
}
export interface StateMachineDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (StateTransitionEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (StateNode | StateMarkerNode | StateCodeBlockNode | NoteNode)[];
  size?: Size | null;
  title?: string | null;
  type: 'StateMachineDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface StateTransitionEdge {
  data?: StateTransitionData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'StateTransition';
  [k: string]: unknown;
}
export interface StateTransitionData {
  guard?: string | null;
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  /**
   * The event's parameters, in order; older files hold a {'0': ..., '1': ...} dict.
   */
  params?:
    | string[]
    | {
        [k: string]: string;
      }
    | null;
  points?: Point[];
  [k: string]: unknown;
}
export interface StateNode {
  data: StateData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'State';
  width?: number | null;
  [k: string]: unknown;
}
export interface StateData {
  assessmentNote?: string | null;
  bodies?: StateBodyRow[];
  description?: string | null;
  fallbackBodies?: StateBodyRow[];
  fillColor?: string | null;
  highlight?: string | null;
  italic?: boolean | null;
  name: string;
  stereotype?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  underline?: boolean | null;
  [k: string]: unknown;
}
export interface StateBodyRow {
  id: string;
  name: string;
  [k: string]: unknown;
}
export interface StateMarkerNode {
  data?: StateMarkerData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type:
    | 'StateActionNode'
    | 'StateObjectNode'
    | 'StateInitialNode'
    | 'StateFinalNode'
    | 'StateMergeNode'
    | 'StateForkNode'
    | 'StateForkNodeHorizontal';
  width?: number | null;
  [k: string]: unknown;
}
export interface StateMarkerData {
  assessmentNote?: string | null;
  /**
   * StateObjectNode only.
   */
  classId?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  name?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface StateCodeBlockNode {
  data: StateCodeBlockData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'StateCodeBlock';
  width?: number | null;
  [k: string]: unknown;
}
export interface StateCodeBlockData {
  assessmentNote?: string | null;
  code: string;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  /**
   * 'python' or 'bal'.
   */
  language?: string | null;
  name?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface AgentDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  components?: {
    [k: string]: AgentComponent;
  } | null;
  /**
   * Agent settings as buml_to_json returns them; the editor keeps them on the project diagram envelope.
   */
  config?: {
    [k: string]: unknown;
  } | null;
  edges: (AgentTransitionEdge | LegacyAgentInitEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (AgentStateNode | LegacyAgentComponentNode | StateNode | StateMarkerNode | StateCodeBlockNode | NoteNode)[];
  size?: Size | null;
  title?: string | null;
  type: 'AgentDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
/**
 * An off-canvas agent component (no geometry), keyed by its id in ``components``. Canvas elements
 * refer to it by name (``intentName``, ``llm_name``, ``ragDatabaseName``) or by ``gui_id``.
 */
export interface AgentComponent {
  bm25_weight?: number | null;
  /**
   * AgentIntent: ordered AgentIntentBody ids.
   */
  bodies?: string[] | null;
  code?: string | null;
  content?: string | null;
  description?: string | null;
  embedding_base_url?: string | null;
  embedding_model?: string | null;
  embedding_provider?: string | null;
  global_context?: string | null;
  guiModel?: {
    [k: string]: unknown;
  } | null;
  gui_id?: string | null;
  id: string;
  intent_description?: string | null;
  is_form?: boolean | null;
  k?: number | null;
  llm_name?: string | null;
  llm_prompt?: string | null;
  max_read_bytes?: number | null;
  name: string;
  num_previous_messages?: number | null;
  /**
   * AgentIntentBody: its intent's id.
   */
  owner?: string | null;
  parameters?: {
    [k: string]: unknown;
  } | null;
  path?: string | null;
  persist?: boolean | null;
  provider?: string | null;
  type:
    | 'AgentLLM'
    | 'AgentIntent'
    | 'AgentIntentBody'
    | 'AgentRagElement'
    | 'AgentTool'
    | 'AgentSkill'
    | 'AgentWorkspace'
    | 'AgentGUI';
  use_hybrid_rag?: boolean | null;
  width?: string | null;
  writable?: boolean | null;
  [k: string]: unknown;
}
export interface AgentTransitionEdge {
  data?: AgentTransitionData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'AgentStateTransition';
  [k: string]: unknown;
}
/**
 * Canonical shape: ``predefined`` is set when ``transitionType`` is 'predefined', ``custom`` when it is
 * 'custom'. The backend still reads the legacy flat shapes listed in uml-v4-shape.md.
 */
export interface AgentTransitionData {
  custom?: CustomTransition | null;
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  params?: {
    [k: string]: string;
  } | null;
  points?: Point[];
  predefined?: PredefinedTransition | null;
  transitionType?: ('predefined' | 'custom') | null;
  [k: string]: unknown;
}
export interface CustomTransition {
  condition?: string[];
  /**
   * 'None', 'DummyEvent', 'WildcardEvent', 'ReceiveMessageEvent', 'ReceiveTextEvent', 'ReceiveJSONEvent', 'ReceiveFileEvent' or 'GUIEvent'.
   */
  event: string;
  guiEventGuiId?: string | null;
  [k: string]: unknown;
}
export interface PredefinedTransition {
  conditionValue?: string | VariableCondition | null;
  fileType?: string | null;
  formGuiId?: string | null;
  intentName?: string | null;
  /**
   * 'when_intent_matched', 'when_no_intent_matched', 'auto', 'when_variable_operation_matched', 'when_file_received' or 'when_form_submitted'.
   */
  predefinedType: string;
  [k: string]: unknown;
}
export interface VariableCondition {
  operator: string;
  targetValue: string;
  variable: string;
  [k: string]: unknown;
}
/**
 * Legacy input only: the initial state is now the state's ``data.initial`` flag.
 */
export interface LegacyAgentInitEdge {
  data?: StateTransitionData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'AgentStateTransitionInit';
  [k: string]: unknown;
}
/**
 * ``AgentReasoningState`` is legacy input, read as ``AgentState`` with ``stateType: 'reasoning'``.
 */
export interface AgentStateNode {
  data: AgentStateData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'AgentState' | 'AgentReasoningState';
  width?: number | null;
  [k: string]: unknown;
}
export interface AgentStateData {
  assessmentNote?: string | null;
  bodies?: AgentActionRow[];
  description?: string | null;
  enable_task_planning?: boolean | null;
  fallbackBodies?: AgentActionRow[];
  /**
   * Absent means true.
   */
  fallbackBodyEnabled?: boolean | null;
  fallback_message?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  /**
   * Exactly one state carries true.
   */
  initial?: boolean | null;
  llm_name?: string | null;
  max_steps?: number | null;
  name: string;
  stateType?: ('standard' | 'reasoning') | null;
  stream_steps?: boolean | null;
  strokeColor?: string | null;
  system_prompt?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
/**
 * One action of a state body, executed in list order. Only the fields of its action type apply.
 */
export interface AgentActionRow {
  /**
   * Metamodel class, e.g. 'LLMReplyAction'; the reader prefers it over replyType.
   */
  actionType?: string | null;
  base_url_prefix?: string | null;
  code?: string | null;
  crawl_format?: string | null;
  customInputPrompt?: string | null;
  customInputPromptUseSessionVars?: boolean | null;
  dbCustomName?: string | null;
  dbOperation?: string | null;
  dbQueryMode?: string | null;
  dbSelectionType?: string | null;
  dbSqlQuery?: string | null;
  guiId?: string | null;
  id: string;
  initial_url?: string | null;
  inputPromptMode?: ('last_user_message' | 'custom') | null;
  llm_name?: string | null;
  max_depth?: number | null;
  max_pages?: number | null;
  name: string;
  no_crawl_error_message?: string | null;
  prompt?: string | null;
  promptUseSessionVars?: boolean | null;
  ragDatabaseName?: string | null;
  replyType?:
    | (
        | 'text'
        | 'llm'
        | 'llm_chat'
        | 'rag'
        | 'db_reply'
        | 'code'
        | 'web_crawl_llm'
        | 'ws_markdown'
        | 'ws_html'
        | 'ws_speech'
        | 'ws_options'
        | 'ws_location'
        | 'ws_file'
        | 'ws_image'
        | 'ws_dataframe'
        | 'ws_plotly'
        | 'gui_reply'
      )
    | null;
  run_crawl?: boolean | null;
  sendReply?: boolean | null;
  storeInSession?: string | null;
  systemMessagePrefixUseSessionVars?: boolean | null;
  systemPromptUseSessionVars?: boolean | null;
  system_message?: string | null;
  system_message_prefix?: string | null;
  useSessionVars?: boolean | null;
  ws_audio_speed?: number | null;
  ws_latitude?: number | null;
  ws_longitude?: number | null;
  ws_message?: string | null;
  ws_options?: string | null;
  /**
   * ws_options: the text shown above the buttons (BAF's ws_options label); blank means BAF's default.
   */
  ws_options_label?: string | null;
  [k: string]: unknown;
}
/**
 * Legacy input only: a component drawn as a node before the Components page. The editor and the
 * backend move it into ``components``; the backend never writes one.
 */
export interface LegacyAgentComponentNode {
  data: _NamedData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'AgentIntent' | 'AgentRagElement' | 'AgentLLM' | 'AgentTool' | 'AgentSkill' | 'AgentWorkspace' | 'AgentGUI';
  width?: number | null;
  [k: string]: unknown;
}
export interface UserDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (ObjectLinkEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (ObjectNode | NoteNode)[];
  size?: Size | null;
  title?: string | null;
  type: 'UserDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface NNDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (NNEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (NNLayerNode | NNContainerNode | NNReferenceNode | NoteNode)[];
  size?: Size | null;
  title?: string | null;
  type: 'NNDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface NNEdge {
  data?: EdgeData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'NNNext' | 'NNComposition' | 'NNAssociation';
  [k: string]: unknown;
}
export interface NNLayerNode {
  data: NNLayerData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type:
    | 'Conv1DLayer'
    | 'Conv2DLayer'
    | 'Conv3DLayer'
    | 'PoolingLayer'
    | 'RNNLayer'
    | 'LSTMLayer'
    | 'GRULayer'
    | 'LinearLayer'
    | 'FlattenLayer'
    | 'EmbeddingLayer'
    | 'DropoutLayer'
    | 'LayerNormalizationLayer'
    | 'BatchNormalizationLayer'
    | 'TensorOp'
    | 'Configuration'
    | 'TrainingDataset'
    | 'TestDataset';
  width?: number | null;
  [k: string]: unknown;
}
export interface NNLayerData {
  assessmentNote?: string | null;
  /**
   * Per-kind attributes keyed by snake_case name; numbers are strings, booleans are booleans (see the editor's nnAttributeWidgetConfig.ts).
   */
  attributes?: {
    [k: string]: unknown;
  };
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  name: string;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface NNContainerNode {
  data: NNContainerData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'NNContainer';
  width?: number | null;
  [k: string]: unknown;
}
export interface NNContainerData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  input_var?: string | null;
  name: string;
  /**
   * A list; a comma-separated string is also read.
   */
  return_vars?: string[] | string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface NNReferenceNode {
  data: NNReferenceData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'NNReference';
  width?: number | null;
  [k: string]: unknown;
}
export interface NNReferenceData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  name: string;
  referenceTarget?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
/**
 * The model type is 'BPMNDiagram'; 'BPMN' is read as well. The project bucket key is 'BPMN'.
 */
export interface BPMNDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (BPMNFlowEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (
    | BPMNTaskNode
    | BPMNActivityNode
    | BPMNEventNode
    | BPMNGatewayNode
    | BPMNSwimlaneNode
    | BPMNPlainNode
    | NoteNode
  )[];
  size?: Size | null;
  title?: string | null;
  type: 'BPMNDiagram' | 'BPMN';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface BPMNFlowEdge {
  data?: BPMNFlowData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type: 'BPMNSequenceFlow' | 'BPMNMessageFlow' | 'BPMNAssociationFlow' | 'BPMNDataAssociationFlow';
  [k: string]: unknown;
}
export interface BPMNFlowData {
  /**
   * BPMNSequenceFlow only.
   */
  isDefault?: boolean | null;
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  points?: Point[];
  [k: string]: unknown;
}
export interface BPMNTaskNode {
  data: BPMNTaskData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'bpmnTask';
  width?: number | null;
  [k: string]: unknown;
}
export interface BPMNTaskData {
  agentDiagramRef?: string | null;
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  isAgentic?: boolean | null;
  marker?: string | null;
  name: string;
  /**
   * 'none', 'self', 'cross' or 'human'.
   */
  reflectionMode?: string | null;
  reflectionReviewerLaneId?: string | null;
  strokeColor?: string | null;
  /**
   * 'default', 'user', 'service', 'send', 'receive', 'manual', 'business-rule' or 'script'.
   */
  taskType?: string | null;
  textColor?: string | null;
  /**
   * 0..100, clamped on read.
   */
  trustScore?: number | null;
  [k: string]: unknown;
}
export interface BPMNActivityNode {
  data: BPMNActivityData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'bpmnSubprocess' | 'bpmnTransaction' | 'bpmnCallActivity';
  width?: number | null;
  [k: string]: unknown;
}
export interface BPMNActivityData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  isExpanded?: boolean | null;
  marker?: string | null;
  name: string;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface BPMNEventNode {
  data: BPMNEventData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'bpmnStartEvent' | 'bpmnIntermediateEvent' | 'bpmnEndEvent';
  width?: number | null;
  [k: string]: unknown;
}
export interface BPMNEventData {
  assessmentNote?: string | null;
  description?: string | null;
  eventType?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  name: string;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface BPMNGatewayNode {
  data: BPMNGatewayData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'bpmnGateway';
  width?: number | null;
  [k: string]: unknown;
}
export interface BPMNGatewayData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  /**
   * 'diverging' or 'merging'.
   */
  gatewayRole?: string | null;
  /**
   * 'exclusive', 'parallel', 'inclusive', 'event-based' or 'complex'.
   */
  gatewayType?: string | null;
  governanceDsl?: string | null;
  highlight?: string | null;
  isAgentic?: boolean | null;
  name: string;
  strokeColor?: string | null;
  textColor?: string | null;
  /**
   * 0..100, clamped on read.
   */
  trustScore?: number | null;
  [k: string]: unknown;
}
export interface BPMNSwimlaneNode {
  data: BPMNSwimlaneData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'bpmnSwimlane';
  width?: number | null;
  [k: string]: unknown;
}
export interface BPMNSwimlaneData {
  agentDiagramRef?: string | null;
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  isAgentic?: boolean | null;
  multiplicity?: number | null;
  name: string;
  /**
   * 'solution', 'supervision', 'collaboration' or 'consensus'.
   */
  role?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  /**
   * 0..100, clamped on read.
   */
  trustScore?: number | null;
  [k: string]: unknown;
}
export interface BPMNPlainNode {
  data: _NamedData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'bpmnDataObject' | 'bpmnDataStore' | 'bpmnAnnotation' | 'bpmnGroup' | 'bpmnPool';
  width?: number | null;
  [k: string]: unknown;
}
export interface ComponentDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (ComponentEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (ComponentNode | SubsystemNode | InterfaceNode | NoteNode)[];
  size?: Size | null;
  title?: string | null;
  type: 'ComponentDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface ComponentEdge {
  data?: ComponentEdgeData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type:
    | 'ComponentDependency'
    | 'ComponentProvidedInterface'
    | 'ComponentRequiredInterface'
    | 'ComponentRequiredQuarterInterface'
    | 'ComponentRequiredThreeQuarterInterface';
  [k: string]: unknown;
}
/**
 * ``stereotype`` holds a ComponentDependency's agentic kind: ``knows``, ``uses``, ``supervises``,
 * ``submits`` or ``collaborates`` (the retired ``has`` / ``revises`` and a ``{permission: ...}`` suffix
 * are still read).
 */
export interface ComponentEdgeData {
  /**
   * ComponentDependency with kind collaborates only; omitted means a legacy reciprocal collaboration. Never null: the backend refuses a null.
   */
  collaborationDirection?: 'directed' | 'reciprocal';
  interfaceBinding?: InterfaceBinding;
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  points?: Point[];
  /**
   * e.g. 'supervises' or '«use»'.
   */
  stereotype?: string | null;
  [k: string]: unknown;
}
/**
 * ComponentDependency with kind knows or uses only; omit for the single-interface shorthand. Never null: the backend refuses a null.
 */
export interface InterfaceBinding {
  /**
   * Interface the dependency's target provides.
   */
  provided: string;
  /**
   * Interface the dependency's source requires.
   */
  required: string;
  [k: string]: unknown;
}
export interface ComponentNode {
  data: ComponentData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'component';
  width?: number | null;
  [k: string]: unknown;
}
export interface ComponentData {
  /**
   * AgentDiagram project-diagram id.
   */
  agentModelRef?: string | null;
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  isComponentHeaderShown?: boolean | null;
  /**
   * deploymentComponent: component node ids.
   */
  manifests?: string[] | null;
  name: string;
  /**
   * BPMN project-diagram ids.
   */
  processModelRefs?: string[] | null;
  /**
   * Class node ids of a ClassDiagram.
   */
  realizes?: string[] | null;
  /**
   * Free stereotype text; the backend tokenises it.
   */
  stereotype?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface SubsystemNode {
  data: SubsystemData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'componentSubsystem';
  width?: number | null;
  [k: string]: unknown;
}
export interface SubsystemData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  isComponentSubsystemHeaderShown?: boolean | null;
  name: string;
  stereotype?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
export interface InterfaceNode {
  data: _NamedData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'componentInterface' | 'deploymentInterface';
  width?: number | null;
  [k: string]: unknown;
}
export interface DeploymentDiagram {
  assessments?: {
    [k: string]: unknown;
  } | null;
  edges: (DeploymentEdge | CommentLinkEdge)[];
  id?: string | null;
  interactive?: {
    [k: string]: unknown;
  } | null;
  /**
   * Editor state, not B-UML: the whole diagram is read-only; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  nodes: (DeploymentNodeNode | DeploymentArtifactNode | InterfaceNode | NoteNode)[];
  size?: Size | null;
  title?: string | null;
  type: 'DeploymentDiagram';
  /**
   * '4.x.y'.
   */
  version: string;
  [k: string]: unknown;
}
export interface DeploymentEdge {
  data?: StereotypedEdgeData;
  id: string;
  /**
   * Editor state, not B-UML: cannot be reconnected, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type:
    | 'DeploymentAssociation'
    | 'DeploymentDependency'
    | 'DeploymentProvidedInterface'
    | 'DeploymentRequiredInterface'
    | 'DeploymentRequiredQuarterInterface'
    | 'DeploymentRequiredThreeQuarterInterface';
  [k: string]: unknown;
}
export interface StereotypedEdgeData {
  isManuallyLayouted?: boolean | null;
  label?: string | null;
  name?: string | null;
  points?: Point[];
  /**
   * e.g. 'supervises' or '«use»'.
   */
  stereotype?: string | null;
  [k: string]: unknown;
}
export interface DeploymentNodeNode {
  data: DeploymentNodeData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'deploymentNode';
  width?: number | null;
  [k: string]: unknown;
}
export interface DeploymentNodeData {
  assessmentNote?: string | null;
  description?: string | null;
  fillColor?: string | null;
  highlight?: string | null;
  isComponentHeaderShown?: boolean | null;
  name: string;
  /**
   * Kind and locality tokens, e.g. 'node', 'docker host'.
   */
  stereotype?: string | null;
  strokeColor?: string | null;
  textColor?: string | null;
  [k: string]: unknown;
}
/**
 * An artifact's name may end with its replica count, e.g. 'Coder [3]'.
 */
export interface DeploymentArtifactNode {
  data: ComponentData;
  height?: number | null;
  id: string;
  /**
   * Editor state, not B-UML: cannot be moved, resized, edited or deleted; absent when unlocked. The backend neither reads nor writes it.
   */
  locked?: boolean | null;
  measured?: Measured | null;
  parentId?: string | null;
  position: Point;
  type: 'deploymentArtifact' | 'deploymentComponent';
  width?: number | null;
  [k: string]: unknown;
}
