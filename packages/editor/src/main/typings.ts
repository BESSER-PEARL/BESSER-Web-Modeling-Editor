import { DeepPartial } from 'redux';
import { Styles } from './components/theme/styles';
import { UMLDiagramType } from './packages/diagram-type';
import { UMLElementType } from './packages/uml-element-type';
import { UMLRelationshipType } from './packages/uml-relationship-type';
import { ApollonMode, Locale } from './services/editor/editor-types';
import { Direction } from './services/uml-element/uml-element-port';
import { IBoundary } from './utils/geometry/boundary';
import { IPath } from './utils/geometry/path';
import { BPMNGatewayType } from './packages/bpmn/bpmn-gateway/bpmn-gateway';
import { BPMNEndEventType } from './packages/bpmn/bpmn-end-event/bpmn-end-event';
import { BPMNStartEventType } from './packages/bpmn/bpmn-start-event/bpmn-start-event';
import { BPMNIntermediateEventType } from './packages/bpmn/bpmn-intermediate-event/bpmn-intermediate-event';
import { BPMNTaskType } from './packages/bpmn/bpmn-task/bpmn-task';
import { BPMNFlowType } from './packages/bpmn/bpmn-flow/bpmn-flow';
import { BPMNMarkerType } from './packages/bpmn/common/types';
import { BPMNAgentRole, BPMNGatewayRole, BPMNReflectionMode } from './packages/bpmn/common/types';

export { UMLDiagramType, UMLElementType, UMLRelationshipType, ApollonMode, Locale };
export type { Styles };

export type ApollonOptions = {
  type?: UMLDiagramType;
  mode?: ApollonMode;
  readonly?: boolean;
  enablePopups?: boolean;
  /** Show personalization controls on user-model elements (enabled by default). */
  enablePersonalization?: boolean;
  model?: UMLModel;
  theme?: DeepPartial<Styles>;
  locale?: Locale;
  copyPasteToClipboard?: boolean;
  colorEnabled?: boolean;
  /** Shows the agentic BPMN controls (Agentic switches on lanes, tasks and gateways). */
  agenticEnabled?: boolean;
  scale?: number;
};

/** Zoom and scroll position of the canvas (`ApollonEditor.view`). */
export type CanvasView = {
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  outerScrollLeft: number;
  outerScrollTop: number;
};

export type Selection = {
  elements: { [id: string]: boolean };
  relationships: { [id: string]: boolean };
};

export type UMLModel = {
  version: `3.${number}.${number}`;
  type: UMLDiagramType;
  size: { width: number; height: number };
  elements: { [id: string]: UMLElement };
  interactive: Selection;
  relationships: { [id: string]: UMLRelationship };
  assessments: { [id: string]: Assessment };
  referenceDiagramData?: any;
  /**
   * Off-canvas agent components (LLMs, intents + intent bodies, RAG databases, tools, skills,
   * workspaces, GUIs), keyed by id. Only used by agent diagrams; managed by the webapp's agent
   * components panel. Components carry no canvas position, so `bounds` is optional.
   */
  components?: { [id: string]: UMLModelComponent };
  /**
   * @deprecated Legacy location of the agent components. Migrated into `components` by
   * `normalizeAgentComponents` on every editor load; never written by the editor.
   */
  agentComponents?: { [id: string]: UMLModelComponent };
};

/**
 * An off-canvas agent component stored in `UMLModel.components`. Same shape as a canvas element
 * minus the mandatory geometry, plus the type-specific payload fields (e.g. `bodies`,
 * `intent_description`, `provider`, `gui_id`, `is_form`).
 */
export type UMLModelComponent = Omit<UMLModelElement, 'bounds'> & {
  bounds?: IBoundary;
  [field: string]: any;
};

export type UMLModelElementType = UMLElementType | UMLRelationshipType | UMLDiagramType;

