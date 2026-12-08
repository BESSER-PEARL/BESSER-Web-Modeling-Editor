import { UMLModel, BesserNode, BesserEdge, Assessment } from "../typings"
import { UMLDiagramType } from "../types/DiagramType"
import { ClassType } from "../types/nodes/enums"
import { IPoint } from "../edges/Connection"
import {
  V3DiagramFormat,
  V3UMLModel,
  V3UMLElement,
  V3UMLRelationship,
  V3Assessment,
  V3Message,
  V3Messages,
} from "./v3Typings"
import { log } from "../logger"
import { INTERFACE } from "../constants"

import {
  ClassNodeProps,
  ClassNodeElement,
  ClassOCLConstraint,
  ObjectNodeProps,
  ObjectNodeAttribute,
  CommunicationObjectNodeProps,
  ComponentNodeProps,
  ComponentSubsystemNodeProps,
  DeploymentNodeProps,
  DeploymentComponentProps,
  DeploymentArtifactProps,
  PetriNetPlaceProps,
  BPMNTaskProps,
  BPMNGatewayProps,
  BPMNEventProps,
  BPMNSwimlaneProps,
  ReachabilityGraphMarkingProps,
  ClassifierVisibility,
  ClassifierMethodImplementationType,
  StateNodeProps,
  StateBodyNodeProps,
  StateBodyRow,
  StateActionNodeProps,
  StateObjectNodeProps,
  StateCodeBlockProps,
  StateMarkerNodeProps,
} from "../types/nodes/NodeProps"
import { MessageData } from "@/edges/EdgeProps"
import { isAgentComponentType } from "./agentComponents"
import type { UMLModelComponent } from "./agentComponents"
import { resolveReplyType } from "./agentActions"
import { canonicalizeAgentLLMProvider } from "../services/agentLlm"
import { adoptBpmnContainment } from "./bpmnContainment"
import {
  BPMNGatewayRole,
  BPMNReflectionMode,
  migrateLegacyRole,
} from "../types/bpmnAgentic"

/**
 * smart-gen session-data-flow / GUI-reply fields of an AgentState body row
 * (v3 `AgentStateMember`). Carried verbatim in both migration directions —
 * v4 rows use the same field names (see the v4 spec, AgentDiagram).
 */
const AGENT_ROW_PASSTHROUGH_FIELDS = [
  "actionType",
  "inputPromptMode",
  "customInputPrompt",
  "customInputPromptUseSessionVars",
  "systemPromptUseSessionVars",
  "promptUseSessionVars",
  "storeInSession",
  "useSessionVars",
  "systemMessagePrefixUseSessionVars",
  "sendReply",
  "guiId",
] as const

/**
 * The remaining `AgentStateMember` fields a body row carries verbatim (the
 * reply-type extras). Together with `AGENT_ROW_PASSTHROUGH_FIELDS` this is the
 * full v4 row field set; `v3RowToV4` and `normalizeAgentBodies` both use it
 * so a row survives either path with the same fields.
 */
const AGENT_ROW_EXTRA_FIELDS = [
  "llm_name",
  "ragDatabaseName",
  "dbSelectionType",
  "dbCustomName",
  "dbQueryMode",
  "dbOperation",
  "dbSqlQuery",
  "code",
  "prompt",
  "system_message",
  "system_message_prefix",
  "initial_url",
  "max_depth",
  "max_pages",
  "crawl_format",
  "base_url_prefix",
  "run_crawl",
  "no_crawl_error_message",
  "ws_message",
  "ws_audio_speed",
  "ws_options",
  "ws_options_label",
  "ws_latitude",
  "ws_longitude",
  "fillColor",
  "textColor",
] as const

const pickAgentRowPassthrough = (
  row: Record<string, unknown>
): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const key of AGENT_ROW_PASSTHROUGH_FIELDS) {
    if (row[key] !== undefined) out[key] = row[key]
  }
  return out
}
import {
  parseLegacyNameFormat,
  parseUserCriterion,
  splitLegacyMethodSignature,
} from "./classifierMemberDisplay"
import { normalizeNNCompositionEndpoints } from "./edgeUtils"
import {
  liftV3AssociationNavigability,
  normalizeModelAssociationNavigability,
  supportsNavigability,
} from "./uml-association-navigability"
import {
  COLLIDING_SLUGS,
  V3_ATTRIBUTE_TYPE_TO_SLUG,
  getLayerSchema,
  qualifySlug,
  v3AttributeTypeFor,
} from "@/nodes/nnDiagram/nnAttributeWidgetConfig"

// Agentic extension fields a BPMN flow may carry (the XML importer copies
// the `<agentic:agentic>` attributes of a message flow onto the relationship).
const BPMN_FLOW_AGENTIC_FIELDS = [
  "isAgentic",
  "role",
  "reflectionMode",
  "reflectionReviewerLaneId",
  "gatewayRole",
  "trustScore",
  "multiplicity",
  "agentDiagramRef",
  "governanceDsl",
] as const

const pickBpmnFlowAgentic = (
  relationship: Record<string, unknown>
): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const key of BPMN_FLOW_AGENTIC_FIELDS) {
    if (relationship[key] !== undefined) out[key] = relationship[key]
  }
  return out
}

function normalizeImportedInterfaceGeometry(
  nodeType: string,
  position: { x: number; y: number },
  width: number,
  height: number
): { position: { x: number; y: number }; width: number; height: number } {
  const isInterfaceNode =
    nodeType === "componentInterface" || nodeType === "deploymentInterface"

  if (!isInterfaceNode) {
    return { position, width, height }
  }

  if (width === INTERFACE.SIZE && height === INTERFACE.SIZE) {
    return { position, width, height }
  }

  // Keep the node center stable while normalizing to the standard interface size.
  return {
    position: {
      x: position.x + (width - INTERFACE.SIZE) / 2,
      y: position.y + (height - INTERFACE.SIZE) / 2,
    },
    width: INTERFACE.SIZE,
    height: INTERFACE.SIZE,
  }
}

interface V2DiagramFormat {
  version: string
  size: {
    width: number
    height: number
  }
  type: string
  interactive: {
    elements: string[]
    relationships: string[]
  }
  elements: V3UMLElement[]
  relationships: V3UMLRelationship[]
  assessments: V3Assessment[]
}

/**
 * Convert v2 format to v4 format
 */
export function convertV2ToV4(v2Data: V2DiagramFormat): UMLModel {
  // First convert v2 to v3 structure
  const v3Data: V3DiagramFormat = {
    id: "converted-diagram-" + Date.now(), // Generate a unique ID
    title: "Converted Diagram",
    model: {
      version: "3.0.0",
      type: v2Data.type,
      size: v2Data.size,
      interactive: {
        elements: {},
        relationships: {},
      },
      elements: {},
      relationships: {},
      assessments: {},
    },
  }

  if (v2Data.interactive?.elements) {
    v2Data.interactive.elements.forEach((id) => {
      v3Data.model.interactive.elements[id] = true
    })
  }

  if (v2Data.interactive?.relationships) {
    v2Data.interactive.relationships.forEach((id) => {
      v3Data.model.interactive.relationships[id] = true
    })
  }

  if (v2Data.elements) {
    v2Data.elements.forEach((element) => {
      v3Data.model.elements[element.id] = element
    })
  }
  if (v2Data.relationships) {
    v2Data.relationships.forEach((relationship) => {
      v3Data.model.relationships[relationship.id] = relationship
    })
  }

  if (v2Data.assessments) {
    v2Data.assessments.forEach((assessment) => {
      v3Data.model.assessments[assessment.modelElementId] = assessment
    })
  }

  return convertV3ToV4(v3Data)
}

/**
 * Check if data is in v2 format
 */
export function isV2Format(input: unknown): input is V2DiagramFormat {
  const data = input as
    | (Partial<V2DiagramFormat> & { model?: unknown })
    | null
    | undefined
  return !!(
    data &&
    typeof data.version === "string" &&
    data.version.startsWith("2.") &&
    data.size &&
    data.type &&
    Array.isArray(data.elements) &&
    Array.isArray(data.relationships) &&
    Array.isArray(data.assessments) &&
    data.interactive &&
    Array.isArray(data.interactive.elements) &&
    Array.isArray(data.interactive.relationships) &&
    !data.model
  )
}

/**
 * Convert v3 handle directions to v4 handle IDs
 * V3 uses Direction enum, V4 uses HandleId enum
 */
export function convertV3HandleToV4(v3Handle: string): string {
  const handleMap: Record<string, string> = {
    // Main directions
    Up: "top",
    Right: "right",
    Down: "bottom",
    Left: "left",

    // Diagonal/corner handles
    Upright: "right-top",
    Upleft: "left-top",
    Downright: "right-bottom",
    Downleft: "left-bottom",

    // Handle intermediate positions if they exist in V3
    RightTop: "top-right",
    RightBottom: "bottom-right",
    LeftTop: "top-left",
    LeftBottom: "bottom-left",
  }
  if (handleMap[v3Handle]) return handleMap[v3Handle]
  // Fallback: legacy v3 fixtures stored corner handles in single-token
  // CamelCase like `Bottomleft`, `Topright`. Lowercasing produces
  // `bottomleft` which doesn't match the canonical hyphenated HandleId
  // (`bottom-left`), so React Flow drops the edge silently. Insert a
  // hyphen between the two compass words before lowercasing.
  const m = v3Handle.match(/^(Top|Bottom|Left|Right)(top|bottom|left|right)$/i)
  if (m) return `${m[1].toLowerCase()}-${m[2].toLowerCase()}`
  return v3Handle.toLowerCase()
}

/**
 * Convert v3 node types to v4 node types
 */
export function convertV3NodeTypeToV4(v3Type: string): string {
  const typeMap: Record<string, string> = {
    // Class Diagram
    Class: "class",
    AbstractClass: "class",
    Interface: "class",
    Enumeration: "class",
    Package: "package",
    ClassAttribute: "classAttribute",
    ClassMethod: "classMethod",
    // Free-standing OCL constraint nodes (when the v3
    // element has no owner class) are emitted as a dedicated v4 node
    // type rendered with a sticky-note shape — distinct from a regular
    // class. Owned constraints are collapsed onto the parent's
    // `data.oclConstraints` (handled by the filter in `convertV3ToV4`).
    ClassOCLConstraint: "ClassOCLConstraint",

    // Activity Diagram
    ActivityInitialNode: "activityInitialNode",
    ActivityFinalNode: "activityFinalNode",
    ActivityActionNode: "activityActionNode",
    ActivityObjectNode: "activityObjectNode",
    ActivityForkNode: "activityForkNode",
    ActivityForkNodeHorizontal: "activityForkNodeHorizontal",
    ActivityMergeNode: "activityMergeNode",
    ActivityDecisionNode: "activityMergeNode",
    Activity: "activity",

    // Use Case Diagram
    UseCase: "useCase",
    UseCaseActor: "useCaseActor",
    UseCaseSystem: "useCaseSystem",

    // Communication Diagram
    CommunicationObject: "communicationObjectName",

    // Component Diagram
    Component: "component",
    ComponentInterface: "componentInterface",
    Subsystem: "componentSubsystem",

    // Deployment Diagram
    DeploymentNode: "deploymentNode",
    DeploymentComponent: "deploymentComponent",
    DeploymentArtifact: "deploymentArtifact",
    DeploymentInterface: "deploymentInterface",

    // Object Diagram
    ObjectName: "objectName",
    ObjectAttribute: "objectAttribute",
    ObjectMethod: "objectMethod",

    // Petri Net
    PetriNetPlace: "petriNetPlace",
    PetriNetTransition: "petriNetTransition",

    // Reachability Graph
    ReachabilityGraphMarking: "reachabilityGraphMarking",

    // Syntax Tree
    SyntaxTreeNonterminal: "syntaxTreeNonterminal",
    SyntaxTreeTerminal: "syntaxTreeTerminal",

    // Flowchart
    FlowchartProcess: "flowchartProcess",
    FlowchartDecision: "flowchartDecision",
    FlowchartInputOutput: "flowchartInputOutput",
    FlowchartFunctionCall: "flowchartFunctionCall",
    FlowchartTerminal: "flowchartTerminal",

    // BPMN
    BPMNTask: "bpmnTask",
    BPMNGateway: "bpmnGateway",
    BPMNStartEvent: "bpmnStartEvent",
    BPMNIntermediateEvent: "bpmnIntermediateEvent",
    BPMNEndEvent: "bpmnEndEvent",
    BPMNSubprocess: "bpmnSubprocess",
    BPMNTransaction: "bpmnTransaction",
    BPMNCallActivity: "bpmnCallActivity",
    BPMNAnnotation: "bpmnAnnotation",
    BPMNDataObject: "bpmnDataObject",
    BPMNDataStore: "bpmnDataStore",
    BPMNPool: "bpmnPool",
    BPMNSwimlane: "bpmnSwimlane",
    BPMNGroup: "bpmnGroup",

    // SFC Diagram
    SfcStart: "sfcStart",
    SfcStep: "sfcStep",
    SfcActionTable: "sfcActionTable",
    SfcTransitionBranch: "sfcTransitionBranch",
    SfcJump: "sfcJump",
    SfcPreviewSpacer: "sfcPreviewSpacer",

    // Special nodes
    ColorDescription: "colorDescription",
    // The v3 (smart-generator) element type is `ColorLegend`
    // (`common/color-legend`, name-only note) — without this entry it fell
    // through to the lowercase fallback `colorlegend`, an unknown node type.
    ColorLegend: "colorDescription",
    TitleAndDescription: "titleAndDesctiption", // Note the typo in V4: "desctiption"
    // Free-form sticky-note Comment ported from v3
    // `common/comments`. v3 stored the body text on `UMLElement.name`,
    // so the data conversion is a pass-through (baseData carries
    // `name`). The v4 → v3 inverse map is in `invertNodeType`.
    Comments: "comment",

    // StateMachineDiagram — node types are PascalCase identical to
    // v3 element-type strings, so the migrator passes them through. Per
    // the brief, body / fallback-body / code-block are kept as
    // separate React-Flow nodes (using `parentId` for the State
    // hierarchy) rather than collapsed onto the parent state's data.
    State: "State",
    StateBody: "StateBody",
    StateFallbackBody: "StateFallbackBody",
    StateCodeBlock: "StateCodeBlock",
    StateActionNode: "StateActionNode",
    StateObjectNode: "StateObjectNode",
    StateInitialNode: "StateInitialNode",
    StateFinalNode: "StateFinalNode",
    StateMergeNode: "StateMergeNode",
    StateForkNode: "StateForkNode",
    StateForkNodeHorizontal: "StateForkNodeHorizontal",

    // AgentDiagram — same PascalCase passthrough as
    // StateMachineDiagram. AgentState bodies / intents bodies stay as
    // separate React-Flow children via `parentId`,
    AgentState: "AgentState",
    AgentStateBody: "AgentStateBody",
    AgentStateFallbackBody: "AgentStateFallbackBody",
    AgentIntent: "AgentIntent",
    AgentIntentBody: "AgentIntentBody",
    AgentIntentDescription: "AgentIntentDescription",
    AgentIntentObjectComponent: "AgentIntentObjectComponent",
    AgentRagElement: "AgentRagElement",
    // Legacy fold: develop merged the standalone `AgentReasoningState`
    // element into `AgentState` with `stateType: "reasoning"`. Map the
    // legacy v3 type onto `AgentState` so no v4 node of the old type is
    // emitted; the data switch (`case "AgentReasoningState"`) seeds
    // `stateType: "reasoning"` + the reasoning fields.
    AgentReasoningState: "AgentState",
    // Capability primitives (develop parity) — top-level elements,
    // no child folding; PascalCase passthrough.
    AgentTool: "AgentTool",
    AgentSkill: "AgentSkill",
    AgentWorkspace: "AgentWorkspace",
    // Data-only LLM definition (multi-LLM wave) — passthrough.
    AgentLLM: "AgentLLM",

    // UserDiagram — collapsed shape for `UserModelName`
    // (attributes folded onto `data.attributes`). `UserModelAttribute`
    // and `UserModelIcon` exist as standalone node types only when v3
    // fixtures keep them unowned — the migrator's `convertV3ToV4`
    // filter drops them when an owner exists (see filter list below).
    UserModelName: "UserModelName",
    UserModelAttribute: "UserModelAttribute",
    UserModelIcon: "UserModelIcon",

    // NNDiagram — PascalCase passthrough for the 18 top-level
    // node types. Per-attribute child elements (e.g.
    // `KernelDimAttributeConv2D`) are NOT in this map; they're
    // intercepted by the attribute-collapse filter and emitted onto
    // the parent layer's `data.attributes`. See
    // `convertV3NodeDataToV4` (NN cases) and the filter in
    // `convertV3ToV4`.
    Conv1DLayer: "Conv1DLayer",
    Conv2DLayer: "Conv2DLayer",
    Conv3DLayer: "Conv3DLayer",
    PoolingLayer: "PoolingLayer",
    RNNLayer: "RNNLayer",
    LSTMLayer: "LSTMLayer",
    GRULayer: "GRULayer",
    LinearLayer: "LinearLayer",
    FlattenLayer: "FlattenLayer",
    EmbeddingLayer: "EmbeddingLayer",
    DropoutLayer: "DropoutLayer",
    LayerNormalizationLayer: "LayerNormalizationLayer",
    BatchNormalizationLayer: "BatchNormalizationLayer",
    TensorOp: "TensorOp",
    Configuration: "Configuration",
    TrainingDataset: "TrainingDataset",
    TestDataset: "TestDataset",
    NNContainer: "NNContainer",
    NNReference: "NNReference",
  }

  return typeMap[v3Type] || v3Type.toLowerCase()
}

/**
 * Convert v3 edge types to v4 edge types
 */
export function convertV3EdgeTypeToV4(
  v3Type: string,
  flowType?: string
): string {
  const edgeTypeMap: Record<string, string> = {
    // Class Diagram
    ClassBidirectional: "ClassBidirectional",
    ClassUnidirectional: "ClassUnidirectional",
    ClassInheritance: "ClassInheritance",
    ClassRealization: "ClassRealization",
    ClassDependency: "ClassDependency",
    ClassAggregation: "ClassAggregation",
    ClassComposition: "ClassComposition",
    // BESSER-specific class edge types. v3 fork has no
    // dedicated renderer for either (both extend UMLAssociation), so
    // they passthrough verbatim — the v4 lib treats them as a
    // ClassDiagramEdge with appropriate stroke / marker styling
    // configured in `lib/edges/types.tsx`.
    ClassOCLLink: "ClassOCLLink",
    ClassLinkRel: "ClassLinkRel",

    // v3 `GeneralRelationshipType.Link` — the diagram-agnostic comment
    // tether (Comments.supportedRelationships = [Link]). v4 spells it
    // `CommentLink`; without this entry the generic 'Link' fell through
    // unmapped to an unregistered edge type and never rendered.
    Link: "CommentLink",

    // Activity Diagram
    ActivityControlFlow: "ActivityControlFlow",

    // Use Case Diagram
    UseCaseAssociation: "UseCaseAssociation",
    UseCaseInclude: "UseCaseInclude",
    UseCaseExtend: "UseCaseExtend",
    UseCaseGeneralization: "UseCaseGeneralization",

    // Communication Diagram
    CommunicationLink: "CommunicationLink",

    // Component Diagram
    ComponentDependency: "ComponentDependency",
    ComponentInterfaceProvided: "ComponentProvidedInterface",
    ComponentInterfaceRequired: "ComponentRequiredInterface",
    ComponentInterfaceRequiredQuarter: "ComponentRequiredQuarterInterface",
    ComponentInterfaceRequiredThreeQuarter:
      "ComponentRequiredThreeQuarterInterface",

    // Deployment Diagram
    DeploymentDependency: "DeploymentDependency",
    DeploymentAssociation: "DeploymentAssociation",
    DeploymentInterfaceProvided: "DeploymentProvidedInterface",
    DeploymentInterfaceRequired: "DeploymentRequiredInterface",
    DeploymentInterfaceRequiredQuarter: "DeploymentRequiredQuarterInterface",
    DeploymentInterfaceRequiredThreeQuarter:
      "DeploymentRequiredThreeQuarterInterface",

    // Object Diagram
    ObjectLink: "ObjectLink",

    // Petri Net
    PetriNetArc: "PetriNetArc",

    // Reachability Graph
    ReachabilityGraphArc: "ReachabilityGraphArc",

    // Syntax Tree
    SyntaxTreeLink: "SyntaxTreeLink",

    // Flowchart
    FlowchartFlowline: "FlowChartFlowline",

    // StateMachineDiagram transition. Single edge type, passed
    // through verbatim — `params` / `guard` / etc. live on the edge
    // data (see `StateMachineDiagramEdge.tsx`).
    StateTransition: "StateTransition",

    // AgentDiagram — two edge types. The transition data shape is
    // collapsed by `liftAgentTransitionDataToV4` below.
    AgentStateTransition: "AgentStateTransition",
    AgentStateTransitionInit: "AgentStateTransitionInit",

    // UserDiagram — single link edge.
    UserModelLink: "UserModelLink",

    // NNDiagram — three edge kinds passed through verbatim.
    NNNext: "NNNext",
    NNComposition: "NNComposition",
    NNAssociation: "NNAssociation",
  }
  if (v3Type === "BPMNFlow") {
    // v3 `BPMNFlow.flowType` — the old editor (smart-generator
    // `bpmn-flow.ts`) emitted `'sequence' | 'message' | 'association' |
    // 'data association'` (with a space). Normalise case / separators so
    // `dataAssociation`, `data_association`, `data-association` all land
    // on the same v4 edge type. A missing flowType is the old editor's
    // default (`BPMNFlow.defaultFlowType = 'sequence'`).
    const key = (flowType ?? "sequence").toLowerCase().replace(/[\s_-]+/g, "")
    const flowTypeMap: Record<string, string> = {
      sequence: "BPMNSequenceFlow",
      sequenceflow: "BPMNSequenceFlow",
      message: "BPMNMessageFlow",
      messageflow: "BPMNMessageFlow",
      association: "BPMNAssociationFlow",
      associationflow: "BPMNAssociationFlow",
      dataassociation: "BPMNDataAssociationFlow",
      dataassociationflow: "BPMNDataAssociationFlow",
    }
    return flowTypeMap[key] || "BPMNSequenceFlow" // Default to sequence flow
  }

  return edgeTypeMap[v3Type] || v3Type
}

/**
 * v3 `bounds` may be missing (the `development` backend emitted
 * generalizations without it); read it as the origin.
 */
function v3Bounds(item: { bounds?: V3UMLElement["bounds"] }) {
  return item.bounds ?? { x: 0, y: 0, width: 0, height: 0 }
}

/**
 * Calculate relative position within parent bounds
 */
function calculateRelativePosition(
  child: V3UMLElement,
  parent: V3UMLElement
): { x: number; y: number } {
  return {
    x: v3Bounds(child).x - v3Bounds(parent).x,
    y: v3Bounds(child).y - v3Bounds(parent).y,
  }
}

/**
 * Lift a v3 `ClassAttribute` / `ClassMethod` / `ObjectAttribute` /
 * `ObjectMethod` element into the v4 row shape (`ClassNodeElement`). Two
 * cases:
 *
 * 1. New format — the v3 element carries explicit
 *    `visibility` + `attributeType` + the `is*` flags. Pass through.
 * 2. Legacy format — fall back to `parseLegacyNameFormat` against
 *    `element.name` (e.g. `"+ counter: int"`). The migrator writes the
 *    canonical separate fields after parse so future round-trips stay
 *    structured.
 *
 * Implementation-type / cross-diagram fields (`code`, `implementationType`,
 * `stateMachineId`, `quantumCircuitId`) are passed through verbatim — they
 * have always been first-class properties on the v3 `IUMLClassifierMember`.
 */

/**
 * Extract a `UserModelAttribute` comparator from the row's
 * `name` (the v3 wire form `"age >= 18"` embeds it instead of the
 * separate field). Returns `undefined` when the name does not contain
 * a recognised comparator. Mirrors v3's `extractComparatorFromName` at
 * `v3 source: uml-user-model-attribute.ts:27-33` — but
 * returns `undefined` instead of the v3 `'=='` default so the caller
 * can decide whether to fall back.
 */
function extractAttributeOperatorFromName(
  name?: string
): "<" | "<=" | "==" | ">=" | ">" | undefined {
  if (!name) return undefined
  const match = name.match(/^(?:.*?)(<=|>=|==|=|<|>)/)
  if (!match) return undefined
  const raw = match[1]
  if (raw === "=") return "=="
  return raw as "<" | "<=" | "==" | ">=" | ">"
}

function extractClassifierMember(
  childElement: V3UMLElement & {
    visibility?: ClassifierVisibility
    attributeType?: string
    code?: string
    implementationType?: ClassifierMethodImplementationType
    stateMachineId?: string
    quantumCircuitId?: string
    neuralNetworkId?: string
    isOptional?: boolean
    isDerived?: boolean
    isId?: boolean
    isExternalId?: boolean
    defaultValue?: unknown
    // V3 ClassMethod elements that round-tripped from v4
    // carry the structured method signature alongside the legacy name.
    parameters?: {
      id: string
      name: string
      parameterType?: string
      defaultValue?: unknown
    }[]
    returnType?: string
  }
): ClassNodeElement {
  // develop `UMLClassifierMember.deserialize`: a member that carries code
  // but no implementation type is implemented in Python code.
  const implementationType: ClassifierMethodImplementationType | undefined =
    (!childElement.implementationType ||
      childElement.implementationType === "none") &&
    childElement.code
      ? "code"
      : childElement.implementationType
  const baseMember: ClassNodeElement = {
    id: childElement.id,
    name: childElement.name,
    ...(childElement.fillColor && { fillColor: childElement.fillColor }),
    ...(childElement.textColor && { textColor: childElement.textColor }),
  }

  // New format: explicit visibility + attributeType present.
  if (
    childElement.visibility !== undefined &&
    childElement.attributeType !== undefined
  ) {
    return {
      ...baseMember,
      visibility: childElement.visibility,
      attributeType: childElement.attributeType,
      ...(childElement.code !== undefined && { code: childElement.code }),
      ...(implementationType && { implementationType }),
      ...(childElement.stateMachineId && {
        stateMachineId: childElement.stateMachineId,
      }),
      ...(childElement.quantumCircuitId && {
        quantumCircuitId: childElement.quantumCircuitId,
      }),
      ...(childElement.neuralNetworkId && {
        neuralNetworkId: childElement.neuralNetworkId,
      }),
      ...(childElement.isOptional !== undefined && {
        isOptional: childElement.isOptional,
      }),
      ...(childElement.isDerived !== undefined && {
        isDerived: childElement.isDerived,
      }),
      ...(childElement.isId !== undefined && { isId: childElement.isId }),
      ...(childElement.isExternalId !== undefined && {
        isExternalId: childElement.isExternalId,
      }),
      ...(childElement.defaultValue !== undefined && {
        defaultValue: childElement.defaultValue,
      }),
      // Lift method-signature fields back into the v4 row
      // shape. Mirrors `childRowToV3` so Class/Object methods round-trip
      // their `parameters[]` and `returnType` losslessly.
      ...(Array.isArray(childElement.parameters) &&
        childElement.parameters.length > 0 && {
          parameters: childElement.parameters.map((p) => ({
            id: p.id,
            name: p.name,
            ...(p.parameterType !== undefined && {
              parameterType: p.parameterType,
            }),
            ...(p.defaultValue !== undefined && {
              defaultValue: p.defaultValue,
            }),
          })),
        }),
      ...(childElement.returnType !== undefined && {
        returnType: childElement.returnType,
      }),
    }
  }

  // Legacy format: parse "+ counter: int" / "- doSomething(): str" out of
  // the row name and write canonical separate fields.
  const parsed = parseLegacyNameFormat(childElement.name ?? "")
  return {
    ...baseMember,
    name: parsed.name,
    visibility: parsed.visibility,
    attributeType: parsed.attributeType,
    ...(childElement.code !== undefined && { code: childElement.code }),
    ...(implementationType && { implementationType }),
    ...(childElement.defaultValue !== undefined && {
      defaultValue: childElement.defaultValue,
    }),
    ...(childElement.stateMachineId && {
      stateMachineId: childElement.stateMachineId,
    }),
    ...(childElement.quantumCircuitId && {
      quantumCircuitId: childElement.quantumCircuitId,
    }),
    ...(childElement.neuralNetworkId && {
      neuralNetworkId: childElement.neuralNetworkId,
    }),
  }
}

/**
 * Lift a v3 `ClassOCLConstraint` element into a v4
 * `ClassOCLConstraint` row on the owner class.
 *
 * Spec (`uml-v4-shape.md`, ClassDiagram §) recommends collapsing OCL
 * constraints onto their owner class; picks that option to minimise
 * round-trip size. The v3 element's `name` becomes the constraint name
 * and its `expression` field (or `description` for older fixtures) the
 * OCL expression body.
 */
function extractOCLConstraint(
  element: V3UMLElement & {
    expression?: string
    constraint?: string
    description?: string
    kind?: string
    constraintName?: string
    targetMethodId?: string
  }
): ClassOCLConstraint {
  return {
    id: element.id,
    name: element.name ?? "",
    // v3 (smart-generator) stores the body on `constraint`; older
    // fixtures use `expression`.
    expression: element.expression ?? element.constraint ?? "",
    ...(element.description && { description: element.description }),
    ...(element.kind && { kind: element.kind }),
    // Legacy body-only rows (`kind` + body without a `context` header)
    // need these to be re-synthesised into full OCL text by the backend
    // (`_ocl_box_to_full_text`): the constraint name and, for pre/post,
    // the id of the method they target.
    ...(element.constraintName && { constraintName: element.constraintName }),
    ...(element.targetMethodId && { targetMethodId: element.targetMethodId }),
  }
}

/**
 * Collapse all v3 attribute child elements owned by a layer into
 * a flat `Record<string, unknown>` keyed by the v4 slug. Booleans
 * (`'true'` / `'false'`) are normalized to JS booleans per the brief;
 * everything else (numeric strings, free-text, list literals like
 * `'[3, 3]'`, dropdown values) is preserved verbatim as a string so the
 * Python codegen can keep its current `int(...)` / `float(...)` parsing
 * behaviour.
 *
 * Dropdown values outside the current whitelists (legacy `zeros` padding,
 * `cross_entropy`, `rmsprop`, `avg`, `Same`, …) are deliberately NOT
 * rewritten to the schema default: the old editor only rewrote them when
 * the user opened the attribute popup, and the smart-generator backend
 * received the raw value and reported it as a validation error. Silently
 * substituting a default here would hand the user a different model; the
 * v4 backend processor validates and reports the real value instead.
 *
 * disambiguation: when the v3 element type's mapped
 * slug appears in `COLLIDING_SLUGS`, the result key is qualified with
 * the layer-kind prefix (e.g. `pooling.dimension`). Backend
 * (`nn_diagram_processor.py`) already does the same.
 */
function collapseV3LayerAttributes(
  layerId: string,
  layerKind: string,
  allElements: Record<string, V3UMLElement>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const layer = allElements[layerId]
  // Members come from the layer's `attributes` id list (what the old
  // backend read) plus any `owner`-linked child.
  const children = layer
    ? collectV3ClassifierChildren(layer, allElements)
    : v3ChildrenOf(layerId, allElements)
  const schema = getLayerSchema(layerKind)
  for (const child of children) {
    // Primary key: the v3 element `type` (e.g. `KernelDimAttributeConv2D`).
    // Fallback: the `attributeName` field the old backend matched on
    // (smart-generator `nn_diagram_processor.get_element_attribute`),
    // accepted only when it names a field of this layer's schema.
    let slug: string | undefined = V3_ATTRIBUTE_TYPE_TO_SLUG[child.type]
    if (!slug) {
      const attributeName = (child as { attributeName?: unknown }).attributeName
      if (
        typeof attributeName === "string" &&
        schema.some((f) => f.slug === attributeName)
      ) {
        slug = attributeName
      }
    }
    if (!slug) continue
    // Read the raw v3 value (most v3 attribute elements store it on a
    // `value` field rather than `name`; both legacy fixtures exist).
    const raw =
      (child as { value?: unknown }).value !== undefined
        ? (child as { value?: unknown }).value
        : child.name
    let coerced: unknown = raw
    if (raw === "true") coerced = true
    else if (raw === "false") coerced = false
    const key = COLLIDING_SLUGS.has(slug) ? qualifySlug(layerKind, slug) : slug
    out[key] = coerced
  }
  return out
}

// Owner id -> owned elements (in table order), built once per element table so
// child lookups stay linear in the diagram size.
const v3ChildIndex = new WeakMap<object, Map<string, V3UMLElement[]>>()

function v3ChildrenOf(
  ownerId: string,
  allElements: Record<string, V3UMLElement>
): V3UMLElement[] {
  let index = v3ChildIndex.get(allElements)
  if (!index) {
    index = new Map()
    for (const element of Object.values(allElements)) {
      if (!element?.owner) continue
      const list = index.get(element.owner)
      if (list) list.push(element)
      else index.set(element.owner, [element])
    }
    v3ChildIndex.set(allElements, index)
  }
  return index.get(ownerId) ?? []
}

/**
 * Collect the member elements of a v3 classifier. The old backend
 * (smart-generator `class_diagram_processor.py` / `object_diagram_processor.py`)
 * read members from the parent's `attributes` / `methods` id arrays, not
 * from the child's `owner`; the old editor kept both in sync, but
 * hand-edited / generated files sometimes list a member without setting
 * its `owner`. Walk the listed ids first (preserving the v3 display
 * order), then append any owner-linked child not already listed — so a
 * member reachable by either link survives.
 */
function collectV3ClassifierChildren(
  element: V3UMLElement,
  allElements: Record<string, V3UMLElement>
): V3UMLElement[] {
  const listed = element as V3UMLElement & {
    attributes?: unknown
    methods?: unknown
  }
  const seen = new Set<string>()
  const out: V3UMLElement[] = []
  const push = (child: V3UMLElement | undefined) => {
    if (!child || seen.has(child.id)) return
    // A listed member owned by some *other* classifier belongs there.
    if (child.owner && child.owner !== element.id) return
    seen.add(child.id)
    out.push(child)
  }
  for (const key of ["attributes", "methods"] as const) {
    const ids = listed[key]
    if (!Array.isArray(ids)) continue
    for (const id of ids) {
      if (typeof id === "string") push(allElements[id])
    }
  }
  v3ChildrenOf(element.id, allElements).forEach(push)
  return out
}

function v3RowToV4(row: V3UMLElement) {
  const r = row as V3UMLElement & {
    replyType?: string
    llm_name?: string
    ragDatabaseName?: string
    dbSelectionType?: string
    dbCustomName?: string
    dbQueryMode?: string
    dbOperation?: string
    dbSqlQuery?: string
    code?: string
    // Remaining `AgentStateMember` reply-type extras.
    prompt?: string
    system_message?: string
    initial_url?: string
    max_depth?: number
    max_pages?: number
    crawl_format?: string
    base_url_prefix?: string
    run_crawl?: boolean
    no_crawl_error_message?: string
    system_message_prefix?: string
    ws_message?: string
    ws_audio_speed?: number | null
    ws_options?: string
    ws_options_label?: string
    ws_latitude?: number
    ws_longitude?: number
  }
  return {
    id: r.id,
    name: r.name,
    // smart-gen rows may carry only the canonical `actionType`
    // (metamodel class name); derive the editor `replyType` from it.
    ...((r.replyType !== undefined ||
      (r as { actionType?: string }).actionType !== undefined) && {
      replyType: resolveReplyType(r as Record<string, unknown>),
    }),
    ...pickAgentRowPassthrough(r as unknown as Record<string, unknown>),
    // v3 `AgentStateMember` always persists `llm_name` (default
    // ''). Pass it through verbatim; empty = "(use default)".
    ...(r.llm_name !== undefined && { llm_name: r.llm_name }),
    ...(r.ragDatabaseName !== undefined && {
      ragDatabaseName: r.ragDatabaseName,
    }),
    ...(r.dbSelectionType !== undefined && {
      dbSelectionType: r.dbSelectionType,
    }),
    ...(r.dbCustomName !== undefined && {
      dbCustomName: r.dbCustomName,
    }),
    ...(r.dbQueryMode !== undefined && { dbQueryMode: r.dbQueryMode }),
    ...(r.dbOperation !== undefined && { dbOperation: r.dbOperation }),
    ...(r.dbSqlQuery !== undefined && { dbSqlQuery: r.dbSqlQuery }),
    ...(r.code !== undefined && { code: r.code }),
    // Remaining `AgentStateMember` extras (develop
    // `agent-state-member.ts`). Same spread-if-defined idiom.
    ...(r.prompt !== undefined && { prompt: r.prompt }),
    ...(r.system_message !== undefined && {
      system_message: r.system_message,
    }),
    ...(r.initial_url !== undefined && { initial_url: r.initial_url }),
    ...(r.max_depth !== undefined && { max_depth: r.max_depth }),
    ...(r.max_pages !== undefined && { max_pages: r.max_pages }),
    ...(r.crawl_format !== undefined && {
      crawl_format: r.crawl_format,
    }),
    ...(r.base_url_prefix !== undefined && {
      base_url_prefix: r.base_url_prefix,
    }),
    ...(r.run_crawl !== undefined && { run_crawl: r.run_crawl }),
    ...(r.no_crawl_error_message !== undefined && {
      no_crawl_error_message: r.no_crawl_error_message,
    }),
    ...(r.system_message_prefix !== undefined && {
      system_message_prefix: r.system_message_prefix,
    }),
    ...(r.ws_message !== undefined && { ws_message: r.ws_message }),
    ...(r.ws_audio_speed !== undefined && {
      ws_audio_speed: r.ws_audio_speed,
    }),
    ...(r.ws_options !== undefined && { ws_options: r.ws_options }),
    ...(r.ws_options_label !== undefined && {
      ws_options_label: r.ws_options_label,
    }),
    ...(r.ws_latitude !== undefined && { ws_latitude: r.ws_latitude }),
    ...(r.ws_longitude !== undefined && {
      ws_longitude: r.ws_longitude,
    }),
    ...((r.fillColor as string | undefined) && {
      fillColor: r.fillColor,
    }),
    ...((r.textColor as string | undefined) && {
      textColor: r.textColor,
    }),
  }
}

/**
 * Fold the `AgentStateBody` / `AgentStateFallbackBody` children of an agent
 * state (plain `AgentState` or a legacy `AgentReasoningState`) into v4 rows.
 * The parent's `bodies` / `fallbackBodies` id lists give the order when
 * present; otherwise the owner-linked children are used.
 */
function foldV3AgentBodies(
  element: V3UMLElement,
  allElements: Record<string, V3UMLElement>,
  e: { bodies?: string[]; fallbackBodies?: string[] }
): {
  mainRows: ReturnType<typeof v3RowToV4>[]
  fallbackRows: ReturnType<typeof v3RowToV4>[]
} {
  const ownedByType = (
    type: "AgentStateBody" | "AgentStateFallbackBody"
  ): V3UMLElement[] =>
    v3ChildrenOf(element.id, allElements).filter((c) => c.type === type)
  const orderedBodies: V3UMLElement[] =
    Array.isArray(e.bodies) && e.bodies.length > 0
      ? (e.bodies
          .map((bid) => allElements[bid])
          .filter(
            (b): b is V3UMLElement =>
              !!b && b.type === "AgentStateBody"
          ) as V3UMLElement[])
      : ownedByType("AgentStateBody")
  const orderedFallbacks: V3UMLElement[] =
    Array.isArray(e.fallbackBodies) && e.fallbackBodies.length > 0
      ? (e.fallbackBodies
          .map((bid) => allElements[bid])
          .filter(
            (b): b is V3UMLElement =>
              !!b && b.type === "AgentStateFallbackBody"
          ) as V3UMLElement[])
      : ownedByType("AgentStateFallbackBody")
  // v3 parity: main + fallback bodies live in separate arrays on the
  // parent. Replaces the prior `kind: 'fallback'` discriminator on each
  // body row — the row's container array IS the discriminator.
  const mainRows = orderedBodies.map(v3RowToV4)
  const fallbackRows = orderedFallbacks.map(v3RowToV4)
  return { mainRows, fallbackRows }
}

/**
 * Convert V3 node data to V4 node data format
 */