export type UMLModelElement = {
  id: string;
  name: string;
  type: UMLModelElementType;
  owner: string | null;
  bounds: IBoundary;
  highlight?: string;
  fillColor?: string;
  strokeColor?: string;
  textColor?: string;
  description?: string;
  icon?: string;
  uri?: string;
  assessmentNote?: string;
};

export interface AgentModelElement extends UMLModelElement {
  actionType?: string;
  replyType: string;
  ragDatabaseName?: string;
  prompt?: string;
  dbSelectionType?: string;
  dbCustomName?: string;
  dbQueryMode?: string;
  dbOperation?: string;
  dbSqlQuery?: string;
  llm_name?: string;
  system_message?: string;
  // prompt customisation & session data flow
  inputPromptMode?: string;
  customInputPrompt?: string;
  customInputPromptUseSessionVars?: boolean;
  systemPromptUseSessionVars?: boolean;
  promptUseSessionVars?: boolean;
  storeInSession?: string;
  useSessionVars?: boolean;
  // web crawl + LLM fields
  initial_url?: string;
  max_depth?: number;
  max_pages?: number;
  crawl_format?: string;
  base_url_prefix?: string;
  run_crawl?: boolean;
  no_crawl_error_message?: string;
  system_message_prefix?: string;
  // web crawl session-var interpolation
  systemMessagePrefixUseSessionVars?: boolean;
  // send_reply toggle (all LLM-generated answer actions)
  sendReply?: boolean;
  // websocket-specific reply fields
  ws_message?: string;
  ws_audio_speed?: number | null;
  ws_options?: string;
  ws_options_label?: string;
  ws_latitude?: number;
  ws_longitude?: number;
  guiId?: string;
}

export type UMLElement = UMLModelElement & {
  type: UMLElementType;
};

export type UMLRelationship = UMLModelElement & {
  type: UMLRelationshipType;
  path: IPath;
  source: {
    element: string;
    direction: Direction;
  };
  target: {
    element: string;
    direction: Direction;
  };
  isManuallyLayouted?: boolean;
};

export type UMLClassifier = UMLElement & {
  attributes: string[];
  methods: string[];
};

export type Visibility = 'public' | 'private' | 'protected' | 'package';

export type MethodImplementationType = 'none' | 'code' | 'bal' | 'state_machine' | 'quantum_circuit' | 'neural_network';

export type DiagramReference = {
  id: string;
  name: string;
};

export type UMLClassifierMember = UMLElement & {
  code?: string;
  visibility?: Visibility;
  attributeType?: string;
  attributeOperator?: '<' | '<=' | '==' | '>=' | '>';
  implementationType?: MethodImplementationType;
  stateMachineId?: string;
  quantumCircuitId?: string;
  neuralNetworkId?: string;
  isOptional?: boolean;
  isDerived?: boolean;
  isId?: boolean;
  isExternalId?: boolean;
  defaultValue?: any;
};

export interface IUMLObjectName extends UMLClassifier {
  classId?: string; // ID of the class from the library this object is based on
}

export interface IUMLObjectAttribute extends UMLElement {
  attributeId?: string; // ID of the attribute from the library class
}

export interface IUMLObjectLink extends UMLRelationship {
  associationId?: string; // ID of the association from the library this link is based on
}

export interface UMLState extends UMLElement {
  type: UMLElementType;
  bodies: string[];
  fallbackBodies: string[];
}

export interface AgentState extends UMLElement {
  type: UMLElementType;
  // canonical keys
  actions: string[];
  fallbackActions: string[];
  stateType?: string;
  fallbackBodyEnabled?: boolean;
  // reasoning-state fields (used when stateType = 'reasoning')
  llm_name?: string;
  max_steps?: number;
  enable_task_planning?: boolean;
  stream_steps?: boolean;
  system_prompt?: string;
  fallback_message?: string;
  // legacy backward-compat keys
  bodies?: string[];
  fallbackBodies?: string[];
  replyType?: string;
}