function convertV3NodeDataToV4(
  element: V3UMLElement,
  allElements: Record<string, V3UMLElement>
): BesserNode["data"] {
  const metadata = element as { description?: unknown; uri?: unknown }
  const baseData = {
    name: element.name,
    // Every v3 element could carry a description and a URI.
    ...(typeof metadata.description === "string" &&
      metadata.description && { description: metadata.description }),
    ...(typeof metadata.uri === "string" &&
      metadata.uri && { uri: metadata.uri }),
    ...(element.fillColor && { fillColor: element.fillColor }),
    ...(element.strokeColor && { strokeColor: element.strokeColor }),
    ...(element.textColor && { textColor: element.textColor }),
    ...(element.highlight && { highlight: element.highlight }),
    ...(element.assessmentNote && { assessmentNote: element.assessmentNote }),
  }

  switch (element.type) {
    case "Class":
    case "AbstractClass":
    case "Interface":
    case "Enumeration": {
      const attributes: ClassNodeElement[] = []
      const methods: ClassNodeElement[] = []
      const oclConstraints: ClassOCLConstraint[] = []
      collectV3ClassifierChildren(element, allElements).forEach(
        (childElement) => {
          if (childElement.type === "ClassAttribute") {
            attributes.push(extractClassifierMember(childElement))
          } else if (childElement.type === "ClassMethod") {
            methods.push(extractClassifierMember(childElement))
          } else if (childElement.type === "ClassOCLConstraint") {
            oclConstraints.push(extractOCLConstraint(childElement))
          }
        }
      )

      // Determine stereotype. freeform v3
      // `stereotype` strings survive too.
      let stereotype: string | undefined
      if (element.type === "AbstractClass") {
        stereotype = ClassType.Abstract
      } else if (element.type === "Interface") {
        stereotype = ClassType.Interface
      } else if (element.type === "Enumeration") {
        stereotype = ClassType.Enumeration
      } else {
        const freeform = (
          element as V3UMLElement & { stereotype?: string | null }
        ).stereotype
        if (freeform) stereotype = freeform
      }

      // Preserve italic / underline /
      // description / uri / icon on the v4 node data.
      const ce = element as V3UMLElement & {
        italic?: boolean
        underline?: boolean
        description?: string
        uri?: string
        icon?: string
      }

      const classData: ClassNodeProps = {
        ...baseData,
        methods,
        attributes,
        ...(stereotype && { stereotype }),
        ...(ce.italic !== undefined && { italic: !!ce.italic }),
        ...(ce.underline !== undefined && { underline: !!ce.underline }),
        ...(ce.description !== undefined && { description: ce.description }),
        ...(ce.uri !== undefined && { uri: ce.uri }),
        ...(ce.icon !== undefined && { icon: ce.icon }),
        ...(oclConstraints.length > 0 && { oclConstraints }),
      }
      return classData
    }

    case "ClassOCLConstraint": {
      // Free-standing OCL constraint (no owner class).
      // Owned constraints are filtered out in `convertV3ToV4` and
      // collapsed onto their owner's `data.oclConstraints` instead.
      const e = element as V3UMLElement & {
        constraint?: string
        expression?: string
        description?: string
        kind?: string
        constraintName?: string
        targetMethodId?: string
      }
      return {
        ...baseData,
        // v3 constraint body lives on `constraint`; legacy fixtures may
        // use `expression`. Normalize to `expression` here.
        expression: e.expression ?? e.constraint ?? "",
        ...(e.description && { description: e.description }),
        ...(e.kind && { kind: e.kind }),
        // Legacy body-only metadata (see `extractOCLConstraint`): without
        // these, pre/post body-only rows can't be resolved to a method.
        ...(e.constraintName && { constraintName: e.constraintName }),
        ...(e.targetMethodId && { targetMethodId: e.targetMethodId }),
      }
    }

    case "ObjectName": {
      const attributes: ObjectNodeAttribute[] = []

      collectV3ClassifierChildren(element, allElements).forEach((childElement) => {
        if (childElement.type === "ObjectAttribute") {
          const member = extractClassifierMember(childElement) as
            ObjectNodeAttribute
          // v3 ObjectAttribute carried optional `attributeId` linking to a
          // class attribute in the sibling ClassDiagram.
          const linkedId = (childElement as { attributeId?: string })
            .attributeId
          if (linkedId) member.attributeId = linkedId
          // develop `UMLObjectAttribute.deserialize` keeps the stored type
          // even for legacy rows without `visibility`.
          const storedType = (childElement as { attributeType?: unknown })
            .attributeType
          if (typeof storedType === "string") member.attributeType = storedType
          // Object diagrams stash the runtime value in the row name as
          // `attribute = value`. Lift the value side into a structured
          // `value` field so the inspector can edit it cleanly.
          const rawName = childElement.name ?? ""
          const eqIndex = rawName.indexOf(" = ")
          if (eqIndex !== -1) {
            member.name = rawName.substring(0, eqIndex)
            member.value = rawName.substring(eqIndex + 3)
          }
          attributes.push(member)
        } else if (childElement.type === "ObjectMethod") {
          // V3 ObjectMethod was a mistake —
          // UML object diagrams don't render methods because objects
          // are instances, not types. Drop the row on import (don't
          // surface it on the v4 node) and log a warning so legacy
          // fixtures with stray ObjectMethod elements are visible.
          log.warn(
            `[versionConverter] Dropping legacy ObjectMethod ${childElement.id} ` +
              `under ObjectName ${element.id}; object instances do not carry methods.`
          )
        }
      })

      const objectData: ObjectNodeProps = {
        ...baseData,
        attributes,
        ...((element as { classId?: string }).classId && {
          classId: (element as { classId?: string }).classId,
        }),
        ...((element as { className?: string }).className && {
          className: (element as { className?: string }).className,
        }),
        // V3 ObjectName inherits `stereotype: string | null`
        // from UMLClassifier. Lift it onto the v4 node so the SVG can
        // render the `«…»` band.
        ...((element as { stereotype?: string | null }).stereotype !== undefined &&
          (element as { stereotype?: string | null }).stereotype !== null && {
          stereotype: (element as { stereotype?: string | null }).stereotype as string,
        }),
        // v3 stored ObjectIcon as a separate child element. Spec
        // (`uml-v4-shape.md`, ObjectDiagram §): collapse it into the owner
        // node's `data.icon` SVG body. Find the icon child by walking
        // `allElements` for an ObjectIcon owned by this node.
        ...(() => {
          const iconChild = v3ChildrenOf(element.id, allElements).find(
            (child) => child.type === "ObjectIcon"
          ) as { icon?: string } | undefined
          return iconChild?.icon ? { icon: iconChild.icon } : {}
        })(),
      }
      return objectData
    }

    case "CommunicationObject": {
      const attributes: Array<{ id: string; name: string }> = []
      const methods: Array<{ id: string; name: string }> = []
      v3ChildrenOf(element.id, allElements).forEach((childElement) => {
        if (childElement.type === "ObjectAttribute") {
          attributes.push({
            id: childElement.id,
            name: childElement.name,
            ...(childElement.fillColor && {
              fillColor: childElement.fillColor,
            }),
            ...(childElement.textColor && {
              textColor: childElement.textColor,
            }),
          })
        } else if (childElement.type === "ObjectMethod") {
          methods.push({
            id: childElement.id,
            name: childElement.name,
            ...(childElement.fillColor && {
              fillColor: childElement.fillColor,
            }),
            ...(childElement.textColor && {
              textColor: childElement.textColor,
            }),
          })
        }
      })
      const communicationData: CommunicationObjectNodeProps = {
        ...baseData,
        methods,
        attributes,
      }
      return communicationData
    }

    case "Component": {
      const e = element as V3UMLElement & {
        realizes?: string[]
        processModelRefs?: string[]
        agentModelRef?: string
      }
      const componentData: ComponentNodeProps = {
        ...baseData,
        isComponentHeaderShown: element.displayStereotype !== false,
        ...(e.stereotype !== undefined && { stereotype: e.stereotype }),
        ...(e.realizes !== undefined && { realizes: e.realizes }),
        ...(e.processModelRefs !== undefined && {
          processModelRefs: e.processModelRefs,
        }),
        ...(e.agentModelRef !== undefined && {
          agentModelRef: e.agentModelRef,
        }),
      }
      return componentData
    }

    case "Subsystem": {
      const subsystemData: ComponentSubsystemNodeProps = {
        ...baseData,
        isComponentSubsystemHeaderShown: element.displayStereotype !== false,
        ...(element.stereotype !== undefined && {
          stereotype: element.stereotype,
        }),
      }
      return subsystemData
    }

    case "DeploymentNode": {
      const deploymentData: DeploymentNodeProps = {
        ...baseData,
        isComponentHeaderShown: element.displayStereotype !== false,
        stereotype: element.stereotype || "",
      }
      return deploymentData
    }

    case "DeploymentComponent": {
      const deploymentComponentData: DeploymentComponentProps = {
        ...baseData,
        isComponentHeaderShown: element.displayStereotype !== false,
        ...(element.stereotype !== undefined && {
          stereotype: element.stereotype,
        }),
      }
      return deploymentComponentData
    }

    case "DeploymentArtifact": {
      const e = element as V3UMLElement & {
        manifests?: string[]
        agentModelRef?: string
      }
      const deploymentArtifactData: DeploymentArtifactProps = {
        ...baseData,
        ...(e.manifests !== undefined && { manifests: e.manifests }),
        ...(e.agentModelRef !== undefined && {
          agentModelRef: e.agentModelRef,
        }),
      }
      return deploymentArtifactData
    }

    case "PetriNetPlace": {
      let capacity: number | "Infinity" = "Infinity"
      if (element.capacity !== undefined) {
        if (typeof element.capacity === "number") {
          capacity = element.capacity
        } else if (typeof element.capacity === "string") {
          if (element.capacity === "Infinity" || element.capacity === "∞") {
            capacity = "Infinity"
          } else {
            const parsed = parseFloat(element.capacity)
            capacity = isNaN(parsed) ? "Infinity" : parsed
          }
        }
      }

      const petriNetData: PetriNetPlaceProps = {
        ...baseData,
        tokens: element.amountOfTokens || 0,
        capacity,
      }
      return petriNetData
    }

    case "BPMNTask": {
      const e = element as V3UMLElement & {
        isAgentic?: boolean
        reflectionMode?: BPMNReflectionMode
        reflectionReviewerLaneId?: string
        trustScore?: number
        agentDiagramRef?: string | null
      }
      const bpmnTaskData: BPMNTaskProps = {
        ...baseData,
        taskType: (element.taskType as BPMNTaskProps["taskType"]) || "default",
        marker: (element.marker as BPMNTaskProps["marker"]) || "none",
        ...(e.isAgentic !== undefined && { isAgentic: e.isAgentic }),
        ...(e.reflectionMode !== undefined && {
          reflectionMode: e.reflectionMode,
        }),
        ...(e.reflectionReviewerLaneId !== undefined && {
          reflectionReviewerLaneId: e.reflectionReviewerLaneId,
        }),
        ...(e.trustScore !== undefined && { trustScore: e.trustScore }),
        ...(e.agentDiagramRef !== undefined && {
          agentDiagramRef: e.agentDiagramRef,
        }),
      }
      return bpmnTaskData
    }

    case "BPMNGateway": {
      const e = element as V3UMLElement & {
        isAgentic?: boolean
        gatewayRole?: BPMNGatewayRole
        trustScore?: number
        governanceDsl?: string
      }
      const bpmnGatewayData: BPMNGatewayProps = {
        ...baseData,
        gatewayType: (element.gatewayType as BPMNGatewayProps["gatewayType"]) || "exclusive",
        ...(e.isAgentic !== undefined && { isAgentic: e.isAgentic }),
        ...(e.gatewayRole !== undefined && { gatewayRole: e.gatewayRole }),
        ...(e.trustScore !== undefined && { trustScore: e.trustScore }),
        ...(e.governanceDsl !== undefined && {
          governanceDsl: e.governanceDsl,
        }),
      }
      return bpmnGatewayData
    }

    case "BPMNSwimlane": {
      const e = element as V3UMLElement & {
        isAgentic?: boolean
        role?: string
        trustScore?: number
        multiplicity?: number
        agentDiagramRef?: string | null
      }
      const bpmnSwimlaneData: BPMNSwimlaneProps = {
        ...baseData,
        ...(e.isAgentic !== undefined && { isAgentic: e.isAgentic }),
        // Legacy worker / manager / supervisor roles map to the current tokens.
        ...(e.role !== undefined && { role: migrateLegacyRole(e.role) }),
        ...(e.trustScore !== undefined && { trustScore: e.trustScore }),
        ...(e.multiplicity !== undefined && { multiplicity: e.multiplicity }),
        ...(e.agentDiagramRef !== undefined && {
          agentDiagramRef: e.agentDiagramRef,
        }),
      }
      return bpmnSwimlaneData
    }

    case "BPMNStartEvent": {
      const bpmnStartEventData: BPMNEventProps = {
        ...baseData,
        eventType: (element.eventType as BPMNEventProps["eventType"]) || "default",
      }
      return bpmnStartEventData
    }

    case "BPMNIntermediateEvent": {
      const bpmnIntermediateEventData: BPMNEventProps = {
        ...baseData,
        eventType: (element.eventType as BPMNEventProps["eventType"]) || "default",
      }
      return bpmnIntermediateEventData
    }

    case "BPMNEndEvent": {
      const bpmnEndEventData: BPMNEventProps = {
        ...baseData,
        eventType: (element.eventType as BPMNEventProps["eventType"]) || "default",
      }
      return bpmnEndEventData
    }

    case "ReachabilityGraphMarking": {
      const reachabilityData: ReachabilityGraphMarkingProps = {
        ...baseData,
        isInitialMarking: element.isInitialMarking || false,
      }
      return reachabilityData
    }

    /* ---------------------------------------------------------------- */
    /* StateMachineDiagram                                          */
    /* ---------------------------------------------------------------- */

    case "State": {
      // v3 `IUMLState` carries `stereotype` / `italic` / `underline`
      // verbatim plus `bodies: string[]` / `fallbackBodies: string[]`
      // arrays of child element ids (`UMLStateBody` /
      // `UMLStateFallbackBody`). v4 collapses those children onto the
      // parent's inline `bodies` / `fallbackBodies` arrays — same shape
      // as `AgentState`. Preserve original v3 element ids on each row
      // so the inverse migrator emits them back with stable ids.
      const e = element as {
        stereotype?: string | null
        italic?: boolean
        underline?: boolean
        bodies?: string[]
        fallbackBodies?: string[]
      }
      const v3RowToV4 = (row: V3UMLElement): StateBodyRow => ({
        id: row.id,
        ...(row.name && { name: row.name }),
        // Develop's `uml-state-body-update.tsx` styled each row with
        // fillColor / textColor — preserve them (mirrors the
        // AgentStateBody collapse below).
        ...((row.fillColor as string | undefined) && {
          fillColor: row.fillColor,
        }),
        ...((row.textColor as string | undefined) && {
          textColor: row.textColor,
        }),
      })
      const collectByOrder = (
        orderedIds: string[] | undefined,
        kind: "StateBody" | "StateFallbackBody",
        out: StateBodyRow[]
      ) => {
        const seen = new Set<string>()
        if (orderedIds) {
          orderedIds.forEach((id) => {
            const child = allElements[id]
            if (child && child.type === kind && child.owner === element.id) {
              out.push(v3RowToV4(child))
              seen.add(id)
            }
          })
        }
        v3ChildrenOf(element.id, allElements).forEach((child) => {
          if (child.type === kind && !seen.has(child.id)) {
            out.push(v3RowToV4(child))
          }
        })
      }
      const bodies: StateBodyRow[] = []
      const fallbackBodies: StateBodyRow[] = []
      collectByOrder(e.bodies, "StateBody", bodies)
      collectByOrder(e.fallbackBodies, "StateFallbackBody", fallbackBodies)

      const stateData: StateNodeProps = {
        ...baseData,
        ...(e.stereotype !== undefined && {
          stereotype: e.stereotype as string | null,
        }),
        ...(e.italic !== undefined && { italic: !!e.italic }),
        ...(e.underline !== undefined && { underline: !!e.underline }),
        ...(bodies.length > 0 && { bodies }),
        ...(fallbackBodies.length > 0 && { fallbackBodies }),
      }
      return stateData
    }

    case "StateBody":
    case "StateFallbackBody": {
      // Orphan path only — owned bodies are filtered out earlier and
      // folded onto the parent's inline `bodies` / `fallbackBodies`.
      // v3 parity: only `name` survives — no `kind`, no `code`.
      const data: StateBodyNodeProps = { ...baseData }
      return data
    }

    case "StateActionNode": {
      // v3 parity: only `name` survives on the action node.
      const actionData: StateActionNodeProps = { ...baseData }
      return actionData
    }

    case "StateObjectNode": {
      // Spec open question 4 resolution: `classId` is preserved on
      // `StateObjectNode` exactly like `ObjectName.classId`.
      const e = element as { classId?: string; className?: string }
      const objectData: StateObjectNodeProps = {
        ...baseData,
        ...(e.classId && { classId: e.classId }),
        ...(e.className && { className: e.className }),
      }
      return objectData
    }

    case "StateCodeBlock": {
      const e = element as { code?: string; language?: string }
      const codeBlockData: StateCodeBlockProps = {
        ...baseData,
        code: e.code ?? "",
        language: e.language ?? "python",
      }
      return codeBlockData
    }

    case "StateInitialNode":
    case "StateFinalNode":
    case "StateMergeNode":
    case "StateForkNode":
    case "StateForkNodeHorizontal": {
      const markerData: StateMarkerNodeProps = baseData
      return markerData
    }

    /* ---------------------------------------------------------------- */
    /* AgentDiagram                                                 */
    /* ---------------------------------------------------------------- */

    case "AgentState": {
      // v3 `AgentState` extends `IUMLState` with an additional
      // `replyType: string` (default `'text'`). Pass through `stereotype`
      // / `italic` / `underline` like `State`.
      //
      // Walk the v3 element table and fold every
      // `AgentStateBody` / `AgentStateFallbackBody` whose `owner` is
      // this state into the parent's `data.bodies` array. v3 stored a
      // `bodies: string[]` and `fallbackBodies: string[]` on the parent
      // pointing at child element ids; we honour that order if present
      // and fall back to insertion order. The original v3 element ids
      // are preserved on each row so the inverse migrator emits them
      // back with the same ids.
      const e = element as {
        stereotype?: string | null
        italic?: boolean
        underline?: boolean
        replyType?: string
        bodies?: string[]
        fallbackBodies?: string[]
        stateType?: string
        fallbackBodyEnabled?: boolean
        llm_name?: string
        max_steps?: number
        enable_task_planning?: boolean
        stream_steps?: boolean
        system_prompt?: string
        fallback_message?: string
        description?: string
      }
      const { mainRows, fallbackRows } = foldV3AgentBodies(
        element,
        allElements,
        e
      )
      return {
        ...baseData,
        replyType: e.replyType ?? "text",
        ...(e.stereotype !== undefined && { stereotype: e.stereotype }),
        ...(e.italic !== undefined && { italic: !!e.italic }),
        ...(e.underline !== undefined && { underline: !!e.underline }),
        // Develop `agent-state.ts` state-level fields. `stateType` /
        // `fallbackBodyEnabled` pass through; the reasoning-only fields
        // are spread-if-present (they only carry meaning when
        // `stateType === "reasoning"`, but a standard state may still
        // round-trip a stashed value).
        ...(e.stateType !== undefined && { stateType: e.stateType }),
        ...(e.fallbackBodyEnabled !== undefined && {
          fallbackBodyEnabled: !!e.fallbackBodyEnabled,
        }),
        ...(e.llm_name !== undefined && { llm_name: e.llm_name }),
        ...(e.max_steps !== undefined && { max_steps: e.max_steps }),
        ...(e.enable_task_planning !== undefined && {
          enable_task_planning: !!e.enable_task_planning,
        }),
        ...(e.stream_steps !== undefined && {
          stream_steps: !!e.stream_steps,
        }),
        ...(e.system_prompt !== undefined && {
          system_prompt: e.system_prompt,
        }),
        ...(e.fallback_message !== undefined && {
          fallback_message: e.fallback_message,
        }),
        ...(e.description !== undefined && { description: e.description }),
        ...(mainRows.length > 0 && { bodies: mainRows }),
        ...(fallbackRows.length > 0 && { fallbackBodies: fallbackRows }),
      }
    }

    case "AgentIntent": {
      // v3 `AgentIntent` extends `IUMLState` with `intent_description`.
      const e = element as {
        intent_description?: string
        stereotype?: string | null
        italic?: boolean
        underline?: boolean
      }
      return {
        ...baseData,
        ...(e.intent_description !== undefined && {
          intent_description: e.intent_description,
        }),
        ...(e.stereotype !== undefined && { stereotype: e.stereotype }),
        ...(e.italic !== undefined && { italic: !!e.italic }),
        ...(e.underline !== undefined && { underline: !!e.underline }),
      }
    }

    case "AgentIntentBody": {
      // v3 stored the training utterance verbatim on `name`.
      return baseData
    }

    case "AgentIntentDescription": {
      // v3 stored the description text on `name`.
      return baseData
    }

    case "AgentIntentObjectComponent": {
      const e = element as {
        entity?: string
        slot?: string
        value?: string
      }
      return {
        ...baseData,
        ...(e.entity !== undefined && { entity: e.entity }),
        ...(e.slot !== undefined && { slot: e.slot }),
        ...(e.value !== undefined && { value: e.value }),
      }
    }

    case "AgentRagElement": {
      // preserve BOTH `dbCustomName` and
      // `ragDatabaseName` verbatim. Display in the editor resolves
      // `dbCustomName ?? ragDatabaseName`; the BAF generator picks
      // based on `dbSelectionType`.
      const e = element as {
        ragDatabaseName?: string
        dbSelectionType?: string
        dbCustomName?: string
        dbQueryMode?: string
        dbOperation?: string
        dbSqlQuery?: string
        ragType?: string
        llm_name?: string
        llm_prompt?: string
        k?: number
        num_previous_messages?: number
        embedding_provider?: string
        embedding_base_url?: string
        embedding_model?: string
        use_hybrid_rag?: boolean
        bm25_weight?: number
      }
      return {
        ...baseData,
        // smart-gen embedding + hybrid RAG settings (70b3852d, 42bbd00c).
        ...(e.embedding_provider !== undefined && {
          embedding_provider: e.embedding_provider,
        }),
        ...(e.embedding_base_url !== undefined && {
          embedding_base_url: e.embedding_base_url,
        }),
        ...(e.embedding_model !== undefined && {
          embedding_model: e.embedding_model,
        }),
        ...(e.use_hybrid_rag !== undefined && {
          use_hybrid_rag: !!e.use_hybrid_rag,
        }),
        ...(e.bm25_weight !== undefined && { bm25_weight: e.bm25_weight }),
        ...(e.ragDatabaseName !== undefined && {
          ragDatabaseName: e.ragDatabaseName,
        }),
        ...(e.dbSelectionType !== undefined && {
          dbSelectionType: e.dbSelectionType,
        }),
        ...(e.dbCustomName !== undefined && { dbCustomName: e.dbCustomName }),
        ...(e.dbQueryMode !== undefined && { dbQueryMode: e.dbQueryMode }),
        ...(e.dbOperation !== undefined && { dbOperation: e.dbOperation }),
        ...(e.dbSqlQuery !== undefined && { dbSqlQuery: e.dbSqlQuery }),
        ...(e.ragType !== undefined && { ragType: e.ragType }),
        // Registered LLM reference (multi-LLM wave); empty = default.
        ...(e.llm_name !== undefined && { llm_name: e.llm_name }),
        // Develop `agent-rag-element.ts` fields.
        ...(e.llm_prompt !== undefined && { llm_prompt: e.llm_prompt }),
        ...(e.k !== undefined && { k: e.k }),
        ...(e.num_previous_messages !== undefined && {
          num_previous_messages: e.num_previous_messages,
        }),
      }
    }

    case "AgentLLM": {
      // Data-only LLM definition. Develop `agent-llm.ts` deserialize
      // defaults: provider 'openai', parameters {}, 1 previous
      // message, empty global context.
      const e = element as {
        provider?: string
        parameters?: Record<string, unknown>
        num_previous_messages?: number
        global_context?: string | null
      }
      return {
        ...baseData,
        // Keep every provider this build accepts (incl. the 11 providers
        // added after the first four); unknown input falls back to openai.
        provider: canonicalizeAgentLLMProvider(e.provider),
        parameters:
          e.parameters && typeof e.parameters === "object" && !Array.isArray(e.parameters)
            ? e.parameters
            : {},
        num_previous_messages:
          typeof e.num_previous_messages === "number"
            ? e.num_previous_messages
            : 1,
        global_context: e.global_context == null ? "" : String(e.global_context),
      }
    }

    case "AgentReasoningState": {
      // LEGACY FOLD: pre-fold diagrams stored reasoning states as a
      // standalone `AgentReasoningState` element. Develop folded them
      // into `AgentState` with `stateType: "reasoning"`. The type map
      // above already maps this v3 type onto the `AgentState` v4 node
      // type; here we seed `stateType: "reasoning"` + the reasoning
      // fields (develop `agent-state.ts` deserialize defaults: llm_name
      // '', max_steps 8, planning + streaming true, empty prompt /
      // fallback message) so old saves keep working.
      const e = element as {
        bodies?: string[]
        fallbackBodies?: string[]
        llm_name?: string
        max_steps?: number
        enable_task_planning?: boolean
        stream_steps?: boolean
        system_prompt?: string | null
        fallback_message?: string | null
      }
      // Body rows owned by a reasoning state are collapsed by the node
      // filter (they have no node of their own), so carry them here.
      const { mainRows, fallbackRows } = foldV3AgentBodies(
        element,
        allElements,
        e
      )
      return {
        ...baseData,
        stateType: "reasoning",
        llm_name: e.llm_name || "",
        max_steps: e.max_steps !== undefined ? e.max_steps : 8,
        enable_task_planning:
          e.enable_task_planning !== undefined
            ? !!e.enable_task_planning
            : true,
        stream_steps: e.stream_steps !== undefined ? !!e.stream_steps : true,
        system_prompt: e.system_prompt || "",
        fallback_message: e.fallback_message || "",
        ...(mainRows.length > 0 && { bodies: mainRows }),
        ...(fallbackRows.length > 0 && { fallbackBodies: fallbackRows }),
      }
    }

    case "AgentTool": {
      // Develop `agent-tool.ts` deserialize defaults: empty
      // description / code.
      const e = element as { description?: string; code?: string }
      return {
        ...baseData,
        description: e.description || "",
        code: e.code || "",
      }
    }

    case "AgentSkill": {
      // Develop `agent-skill.ts` deserialize defaults: empty
      // content / description.
      const e = element as { content?: string; description?: string }
      return {
        ...baseData,
        content: e.content || "",
        description: e.description || "",
      }
    }

    case "AgentWorkspace": {
      // Develop `agent-workspace.ts` deserialize defaults:
      // writable true, max_read_bytes 200000.
      const e = element as {
        path?: string
        description?: string
        writable?: boolean
        max_read_bytes?: number
      }
      return {
        ...baseData,
        path: e.path || "",
        description: e.description || "",
        writable: e.writable !== undefined ? !!e.writable : true,
        max_read_bytes:
          e.max_read_bytes !== undefined ? e.max_read_bytes : 200000,
      }
    }

    /* ---------------------------------------------------------------- */
    /* UserDiagram                                                  */
    /* ---------------------------------------------------------------- */

    case "UserModelName": {
      // Spec open question #1: preserve `classId` / `className` for
      // parity with `ObjectName.classId`. Collapse `UserModelAttribute`
      // children onto `data.attributes` (like ObjectAttribute does).
      const attributes: Array<{
        id: string
        name: string
        attributeType?: string
        defaultValue?: unknown
        attributeOperator?: "<" | "<=" | "==" | ">=" | ">"
        attributeId?: string
        value?: unknown
        personalization?: unknown
        fillColor?: string
        textColor?: string
      }> = []
      v3ChildrenOf(element.id, allElements).forEach((childElement) => {
        if (childElement.type === "UserModelAttribute") {
          const c = childElement as V3UMLElement & {
            attributeType?: string
            defaultValue?: unknown
            attributeOperator?: "<" | "<=" | "==" | ">=" | ">"
            attributeId?: string
            value?: unknown
            personalization?: unknown
          }
          // Synthesize `attributeOperator` from the name
          // when the v3 fixture only embeds the comparator in the row's
          // `name` (`"age >= 18"` rather than as a separate field).
          // Mirrors v3's `extractComparatorFromName` at
          // `uml-user-model-attribute.ts:27-33`. When both are present
          // the explicit field wins (matching v3's `deserialize` order
          // at `uml-user-model-attribute.ts:73-77`).
          const synthesizedOperator =
            c.attributeOperator ??
            extractAttributeOperatorFromName(c.name)
          attributes.push({
            id: c.id,
            name: c.name,
            ...(c.attributeType !== undefined && {
              attributeType: c.attributeType,
            }),
            ...(c.defaultValue !== undefined && {
              defaultValue: c.defaultValue,
            }),
            ...(synthesizedOperator !== undefined && {
              attributeOperator: synthesizedOperator,
            }),
            ...(c.attributeId !== undefined && { attributeId: c.attributeId }),
            ...(c.value !== undefined && { value: c.value }),
            ...(c.personalization !== undefined && {
              personalization: c.personalization,
            }),
            ...(c.fillColor && { fillColor: c.fillColor }),
            ...(c.textColor && { textColor: c.textColor }),
          })
        }
      })
      const e = element as {
        classId?: string
        className?: string
        description?: string
        icon?: string
        view?: "icon" | "attributes"
        displayLabel?: string
        personalization?: unknown
      }
      return {
        ...baseData,
        attributes,
        ...(e.classId && { classId: e.classId }),
        ...(e.className && { className: e.className }),
        ...(e.description && { description: e.description }),
        ...(e.displayLabel && { displayLabel: e.displayLabel }),
        ...(e.personalization !== undefined && {
          personalization: e.personalization,
        }),
        ...(() => {
          const iconChild = v3ChildrenOf(element.id, allElements).find(
            (c) => c.type === "UserModelIcon"
          ) as { icon?: string } | undefined
          // v3 `UMLUserModelName.serialize` stores the icon CHILD's id in
          // `icon`; the SVG body lives on the UserModelIcon child (same as
          // ObjectName). Only accept an inline `icon` that is SVG markup.
          if (iconChild?.icon) return { icon: iconChild.icon }
          if (e.icon && e.icon.trim().startsWith("<")) return { icon: e.icon }
          return {}
        })(),
        // Icon vs table follows the global `showIconView` setting (v3
        // parity); an explicit stored `view` is preserved for round-trips.
        ...(e.view && { view: e.view }),
      }
    }

    case "UserModelAttribute": {
      // Standalone (unowned) UserModelAttribute — rare; the migrator
      // collapses owned ones onto the parent. Preserve all fields.
      const e = element as {
        attributeType?: string
        defaultValue?: unknown
        attributeOperator?: "<" | "<=" | "==" | ">=" | ">"
        attributeId?: string
        value?: unknown
        personalization?: unknown
      }
      // (also applies to unowned rows): synthesize the
      // comparator from `name` when not stored explicitly.
      const synthesized =
        e.attributeOperator ?? extractAttributeOperatorFromName(element.name)
      return {
        ...baseData,
        ...(e.attributeType !== undefined && {
          attributeType: e.attributeType,
        }),
        ...(e.defaultValue !== undefined && {
          defaultValue: e.defaultValue,
        }),
        ...(synthesized !== undefined && {
          attributeOperator: synthesized,
        }),
        // Same fields as the owned path (collapsed onto the parent).
        ...(e.attributeId !== undefined && { attributeId: e.attributeId }),
        ...(e.value !== undefined && { value: e.value }),
        ...(e.personalization !== undefined && {
          personalization: e.personalization,
        }),
      }
    }

    case "UserModelIcon": {
      const e = element as { icon?: string }
      return {
        ...baseData,
        ...(e.icon !== undefined && { icon: e.icon }),
      }
    }

    /* ---------------------------------------------------------------- */
    /* NNDiagram                                                    */
    /* ---------------------------------------------------------------- */

    case "Conv1DLayer":
    case "Conv2DLayer":
    case "Conv3DLayer":
    case "PoolingLayer":
    case "RNNLayer":
    case "LSTMLayer":
    case "GRULayer":
    case "LinearLayer":
    case "FlattenLayer":
    case "EmbeddingLayer":
    case "DropoutLayer":
    case "LayerNormalizationLayer":
    case "BatchNormalizationLayer":
    case "TensorOp":
    case "Configuration":
    case "TrainingDataset":
    case "TestDataset": {
      // Walk the v3 element table for every child whose `owner === layerId`
      // and whose `type` maps to a v4 attribute slug; aggregate into a
      // flat `attributes` dict. slugs that collide
      // across layer kinds (`dimension` on Pooling vs BatchNorm) are
      // emitted in qualified form (`pooling.dimension` /
      // `batch_normalization.dimension`).
      const attributes = collapseV3LayerAttributes(
        element.id,
        element.type,
        allElements
      )
      // The v3 `Name*Attribute*` element holds the layer's instance
      // name (`conv1d_layer`, `l1`, …); the v3 layer element's own
      // `name` is only the palette label (`Conv1D Layer`). Prefer the
      // attribute, fall back to the layer name, and keep both in sync:
      // `data.name` is what the canvas shows, `attributes.name` is what
      // the backend reads (`nn_diagram_processor.py`).
      const nameFromAttr = attributes["name"]
      if (typeof nameFromAttr === "string" && nameFromAttr.trim() !== "") {
        ;(baseData as { name: string }).name = nameFromAttr
      } else if (element.name && element.name.trim() !== "") {
        attributes["name"] = element.name
      }
      const e = element as {
        description?: string
        assessmentNote?: string
      }
      return {
        ...baseData,
        attributes,
        ...(e.description && { description: e.description }),
        ...(e.assessmentNote && { assessmentNote: e.assessmentNote }),
      }
    }

    case "NNContainer": {
      // Container retains name + optional entry-layer reference. v3
      // names this field variously (`entryLayer`, `inputLayer`); we
      // accept either and emit `entryLayerId` on v4.
      const e = element as {
        entryLayer?: string
        inputLayer?: string
        entryLayerId?: string
        description?: string
        input_var?: string
        return_vars?: string | string[]
      }
      const entryLayerId = e.entryLayerId ?? e.entryLayer ?? e.inputLayer
      // Forward signature (smart-gen fd3e904f): v3 stored `return_vars`
      // as the comma-separated text the user typed; v4 keeps a list.
      const returnVars = Array.isArray(e.return_vars)
        ? e.return_vars.map((v) => String(v).trim()).filter(Boolean)
        : typeof e.return_vars === "string"
          ? e.return_vars.split(",").map((v) => v.trim()).filter(Boolean)
          : []
      return {
        ...baseData,
        ...(entryLayerId && { entryLayerId }),
        ...(e.description && { description: e.description }),
        ...(e.input_var && { input_var: e.input_var }),
        ...(returnVars.length > 0 && { return_vars: returnVars }),
      }
    }

    case "NNReference": {
      // V3's `NNReference` carries the referenced NN on the legacy
      // `referencedNN` slot which holds the container NAME (see
      // `v3 source: nn-reference.ts`). v4 stores the
      // container ID. Convert by looking the container up by name in
      // the element table. When the name resolves we emit a stable
      // id; when it doesn't (orphaned reference) we fall back to the
      // raw string so the backend can still re-interpret it
      // defensively.
      const e = element as {
        referenceTarget?: string
        target?: string
        referencedId?: string
        referencedNN?: string
      }
      let referenceTarget =
        e.referenceTarget ?? e.target ?? e.referencedId
      if (!referenceTarget && e.referencedNN) {
        const byName = Object.values(allElements).find(
          (el) => el.type === "NNContainer" && el.name === e.referencedNN
        )
        referenceTarget = byName?.id ?? e.referencedNN
      }
      return {
        ...baseData,
        ...(referenceTarget && { referenceTarget }),
      }
    }

    // Subprocess / Transaction carry the collapse/expand flag; it was
    // silently dropped before (fell into the generic base-data bucket).
    case "BPMNSubprocess":
    case "BPMNTransaction": {
      const e = element as { isExpanded?: boolean }
      return { ...baseData, isExpanded: e.isExpanded ?? false }
    }

    // Call Activity carries the referenced element id.
    case "BPMNCallActivity": {
      const e = element as { calledElement?: string }
      return { ...baseData, calledElement: e.calledElement ?? "" }
    }

    // For other BPMN elements that just need base data
    case "BPMNAnnotation":
    case "BPMNDataObject":
    case "BPMNDataStore":
    case "BPMNPool":
    case "BPMNGroup":
      return baseData

    default:
      // For all other node types, return base data
      return baseData
  }
}
/**
 * Convert V3 messages format to V4 MessageData array
 */