export interface AgentIntent extends UMLElement {
  type: UMLElementType;
  bodies: string[];
  intent_description: string;
}

export interface AgentRagElement extends UMLElement {
  type: UMLElementType;
  llm_name?: string;
  llm_prompt?: string;
  k?: number;
  num_previous_messages?: number;
}

export interface UMLReply extends UMLElement {
  type: UMLElementType;
  bodies: string[];
}

export type UMLStateTransition = UMLRelationship & {
  params?: string | string[];
  guard?: string;
};

export type AgentStateTransition = UMLRelationship & {
  params?: string | string[];
  // Canonical shape: transitionType + predefined/custom nested objects
  transitionType?: 'predefined' | 'custom';
  predefined?: {
    predefinedType?: string;
    intentName?: string;
    fileType?: string;
    conditionValue?: string | { variable: string; operator: string; targetValue: string };
    formGuiId?: string;
  };
  custom?: {
    event?:
      | 'None'
      | 'DummyEvent'
      | 'WildcardEvent'
      | 'ReceiveMessageEvent'
      | 'ReceiveTextEvent'
      | 'ReceiveJSONEvent'
      | 'ReceiveFileEvent'
      | 'GUIEvent';
    condition?: string[];
    guiEventGuiId?: string;
  };
  // Legacy flat properties — kept for backward compatibility with existing diagrams
  predefinedType?: string;
  event?:
    | 'None'
    | 'DummyEvent'
    | 'WildcardEvent'
    | 'ReceiveMessageEvent'
    | 'ReceiveTextEvent'
    | 'ReceiveJSONEvent'
    | 'ReceiveFileEvent'
    | 'GUIEvent';
  condition?: string | string[];
  intentName?: string;
  variable?: string;
  operator?: string;
  targetValue?: string;
  conditionValue?:
    | string
    | { variable: string; operator: string; targetValue: string }
    | { events: string[]; conditions: string[] };
  fileType?: string;
  customEvent?:
    | 'None'
    | 'DummyEvent'
    | 'WildcardEvent'
    | 'ReceiveMessageEvent'
    | 'ReceiveTextEvent'
    | 'ReceiveJSONEvent'
    | 'ReceiveFileEvent'
    | 'GUIEvent';
  customConditions?: string[];
  guiEventGuiId?: string;
  formGuiId?: string;
};

export type UMLDeploymentNode = UMLElement & {
  stereotype: string;
  displayStereotype: boolean;
};

export type UMLDeploymentArtifact = UMLElement & {
  manifests?: string[];
  // UUID of the Agent diagram this artifact deploys, threaded
  // from the source agentic lane's `agentDiagramRef` via Component.agentModelRef.
  // BESSER reads this as `Artifact.agent_model_ref` to resolve
  // which BAF agent to bake into the artifact's build context.
  agentModelRef?: string;
};

export type UMLDeploymentComponent = UMLElement & {
  // Absent on models saved before the stereotype was serialized.
  stereotype?: string;
  displayStereotype: boolean;
};

export type UMLComponentSubsystem = UMLElement & {
  stereotype: string;
  displayStereotype: boolean;
};

export type UMLComponentComponent = UMLElement & {
  // Absent on models saved before the stereotype was serialized.
  stereotype?: string;
  displayStereotype: boolean;
  realizes?: string[];
  processModelRefs?: string[];
  // UUID of the Agent diagram this agent-Component is defined by,
  // copied from the source lane's `agentDiagramRef` during BPMN→Component
  // derivation. Waypoint on the way to the Deployment Artifact (carried via
  // the Artifact).
  agentModelRef?: string;
};

export type UMLPetriNetPlace = UMLElement & {
  amountOfTokens: number;
  capacity: number | string;
};