export function convertV3MessagesToV4(
  messages: V3Messages | MessageData[] | undefined
): MessageData[] {
  if (!messages) {
    return []
  }

  // If already V4 format (array), return as is
  if (Array.isArray(messages)) {
    return messages as MessageData[]
  }

  // If V3 format (object with IDs), convert to array
  if (typeof messages === "object" && messages !== null) {
    return Object.values(messages).map((message: V3Message) => ({
      text: message.name,
      direction: message.direction === "source" ? "target" : "source",
      id: message.id,
    }))
  }

  return []
}

/**
 * Convert v3 element to v4 node
 */
function convertV3ElementToV4Node(
  element: V3UMLElement,
  allElements: Record<string, V3UMLElement>
): BesserNode {
  const nodeType = convertV3NodeTypeToV4(element.type)
  const bounds = v3Bounds(element)
  let position = { x: bounds.x, y: bounds.y }
  if (element.owner) {
    const parent = allElements[element.owner]
    if (parent) {
      position = calculateRelativePosition(element, parent)
    }
  }

  const data = convertV3NodeDataToV4(element, allElements)
  const normalizedGeometry = normalizeImportedInterfaceGeometry(
    nodeType,
    position,
    bounds.width,
    bounds.height
  )

  const baseNode: BesserNode = {
    id: element.id,
    type: nodeType as BesserNode["type"],
    position: normalizedGeometry.position,
    width: normalizedGeometry.width,
    height: normalizedGeometry.height,
    measured: {
      width: normalizedGeometry.width,
      height: normalizedGeometry.height,
    },
    data,
    ...(element.owner && { parentId: element.owner }),
  }

  return baseNode
}

/**
 * AgentStateTransition data lifter.
 *
 * Collapses the 5 legacy v3 transition shapes into the canonical v4
 * `AgentStateTransitionData` (per `docs/source/migrations/uml-v4-shape.md`
 * "Legacy AgentStateTransition shapes"):
 *
 *   1. Canonical predefined: `{transitionType: 'predefined', predefined: {...}}`
 *   2. Canonical custom:     `{transitionType: 'custom', custom: {...}}`
 *   3. Legacy flat predefined: `{predefinedType, variable, operator, targetValue}`
 *      (and the file-received variant `{predefinedType, fileType}`)
 *   4. Legacy flat custom: `{condition: 'custom_transition', customEvent, customConditions}`
 *   5. Legacy nested: `{conditionValue: { events, conditions }}`
 *
 * Detection priority cascade (per the brief):
 *   - `transitionType === 'custom'` → custom
 *   - `condition === 'custom_transition'` → custom
 *   - non-empty `custom.event` || `custom.condition` → custom
 *   - nested `conditionValue.events` || `conditionValue.conditions` → custom
 *   - otherwise → predefined with `predefinedType` resolved from
 *     `predefined.predefinedType ?? predefinedType ?? legacy condition`.
 *
 * Returns the `data` patch fragment (empty for non-agent edges so the
 * caller can spread it unconditionally). Also stamps `legacyShape` (1-5)
 * + the original `legacy` bag for round-trip preservation.
 */
export function liftAgentTransitionDataToV4(
  relationship: V3UMLRelationship
): Record<string, unknown> {
  if (relationship.type !== "AgentStateTransition") return {}

  const r = relationship as V3UMLRelationship & {
    transitionType?: "predefined" | "custom"
    predefinedType?: string
    intentName?: string
    variable?: string
    operator?: string
    targetValue?: string
    fileType?: string
    event?: string
    customEvent?: string
    customConditions?: string[]
    conditions?: string[]
    condition?: string | string[]
    conditionValue?:
      | string
      | { variable?: string; operator?: string; targetValue?: string }
      | { events?: string[]; conditions?: string[] }
    predefined?: {
      predefinedType?: string
      intentName?: string
      fileType?: string
      formGuiId?: string
      conditionValue?:
        | string
        | { variable?: string; operator?: string; targetValue?: string }
    }
    custom?: {
      event?: string
      condition?: string[]
      guiEventGuiId?: string
    }
    params?: Record<string, unknown>
    // smart-gen GUI transitions (flat legacy spellings).
    formGuiId?: string
    guiEventGuiId?: string
  }

  const legacyConditionStr =
    typeof r.condition === "string" ? r.condition : undefined
  const legacyConditionArr = Array.isArray(r.condition) ? r.condition : undefined
  const nested = r.conditionValue as
    | { events?: string[]; conditions?: string[] }
    | undefined
  const hasNestedEventsConditions =
    !!nested &&
    typeof nested === "object" &&
    nested !== null &&
    ("events" in nested || "conditions" in nested) &&
    !("variable" in nested) &&
    !("operator" in nested)

  const hasExplicitCustomBag =
    !!r.custom &&
    ((typeof r.custom.event === "string" && r.custom.event !== "None") ||
      (Array.isArray(r.custom.condition) && r.custom.condition.length > 0))

  // Detect legacy shape for round-trip preservation.
  let legacyShape: 1 | 2 | 3 | 4 | 5 | undefined
  if (
    r.transitionType &&
    (r.predefined?.predefinedType !== undefined ||
      r.custom?.event !== undefined ||
      r.custom?.condition !== undefined)
  ) {
    legacyShape = r.transitionType === "custom" ? 2 : 1
  } else if (legacyConditionStr === "custom_transition") {
    legacyShape = 4
  } else if (hasNestedEventsConditions) {
    legacyShape = 5
  } else if (
    r.predefinedType !== undefined &&
    (r.variable !== undefined ||
      r.operator !== undefined ||
      r.targetValue !== undefined ||
      r.fileType !== undefined)
  ) {
    legacyShape = 3
  } else if (r.transitionType !== undefined) {
    // Brief's shape #5 — `transitionType` already present without
    // structured `predefined`/`custom`. (The brief calls this shape #5;
    // the spec doc reuses #5 for the nested events/conditions shape —
    // both legitimately collapse to the same canonical custom form.)
    legacyShape = 5
  }

  // Compute the `transitionType` per priority cascade.
  const isCustom =
    r.transitionType === "custom" ||
    legacyConditionStr === "custom_transition" ||
    hasExplicitCustomBag ||
    hasNestedEventsConditions ||
    r.customEvent !== undefined ||
    (Array.isArray(r.customConditions) && r.customConditions.length > 0)

  if (isCustom) {
    // Resolve event + conditions from the various legacy locations.
    const event: string =
      r.custom?.event ||
      r.event ||
      r.customEvent ||
      (hasNestedEventsConditions && nested?.events && nested.events.length > 0
        ? nested.events[0]!
        : "WildcardEvent")

    let condition: string[] = []
    if (Array.isArray(r.custom?.condition) && r.custom.condition.length > 0) {
      condition = r.custom.condition
    } else if (Array.isArray(r.conditions) && r.conditions.length > 0) {
      condition = r.conditions
    } else if (legacyConditionArr) {
      condition = legacyConditionArr
    } else if (
      Array.isArray(r.customConditions) &&
      r.customConditions.length > 0
    ) {
      condition = r.customConditions
    } else if (hasNestedEventsConditions && nested?.conditions) {
      condition = nested.conditions
    }

    const guiEventGuiId = r.custom?.guiEventGuiId ?? r.guiEventGuiId
    return {
      transitionType: "custom" as const,
      custom: {
        event,
        condition,
        ...(event === "GUIEvent" &&
          guiEventGuiId && { guiEventGuiId }),
      },
      ...(legacyShape !== undefined && { legacyShape }),
      legacy: {
        ...(r.transitionType !== undefined && { transitionType: r.transitionType }),
        ...(r.predefined && { predefined: r.predefined }),
        ...(r.custom && { custom: r.custom }),
        ...(r.predefinedType !== undefined && {
          predefinedType: r.predefinedType,
        }),
        ...(r.condition !== undefined && { condition: r.condition }),
        ...(r.conditionValue !== undefined && {
          conditionValue: r.conditionValue,
        }),
        ...(r.event !== undefined && { event: r.event }),
        ...(r.customEvent !== undefined && { customEvent: r.customEvent }),
        ...(r.customConditions !== undefined && {
          customConditions: r.customConditions,
        }),
      },
    }
  }

  // Predefined branch.
  const predefinedType =
    r.predefined?.predefinedType ||
    r.predefinedType ||
    legacyConditionStr ||
    "when_intent_matched"
  const predefined: {
    predefinedType: string
    intentName?: string
    fileType?: string
    formGuiId?: string
    conditionValue?:
      | string
      | { variable?: string; operator?: string; targetValue?: string }
  } = { predefinedType }

  if (predefinedType === "when_intent_matched") {
    predefined.intentName =
      r.predefined?.intentName ??
      r.intentName ??
      (typeof r.predefined?.conditionValue === "string"
        ? r.predefined.conditionValue
        : typeof r.conditionValue === "string"
          ? r.conditionValue
          : "")
  } else if (predefinedType === "when_file_received") {
    predefined.fileType =
      r.predefined?.fileType ??
      r.fileType ??
      (typeof r.predefined?.conditionValue === "string"
        ? r.predefined.conditionValue
        : typeof r.conditionValue === "string"
          ? r.conditionValue
          : "")
  } else if (predefinedType === "when_form_submitted") {
    // smart-gen: optional target form (`gui_id` of an AgentGUI with
    // is_form); empty = any form submission.
    const formGuiId = r.predefined?.formGuiId ?? r.formGuiId
    if (formGuiId) predefined.formGuiId = formGuiId
  } else if (predefinedType === "when_variable_operation_matched") {
    // Prefer the structured form on `predefined.conditionValue`, else
    // fall back to flat fields, else the top-level `conditionValue`.
    const cv = r.predefined?.conditionValue
    if (
      typeof cv === "object" &&
      cv !== null &&
      "variable" in cv &&
      "operator" in cv &&
      "targetValue" in cv
    ) {
      predefined.conditionValue = {
        variable: (cv as { variable?: string }).variable ?? "",
        operator: (cv as { operator?: string }).operator ?? "",
        targetValue: (cv as { targetValue?: string }).targetValue ?? "",
      }
    } else if (
      r.variable !== undefined ||
      r.operator !== undefined ||
      r.targetValue !== undefined
    ) {
      predefined.conditionValue = {
        variable: r.variable ?? "",
        operator: r.operator ?? "",
        targetValue: r.targetValue ?? "",
      }
    } else if (
      typeof r.conditionValue === "object" &&
      r.conditionValue !== null &&
      "variable" in r.conditionValue
    ) {
      predefined.conditionValue = {
        variable:
          (r.conditionValue as { variable?: string }).variable ?? "",
        operator:
          (r.conditionValue as { operator?: string }).operator ?? "",
        targetValue:
          (r.conditionValue as { targetValue?: string }).targetValue ?? "",
      }
    }
  } else {
    // Plain conditionValue (string), e.g. `when_no_intent_matched` =>
    // empty string.
    if (typeof r.predefined?.conditionValue === "string") {
      predefined.conditionValue = r.predefined.conditionValue
    } else if (typeof r.conditionValue === "string") {
      predefined.conditionValue = r.conditionValue
    }
  }

  return {
    transitionType: "predefined" as const,
    predefined,
    ...(legacyShape !== undefined && { legacyShape }),
    legacy: {
      ...(r.transitionType !== undefined && { transitionType: r.transitionType }),
      ...(r.predefined && { predefined: r.predefined }),
      ...(r.custom && { custom: r.custom }),
      ...(r.predefinedType !== undefined && {
        predefinedType: r.predefinedType,
      }),
      ...(r.condition !== undefined && { condition: r.condition }),
      ...(r.conditionValue !== undefined && {
        conditionValue: r.conditionValue,
      }),
      ...(r.intentName !== undefined && { intentName: r.intentName }),
      ...(r.variable !== undefined && { variable: r.variable }),
      ...(r.operator !== undefined && { operator: r.operator }),
      ...(r.targetValue !== undefined && { targetValue: r.targetValue }),
      ...(r.fileType !== undefined && { fileType: r.fileType }),
    },
  }
}

/**
 * Convert v3 relationship to v4 edge
 */
function convertV3RelationshipToV4Edge(
  relationship: V3UMLRelationship
): BesserEdge {
  // Class associations: v3 per-end `source.navigable` / `target.navigable`
  // (and the legacy ClassUnidirectional type) lift to a ClassBidirectional
  // edge with explicit `data.sourceNavigable` / `data.targetNavigable`.
  const navigabilityLift = supportsNavigability(relationship.type)
    ? liftV3AssociationNavigability(relationship)
    : undefined
  const edgeType = convertV3EdgeTypeToV4(
    navigabilityLift?.type ?? relationship.type,
    relationship.flowType
  )
  let points: IPoint[] = []
  if (relationship.path && relationship.path.length > 0) {
    const origin = v3Bounds(relationship)
    points = relationship.path.map((point) => ({
      x: point.x + origin.x,
      y: point.y + origin.y,
    }))
  }

  // StateTransition carries `params` + `guard` alongside the generic
  // edge data. v3 (develop `uml-state-transition.ts`) persisted params
  // as a `{[id]: string}` dict and serialized it as
  // `undefined | string | string[]` (richest form per arity); the dict
  // was a React-keying artifact. v4 canonicalizes `params` to an
  // **ordered string array**:
  //   - wire string  → one-element array (never split on commas — a
  //     single v3 param like `"{60}"` may legally contain them),
  //   - wire array   → kept (non-string entries dropped),
  //   - wire dict    → values in key order (develop's popup ordering).
  // `guard` stays a plain string.
  //
  // ObjectLink carries `associationId` at the v3 relationship root
  // level (see `v3 source: uml-object-link.ts:9`). Pull it
  // through to the v4 edge `data` so the bridge-driven picker in
  // `ObjectLinkEditPanel` can author and round-trip the link to a
  // ClassDiagram association id.
  const r = relationship as V3UMLRelationship & {
    params?: string | string[] | { [id: string]: string }
    guard?: string
    associationId?: string
    stereotype?: string
    interfaceBinding?: { required: string; provided: string }
    collaborationDirection?: "directed" | "reciprocal"
  }
  let normalizedParams: string[] | undefined
  if (relationship.type === "StateTransition") {
    if (typeof r.params === "string") {
      if (r.params.length > 0) normalizedParams = [r.params]
    } else if (Array.isArray(r.params)) {
      const values = r.params.filter((p): p is string => typeof p === "string")
      if (values.length > 0) normalizedParams = values
    } else if (r.params && typeof r.params === "object") {
      const dict = r.params
      const values = Object.keys(dict)
        .sort()
        .map((k) => dict[k])
        .filter((v): v is string => typeof v === "string" && v.length > 0)
      if (values.length > 0) normalizedParams = values
    }
  }

  const edge: BesserEdge = {
    id: relationship.id,
    source: relationship.source.element,
    target: relationship.target.element,
    type: edgeType as BesserEdge["type"],
    sourceHandle: convertV3HandleToV4(relationship.source.direction || ""),
    targetHandle: convertV3HandleToV4(relationship.target.direction || ""),
    data: {
      label: relationship.name || "",
      // Hoist `name` so the StateMachineDiagramEdge label-formatter
      // (`name [guard]`) can read a single field; keeps parity with v3.
      ...(relationship.name && { name: relationship.name }),
      sourceMultiplicity: relationship.source.multiplicity || "",
      targetMultiplicity: relationship.target.multiplicity || "",
      sourceRole: relationship.source.role || "",
      targetRole: relationship.target.role || "",
      ...(navigabilityLift?.data ?? {}),
      isManuallyLayouted: relationship.isManuallyLayouted || false,
      messages: convertV3MessagesToV4(relationship.messages),
      // Preserve flowType for BPMN edges
      ...(relationship.flowType && { flowType: relationship.flowType }),
      // BPMN default (gateway/activity "otherwise") sequence flow — v3
      // `BPMNFlow.isDefault` → v4 `edge.data.isDefault` (spec: BPMN §,
      // `BPMNSequenceFlow` only; the backend processor validates the
      // source and downgrades illegal flags with a warning).
      ...(relationship.type === "BPMNFlow" &&
        (relationship as { isDefault?: unknown }).isDefault === true && {
          isDefault: true,
        }),
      ...(relationship.type === "BPMNFlow" &&
        pickBpmnFlowAgentic(
          relationship as unknown as Record<string, unknown>
        )),
      ...((relationship.type === "ComponentDependency" ||
        relationship.type === "DeploymentAssociation") &&
        r.stereotype !== undefined && {
          // Older agents appended `{permission: ...}` to a dependency; it is not B-UML.
          stereotype:
            relationship.type === "ComponentDependency"
              ? r.stereotype.replace(/\s*\{permission:[^}]*\}/gi, "")
              : r.stereotype,
        }),
      ...(relationship.type === "ComponentDependency" &&
        r.interfaceBinding && { interfaceBinding: r.interfaceBinding }),
      ...(relationship.type === "ComponentDependency" &&
        r.collaborationDirection && {
          collaborationDirection: r.collaborationDirection,
        }),
      // StateTransition-specific data — v3 parity: `name` + `params`
      // (ordered string array) + optional `guard`. No `code`, no
      // `eventName`.
      ...(normalizedParams !== undefined &&
        normalizedParams.length > 0 && { params: normalizedParams }),
      ...(r.guard && { guard: r.guard }),
      // ObjectLink-only field. Living on the same generic edge
      // data shape is fine because the v3 source-of-truth puts it at
      // the relationship root, alongside `name` / `path`. Other edge
      // types simply don't carry it.
      ...(r.associationId && { associationId: r.associationId }),

      // AgentStateTransition canonical data — collapsed from the
      // five legacy v3 shapes (see `liftAgentTransitionDataToV4` and
      // `uml-v4-shape.md` "Legacy AgentStateTransition shapes" §). The
      // lifter is a no-op (returns `{}`) for any other edge type.
      ...liftAgentTransitionDataToV4(relationship),
      // Visual properties
      ...(relationship.fillColor && { fillColor: relationship.fillColor }),
      ...(relationship.strokeColor && {
        strokeColor: relationship.strokeColor,
      }),
      ...(relationship.textColor && { textColor: relationship.textColor }),
      ...(relationship.highlight && { highlight: relationship.highlight }),
      ...(relationship.assessmentNote && {
        assessmentNote: relationship.assessmentNote,
      }),
      points: points,
    },
  }

  return edge
}

/**
 * develop resolved each object's class through the diagram's embedded
 * `referenceDiagramData` (by `classId`), which v4 does not keep. Copy the
 * referenced class name onto `data.className` so the class survives.
 */
function liftObjectClassNamesFromReference(
  model: V3UMLModel,
  nodes: BesserNode[]
): void {
  const reference = (
    model as { referenceDiagramData?: { elements?: unknown } }
  ).referenceDiagramData
  const classes = reference?.elements
  if (!classes || typeof classes !== "object") return
  for (const node of nodes) {
    if (node.type !== "objectName") continue
    const data = node.data as { classId?: string; className?: string }
    const name = data.classId
      ? (classes as Record<string, { name?: unknown }>)[data.classId]?.name
      : undefined
    if (typeof name === "string" && name) data.className = name
  }
}

/**
 * Convert V3 assessment to V4 assessment
 */
function convertV3AssessmentToV4(v3Assessment: V3Assessment): Assessment {
  return {
    modelElementId: v3Assessment.modelElementId,
    elementType: v3Assessment.elementType,
    score: v3Assessment.score,
    ...(v3Assessment.feedback && { feedback: v3Assessment.feedback }),
    ...(v3Assessment.dropInfo && { dropInfo: v3Assessment.dropInfo }),
    ...(v3Assessment.label && { label: v3Assessment.label }),
    ...(v3Assessment.labelColor && { labelColor: v3Assessment.labelColor }),
    ...(v3Assessment.correctionStatus && {
      correctionStatus: v3Assessment.correctionStatus,
    }),
  }
}

/**
 * Main conversion function from v3 to v4 format
 */
/**
 * Collect the agent components of a v3 AgentDiagram model: component-typed
 * `elements`, legacy `agentComponents`, and `components` (highest priority).
 * Entries are copied verbatim minus `bounds`. An intent's
 * `AgentIntentDescription` child (legacy canvas intent) is folded onto
 * `intent_description` when the intent has none. Returns `undefined` for
 * non-agent models and agent models without any component.
 */
function extractV3AgentComponents(
  model: V3UMLModel
): Record<string, UMLModelComponent> | undefined {
  if ((model.type as string) !== "AgentDiagram") return undefined
  const raw = model as V3UMLModel & {
    components?: Record<string, Record<string, unknown>>
    agentComponents?: Record<string, Record<string, unknown>>
  }
  const components: Record<string, UMLModelComponent> = {}
  const strip = (entry: Record<string, unknown>, id: string) => {
    const { bounds: _bounds, ...rest } = entry
    return { ...rest, id } as UMLModelComponent
  }
  const elements = (model.elements ?? {}) as Record<string, V3UMLElement>
  for (const [elementId, element] of Object.entries(elements)) {
    if (!isAgentComponentType(element?.type)) continue
    components[elementId] = strip(
      element as unknown as Record<string, unknown>,
      elementId
    )
  }
  for (const source of [raw.agentComponents, raw.components]) {
    if (!source || typeof source !== "object") continue
    for (const [entryId, entry] of Object.entries(source)) {
      if (entry && typeof entry === "object") {
        components[entryId] = strip(entry, entryId)
      }
    }
  }
  if (Object.keys(components).length === 0) return undefined
  // Legacy canvas intents: fold an AgentIntentDescription child onto the
  // component and make sure `bodies` lists the owned training sentences.
  for (const component of Object.values(components)) {
    if (component.type !== "AgentIntent") continue
    const owned = v3ChildrenOf(component.id, elements)
    const description = owned.find(
      (child) => child.type === "AgentIntentDescription"
    )
    if (!component.intent_description && description?.name) {
      component.intent_description = description.name
    }
    if (!Array.isArray(component.bodies)) {
      component.bodies = Array.isArray(component.ownedElements)
        ? component.ownedElements
        : owned
            .filter((child) => child.type === "AgentIntentBody")
            .map((child) => child.id)
    }
    if (component.intent_description === undefined) {
      component.intent_description = ""
    }
    // Entity-slot rows of a legacy canvas intent follow it verbatim so
    // they are not lost (no editor surface; round-trip only).
    for (const child of owned) {
      if (child.type === "AgentIntentObjectComponent" && !components[child.id]) {
        components[child.id] = strip(
          child as unknown as Record<string, unknown>,
          child.id
        )
      }
    }
  }
  return components
}