// Agentic BPMN: `isAgentic` / `role` / `reflectionMode` / `trustScore` live on
// the base swimlane, task and gateway — there are no separate agentic types.
// The agentic fields are only serialized for agentic elements.
// `agentDiagramRef` is an optional cross-diagram link to the BESSER Agent
// diagram that defines the element's agent.
export type BPMNSwimlane = UMLElement & {
  isAgentic?: boolean;
  role?: BPMNAgentRole;
  trustScore?: number;
  multiplicity?: number;
  agentDiagramRef?: string;
};

export type BPMNTask = UMLElement & {
  taskType: BPMNTaskType;
  marker: BPMNMarkerType;
  isAgentic?: boolean;
  reflectionMode?: BPMNReflectionMode;
  trustScore?: number;
  // Cross-diagram link from an agentic task to the BESSER Agent
  // diagram that defines its internal behavior.
  agentDiagramRef?: string;
  // Cross-reflection reviewer: the ID of the agentic BPMN lane whose
  // agent reviews this task's output. Absent = placeholder peer="reviewer".
  reflectionReviewerLaneId?: string;
};

export type BPMNSubprocess = UMLElement & {
  isExpanded: boolean;
};

export type BPMNTransaction = UMLElement & {
  isExpanded: boolean;
};

export type BPMNCallActivity = UMLElement & {
  calledElement: string;
};

export type BPMNGateway = UMLElement & {
  gatewayType: BPMNGatewayType;
  isAgentic?: boolean;
  gatewayRole?: BPMNGatewayRole;
  trustScore?: number;
  governanceDsl?: string;
};

export type BPMNStartEvent = UMLElement & {
  eventType: BPMNStartEventType;
};

export type BPMNIntermediateEvent = UMLElement & {
  eventType: BPMNIntermediateEventType;
};

export type BPMNEndEvent = UMLElement & {
  eventType: BPMNEndEventType;
};

export type BPMNFlow = UMLRelationship & {
  flowType: BPMNFlowType;
  isDefault?: boolean;
};

export type UMLReachabilityGraphMarking = UMLElement & {
  isInitialMarking: boolean;
};

export type UMLAssociation = UMLRelationship & {
  source: UMLRelationship['source'] & {
    multiplicity: string;
    role: string;
    /**
     * Whether this end can be navigated to. The editor always writes an explicit
     * boolean for class-diagram associations; when it is missing (legacy data),
     * see `resolveAssociationNavigability` for the defaults.
     */
    navigable?: boolean;
  };
  target: UMLRelationship['target'] & {
    multiplicity: string;
    role: string;
    /**
     * Whether this end can be navigated to. The editor always writes an explicit
     * boolean for class-diagram associations; when it is missing (legacy data),
     * see `resolveAssociationNavigability` for the defaults.
     */
    navigable?: boolean;
  };
};

export type InterfaceBinding = { required: string; provided: string };
export type CollaborationDirection = 'directed' | 'reciprocal';

export type UMLComponentDependency = UMLRelationship & {
  stereotype?: string;
  interfaceBinding?: InterfaceBinding;
  /** Legacy collaborations omit this field and are reciprocal. */
  collaborationDirection?: CollaborationDirection;
};

export type UMLDeploymentAssociation = UMLRelationship & {
  stereotype?: string;
};

export type UMLCommunicationLink = UMLRelationship & {
  messages: {
    [id: string]: {
      id: string;
      name: string;
      direction: 'source' | 'target';
    };
  };
};

export type FeedbackCorrectionStatus = {
  description?: string;
  status: 'CORRECT' | 'INCORRECT' | 'NOT_VALIDATED';
};

export type Assessment = {
  modelElementId: string;
  elementType: UMLElementType | UMLRelationshipType;
  score: number;
  feedback?: string;
  dropInfo?: any;
  label?: string;
  labelColor?: string;
  correctionStatus?: FeedbackCorrectionStatus;
};

export type ExportOptions = {
  margin?: number | { top?: number; right?: number; bottom?: number; left?: number };
  keepOriginalSize?: boolean;
  include?: string[];
  exclude?: string[];
};

export type SVG = {
  svg: string;
  clip: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
};