export type V3ConversionOptions = {
  /** Diagram type the caller expects; fills a missing `type`, a different one throws. */
  expectedType?: string
  /** Receives one message per skipped or repaired entry. Without it they are logged. */
  warnings?: string[]
}

/** Element fields that hold ordered child ids. */
const CHILD_ID_LISTS = ["attributes", "methods", "bodies", "fallbackBodies"] as const

/**
 * Drop the entries a v3 table can hold that no converter step can read
 * (null rows, rows without a `type`, relationships without both ends, null
 * path points), turn non-string names into strings and settle the model
 * type, so one bad row does not fail the whole diagram.
 */
function sanitizeV3Model(
  raw: V3UMLModel,
  options: V3ConversionOptions
): V3UMLModel {
  const warn = (message: string) => {
    if (options.warnings) options.warnings.push(message)
    else log.warn(`[convertV3ToV4] ${message}`)
  }
  const isObject = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object"

  const elements: Record<string, V3UMLElement> = {}
  for (const [key, element] of Object.entries(raw.elements ?? {})) {
    if (!isObject(element) || typeof element.type !== "string") {
      warn(`Skipped element "${key}": not an element with a type.`)
      continue
    }
    let fixed = (
      typeof element.id === "string" ? element : { ...element, id: key }
    ) as V3UMLElement & Record<string, unknown>
    for (const field of CHILD_ID_LISTS) {
      if (fixed[field] != null && !Array.isArray(fixed[field])) {
        warn(`Dropped the invalid ${field} list of element "${key}".`)
        fixed = { ...fixed, [field]: undefined }
      }
    }
    // A number or boolean name (an attribute called 42) breaks the string parsing.
    const name: unknown = fixed.name
    if (name != null && typeof name !== "string") {
      warn(`Converted the non-text name of element "${key}" to text.`)
      fixed = { ...fixed, name: isObject(name) ? "" : String(name) }
    }
    elements[key] = fixed
  }

  const relationships: Record<string, V3UMLRelationship> = {}
  for (const [key, rel] of Object.entries(raw.relationships ?? {})) {
    const endsOk =
      isObject(rel) &&
      typeof rel.type === "string" &&
      isObject(rel.source) &&
      typeof rel.source.element === "string" &&
      isObject(rel.target) &&
      typeof rel.target.element === "string"
    if (!endsOk) {
      warn(`Skipped relationship "${key}": missing type, source or target.`)
      continue
    }
    let fixed = (
      typeof rel.id === "string" ? rel : { ...rel, id: key }
    ) as V3UMLRelationship
    if (fixed.path != null && !Array.isArray(fixed.path)) {
      warn(`Dropped the invalid path of relationship "${key}".`)
      fixed = { ...fixed, path: [] }
    } else if (Array.isArray(fixed.path)) {
      const points = fixed.path.filter(
        (p) => isObject(p) && typeof p.x === "number" && typeof p.y === "number"
      )
      if (points.length !== fixed.path.length) {
        warn(`Dropped invalid path points of relationship "${key}".`)
        fixed = { ...fixed, path: points }
      }
    }
    relationships[key] = fixed
  }

  let type = raw.type as string | undefined
  const expected = options.expectedType
  if (expected) {
    const normalized = type === "BPMN" ? "BPMNDiagram" : type
    if (!type) {
      warn(`Model type missing; using ${expected}.`)
      type = expected
    } else if (normalized !== expected) {
      // A different diagram kind, not a typo: fail so the caller keeps it read-only.
      throw new Error(`Model type ${type} does not match ${expected}.`)
    }
  }

  return { ...raw, type: type as V3UMLModel["type"], elements, relationships }
}

export function convertV3ToV4(
  v3Data: V3DiagramFormat | V3UMLModel,
  options: V3ConversionOptions = {}
): UMLModel {
  // Support both wrapped and flat V3 shapes
  const model: V3UMLModel = sanitizeV3Model(
    (v3Data as V3DiagramFormat).model || (v3Data as V3UMLModel),
    options
  )
  const id = (v3Data as V3DiagramFormat).id || "converted-diagram-" + Date.now()
  const title = (v3Data as V3DiagramFormat).title || ""

  // v3 CommunicationDiagram objects are saved as `ObjectName` (the old
  // communication palette reused `UMLObjectName` + `UMLObjectAttribute`;
  // there was never a `CommunicationObject` element type). Retag them so
  // they become the v4 `communicationObjectName` node (free-text rows)
  // instead of an object-diagram node with class/attribute pickers.
  if (model.type === "CommunicationDiagram") {
    for (const [key, element] of Object.entries(model.elements)) {
      if (element.type === "ObjectName") {
        // copy: never mutate the caller's input
        model.elements[key] = {
          ...element,
          type: "CommunicationObject",
        } as unknown as V3UMLElement
      }
    }
  }

  // AgentDiagram: off-canvas agent components (intents + intent bodies, LLMs,
  // RAG databases, tools, skills, workspaces, GUIs) are carried verbatim into
  // the v4 `components` map (smart-gen v3 flat shape, geometry stripped)
  // instead of becoming nodes. Sources, lowest priority first: component-typed
  // `elements` (pre-Components-page saves), legacy `agentComponents`, and
  // `components` itself.
  const agentComponents = extractV3AgentComponents(model)
  const movedComponentIds = new Set(
    agentComponents ? Object.keys(agentComponents) : []
  )

  const nodes: BesserNode[] = Object.values(model.elements)
    .filter((element) => {
      if (movedComponentIds.has(element.id)) return false
      // Intent sub-rows that are not components (description / object slot)
      // follow their intent off the canvas.
      if (
        agentComponents &&
        element.owner &&
        movedComponentIds.has(element.owner) &&
        (element.type === "AgentIntentDescription" ||
          element.type === "AgentIntentObjectComponent")
      ) {
        return false
      }
      // Skip child rows that are collapsed into their owner's data.
      if (
        [
          "ClassAttribute",
          "ClassMethod",
          "ObjectAttribute",
          "ObjectMethod",
          "ObjectIcon",
        ].includes(element.type)
      ) {
        return false
      }
      // ClassOCLConstraint: collapse onto its owner class as a
      // `data.oclConstraints` row when an owner exists; otherwise keep
      // the node free-standing (rare). Spec recommendation:
      // `uml-v4-shape.md` ClassDiagram §.
      if (element.type === "ClassOCLConstraint") {
        const owner = element.owner ? model.elements[element.owner] : undefined
        if (
          owner &&
          ["Class", "AbstractClass", "Interface", "Enumeration"].includes(
            owner.type
          )
        ) {
          return false
        }
      }
      // UserModelAttribute / UserModelIcon — collapse onto the
      // owner UserModelName when an owner exists. Standalone (unowned)
      // nodes survive for legacy round-trip.
      if (
        (element.type === "UserModelAttribute" ||
          element.type === "UserModelIcon") &&
        element.owner &&
        model.elements[element.owner]?.type === "UserModelName"
      ) {
        return false
      }
      // AgentStateBody / AgentStateFallbackBody — collapse
      // onto the owner AgentState's `data.bodies` array. v3 carried
      // each body row as its own element connected via `owner`; v4
      // renders them inline on the parent like Class attribute rows.
      // The `convertV3ElementToV4Node` for `AgentState` walks the
      // element table and folds children onto `data.bodies` (preserving
      // their original ids for round-trip).
      if (
        (element.type === "AgentStateBody" ||
          element.type === "AgentStateFallbackBody") &&
        element.owner &&
        (model.elements[element.owner]?.type === "AgentState" ||
          // legacy reasoning state (folded into AgentState, rows included)
          model.elements[element.owner]?.type === "AgentReasoningState")
      ) {
        return false
      }
      // StateBody / StateFallbackBody — collapse onto the owner
      // State's inline `bodies` / `fallbackBodies` arrays (same shape
      // as AgentState). The State case in `convertV3NodeDataToV4` does
      // the actual fold and preserves the original v3 ids on each row.
      if (
        (element.type === "StateBody" ||
          element.type === "StateFallbackBody") &&
        element.owner &&
        model.elements[element.owner]?.type === "State"
      ) {
        return false
      }
      // NN attribute child elements collapse onto their owner
      // layer's `data.attributes`. The slug map declares them
      // exhaustively. Section helpers (`NNSectionTitle`,
      // `NNSectionSeparator`) are sidebar-only — drop them entirely
      // per `uml-v4-shape.md` NNDiagram §.
      if (V3_ATTRIBUTE_TYPE_TO_SLUG[element.type] !== undefined) {
        return false
      }
      // Attribute rows with an unknown `type` but an `attributeName`
      // (what the old backend matched on) are folded by
      // `collapseV3LayerAttributes`; don't also emit them as nodes.
      if (
        typeof (element as { attributeName?: unknown }).attributeName ===
          "string" &&
        element.owner &&
        getLayerSchema(model.elements[element.owner]?.type ?? "").length > 0
      ) {
        return false
      }
      // `AgentSectionTitle` / `AgentSectionSeparator` (and the NN
      // equivalents) are palette-only helpers: v3 `render()` returned `[]`
      // so they were never placed on a canvas. `CommunicationLinkMessage`
      // lives only inside `CommunicationLink.messages` (carried onto the
      // edge as `data.messages`), never as a top-level element. Should a
      // stray one appear, drop it rather than emit a node of an
      // unregistered type.
      if (
        element.type === "NNSectionTitle" ||
        element.type === "NNSectionSeparator" ||
        element.type === "AgentSectionTitle" ||
        element.type === "AgentSectionSeparator" ||
        element.type === "CommunicationLinkMessage"
      ) {
        return false
      }
      return true
    })
    .map((element) => convertV3ElementToV4Node(element, model.elements))
  if (model.type === "ObjectDiagram") liftObjectClassNamesFromReference(model, nodes)

  // Relationships touching an element that moved to `components` have no v4
  // representation (components are off-canvas, not nodes), so they are not
  // migrated. Say so instead of dropping them silently.
  const touchesMovedComponent = (relationship: unknown): boolean => {
    const r = relationship as {
      source?: { element?: string }
      target?: { element?: string }
    }
    return (
      movedComponentIds.has(r.source?.element ?? "") ||
      movedComponentIds.has(r.target?.element ?? "")
    )
  }
  for (const relationship of Object.values(model.relationships)) {
    if (!touchesMovedComponent(relationship)) continue
    const r = relationship as {
      id?: string
      type?: string
      source?: { element?: string }
      target?: { element?: string }
    }
    const message =
      `Dropped relationship "${r.id}" (${r.type}) between ` +
      `"${r.source?.element}" and "${r.target?.element}": it touches an ` +
      `agent component that moved to the model's components.`
    if (options.warnings) options.warnings.push(message)
    else log.warn(`[convertV3ToV4] ${message}`)
  }
  const edges: BesserEdge[] = Object.values(model.relationships)
    .filter((relationship) => !touchesMovedComponent(relationship))
    .map((relationship) => convertV3RelationshipToV4Edge(relationship))

  const assessments: Record<string, Assessment> = {}
  if (model.assessments) {
    Object.entries(model.assessments).forEach(([id, v3Assessment]) => {
      try {
        assessments[id] = convertV3AssessmentToV4(v3Assessment)
      } catch (error) {
        log.warn(`Failed to convert assessment for element ${id}:`, error)
      }
    })
  }

  return {
    version: "4.0.0",
    id,
    title,
    // Normalize the legacy pre-rename BPMN wire value ("BPMN") to the
    // canonical v4 value ("BPMNDiagram") so migrateBpmnDiagramV3ToV4's
    // type guard passes for old files. All other types are key===value.
    type: (model.type === "BPMN" ? "BPMNDiagram" : model.type) as UMLDiagramType,
    nodes,
    edges,
    assessments,
    ...(agentComponents && { components: agentComponents }),
    interactive:
      model.interactive &&
      (Object.values(model.interactive.elements ?? {}).some(Boolean) ||
        Object.values(model.interactive.relationships ?? {}).some(Boolean))
        ? {
            elements: Object.fromEntries(
              Object.entries(model.interactive.elements ?? {}).filter(
                ([, included]) => included
              )
            ),
            relationships: Object.fromEntries(
              Object.entries(model.interactive.relationships ?? {}).filter(
                ([, included]) => included
              )
            ),
          }
        : undefined,
  }
}

/**
 * Check if data is in v3 format
 */
export function isV3Format(input: unknown): input is V3DiagramFormat {
  type LooseV3 = { version?: unknown; elements?: unknown; relationships?: unknown }
  const data = input as (LooseV3 & { model?: LooseV3 }) | null | undefined
  // Accept both wrapped ({ id, title, model: V3UMLModel }) and flat V3 model
  const wrapped =
    data &&
    data.model &&
    data.model.version &&
    typeof data.model.version === "string" &&
    data.model.version.startsWith("3.") &&
    data.model.elements &&
    data.model.relationships &&
    typeof data.model.elements === "object" &&
    typeof data.model.relationships === "object"

  const flat =
    data &&
    data.version &&
    typeof data.version === "string" &&
    data.version.startsWith("3.") &&
    data.elements &&
    data.relationships &&
    typeof data.elements === "object" &&
    typeof data.relationships === "object"

  return !!(wrapped || flat)
}

/**
 * Check if data is in v4 format
 */
export function isV4Format(input: unknown): input is UMLModel {
  const data = input as Partial<UMLModel> | null | undefined
  return !!(
    data &&
    typeof data.version === "string" &&
    data.version.startsWith("4.") &&
    Array.isArray(data.nodes) &&
    Array.isArray(data.edges)
  )
}

/**
 * BESSER ClassDiagram v3 → v4 migrator. Thin wrapper around `convertV3ToV4`
 * that asserts the input is a ClassDiagram so callers can fan out per
 * diagram type. The migration logic itself is in `convertV3ToV4` and the
 * shared `extractClassifierMember` / `extractOCLConstraint` helpers — they
 * handle the BESSER additions (full `IUMLClassifierMember` row shape, OCL
 * constraint collapse, legacy-name fallback parse).
 */
export function migrateClassDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "ClassDiagram" })
  if (v4.type !== "ClassDiagram") {
    throw new Error(
      `migrateClassDiagramV3ToV4: expected ClassDiagram, got ${v4.type}`
    )
  }
  return v4
}

/**
 * BPMN v3 → v4 migrator. Thin wrapper around `convertV3ToV4` that asserts
 * the result is a `BPMNDiagram`. `convertV3ToV4` normalizes the legacy
 * pre-rename `model.type === "BPMN"` to `"BPMNDiagram"`, so both spellings
 * of the old wire value migrate cleanly; the per-element conversion table
 * carries `isExpanded` (Subprocess/Transaction), `calledElement`
 * (CallActivity), and swimlanes.
 */
export function migrateBpmnDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "BPMNDiagram" })
  if (v4.type !== "BPMNDiagram") {
    throw new Error(
      `migrateBpmnDiagramV3ToV4: expected BPMNDiagram, got ${v4.type}`
    )
  }
  // v3 BPMN saves (incl. the smart-generator templates) carry `owner: null`
  // on flow nodes drawn inside pools/lanes — adopt them geometrically.
  return adoptBpmnContainment(v4)
}

/**
 * BESSER ObjectDiagram v3 → v4 migrator. See
 * `migrateClassDiagramV3ToV4` for the shared shape rules; ObjectDiagram
 * additionally lifts `classId` / `className` / `icon` onto the object node
 * and `attributeId` / `value` onto each attribute row.
 */
export function migrateObjectDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "ObjectDiagram" })
  if (v4.type !== "ObjectDiagram") {
    throw new Error(
      `migrateObjectDiagramV3ToV4: expected ObjectDiagram, got ${v4.type}`
    )
  }
  return v4
}

/**
 * StateMachineDiagram v3 → v4 migrator.
 *
 * Wraps `convertV3ToV4` with the per-diagram type guard. Like
 * `AgentStateBody`, `StateBody` / `StateFallbackBody` rows owned by a
 * `State` are folded onto the parent's inline `data.bodies` /
 * `data.fallbackBodies` (original v3 ids preserved on each row, see the
 * `State` case of `convertV3NodeDataToV4` and the collapse filter in
 * `convertV3ToV4`), as `uml-v4-shape.md` recommends. They are not kept
 * as separate React-Flow child nodes; only a body without an owning
 * `State` survives as a node.
 */
export function migrateStateMachineDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "StateMachineDiagram" })
  if (v4.type !== "StateMachineDiagram") {
    throw new Error(
      `migrateStateMachineDiagramV3ToV4: expected StateMachineDiagram, got ${v4.type}`
    )
  }
  return v4
}

/**
 * AgentDiagram v3 → v4 migrator. See
 * `migrateClassDiagramV3ToV4` for the shared shape rules; AgentDiagram
 * additionally:
 *  - Folds `AgentStateBody` / `AgentStateFallbackBody` onto the parent
 *    AgentState's `data.bodies[]`.
 *  - Folds `AgentIntentBody` / `AgentIntentDescription` /
 *    `AgentIntentObjectComponent` onto the parent AgentIntent's
 *    `data.training_phrases[]` / `data.intent_description` /
 *    `data.entity_slots[]` inline arrays. The
 *    fold happens via `normalizeV4Model` so legacy v4 fixtures and
 *    locally-stored projects converge on the inline shape too.
 *  - Collapses the 5 legacy `AgentStateTransition` shapes onto the
 *    canonical v4 `AgentStateTransitionData` via
 *    `liftAgentTransitionDataToV4`. The `legacy` bag is preserved on
 *    the edge data so the v3 → v4 → v3 cycle is information-equivalent.
 *  - Resolves spec open question #5: `AgentRagElement.dbCustomName` and
 *    `ragDatabaseName` are BOTH preserved verbatim on `data` — the
 *    editor renders `dbCustomName ?? ragDatabaseName`.
 */
export function migrateAgentDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "AgentDiagram" })
  if (v4.type !== "AgentDiagram") {
    throw new Error(
      `migrateAgentDiagramV3ToV4: expected AgentDiagram, got ${v4.type}`
    )
  }
  // Fold legacy intent children onto inline arrays
  // so callers always see the canonical v4 shape.
  return normalizeV4Model(v4)
}

/**
 * UserDiagram v3 → v4 migrator. Wraps `convertV3ToV4` with the
 * type guard. The user-modelling diagram collapses
 * `UserModelAttribute` / `UserModelIcon` children onto their owner
 * `UserModelName` (per `uml-v4-shape.md` UserDiagram §); the migrator's
 * filter takes care of that.
 *
 * Spec open question #1 resolution: `classId` is preserved for parity
 * with `ObjectName.classId`.
 */
export function migrateUserDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "UserDiagram" })
  if (v4.type !== "UserDiagram") {
    throw new Error(
      `migrateUserDiagramV3ToV4: expected UserDiagram, got ${v4.type}`
    )
  }
  return v4
}

/**
 * Reverse direction of `convertV3ToV4` for round-trip tests on the
 * BESSER diagram types this SA owns (ClassDiagram + ObjectDiagram).
 *
 * Semantics: emit a canonical v3 `UMLModel` from a v4 `UMLModel`,
 * re-expanding the collapsed child rows (`ClassAttribute`, `ClassMethod`,
 * `ObjectAttribute`, `ObjectMethod`, `ClassOCLConstraint`,
 * `ObjectIcon`) back into top-level `elements` keyed by id and pointing
 * at their owner via `owner`.
 *
 * Round-trip assertion: `convertV3ToV4(convertV4ToV3Class(m))` ⇔ `m` for
 * ClassDiagram and ObjectDiagram fixtures (modulo the canonicalisation
 * the migrator performs on legacy-format names — that's why the test
 * fixtures use the structured format).
 */
export function convertV4ToV3Class(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  // Map v4 `node.type === 'class'` + stereotype back to the v3 element type.
  const classV3Type = (stereotype?: ClassType | string | null): string => {
    if (stereotype === ClassType.Abstract) return "AbstractClass"
    if (stereotype === ClassType.Interface) return "Interface"
    if (stereotype === ClassType.Enumeration) return "Enumeration"
    return "Class"
  }

  for (const node of v4.nodes) {
    if (node.type === "class") {
      const data = node.data as ClassNodeProps
      // Preserve freeform stereotype
      // + italic / underline / description / uri / icon on v3 emit.
      const isPredefinedStereotype =
        data.stereotype === ClassType.Abstract ||
        data.stereotype === ClassType.Interface ||
        data.stereotype === ClassType.Enumeration
      const v3Element: V3UMLElement & {
        stereotype?: string | null
        italic?: boolean
        underline?: boolean
        description?: string
        uri?: string
        icon?: string
      } = {
        id: node.id,
        name: data.name,
        type: classV3Type(data.stereotype),
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
        attributes: data.attributes.map((a) => a.id),
        methods: data.methods.map((m) => m.id),
        ...(data.fillColor && { fillColor: data.fillColor }),
        ...(data.strokeColor && { strokeColor: data.strokeColor }),
        ...(data.textColor && { textColor: data.textColor }),
        ...(!isPredefinedStereotype && data.stereotype
          ? { stereotype: data.stereotype }
          : {}),
        ...(data.italic !== undefined && { italic: !!data.italic }),
        ...(data.underline !== undefined && { underline: !!data.underline }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.uri !== undefined && { uri: data.uri }),
        ...(data.icon !== undefined && { icon: data.icon }),
      }
      elements[node.id] = v3Element

      for (const attr of data.attributes) {
        elements[attr.id] = childRowToV3(attr, node.id, "ClassAttribute")
      }
      for (const m of data.methods) {
        elements[m.id] = childRowToV3(m, node.id, "ClassMethod")
      }
      for (const ocl of data.oclConstraints ?? []) {
        elements[ocl.id] = {
          id: ocl.id,
          name: ocl.name,
          type: "ClassOCLConstraint",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          ...(ocl.expression !== undefined && {
            expression: ocl.expression,
          } as { expression?: string }),
          ...(ocl.description && { description: ocl.description } as {
            description?: string
          }),
          ...(ocl.kind && { kind: ocl.kind } as { kind?: string }),
          ...(ocl.constraintName && {
            constraintName: ocl.constraintName,
          } as { constraintName?: string }),
          ...(ocl.targetMethodId && {
            targetMethodId: ocl.targetMethodId,
          } as { targetMethodId?: string }),
        } as V3UMLElement & {
          expression?: string
          description?: string
          kind?: string
          constraintName?: string
          targetMethodId?: string
        }
      }
    } else if (node.type === "objectName") {
      const data = node.data as ObjectNodeProps
      const v3Element: V3UMLElement & {
        classId?: string
        className?: string
        stereotype?: string | null
      } = {
        id: node.id,
        name: data.name,
        type: "ObjectName",
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
        attributes: data.attributes.map((a) => a.id),
        // Object instances don't carry methods —
        // emit an empty `methods` array on the v3 element so the wire
        // shape stays compatible with consumers that read the field.
        methods: [],
        ...(data.fillColor && { fillColor: data.fillColor }),
        ...(data.strokeColor && { strokeColor: data.strokeColor }),
        ...(data.textColor && { textColor: data.textColor }),
        ...(data.classId && { classId: data.classId }),
        ...(data.className && { className: data.className }),
        // Re-emit stereotype on the v3 element so the round
        // trip preserves the `«…»` band.
        ...(data.stereotype !== undefined &&
          data.stereotype !== null && { stereotype: data.stereotype }),
      }
      elements[node.id] = v3Element

      for (const attr of data.attributes) {
        const child = childRowToV3(attr, node.id, "ObjectAttribute") as
          V3UMLElement & {
            attributeId?: string
            attributeType?: string
          }
        if (attr.attributeId) child.attributeId = attr.attributeId
        // Preserve the v3 "name = value" wire form when the row carries a
        // structured `value`. The collapse on the v4 side stripped `=
        // value` into a separate field; recombine on emit.
        if (attr.value !== undefined && attr.value !== null && attr.value !== "") {
          child.name = `${attr.name} = ${attr.value}`
        }
        elements[attr.id] = child
      }
      // No ObjectMethod rows to emit — object
      // instances don't carry methods.
      // Re-emit ObjectIcon as a separate child element when present.
      if (data.icon) {
        const iconId = `${node.id}-icon`
        elements[iconId] = {
          id: iconId,
          name: "",
          type: "ObjectIcon",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          icon: data.icon,
        } as V3UMLElement & { icon?: string }
      }
    } else if (node.type === "ClassOCLConstraint") {
      // Free-standing OCL constraint node — round-trip
      // back to a v3 `ClassOCLConstraint` element with the OCL body
      // stored in the v3-canonical `constraint` field.
      const data = node.data as {
        name?: string
        expression?: string
        description?: string
        kind?: string
        constraintName?: string
        targetMethodId?: string
      }
      elements[node.id] = {
        id: node.id,
        name: data.name ?? "",
        type: "ClassOCLConstraint",
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
        ...(data.expression !== undefined && {
          constraint: data.expression,
        }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.kind !== undefined && { kind: data.kind }),
        ...(data.constraintName && { constraintName: data.constraintName }),
        ...(data.targetMethodId && { targetMethodId: data.targetMethodId }),
      } as V3UMLElement & {
        constraint?: string
        description?: string
        kind?: string
        constraintName?: string
        targetMethodId?: string
      }
    } else {
      // Other node types (e.g. Package): pass through with v3 type
      // recovery via the inverse type map. only owns Class /
      // Object diagrams — anything else falls through to a best-effort
      // shape that other SAs can refine.
      elements[node.id] = {
        id: node.id,
        name: (node.data as { name?: string }).name ?? "",
        type: invertNodeType(node.type),
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
      } as V3UMLElement
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
        ...(typeof data.sourceMultiplicity === "string" &&
          data.sourceMultiplicity && {
            multiplicity: data.sourceMultiplicity as string,
          }),
        ...(typeof data.sourceRole === "string" && data.sourceRole && {
          role: data.sourceRole as string,
        }),
        // v4 `data.sourceNavigable` → v3 end `navigable`.
        ...(typeof data.sourceNavigable === "boolean" && {
          navigable: data.sourceNavigable,
        }),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
        ...(typeof data.targetMultiplicity === "string" &&
          data.targetMultiplicity && {
            multiplicity: data.targetMultiplicity as string,
          }),
        ...(typeof data.targetRole === "string" && data.targetRole && {
          role: data.targetRole as string,
        }),
        ...(typeof data.targetNavigable === "boolean" && {
          navigable: data.targetNavigable,
        }),
      },
      ...(data.isManuallyLayouted === true && { isManuallyLayouted: true }),
      ...(typeof data.flowType === "string" && {
        flowType: data.flowType as string,
      }),
      // ObjectLink → v3 root-level `associationId`. Other edge
      // types never set this field, so the spread is a no-op for them.
      ...(typeof data.associationId === "string" &&
        data.associationId && {
          associationId: data.associationId as string,
        }),
    } as V3UMLRelationship
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/**
 * Helper: serialise one v4 row (`ClassNodeElement` / `ObjectNodeAttribute`)
 * back into a v3 `ClassAttribute` / `ClassMethod` / `ObjectAttribute` /
 * `ObjectMethod` element. Preserves all the structured BESSER fields so
 * `convertV3ToV4` can round-trip without falling back to the legacy
 * name parser.
 */
function childRowToV3(
  row: ClassNodeElement,
  ownerId: string,
  type: "ClassAttribute" | "ClassMethod" | "ObjectAttribute" | "ObjectMethod"
): V3UMLElement {
  const out: V3UMLElement & {
    visibility?: ClassifierVisibility
    attributeType?: string
    code?: string
    implementationType?: ClassifierMethodImplementationType
    stateMachineId?: string
    quantumCircuitId?: string
    neuralNetworkId?: string
    isOptional?: boolean
    isDerived?: boolean
    isId?: boolean
    isExternalId?: boolean
    defaultValue?: unknown
    // ClassMethod-only fields. v3 v3 method elements
    // historically baked params + return type into the `name` string
    // ("foo(a: int): str"). The v4 row stores them as structured
    // `parameters[]` + `returnType`. Persist both back to v3 so a
    // round-trip cycle never loses data even though the legacy v3
    // inspector cannot edit them out of band.
    parameters?: { id: string; name: string; parameterType?: string; defaultValue?: unknown }[]
    returnType?: string
  } = {
    id: row.id,
    name: row.name,
    type,
    owner: ownerId,
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    ...(row.fillColor && { fillColor: row.fillColor }),
    ...(row.textColor && { textColor: row.textColor }),
  }
  if (row.visibility !== undefined) out.visibility = row.visibility
  if (row.attributeType !== undefined) out.attributeType = row.attributeType
  if (row.code !== undefined) out.code = row.code
  if (row.implementationType !== undefined)
    out.implementationType = row.implementationType
  if (row.stateMachineId) out.stateMachineId = row.stateMachineId
  if (row.quantumCircuitId) out.quantumCircuitId = row.quantumCircuitId
  if (row.neuralNetworkId) out.neuralNetworkId = row.neuralNetworkId
  if (row.isOptional !== undefined) out.isOptional = row.isOptional
  if (row.isDerived !== undefined) out.isDerived = row.isDerived
  if (row.isId !== undefined) out.isId = row.isId
  if (row.isExternalId !== undefined) out.isExternalId = row.isExternalId
  if (row.defaultValue !== undefined) out.defaultValue = row.defaultValue
  // Only emit on method rows. Attribute rows never set
  // these in v4 (they're documented "ignored on attribute rows").
  if (type === "ClassMethod" || type === "ObjectMethod") {
    if (Array.isArray(row.parameters) && row.parameters.length > 0) {
      out.parameters = row.parameters.map((p) => ({
        id: p.id,
        name: p.name,
        ...(p.parameterType !== undefined && { parameterType: p.parameterType }),
        ...(p.defaultValue !== undefined && { defaultValue: p.defaultValue }),
      }))
    }
    if (row.returnType !== undefined) out.returnType = row.returnType
  }
  return out
}

const invertNodeType = (v4Type: string): string => {
  const map: Record<string, string> = {
    class: "Class",
    package: "Package",
    objectName: "ObjectName",
    // Free-form sticky-note Comment. v3 element type is
    // `Comments` (plural — see `v3 source: common/comments/`).
    comment: "Comments",
    // v3 `common/color-legend` element type.
    colorDescription: "ColorLegend",
    // StateMachine node-type strings are PascalCase identical to
    // v3 element types — falling through is correct, but listed here
    // for grep-ability.
    State: "State",
    StateBody: "StateBody",
    StateFallbackBody: "StateFallbackBody",
    StateCodeBlock: "StateCodeBlock",
    StateActionNode: "StateActionNode",
    StateObjectNode: "StateObjectNode",
    StateInitialNode: "StateInitialNode",
    StateFinalNode: "StateFinalNode",
    StateMergeNode: "StateMergeNode",
    StateForkNode: "StateForkNode",
    StateForkNodeHorizontal: "StateForkNodeHorizontal",

    // AgentDiagram + UserDiagram — passthrough.
    AgentState: "AgentState",
    AgentStateBody: "AgentStateBody",
    AgentStateFallbackBody: "AgentStateFallbackBody",
    AgentIntent: "AgentIntent",
    AgentIntentBody: "AgentIntentBody",
    AgentIntentDescription: "AgentIntentDescription",
    AgentIntentObjectComponent: "AgentIntentObjectComponent",
    AgentRagElement: "AgentRagElement",
    // No `AgentReasoningState` entry: reasoning states are folded into
    // `AgentState` (`stateType: "reasoning"`), so no v4 node of the old
    // type exists to invert.
    AgentTool: "AgentTool",
    AgentSkill: "AgentSkill",
    AgentWorkspace: "AgentWorkspace",
    AgentLLM: "AgentLLM",
    UserModelName: "UserModelName",
    UserModelAttribute: "UserModelAttribute",
    UserModelIcon: "UserModelIcon",

    // NNDiagram passthrough for the inverse migrator.
    Conv1DLayer: "Conv1DLayer",
    Conv2DLayer: "Conv2DLayer",
    Conv3DLayer: "Conv3DLayer",
    PoolingLayer: "PoolingLayer",
    RNNLayer: "RNNLayer",
    LSTMLayer: "LSTMLayer",
    GRULayer: "GRULayer",
    LinearLayer: "LinearLayer",
    FlattenLayer: "FlattenLayer",
    EmbeddingLayer: "EmbeddingLayer",
    DropoutLayer: "DropoutLayer",
    LayerNormalizationLayer: "LayerNormalizationLayer",
    BatchNormalizationLayer: "BatchNormalizationLayer",
    TensorOp: "TensorOp",
    Configuration: "Configuration",
    TrainingDataset: "TrainingDataset",
    TestDataset: "TestDataset",
    NNContainer: "NNContainer",
    NNReference: "NNReference",
  }
  return map[v4Type] ?? v4Type
}

/**
 * Inverse migrator: v4 StateMachineDiagram → v3 `UMLModel`.
 *
 * Mirrors `convertV4ToV3Class` but for the StateMachine universe. The
 * only structural rewrite is the body/fallback-body mapping: in v4 they
 * sit as children with `parentId`, and the parent state's v3 wire form
 * cached `bodies: string[]` / `fallbackBodies: string[]`. We rebuild
 * those arrays at emit time by walking the children once.
 *
 * Edge data round-trip:
 *  - `name`, `guard` pass through verbatim,
 *  - `params` (canonical v4 ordered array) is emitted in develop's
 *    richest wire form (`uml-state-transition.ts::serialize()`):
 *    plain string for one value, `string[]` for several. Legacy v4
 *    docs that still carry a single string or a `{[id]: string}` dict
 *    are emitted verbatim — the v3 deserializer accepts all three,
 *  - `code` and `eventName` (BESSER additions per the brief) are
 *    preserved on the relationship element.
 */
export function convertV4ToV3StateMachine(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  // Pre-index children by parentId so the State emitter can rebuild
  // the v3 `bodies` / `fallbackBodies` id arrays without quadratic walks.
  const childrenByParent: Record<
    string,
    { bodies: string[]; fallbackBodies: string[] }
  > = {}
  for (const node of v4.nodes) {
    if (!node.parentId) continue
    const slot = (childrenByParent[node.parentId] ||= {
      bodies: [],
      fallbackBodies: [],
    })
    // node.type is narrowed to upstream DiagramNodeType keys; widen with
    // a string cast since BESSER state types are runtime-registered.
    const nt = node.type as string
    if (nt === "StateBody") slot.bodies.push(node.id)
    else if (nt === "StateFallbackBody") slot.fallbackBodies.push(node.id)
  }

  for (const node of v4.nodes) {
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(node.type as string),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    switch (node.type as string) {
      case "State": {
        const data = node.data as StateNodeProps
        const slot = childrenByParent[node.id]

        // Canonical v4 stores body / fallback rows INLINE on
        // `data.bodies` / `data.fallbackBodies` (the importer collapses
        // legacy child nodes onto them). Re-expand them into top-level
        // v3 `UMLStateBody` / `UMLStateFallbackBody` elements with their
        // original ids — mirroring the AgentState emitter — including
        // the per-row fillColor / textColor styling (develop
        // `uml-state-body-update.tsx`). Legacy child-node fixtures that
        // bypass the normalizer still contribute via `childrenByParent`.
        const bodyIds: string[] = [...(slot?.bodies ?? [])]
        const fallbackIds: string[] = [...(slot?.fallbackBodies ?? [])]
        const emitInlineRow = (row: StateBodyRow, isFallback: boolean) => {
          // Skip rows that also exist as legacy child NODES (partially
          // normalized fixtures): the child-node case emits the element
          // and `childrenByParent` already recorded the id.
          if (
            elements[row.id] ||
            bodyIds.includes(row.id) ||
            fallbackIds.includes(row.id)
          ) {
            return
          }
          elements[row.id] = {
            id: row.id,
            name: row.name ?? "",
            type: isFallback ? "StateFallbackBody" : "StateBody",
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            ...(row.fillColor && { fillColor: row.fillColor }),
            ...(row.textColor && { textColor: row.textColor }),
          } as V3UMLElement
          if (isFallback) fallbackIds.push(row.id)
          else bodyIds.push(row.id)
        }
        for (const row of data.bodies ?? []) emitInlineRow(row, false)
        for (const row of data.fallbackBodies ?? []) emitInlineRow(row, true)

        const stateOut = {
          ...baseV3,
          ...(data.stereotype !== undefined && {
            stereotype: data.stereotype as string | null,
          }),
          ...(data.italic !== undefined && { italic: data.italic }),
          ...(data.underline !== undefined && { underline: data.underline }),
          bodies: bodyIds,
          fallbackBodies: fallbackIds,
          hasBody: bodyIds.length > 0,
          hasFallbackBody: fallbackIds.length > 0,
        } as unknown as V3UMLElement
        elements[node.id] = stateOut
        break
      }
      case "StateBody":
      case "StateFallbackBody": {
        const data = node.data as StateBodyNodeProps & {
          code?: string
          kind?: string
        }
        const out: V3UMLElement & { code?: string; kind?: string } = {
          ...baseV3,
          ...(data.code !== undefined && { code: data.code }),
          ...(data.kind !== undefined && { kind: data.kind }),
        }
        elements[node.id] = out as V3UMLElement
        break
      }
      case "StateActionNode": {
        const data = node.data as StateActionNodeProps & { code?: string }
        elements[node.id] = {
          ...baseV3,
          ...(data.code !== undefined && {
            code: data.code,
          }),
        } as V3UMLElement & { code?: string }
        break
      }
      case "StateObjectNode": {
        const data = node.data as StateObjectNodeProps
        elements[node.id] = {
          ...baseV3,
          ...(data.classId && { classId: data.classId }),
          ...(data.className && { className: data.className }),
        } as V3UMLElement & { classId?: string; className?: string }
        break
      }
      case "StateCodeBlock": {
        const data = node.data as StateCodeBlockProps
        elements[node.id] = {
          ...baseV3,
          code: data.code ?? "",
          language: data.language ?? "python",
        } as V3UMLElement & { code: string; language: string }
        break
      }
      case "StateInitialNode":
      case "StateFinalNode":
      case "StateMergeNode":
      case "StateForkNode":
      case "StateForkNodeHorizontal": {
        elements[node.id] = baseV3
        break
      }
      default: {
        // Other node types in a StateMachine fixture (unlikely): pass
        // through with a best-effort shape.
        elements[node.id] = baseV3
      }
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    const rawParams = data.params as
      | string[]
      | string
      | { [k: string]: string }
      | undefined
    let paramsOut: string | string[] | { [k: string]: string } | undefined
    if (Array.isArray(rawParams)) {
      const values = rawParams.filter(
        (p): p is string => typeof p === "string"
      )
      paramsOut =
        values.length === 0
          ? undefined
          : values.length === 1
            ? values[0]
            : values
    } else if (typeof rawParams === "string") {
      paramsOut = rawParams.length > 0 ? rawParams : undefined
    } else if (
      rawParams &&
      typeof rawParams === "object" &&
      Object.keys(rawParams).length > 0
    ) {
      paramsOut = rawParams
    }
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
      ...(paramsOut !== undefined && { params: paramsOut }),
      ...(typeof data.guard === "string" && data.guard && {
        guard: data.guard,
      }),
      ...(typeof data.code === "string" && data.code && { code: data.code }),
      ...(typeof data.eventName === "string" && data.eventName && {
        eventName: data.eventName,
      }),
    } as V3UMLRelationship & {
      params?: string | string[] | { [k: string]: string }
      guard?: string
      code?: string
      eventName?: string
    }
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

const invertHandle = (h: string | undefined): string => {
  if (!h) return ""
  const map: Record<string, string> = {
    top: "Up",
    right: "Right",
    bottom: "Down",
    left: "Left",
  }
  return map[h] ?? h
}

/* -------------------------------------------------------------------------- */
/* AgentDiagram + UserDiagram reverse migrators                          */
/* -------------------------------------------------------------------------- */

type AgentTransitionV4 = {
  name?: string
  transitionType?: "predefined" | "custom"
  predefined?: {
    predefinedType?: string
    intentName?: string
    fileType?: string
    conditionValue?:
      | string
      | { variable?: string; operator?: string; targetValue?: string }
  }
  custom?: { event?: string; condition?: string[]; guiEventGuiId?: string }
  params?: { [k: string]: string }
  legacyShape?: 1 | 2 | 3 | 4 | 5
  legacy?: Record<string, unknown>
}

/**
 * Inverse migrator: v4 AgentDiagram → v3 `UMLModel`.
 *
 * Re-emits the canonical v3 wire shape (matching the most common writer
 * pattern — shapes #1 and #2 from the spec). The round-trip is
 * "v3 → v4 → v3' where v3' is canonicalised but information-equivalent";
 * the test asserts structural equality after a second migrate-back, not
 * literal equality with the original v3 input.
 *
 * For `AgentStateTransition`:
 *  - In the predefined branch, emit `{transitionType, predefined: {predefinedType,
 *    intentName?, fileType?, conditionValue?}, custom: {condition: []}}`.
 *  - In the custom branch, emit `{transitionType, predefined: {predefinedType: ''},
 *    custom: {event, condition}}`.
 */
export function convertV4ToV3Agent(model: UMLModel): V3UMLModel {
  // A model that still flags its entry state gets the v3 marker + init edge.
  const v4 = normalizeAgentInitialMarker(model)
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  for (const node of v4.nodes) {
    const nt = node.type as string
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(nt),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    switch (nt) {
      case "AgentState": {
        // Re-expand the inline `data.bodies` array back
        // into top-level v3 elements (`AgentStateBody` /
        // `AgentStateFallbackBody`) with the original ids preserved.
        // The parent state also re-emits the v3 `bodies: string[]` /
        // `fallbackBodies: string[]` arrays so the v3 wire form is
        // round-trip equivalent.
        type AgentBodyRowV4 = {
          id: string
          name?: string
          code?: string
          replyType?: string
          llm_name?: string
          ragDatabaseName?: string
          dbSelectionType?: string
          dbCustomName?: string
          dbQueryMode?: string
          dbOperation?: string
          dbSqlQuery?: string
          // Remaining `AgentStateMember` reply-type extras.
          prompt?: string
          system_message?: string
          initial_url?: string
          max_depth?: number
          max_pages?: number
          crawl_format?: string
          base_url_prefix?: string
          run_crawl?: boolean
          no_crawl_error_message?: string
          system_message_prefix?: string
          ws_message?: string
          ws_audio_speed?: number | null
          ws_options?: string
          ws_options_label?: string
          ws_latitude?: number
          ws_longitude?: number
          fillColor?: string
          textColor?: string
        }
        const data = node.data as Record<string, unknown> & {
          bodies?: AgentBodyRowV4[]
          fallbackBodies?: AgentBodyRowV4[]
        }
        const bodyIds: string[] = []
        const fallbackIds: string[] = []
        const emitRow = (row: AgentBodyRowV4, isFallback: boolean) => {
          const v3Type: string = isFallback
            ? "AgentStateFallbackBody"
            : "AgentStateBody"
          const rt = row.replyType ?? "text"
          const isWs = rt.startsWith("ws_")
          elements[row.id] = {
            id: row.id,
            name: row.name ?? "",
            type: v3Type,
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            ...(row.replyType !== undefined && { replyType: row.replyType }),
            // v3 `AgentStateMember.serialize` always persists
            // `llm_name`; emit it back verbatim when the row carries
            // one (older fixtures without the field stay untouched).
            ...(row.llm_name !== undefined && { llm_name: row.llm_name }),
            ...(row.ragDatabaseName !== undefined && {
              ragDatabaseName: row.ragDatabaseName,
            }),
            ...(row.dbSelectionType !== undefined && {
              dbSelectionType: row.dbSelectionType,
            }),
            ...(row.dbCustomName !== undefined && {
              dbCustomName: row.dbCustomName,
            }),
            ...(row.dbQueryMode !== undefined && {
              dbQueryMode: row.dbQueryMode,
            }),
            ...(row.dbOperation !== undefined && {
              dbOperation: row.dbOperation,
            }),
            ...(row.dbSqlQuery !== undefined && {
              dbSqlQuery: row.dbSqlQuery,
            }),
            ...(row.code !== undefined && { code: row.code }),
            // Remaining `AgentStateMember` extras, gated per-`replyType`
            // exactly as develop `agent-state-member.ts serialize()`
            // (spread-if-defined so v4 → v3 → v4 round-trips verbatim):
            //   rag           → prompt
            //   llm/llm_chat  → system_message
            //   web_crawl_llm → initial_url/…/system_message_prefix
            //   ws_*          → ws_message/ws_audio_speed/ws_options/lat/long
            ...(rt === "rag" &&
              row.prompt !== undefined && { prompt: row.prompt }),
            ...((rt === "llm" || rt === "llm_chat") &&
              row.system_message !== undefined && {
                system_message: row.system_message,
              }),
            ...(rt === "web_crawl_llm" &&
              row.initial_url !== undefined && {
                initial_url: row.initial_url,
              }),
            ...(rt === "web_crawl_llm" &&
              row.max_depth !== undefined && { max_depth: row.max_depth }),
            ...(rt === "web_crawl_llm" &&
              row.max_pages !== undefined && { max_pages: row.max_pages }),
            ...(rt === "web_crawl_llm" &&
              row.crawl_format !== undefined && {
                crawl_format: row.crawl_format,
              }),
            ...(rt === "web_crawl_llm" &&
              row.base_url_prefix !== undefined && {
                base_url_prefix: row.base_url_prefix,
              }),
            ...(rt === "web_crawl_llm" &&
              row.run_crawl !== undefined && { run_crawl: row.run_crawl }),
            ...(rt === "web_crawl_llm" &&
              row.no_crawl_error_message !== undefined && {
                no_crawl_error_message: row.no_crawl_error_message,
              }),
            ...(rt === "web_crawl_llm" &&
              row.system_message_prefix !== undefined && {
                system_message_prefix: row.system_message_prefix,
              }),
            ...(isWs &&
              row.ws_message !== undefined && { ws_message: row.ws_message }),
            ...(isWs &&
              row.ws_audio_speed !== undefined && {
                ws_audio_speed: row.ws_audio_speed,
              }),
            ...(isWs &&
              row.ws_options !== undefined && { ws_options: row.ws_options }),
            ...(isWs &&
              row.ws_options_label !== undefined && {
                ws_options_label: row.ws_options_label,
              }),
            ...(isWs &&
              row.ws_latitude !== undefined && {
                ws_latitude: row.ws_latitude,
              }),
            ...(isWs &&
              row.ws_longitude !== undefined && {
                ws_longitude: row.ws_longitude,
              }),
            ...pickAgentRowPassthrough(
              row as unknown as Record<string, unknown>
            ),
            ...(row.fillColor && { fillColor: row.fillColor }),
            ...(row.textColor && { textColor: row.textColor }),
          } as V3UMLElement
          if (isFallback) fallbackIds.push(row.id)
          else bodyIds.push(row.id)
        }
        for (const row of data.bodies ?? []) emitRow(row, false)
        for (const row of data.fallbackBodies ?? []) emitRow(row, true)
        // Develop `agent-state.ts serialize()`: always emit `stateType`
        // + `fallbackBodyEnabled`; emit the reasoning fields only when
        // `stateType === "reasoning"` (L97-104).
        const stateType =
          typeof data.stateType === "string" ? data.stateType : "standard"
        const isReasoning = stateType === "reasoning"
        elements[node.id] = {
          ...baseV3,
          ...(data.replyType !== undefined && {
            replyType: data.replyType,
          }),
          ...(data.stereotype !== undefined && { stereotype: data.stereotype }),
          ...(data.italic !== undefined && { italic: !!data.italic }),
          ...(data.underline !== undefined && { underline: !!data.underline }),
          stateType,
          ...(data.fallbackBodyEnabled !== undefined && {
            fallbackBodyEnabled: !!data.fallbackBodyEnabled,
          }),
          ...(data.description !== undefined && {
            description: data.description,
          }),
          ...(isReasoning && {
            llm_name: (data.llm_name as string) || "",
            max_steps:
              data.max_steps !== undefined ? (data.max_steps as number) : 8,
            enable_task_planning:
              data.enable_task_planning !== undefined
                ? !!data.enable_task_planning
                : true,
            stream_steps:
              data.stream_steps !== undefined ? !!data.stream_steps : true,
            system_prompt: (data.system_prompt as string) || "",
            fallback_message: (data.fallback_message as string) || "",
          }),
          ...(bodyIds.length > 0 && { bodies: bodyIds }),
          ...(fallbackIds.length > 0 && { fallbackBodies: fallbackIds }),
        } as V3UMLElement
        break
      }
      case "AgentIntent": {
        const data = node.data as Record<string, unknown> & {
          training_phrases?: Array<{ id: string; name: string }>
          entity_slots?: Array<{
            id: string
            name: string
            entity?: string
            slot?: string
            value?: string
          }>
        }
        // Re-expand the inline arrays back into
        // top-level v3 elements. `training_phrases` → `AgentIntentBody`;
        // `entity_slots` → `AgentIntentObjectComponent`. Original row
        // ids are preserved so the v4 → v3 → v4 cycle keeps stable ids.
        //
        // v3 has no `AgentIntentDescription` element type; the parent's
        // `intent_description` carries the description on the v3 wire.
        // Prefer the v4 parent's value, but fall back to a
        // legacy `AgentIntentDescription` child if older code left one
        // behind (during partial migrations).
        let intentDescription = data.intent_description as string | undefined
        if (intentDescription === undefined || intentDescription === "") {
          const descChild = v4.nodes.find(
            (c) =>
              c.parentId === node.id &&
              (c.type as string) === "AgentIntentDescription"
          )
          if (descChild) {
            const childName = (descChild.data as { name?: string }).name
            if (typeof childName === "string" && childName !== "") {
              intentDescription = childName
            }
          }
        }
        for (const phrase of data.training_phrases ?? []) {
          elements[phrase.id] = {
            id: phrase.id,
            name: phrase.name ?? "",
            type: "AgentIntentBody",
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
          } as V3UMLElement
        }
        for (const slot of data.entity_slots ?? []) {
          elements[slot.id] = {
            id: slot.id,
            name: slot.name ?? "",
            type: "AgentIntentObjectComponent",
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            ...(slot.entity !== undefined && { entity: slot.entity }),
            ...(slot.slot !== undefined && { slot: slot.slot }),
            ...(slot.value !== undefined && { value: slot.value }),
          } as V3UMLElement
        }
        elements[node.id] = {
          ...baseV3,
          ...(intentDescription !== undefined && {
            intent_description: intentDescription,
          }),
          ...(data.stereotype !== undefined && { stereotype: data.stereotype }),
          ...(data.italic !== undefined && { italic: !!data.italic }),
          ...(data.underline !== undefined && { underline: !!data.underline }),
        } as V3UMLElement
        break
      }
      case "AgentIntentBody": {
        // Any surviving free-standing
        // `AgentIntentBody` (no parent intent) emits as-is for legacy
        // round-trip. The normaliser folds the owned ones onto the
        // parent's `training_phrases` so this case is rarely hit.
        elements[node.id] = baseV3
        break
      }
      case "AgentIntentDescription":
      case "AgentIntentObjectComponent": {
        // Skip these EXTRA-in-v4 child types on export. v3
        // doesn't recognise `AgentIntentDescription` (it's absent from
        // the v3 `AgentElementType` registry); description content is
        // preserved on the parent intent's `intent_description` (rolled
        // up in the `AgentIntent` case above).
        // `AgentIntentObjectComponent` rows are now re-emitted from the
        // parent's `entity_slots` array (rolled up in the `AgentIntent`
        // case above), so any free-standing `AgentIntentObjectComponent`
        // node (no parent intent) is also dropped here. Round-trip
        // parity is maintained because `migrateAgentDiagramV3ToV4` folds
        // the v3 children back onto the parent's inline arrays on
        // import.
        break
      }
      case "AgentRagElement": {
        const data = node.data as Record<string, unknown>
        // emit BOTH `ragDatabaseName` and
        // `dbCustomName` verbatim.
        elements[node.id] = {
          ...baseV3,
          ...(data.ragDatabaseName !== undefined && {
            ragDatabaseName: data.ragDatabaseName,
          }),
          ...(data.dbSelectionType !== undefined && {
            dbSelectionType: data.dbSelectionType,
          }),
          ...(data.dbCustomName !== undefined && {
            dbCustomName: data.dbCustomName,
          }),
          ...(data.dbQueryMode !== undefined && {
            dbQueryMode: data.dbQueryMode,
          }),
          ...(data.dbOperation !== undefined && {
            dbOperation: data.dbOperation,
          }),
          ...(data.dbSqlQuery !== undefined && {
            dbSqlQuery: data.dbSqlQuery,
          }),
          ...(data.ragType !== undefined && { ragType: data.ragType }),
          ...(data.llm_name !== undefined && { llm_name: data.llm_name }),
          // Develop `agent-rag-element.ts` fields.
          ...(data.llm_prompt !== undefined && { llm_prompt: data.llm_prompt }),
          ...(data.k !== undefined && { k: data.k }),
          ...(data.num_previous_messages !== undefined && {
            num_previous_messages: data.num_previous_messages,
          }),
          // smart-gen embedding + hybrid RAG settings.
          ...(data.embedding_provider !== undefined && {
            embedding_provider: data.embedding_provider,
          }),
          ...(data.embedding_base_url !== undefined && {
            embedding_base_url: data.embedding_base_url,
          }),
          ...(data.embedding_model !== undefined && {
            embedding_model: data.embedding_model,
          }),
          ...(data.use_hybrid_rag !== undefined && {
            use_hybrid_rag: !!data.use_hybrid_rag,
          }),
          ...(data.bm25_weight !== undefined && {
            bm25_weight: data.bm25_weight,
          }),
        } as V3UMLElement
        break
      }
      case "AgentLLM": {
        // Emit the develop wire form (`agent-llm.ts` serialize()):
        // every field present with its deserialize default applied.
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          provider: canonicalizeAgentLLMProvider(data.provider),
          parameters:
            data.parameters &&
            typeof data.parameters === "object" &&
            !Array.isArray(data.parameters)
              ? (data.parameters as Record<string, unknown>)
              : {},
          num_previous_messages:
            typeof data.num_previous_messages === "number"
              ? (data.num_previous_messages as number)
              : 1,
          global_context:
            data.global_context == null ? "" : String(data.global_context),
        } as V3UMLElement
        break
      }
      // NOTE: no `case "AgentReasoningState"` — reasoning states are
      // folded into `AgentState` (`stateType: "reasoning"`) and their
      // reasoning fields are emitted in the `case "AgentState"` block
      // above, so no v4 node of the old type reaches this switch.
      case "AgentTool": {
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          description: (data.description as string) || "",
          code: (data.code as string) || "",
        } as V3UMLElement
        break
      }
      case "AgentSkill": {
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          content: (data.content as string) || "",
          description: (data.description as string) || "",
        } as V3UMLElement
        break
      }
      case "AgentWorkspace": {
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          path: (data.path as string) || "",
          description: (data.description as string) || "",
          writable: data.writable !== undefined ? !!data.writable : true,
          max_read_bytes:
            data.max_read_bytes !== undefined
              ? (data.max_read_bytes as number)
              : 200000,
        } as V3UMLElement
        break
      }
      default: {
        elements[node.id] = baseV3
      }
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown> & AgentTransitionV4
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0

    const baseRel: V3UMLRelationship = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
    }

    if ((edge.type as string) === "AgentStateTransition") {
      // Emit the canonical wire form (shape #1 / #2 in the spec). The
      // round-trip test should compare via a normalization function
      // because the original v3 fixture's exact shape will not survive.
      const params = data.params ?? {}
      if (data.transitionType === "custom") {
        const ev = data.custom?.event ?? "WildcardEvent"
        const cond = data.custom?.condition ?? []
        relationships[edge.id] = {
          ...baseRel,
          transitionType: "custom",
          predefined: { predefinedType: "" },
          custom: {
            event: ev,
            condition: cond,
            ...(data.custom?.guiEventGuiId && {
              guiEventGuiId: data.custom.guiEventGuiId,
            }),
          },
          ...(Object.keys(params).length > 0 && { params }),
        } as V3UMLRelationship
      } else {
        const pre = data.predefined ?? { predefinedType: "when_intent_matched" }
        relationships[edge.id] = {
          ...baseRel,
          transitionType: "predefined",
          predefined: pre,
          custom: { condition: [] },
          ...(Object.keys(params).length > 0 && { params }),
        } as V3UMLRelationship
      }
    } else {
      relationships[edge.id] = baseRel
    }
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    // Off-canvas agent components round-trip verbatim (v3 and v4 share the
    // flat smart-gen entry shape).
    ...(v4.components && { components: v4.components }),
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/**
 * Inverse migrator: v4 UserDiagram → v3 `UMLModel`. Re-expands
 * the collapsed `UserModelAttribute` / `UserModelIcon` rows back into
 * top-level `elements` keyed by id and pointing at the owner via
 * `owner`.
 */
export function convertV4ToV3User(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  for (const node of v4.nodes) {
    const nt = node.type as string
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(nt),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    if (nt === "UserModelName") {
      const data = node.data as Record<string, unknown> & {
        attributes?: Array<{
          id: string
          name: string
          attributeType?: string
          defaultValue?: unknown
          attributeOperator?: string
          attributeId?: string
          value?: unknown
          personalization?: unknown
          fillColor?: string
          textColor?: string
        }>
        classId?: string
        className?: string
        description?: string
        icon?: string
        view?: "icon" | "attributes"
        displayLabel?: string
        personalization?: unknown
      }
      const attrs = data.attributes ?? []
      elements[node.id] = {
        ...baseV3,
        attributes: attrs.map((a) => a.id),
        ...(data.classId && { classId: data.classId }),
        ...(data.className && { className: data.className }),
        ...(data.description && { description: data.description }),
        // Preserve per-node view on v3 emit so a
        // v4 → v3 → v4 round-trip preserves the user's explicit choice
        // (the v3 → v4 migrator defaults `view` to `"icon"` when absent,
        // so a missing field on v3 also round-trips cleanly).
        ...(data.view && { view: data.view }),
        ...(data.displayLabel && { displayLabel: data.displayLabel }),
        ...(data.personalization !== undefined && {
          personalization: data.personalization,
        }),
      } as V3UMLElement & {
        attributes: string[]
        classId?: string
        className?: string
        description?: string
        view?: "icon" | "attributes"
      }

      // Re-expand attribute rows.
      for (const a of attrs) {
        elements[a.id] = {
          id: a.id,
          name: a.name,
          type: "UserModelAttribute",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          ...(a.attributeType !== undefined && {
            attributeType: a.attributeType,
          }),
          ...(a.defaultValue !== undefined && {
            defaultValue: a.defaultValue,
          }),
          ...(a.attributeOperator !== undefined && {
            attributeOperator: a.attributeOperator,
          }),
          ...(a.attributeId !== undefined && { attributeId: a.attributeId }),
          ...(a.value !== undefined && { value: a.value }),
          ...(a.personalization !== undefined && {
            personalization: a.personalization,
          }),
          ...(a.fillColor && { fillColor: a.fillColor }),
          ...(a.textColor && { textColor: a.textColor }),
        } as V3UMLElement
      }

      // Re-expand icon (rare).
      if (data.icon) {
        const iconId = `${node.id}-icon`
        elements[iconId] = {
          id: iconId,
          name: "",
          type: "UserModelIcon",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          icon: data.icon,
        } as V3UMLElement & { icon?: string }
      }
    } else if (nt === "UserModelAttribute") {
      const data = node.data as Record<string, unknown>
      elements[node.id] = {
        ...baseV3,
        ...(data.attributeType !== undefined && {
          attributeType: data.attributeType,
        }),
        ...(data.defaultValue !== undefined && {
          defaultValue: data.defaultValue,
        }),
        ...(data.attributeOperator !== undefined && {
          attributeOperator: data.attributeOperator,
        }),
      } as V3UMLElement
    } else if (nt === "UserModelIcon") {
      const data = node.data as Record<string, unknown>
      elements[node.id] = {
        ...baseV3,
        ...(data.icon !== undefined && { icon: data.icon }),
      } as V3UMLElement
    } else {
      elements[node.id] = baseV3
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
    } as V3UMLRelationship
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/* -------------------------------------------------------------------------- */
/* NNDiagram migrator                                                    */
/* -------------------------------------------------------------------------- */

/**
 * NNDiagram v3 → v4 migrator. Wraps `convertV3ToV4` with a type
 * guard. Big-picture changes vs. v3 (per `uml-v4-shape.md` NNDiagram §):
 *
 *  - Per-attribute UMLElements (e.g. `KernelDimAttributeConv2D`) collapse
 *    onto the parent layer's `data.attributes: Record<string, unknown>`.
 *    Booleans normalise to JS `boolean`; numerics stay strings to match
 *    the inline editor's text widget.
 *  - Layer nodes inside an `NNContainer` get `parentId = container.id`
 *    via the standard owner → parentId mapping in `convertV3ElementToV4Node`.
 *  - `NNReference.referenceTarget` survives as plain data.
 *  - Section helpers (`NNSectionTitle`, `NNSectionSeparator`) are dropped
 *    by the migrator.
 *
 * slugs that collide across layer kinds (`dimension`
 * on Pooling vs BatchNormalization) emit in qualified form
 * (`pooling.dimension` / `batch_normalization.dimension`). 's
 * backend processor uses the same convention.
 */
export function migrateNNDiagramV3ToV4(
  data: V3DiagramFormat | V3UMLModel,
  options: Omit<V3ConversionOptions, "expectedType"> = {}
): UMLModel {
  const v4 = convertV3ToV4(data, { ...options, expectedType: "NNDiagram" })
  if (v4.type !== "NNDiagram") {
    throw new Error(
      `migrateNNDiagramV3ToV4: expected NNDiagram, got ${v4.type}`
    )
  }
  // One-time NNComposition endpoint normalization: v3 kept whichever
  // source/target order the drag produced and reversed the *rendered*
  // path when the container was the source
  // (`nn-composition-component.tsx`). v4 normalizes the data instead —
  // NNContainer at the target end, rhombus on `markerEnd` (see
  // `normalizeNNCompositionEndpoints`).
  const nodeTypeById = new Map(v4.nodes.map((n) => [n.id, n.type as string]))
  v4.edges = v4.edges.map((edge) => {
    if ((edge.type as string) !== "NNComposition") return edge
    const normalized = normalizeNNCompositionEndpoints(
      {
        source: edge.source,
        target: edge.target,
        sourceHandle: edge.sourceHandle,
        targetHandle: edge.targetHandle,
      },
      nodeTypeById.get(edge.source),
      nodeTypeById.get(edge.target)
    )
    return normalized.source === edge.source ? edge : { ...edge, ...normalized }
  })
  return v4
}

/** v4 layer-node kinds that share the flat-`attributes` shape. */
const NN_LAYER_KINDS: ReadonlySet<string> = new Set([
  "Conv1DLayer",
  "Conv2DLayer",
  "Conv3DLayer",
  "PoolingLayer",
  "RNNLayer",
  "LSTMLayer",
  "GRULayer",
  "LinearLayer",
  "FlattenLayer",
  "EmbeddingLayer",
  "DropoutLayer",
  "LayerNormalizationLayer",
  "BatchNormalizationLayer",
  "TensorOp",
  "Configuration",
  "TrainingDataset",
  "TestDataset",
])

/**
 * Inverse migrator: v4 NNDiagram → v3 `UMLModel`. Re-expands the
 * collapsed `data.attributes` dict back into per-attribute child
 * elements pointing at the layer via `owner`. The reconstructed v3
 * attribute element-type string is recovered from the (layerKind,
 * slug) pair via `v3AttributeTypeFor`. Attributes whose slugs aren't
 * recognised (rare; would only happen if the user added a custom
 * field via direct JSON editing) are dropped on emit — the round-trip
 * test fixtures use only canonical slugs.
 */
export function convertV4ToV3NN(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  for (const node of v4.nodes) {
    const nt = node.type as string
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(nt),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    if (NN_LAYER_KINDS.has(nt)) {
      const data = node.data as Record<string, unknown> & {
        attributes?: Record<string, unknown>
        description?: string
        assessmentNote?: string
      }
      const attrs = data.attributes ?? {}
      // Name attribute value: the instance name the backend reads.
      const instanceName =
        typeof attrs["name"] === "string" && attrs["name"] !== ""
          ? (attrs["name"] as string)
          : baseV3.name
      // Re-emit one v3 element per (slug, value) pair.
      const ownedAttributeIds: string[] = []
      // Always synthesize the `Name*` attribute element that v3 expected
      // alongside the layer; its value is the layer's `name`.
      const nameType = v3AttributeTypeFor(nt, "name")
      if (nameType) {
        const nameId = `${node.id}-name`
        elements[nameId] = {
          id: nameId,
          name: nameType,
          type: nameType,
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          value: instanceName,
        } as V3UMLElement & { value?: unknown }
        ownedAttributeIds.push(nameId)
      }
      for (const [key, value] of Object.entries(attrs)) {
        if (key === "name") continue // emitted above
        // Strip the layer-kind prefix off qualified slugs.
        const plainSlug = key.includes(".") ? key.split(".").pop()! : key
        const v3Type = v3AttributeTypeFor(nt, plainSlug)
        if (!v3Type) continue
        const childId = `${node.id}-attr-${plainSlug}`
        const v3Value =
          typeof value === "boolean"
            ? value
              ? "true"
              : "false"
            : value === null || value === undefined
              ? ""
              : String(value)
        elements[childId] = {
          id: childId,
          name: v3Type,
          type: v3Type,
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          value: v3Value,
        } as V3UMLElement & { value?: unknown }
        ownedAttributeIds.push(childId)
      }
      elements[node.id] = {
        ...baseV3,
        ...(data.description && { description: data.description }),
        ...(data.assessmentNote && { assessmentNote: data.assessmentNote }),
        ownedElements: ownedAttributeIds,
      } as V3UMLElement & { ownedElements?: string[]; description?: string }
    } else if (nt === "NNContainer") {
      const data = node.data as Record<string, unknown> & {
        entryLayerId?: string
        description?: string
        input_var?: string
        return_vars?: string[]
      }
      elements[node.id] = {
        ...baseV3,
        ...(data.entryLayerId && { entryLayerId: data.entryLayerId }),
        ...(data.description && { description: data.description }),
        ...(data.input_var && { input_var: data.input_var }),
        ...(Array.isArray(data.return_vars) &&
          data.return_vars.length > 0 && {
            return_vars: data.return_vars.join(", "),
          }),
      } as V3UMLElement & { entryLayerId?: string; description?: string }
    } else if (nt === "NNReference") {
      // Emit both the v4 `referenceTarget` and the v3
      // legacy `referencedNN` field so a round-trip through the v3
      // editor (which still reads `referencedNN`) preserves the
      // reference target.
      const data = node.data as Record<string, unknown> & {
        referenceTarget?: string
      }
      elements[node.id] = {
        ...baseV3,
        ...(data.referenceTarget && {
          referenceTarget: data.referenceTarget,
          referencedNN: data.referenceTarget,
        }),
      } as V3UMLElement & { referenceTarget?: string; referencedNN?: string }
    } else {
      elements[node.id] = baseV3
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
    } as V3UMLRelationship
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/**
 * Normalise a v4 model on load.
 *
 * Per inline-body design, `AgentStateBody` /
 * `AgentStateFallbackBody` MUST live on the parent AgentState's
 * `data.bodies` array — they must NEVER appear as separate top-level
 * React-Flow nodes. The v3→v4 migrator already folds them, but legacy
 * v4 fixtures (or future bugs that re-introduce floating bodies) can
 * still ship a model that violates the invariant.
 *
 * This pass walks the v4 nodes once, finds every floating body node
 * (no `parentId`), folds it onto the *nearest* AgentState (by Euclidean
 * distance from its `position`), and drops the floating node. Nodes
 * that already have a `parentId` pointing at a v4 AgentState are still
 * absorbed (they should never have been split children either, given
 * the inline-body shape). Orphans without any AgentState in the
 * diagram are dropped with a warning — there is no parent to attach
 * them to.
 */
export function normalizeAgentBodies(model: UMLModel): UMLModel {
  if (model.type !== "AgentDiagram") return model
  // Removed `AgentStateBody` / `AgentStateFallbackBody`
  // from the canonical `DiagramNodeType` registry, so we compare against
  // the raw string form to detect legacy floating nodes.
  const isBodyType = (t: string): boolean =>
    t === "AgentStateBody" || t === "AgentStateFallbackBody"
  const isFallbackType = (t: string): boolean =>
    t === "AgentStateFallbackBody"
  const isAgentStateType = (t: string): boolean => t === "AgentState"

  const floatingBodies = model.nodes.filter((n) => isBodyType(n.type as string))
  if (floatingBodies.length === 0) return model

  const agentStates = model.nodes.filter((n) =>
    isAgentStateType(n.type as string)
  )
  if (agentStates.length === 0) {
    log.warn(
      `normalizeAgentBodies: dropping ${floatingBodies.length} floating ` +
        `AgentStateBody node(s) — no AgentState parent exists in the diagram.`
    )
    return {
      ...model,
      nodes: model.nodes.filter((n) => !isBodyType(n.type as string)),
    }
  }

  const distSq = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)
  // Host choice (a floating body must never silently move to another state):
  //  1. an explicit `parentId` that names an AgentState always wins;
  //  2. an ownerless row is attached to the state whose bounds contain its
  //     position (nearest such state);
  //  3. with a single AgentState there is no other state it could be moved
  //     to, so the row attaches to it even when it floats outside;
  //  4. otherwise (several states, none containing the row) the row is
  //     dropped with a warning rather than guessed onto the nearest one.
  const containsPoint = (s: BesserNode, pt: { x: number; y: number }) => {
    const w = s.width ?? s.measured?.width ?? 0
    const h = s.height ?? s.measured?.height ?? 0
    return (
      pt.x >= s.position.x &&
      pt.x <= s.position.x + w &&
      pt.y >= s.position.y &&
      pt.y <= s.position.y + h
    )
  }
  const findHostState = (body: BesserNode): BesserNode | undefined => {
    if (body.parentId) {
      const p = agentStates.find((s) => s.id === body.parentId)
      if (p) return p
    }
    if (agentStates.length === 1) return agentStates[0]
    let best: BesserNode | undefined
    let bestD = Infinity
    for (const s of agentStates) {
      if (!containsPoint(s, body.position)) continue
      const d = distSq(s.position, body.position)
      if (d < bestD) {
        best = s
        bestD = d
      }
    }
    return best
  }

  // Build per-host buckets of folded body rows, split by section. Replaces
  // the prior single-bucket approach that tagged rows with `kind: 'fallback'`.
  type RowBuckets = {
    bodies: Array<Record<string, unknown>>
    fallbackBodies: Array<Record<string, unknown>>
  }
  const newRowsByHost: Record<string, RowBuckets> = {}
  const droppedBodies: string[] = []
  let foldedCount = 0
  for (const body of floatingBodies) {
    const host = findHostState(body)
    if (!host) {
      droppedBodies.push(body.id)
      continue
    }
    foldedCount++
    const d = (body.data ?? {}) as Record<string, unknown>
    const isFallback = isFallbackType(body.type as string)
    // Same field set as the v3 fold (`v3RowToV4`): name + replyType, the
    // session / GUI passthrough fields and the reply-type extras.
    const row: Record<string, unknown> = { id: body.id }
    for (const key of [
      "name",
      "replyType",
      ...AGENT_ROW_PASSTHROUGH_FIELDS,
      ...AGENT_ROW_EXTRA_FIELDS,
    ]) {
      if (d[key] !== undefined) row[key] = d[key]
    }
    if (!newRowsByHost[host.id])
      newRowsByHost[host.id] = { bodies: [], fallbackBodies: [] }
    if (isFallback) newRowsByHost[host.id].fallbackBodies.push(row)
    else newRowsByHost[host.id].bodies.push(row)
  }

  const nodes = model.nodes
    .filter((n) => !isBodyType(n.type as string))
    .map((n) => {
      if (!isAgentStateType(n.type as string)) return n
      const adds = newRowsByHost[n.id]
      if (!adds || (adds.bodies.length === 0 && adds.fallbackBodies.length === 0))
        return n
      const existingBodies =
        ((n.data as { bodies?: Array<Record<string, unknown>> }).bodies ?? [])
      const existingFallback =
        ((n.data as { fallbackBodies?: Array<Record<string, unknown>> })
          .fallbackBodies ?? [])
      return {
        ...n,
        data: {
          ...n.data,
          bodies: [...existingBodies, ...adds.bodies],
          fallbackBodies: [...existingFallback, ...adds.fallbackBodies],
        },
      } as BesserNode
    })

  if (droppedBodies.length > 0) {
    log.warn(
      `normalizeAgentBodies: dropped ${droppedBodies.length} ownerless ` +
        `floating body row(s) outside every AgentState: ` +
        `${droppedBodies.join(", ")}.`
    )
  }
  log.warn(
    `normalizeAgentBodies: folded ${foldedCount} floating ` +
      `AgentStateBody node(s) onto their parent AgentState's data.bodies.`
  )
  return { ...model, nodes }
}

/**
 * Fold legacy `AgentIntentBody` /
 * `AgentIntentDescription` / `AgentIntentObjectComponent` child nodes
 * onto their parent `AgentIntent.data.{training_phrases, intent_description,
 * entity_slots}`, then remove the children from the node list.
 *
 * v3 (and) rendered each row as a separate React-Flow node anchored
 * via `parentId`. The user requested the rows live inline on the parent
 * intent SVG, matching how `Class` renders attribute rows and
 * `AgentState` renders body rows. This normaliser runs on every model
 * load so legacy fixtures, templates, and locally-stored projects
 * surface the new inline shape.
 *
 *  - `AgentIntentBody` children → append `{id, name}` to
 *    `parent.data.training_phrases`.
 *  - `AgentIntentDescription` children → set
 *    `parent.data.intent_description` (only when the parent doesn't
 *    already have a non-empty value, so explicit parent text wins).
 *  - `AgentIntentObjectComponent` children → append
 *    `{id, name, entity, slot, value}` to `parent.data.entity_slots`.
 *  - Orphan intent children (no matching parent) are dropped along with
 *    any edges referencing them.
 *
 * Returns the input model by reference when no transformation was
 * needed.
 */
function normalizeAgentIntentChildren(model: UMLModel): UMLModel {
  if (model.type !== "AgentDiagram") return model
  const isIntentChildType = (t: string): boolean =>
    t === "AgentIntentBody" ||
    t === "AgentIntentDescription" ||
    t === "AgentIntentObjectComponent"
  const isAgentIntentType = (t: string): boolean => t === "AgentIntent"

  const intentIds = new Set(
    model.nodes
      .filter((n) => isAgentIntentType(n.type as string))
      .map((n) => n.id)
  )

  // Collect children to fold, grouped by parent intent.
  type PhraseRow = { id: string; name: string }
  type SlotRow = {
    id: string
    name: string
    entity?: string
    slot?: string
    value?: string
  }
  const phrasesByParent: Record<string, PhraseRow[]> = {}
  const slotsByParent: Record<string, SlotRow[]> = {}
  const descriptionByParent: Record<string, string> = {}
  const droppedIds = new Set<string>()
  const foldedIds = new Set<string>()

  for (const n of model.nodes) {
    if (!isIntentChildType(n.type as string)) continue
    if (!n.parentId || !intentIds.has(n.parentId)) {
      droppedIds.add(n.id)
      continue
    }
    const d = (n.data ?? {}) as Record<string, unknown>
    const name = typeof d.name === "string" ? d.name : ""
    const nodeType = n.type as string
    if (nodeType === "AgentIntentBody") {
      const row: PhraseRow = { id: n.id, name }
      ;(phrasesByParent[n.parentId] ??= []).push(row)
      foldedIds.add(n.id)
    } else if (nodeType === "AgentIntentDescription") {
      // First non-empty wins per parent; the parent's own
      // `intent_description` is preferred over child text downstream.
      if (
        descriptionByParent[n.parentId] === undefined ||
        descriptionByParent[n.parentId] === ""
      ) {
        descriptionByParent[n.parentId] = name
      }
      foldedIds.add(n.id)
    } else if (nodeType === "AgentIntentObjectComponent") {
      const row: SlotRow = {
        id: n.id,
        name,
        ...(typeof d.entity === "string" && { entity: d.entity }),
        ...(typeof d.slot === "string" && { slot: d.slot }),
        ...(typeof d.value === "string" && { value: d.value }),
      }
      ;(slotsByParent[n.parentId] ??= []).push(row)
      foldedIds.add(n.id)
    }
  }

  if (droppedIds.size === 0 && foldedIds.size === 0) return model

  const normalizedNodes: BesserNode[] = []
  for (const n of model.nodes) {
    if (droppedIds.has(n.id) || foldedIds.has(n.id)) continue
    if ((n.type as string) === "AgentIntent") {
      const phraseAdds = phrasesByParent[n.id] ?? []
      const slotAdds = slotsByParent[n.id] ?? []
      const descAdd = descriptionByParent[n.id]
      if (phraseAdds.length === 0 && slotAdds.length === 0 && descAdd === undefined) {
        normalizedNodes.push(n)
        continue
      }
      const existingData = (n.data ?? {}) as Record<string, unknown>
      const existingPhrases =
        (existingData.training_phrases as PhraseRow[] | undefined) ?? []
      const existingSlots =
        (existingData.entity_slots as SlotRow[] | undefined) ?? []
      const existingDescription =
        typeof existingData.intent_description === "string"
          ? existingData.intent_description
          : ""
      const mergedDescription =
        existingDescription !== "" ? existingDescription : descAdd ?? ""
      const nextData: Record<string, unknown> = {
        ...existingData,
        ...(phraseAdds.length > 0 && {
          training_phrases: [...existingPhrases, ...phraseAdds],
        }),
        ...(slotAdds.length > 0 && {
          entity_slots: [...existingSlots, ...slotAdds],
        }),
        ...(mergedDescription !== "" && {
          intent_description: mergedDescription,
        }),
      }
      normalizedNodes.push({ ...n, data: nextData } as BesserNode)
    } else {
      normalizedNodes.push(n)
    }
  }

  let nextEdges = model.edges
  if (droppedIds.size > 0 || foldedIds.size > 0) {
    const removed = new Set<string>([...droppedIds, ...foldedIds])
    nextEdges = model.edges.filter(
      (e) => !removed.has(e.source) && !removed.has(e.target)
    )
  }
  if (droppedIds.size > 0) {
    log.warn(
      `normalizeAgentIntentChildren: dropped ${droppedIds.size} orphan ` +
        `AgentIntent child node(s) — no matching AgentIntent parent.`
    )
  }
  if (foldedIds.size > 0) {
    log.warn(
      `normalizeAgentIntentChildren: folded ${foldedIds.size} legacy ` +
        `AgentIntent child node(s) onto their parent's inline data arrays.`
    )
  }
  return { ...model, nodes: normalizedNodes, edges: nextEdges }
}

/**
 * Normalise OCL constraint node types. Templates
 * (Library_OCL.json, team_player_ocl.json) ship the canvas-level OCL
 * constraint with a lowercase `type: "classoclconstraint"` instead of
 * the canonical `type: "ClassOCLConstraint"` registered in the v4 node
 * registry, which prevents the React-Flow renderer from picking up the
 * right component. Re-keys legacy `constraint` field onto `expression`
 * so v3 wire-form OCL bodies surface in the inspector.
 */
function normalizeOCLConstraintNodes(model: UMLModel): UMLModel {
  const isLegacyOclType = (t: unknown): boolean =>
    typeof t === "string" && t.toLowerCase() === "classoclconstraint"
  const isLegacyOclLinkType = (t: unknown): boolean =>
    typeof t === "string" && t.toLowerCase() === "classocllink"

  let touchedNodes = 0
  const normalizedNodes = model.nodes.map((n) => {
    if (!isLegacyOclType(n.type)) return n
    touchedNodes += 1
    const d = (n.data ?? {}) as Record<string, unknown>
    const nextData: Record<string, unknown> = { ...d }
    if (
      (nextData.expression === undefined || nextData.expression === "") &&
      typeof nextData.constraint === "string"
    ) {
      nextData.expression = nextData.constraint
    }
    delete nextData.constraint
    return {
      ...n,
      type: "ClassOCLConstraint",
      data: nextData,
    } as BesserNode
  })

  let touchedEdges = 0
  const normalizedEdges = model.edges.map((e) => {
    if (!isLegacyOclLinkType(e.type)) return e
    touchedEdges += 1
    return { ...e, type: "ClassOCLLink" } as BesserEdge
  })

  if (touchedNodes === 0 && touchedEdges === 0) return model
  log.warn(
    `normalizeOCLConstraintNodes: normalised ${touchedNodes} OCL node ` +
      `type(s) and ${touchedEdges} OCL edge type(s) to canonical casing.`
  )
  return { ...model, nodes: normalizedNodes, edges: normalizedEdges }
}

/**
 * Canonicalise the casing of the three reserved class stereotypes
 * (`Abstract` / `Interface` / `Enumeration`). Older backend exports
 * (and third-party fixtures) emitted lowercase `"abstract"` /
 * `"enumeration"`, but every frontend comparison site
 * (`ClassSVG`, `HeaderSection`, `isEnumerationClassNode`, the type
 * pickers, …) compares case-sensitively against the `ClassType` enum —
 * lowercase imports rendered enums as plain classes and lost abstract
 * italics. Freeform stereotypes (e.g. `"entity"`) are user content and
 * pass through untouched.
 *
 * Defense-in-depth: the companion backend now emits canonical casing
 * itself; this pass keeps already-saved exports and older backends
 * rendering correctly.
 */
function normalizeClassStereotypeCase(model: UMLModel): UMLModel {
  const CANONICAL: Record<string, ClassType> = {
    abstract: ClassType.Abstract,
    interface: ClassType.Interface,
    enumeration: ClassType.Enumeration,
  }

  let touched = 0
  const normalizedNodes = model.nodes.map((n) => {
    if (n.type !== "class") return n
    const d = (n.data ?? {}) as Record<string, unknown>
    if (typeof d.stereotype !== "string") return n
    const canonical = CANONICAL[d.stereotype.trim().toLowerCase()]
    if (canonical === undefined || d.stereotype === canonical) return n
    touched += 1
    return { ...n, data: { ...d, stereotype: canonical } } as BesserNode
  })

  if (touched === 0) return model
  log.warn(
    `normalizeClassStereotypeCase: canonicalised ${touched} class ` +
      `stereotype value(s) to ClassType casing.`
  )
  return { ...model, nodes: normalizedNodes }
}

/**
 * Split legacy fused method names (`"+ run(): any"`) into structured
 * `visibility` / `name` / `parameters[]` / `returnType`. Imported v3 rows
 * kept the whole signature in `name`, so the inspector showed the wrong
 * visibility / return type and editing them changed nothing on the canvas.
 * The rendered text stays what develop showed: a visibility-prefixed name
 * without a `: type` suffix declared no return type (develop ignored the
 * stored `attributeType`, which often holds junk such as `"int): any"`).
 */
function normalizeLegacyMethodRow(row: ClassNodeElement): ClassNodeElement {
  const raw = row.name ?? ""
  const split = splitLegacyMethodSignature(raw)
  if (!split) return row

  let returnType: string
  if (split.returnType !== undefined) {
    returnType = split.returnType
  } else if (/^[+\-#~]\s/.test(raw.trim())) {
    returnType = ""
  } else {
    const stored = row.attributeType ?? row.returnType ?? ""
    returnType = /[()]/.test(stored) ? "" : stored
  }

  const existing = row.parameters ?? []
  const parameters = split.parameters
    ? split.parameters.map((p, index) => {
        const match = existing.find((e) => e.name === p.name) ?? existing[index]
        // Derived from the method id so loading the same model twice yields the same ids.
        return { ...p, id: match?.id ?? `${row.id ?? "method"}-param-${index}` }
      })
    : row.parameters

  return {
    ...row,
    name: split.name,
    visibility: split.visibility ?? row.visibility ?? "public",
    attributeType: returnType,
    returnType,
    ...(parameters !== undefined && { parameters }),
  }
}

function normalizeLegacyMethodSignatures(model: UMLModel): UMLModel {
  let touched = 0
  const nodes = model.nodes.map((n) => {
    if (n.type !== "class") return n
    const d = n.data as ClassNodeProps | undefined
    if (!d || !Array.isArray(d.methods)) return n
    let changed = false
    const methods = d.methods.map((row) => {
      const next = normalizeLegacyMethodRow(row)
      if (next !== row) changed = true
      return next
    })
    if (!changed) return n
    touched += 1
    return { ...n, data: { ...d, methods } } as BesserNode
  })
  if (touched === 0) return model
  return { ...model, nodes }
}

/**
 * Split legacy user-model criterion rows (`name: "age < 18"`, no `value`)
 * into `name` / `attributeOperator` / `value`, so inspector edits reach
 * the canvas and the inspector shows the stored value. An explicit
 * `attributeOperator` / `value` wins over what the name embeds.
 */
function normalizeUserCriterionRow<
  T extends { name?: string; attributeOperator?: string; value?: unknown },
>(row: T): T {
  if (typeof row.name !== "string") return row
  const parsed = parseUserCriterion(row.name)
  if (!parsed || !parsed.name) return row
  const hasValue =
    row.value !== undefined && row.value !== null && row.value !== ""
  return {
    ...row,
    name: parsed.name,
    attributeOperator: row.attributeOperator ?? parsed.operator,
    ...(!hasValue && parsed.value !== "" && { value: parsed.value }),
  }
}

function normalizeUserCriterionRows(model: UMLModel): UMLModel {
  let touched = 0
  const nodes = model.nodes.map((n) => {
    if (n.type === "UserModelAttribute") {
      const d = n.data as { name?: string; attributeOperator?: string }
      const next = normalizeUserCriterionRow(d)
      if (next === d) return n
      touched += 1
      return { ...n, data: next } as BesserNode
    }
    if (n.type !== "UserModelName") return n
    const d = n.data as { attributes?: { name?: string }[] } | undefined
    if (!d || !Array.isArray(d.attributes)) return n
    let changed = false
    const attributes = d.attributes.map((row) => {
      const next = normalizeUserCriterionRow(row)
      if (next !== row) changed = true
      return next
    })
    if (!changed) return n
    touched += 1
    return { ...n, data: { ...d, attributes } } as BesserNode
  })
  if (touched === 0) return model
  return { ...model, nodes }
}

/**
 * Unconditional v4 normalization pass.
 *
 * Runs on EVERY model load — including `version: "4.0.0"` templates and
 * locally stored projects that bypass the v3→v4 migrator. Each sub-pass
 * returns the input model by reference when no transformation was
 * needed, so a clean v4 model flows through unchanged
 * (`normalizeV4Model(m) === m`).
 *
 * Pipeline:
 *  1. `normalizeAgentBodies` — fold orphan AgentStateBody /
 *     AgentStateFallbackBody onto their parent's `data.bodies`.
 *  2. `normalizeAgentIntentChildren` — ensure AgentIntent child rows
 *     render inline (extent + draggable) and drop orphans.
 *  3. `normalizeOCLConstraintNodes` — canonicalise the OCL node /
 *     edge type names (lowercase → PascalCase) and re-key legacy
 *     `constraint` field onto `expression`.
 *  4. `normalizeClassStereotypeCase` — case-fold the reserved class
 *     stereotypes (`abstract` → `Abstract`, …) emitted lowercase by
 *     older backends; freeform stereotypes untouched.
 */
export function normalizeV4Model(model: UMLModel): UMLModel {
  let m = model
  m = normalizeAgentBodies(m)
  m = normalizeAgentBodyKindToArrays(m)
  m = normalizeAgentIntentChildren(m)
  m = normalizeAgentReasoningPrimitiveDefaults(m)
  m = normalizeAgentInitialMarker(m)
  m = normalizeOCLConstraintNodes(m)
  m = normalizeClassStereotypeCase(m)
  m = normalizeLegacyMethodSignatures(m)
  m = normalizeUserCriterionRows(m)
  m = normalizeStateBodyNodesInline(m)
  // Class associations: legacy ClassUnidirectional → ClassBidirectional and
  // explicit, rule-abiding `sourceNavigable` / `targetNavigable` flags.
  m = normalizeModelAssociationNavigability(m)
  // BPMN: top-level flow nodes / artifacts that visually sit inside a pool,
  // lane or expanded subprocess get that container as `parentId`, so moving
  // the container moves its content (utils/bpmnContainment.ts).
  m = adoptBpmnContainment(m)
  m = stripComponentDependencyPermission(m)
  return m
}

/** develop drops an older agent's `{permission: ...}` from a Component dependency on every load. */
function stripComponentDependencyPermission(model: UMLModel): UMLModel {
  let touched = false
  const edges = model.edges.map((e) => {
    if (e.type !== "ComponentDependency") return e
    const data = (e.data ?? {}) as Record<string, unknown>
    const stereotype = typeof data.stereotype === "string" ? data.stereotype : undefined
    const stripped = stereotype?.replace(/\s*\{permission:[^}]*\}/gi, "")
    if (stripped === stereotype && !("permission" in data)) return e
    touched = true
    const { permission: _permission, ...rest } = data
    return { ...e, data: { ...rest, ...(stereotype !== undefined && { stereotype: stripped }) } } as typeof e
  })
  return touched ? { ...model, edges } : model
}

/**
 * Seed develop's deserialize defaults on the agent capability-primitive
 * nodes (`AgentTool` / `AgentSkill` / `AgentWorkspace`) plus the
 * data-only `AgentLLM`. Mirrors the v3 `deserialize()` methods
 * (`agent-tool.ts`, `agent-skill.ts`, `agent-workspace.ts`,
 * `agent-llm.ts`): templates or hand-written v4 fixtures that omit a
 * field surface in the editor with the same value v3 would have applied
 * (planning/streaming/writable true, max_read_bytes 200000, empty
 * strings elsewhere). Reasoning-state defaults are handled in the
 * `AgentState` V3→V4 case (the fold), not here.
 */
function normalizeAgentReasoningPrimitiveDefaults(model: UMLModel): UMLModel {
  const DEFAULTS: Record<string, Record<string, unknown>> = {
    // No `AgentReasoningState` entry: reasoning-state defaulting now
    // happens inside the `AgentState` V3→V4 case (`stateType:
    // "reasoning"` seeds max_steps / planning / streaming defaults).
    AgentTool: { description: "", code: "" },
    AgentSkill: { content: "", description: "" },
    AgentWorkspace: {
      path: "",
      description: "",
      writable: true,
      max_read_bytes: 200000,
    },
    // Data-only LLM definition — develop `agent-llm.ts` deserialize
    // defaults. `parameters` is intentionally seeded per-node below
    // (fresh object each time) to avoid sharing one mutable reference.
    AgentLLM: {
      provider: "openai",
      num_previous_messages: 1,
      global_context: "",
    },
  }
  let touched = 0
  const nodes = model.nodes.map((n) => {
    const defaults = typeof n.type === "string" ? DEFAULTS[n.type] : undefined
    if (!defaults) return n
    const data = (n.data ?? {}) as Record<string, unknown>
    const missing = Object.keys(defaults).filter(
      (key) => data[key] === undefined
    )
    // AgentLLM `parameters` default needs a fresh `{}` per node (a
    // shared reference in DEFAULTS would alias across nodes).
    const needsParameters =
      (n.type as string) === "AgentLLM" && data.parameters === undefined
    if (missing.length === 0 && !needsParameters) return n
    touched += 1
    const patch: Record<string, unknown> = {}
    for (const key of missing) patch[key] = defaults[key]
    if (needsParameters) patch.parameters = {}
    return { ...n, data: { ...data, ...patch } } as BesserNode
  })
  if (touched === 0) return model
  log.warn(
    `normalizeAgentReasoningPrimitiveDefaults: seeded missing defaults on ` +
      `${touched} reasoning-primitive node(s).`
  )
  return { ...model, nodes }
}

/**
 * The agent's entry state is drawn as on the state machine canvas: a
 * `StateInitialNode` marker wired to the state by an
 * `AgentStateTransitionInit` edge. Older v4 models (and the backend's
 * B-UML import) flag the state with `data.initial` instead; turn the first
 * flagged state without a marker into marker + init edge and drop the flag.
 *
 * Gated to `AgentDiagram`; idempotent (a model without the flag is
 * returned by reference).
 */
function normalizeAgentInitialMarker(model: UMLModel): UMLModel {
  if (model.type !== "AgentDiagram") return model
  const flagged = model.nodes.filter(
    (n) =>
      n.type === "AgentState" &&
      (n.data as { initial?: boolean } | undefined)?.initial !== undefined
  )
  if (flagged.length === 0) return model

  const markerIds = new Set(
    model.nodes.filter((n) => n.type === "StateInitialNode").map((n) => n.id)
  )
  const hasMarker = model.edges.some(
    (e) => e.type === "AgentStateTransitionInit" || markerIds.has(e.source)
  )
  const initialState = flagged.find(
    (n) => (n.data as { initial?: boolean }).initial === true
  )

  const nodes = model.nodes.map((n) => {
    if (!flagged.includes(n)) return n
    const { initial: _initial, ...data } = n.data as Record<string, unknown>
    return { ...n, data } as BesserNode
  })
  const edges = [...model.edges]
  if (initialState && !hasMarker) {
    const markerId = `${initialState.id}__initial`
    const stateHeight = initialState.height ?? initialState.measured?.height ?? 100
    nodes.push({
      id: markerId,
      type: "StateInitialNode",
      position: {
        x: initialState.position.x - 120,
        y: initialState.position.y + stateHeight / 2 - 22.5,
      },
      width: 45,
      height: 45,
      measured: { width: 45, height: 45 },
      data: { name: "" },
    } as BesserNode)
    edges.push({
      id: `${initialState.id}__initial-edge`,
      type: "AgentStateTransitionInit",
      source: markerId,
      target: initialState.id,
      sourceHandle: "right",
      targetHandle: "left",
      data: { params: {}, points: [] },
    } as BesserEdge)
  }
  return { ...model, nodes, edges }
}

/**
 * v3 parity: fold any floating `StateBody` / `StateFallbackBody` React
 * Flow child nodes onto their parent `State.data.bodies` /
 * `State.data.fallbackBodies` inline arrays, then remove the floating
 * nodes from the diagram. Mirrors `normalizeAgentBodies`. v3 ships them
 * as labelled rows on the parent state, not as separate canvas nodes.
 */
function normalizeStateBodyNodesInline(model: UMLModel): UMLModel {
  // `n.type` is a wide node-type union that predates the state-machine
  // registration (state-machine node types are runtime-registered via
  // `registerNodeTypes` in `nodes/stateMachineDiagram/index.ts`, not
  // part of the static `DiagramNodeType` union built from
  // `defaultNodeTypes`); compare via string to avoid a spurious
  // no-overlap error, mirroring the AgentState pattern below.
  const bodyChildren = model.nodes.filter((n) => {
    const nt = n.type as string
    return nt === "StateBody" || nt === "StateFallbackBody"
  })
  if (bodyChildren.length === 0) return model

  const parentOf: Record<string, {
    bodies: { id: string; name: string }[]
    fallbackBodies: { id: string; name: string }[]
  }> = {}
  for (const child of bodyChildren) {
    const pid = (child as { parentId?: string }).parentId
    if (!pid) continue
    const slot = (parentOf[pid] ??= { bodies: [], fallbackBodies: [] })
    const row = {
      id: child.id,
      name:
        ((child.data as { name?: string } | undefined) ?? {}).name ?? "",
    }
    if ((child.type as string) === "StateFallbackBody") slot.fallbackBodies.push(row)
    else slot.bodies.push(row)
  }
  if (Object.keys(parentOf).length === 0) return model

  const nodes = model.nodes
    .filter((n) => {
      const nt = n.type as string
      return nt !== "StateBody" && nt !== "StateFallbackBody"
    })
    .map((n) => {
      if ((n.type as string) !== "State") return n
      const adds = parentOf[n.id]
      if (!adds) return n
      const data = n.data as Record<string, unknown> & {
        bodies?: Array<{ id: string; name?: string }>
        fallbackBodies?: Array<{ id: string; name?: string }>
      }
      return {
        ...n,
        data: {
          ...data,
          bodies: [...(data.bodies ?? []), ...adds.bodies],
          ...(adds.fallbackBodies.length > 0 && {
            fallbackBodies: [
              ...(data.fallbackBodies ?? []),
              ...adds.fallbackBodies,
            ],
          }),
        },
      } as BesserNode
    })
  log.warn(
    `normalizeStateBodyNodesInline: folded ${bodyChildren.length} StateBody / ` +
      `StateFallbackBody node(s) onto their parent State's data arrays.`
  )
  return { ...model, nodes }
}

/**
 * Split legacy AgentState body rows that carry a `kind: "fallback"`
 * discriminator into the new `data.fallbackBodies[]` array. The `kind`
 * field is dropped from every body row regardless of value. Runs on every
 * v4 load so locally-stored projects from before the split surface in the
 * new shape.
 */
function normalizeAgentBodyKindToArrays(model: UMLModel): UMLModel {
  type LegacyRow = { id: string; kind?: string } & Record<string, unknown>
  let touched = 0
  const nodes = model.nodes.map((n) => {
    // `n.type` is a wide node-type union that predates the AgentState
    // registration; compare via string to avoid a spurious no-overlap.
    if ((n.type as string) !== "AgentState") return n
    const data = n.data as Record<string, unknown> & {
      bodies?: LegacyRow[]
      fallbackBodies?: LegacyRow[]
    }
    const bodies = data.bodies ?? []
    const hasLegacyKind = bodies.some((r) => r && r.kind !== undefined)
    if (!hasLegacyKind) return n
    const main: LegacyRow[] = []
    const fallback: LegacyRow[] = data.fallbackBodies
      ? data.fallbackBodies.slice()
      : []
    for (const r of bodies) {
      const { kind, ...rest } = r
      if (kind === "fallback") fallback.push(rest as LegacyRow)
      else main.push(rest as LegacyRow)
    }
    touched += 1
    return {
      ...n,
      data: {
        ...data,
        bodies: main,
        ...(fallback.length > 0 && { fallbackBodies: fallback }),
      },
    } as BesserNode
  })
  if (touched === 0) return model
  log.warn(
    `normalizeAgentBodyKindToArrays: migrated ${touched} AgentState node(s) ` +
      `from kind-discriminated bodies[] to split bodies[] / fallbackBodies[].`
  )
  return { ...model, nodes }
}

/**
 * Universal import function that handles v2, v3 and v4 formats
 */
export function importDiagram(data: unknown): UMLModel {
  if (isV4Format(data)) {
    // Normalise v4 input on load.
    // Templates that ship `version: "4.0.0"` but the legacy
    // separate-child-nodes shape (orphan AgentStateBody, missing
    // extent/draggable on intent children, lowercase OCL types) are
    // canonicalised before the editor sees them.
    return normalizeV4Model(data)
  }

  if (isV3Format(data)) {
    // Run the v4 normalizer over the migrator's
    // output as well — the v3→v4 fold logic can still leave orphans
    // and the resulting v4 model should be canonicalised before
    // reaching the editor.
    return normalizeV4Model(convertV3ToV4(data))
  }

  if (isV2Format(data)) {
    return normalizeV4Model(convertV2ToV4(data))
  }

  const wrapper = data as { model?: unknown } | null | undefined
  if (wrapper?.model) {
    //playground
    return importDiagram(wrapper.model)
  }

  throw new Error(
    "Unsupported diagram format. Only 2.x.x, 3.x.x and 4.x.x formats are supported."
  )
}
