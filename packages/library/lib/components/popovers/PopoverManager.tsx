import {
  useDiagramStore,
  usePopoverStore,
  useMetadataStore,
} from "@/store/context"
import { BesserMode } from "@/typings"
import { useShallow } from "zustand/shallow"
import { useUsePropertiesPanel } from "@/store/settingsStore"
import {
  ClassEditPopover,
  ClassGiveFeedbackPopover,
  ClassSeeFeedbackPopover,
  DefaultNodeEditPopover,
  DefaultNodeGiveFeedbackPopover,
  DefaultNodeSeeFeedbackPopover,
} from "./classDiagram"
import {
  ObjectEditPopover,
  ObjectGiveFeedbackPopover,
  ObjectSeeFeedbackPopover,
} from "./objectDiagram"
import { useViewportCenter } from "@/hooks"
import { getPopoverOrigin, getPositionOnCanvas, getQuadrant } from "@/utils"
import { PopoverProps } from "./types"
import { GenericPopover } from "./GenericPopover"
import {
  ActivityDiagramEdgeEditPopover,
  EdgeEditPopover,
  UseCaseEdgeEditPopover,
  EdgeGiveFeedbackPopover,
  EdgeSeeFeedbackPopover,
  CommunicationDiagramEdgeEditPopover,
} from "./edgePopovers"
import { LocationPopover } from "@/types"
import {
  ComponentEditPopover,
  ComponentSubsystemEditPopover,
} from "./componentDiagram"
import {
  CommunicationObjectNameEditPopover,
  CommunicationObjectNameGiveFeedbackPopover,
  CommunicationObjectNameSeeFeedbackPopover,
} from "./communicationDiagram"
import {
  DeploymentComponentEditPopover,
  DeploymentNodeEditPopover,
} from "./deploymentDiagram"
import {
  SyntaxTreeNonterminalEditPopover,
  SyntaxTreeTerminalEditPopover,
} from "./syntaxTreeDiagram"
import { PetriNetPlaceEditPopover } from "./petriNetDiagram"
import {
  BPMNTaskEditPopover,
  BPMNStartEventEditPopover,
  BPMNIntermediateEventEditPopover,
  BPMNEndEventEditPopover,
  BPMNGatewayEditPopover,
  BPMNPoolEditPopover,
  BPMNSubprocessEditPopover,
  BPMNTransactionEditPopover,
  BPMNCallActivityEditPopover,
  BPMNSwimlaneEditPopover,
} from "./bpmnDiagram"
import { ComponentEdgeEditPopover } from "./edgePopovers/ComponentDiagramEdgeEditPopover"
import { ReachabilityGraphMarkingEditPopover } from "./reachabilityGraphDiagram"
import { DeploymentEdgeEditPopover } from "./edgePopovers/DeploymentDiagramEdgeEditPopover"
import { ObjectDiagramEdgeEditPopover } from "./edgePopovers/ObjectDiagramEdgeEditPopover"
import { FlowChartEdgeEditPopover } from "./edgePopovers/FlowChartEdgeEditPopover"
import { SyntaxTreeEdgeEditPopover } from "./edgePopovers/SyntaxTreeEdgeEditPopover"
import { SfcActionTableEditPopover, SfcEdgeEditPopover } from "./sfcDiagram"
import { ReachabilityGraphEdgeEditPopover } from "./edgePopovers/ReachabilityGraphEdgeEditPopover"
import { BPMNDiagramEdgeEditPopover } from "./edgePopovers/BPMNDiagramEdgeEditPopover"
import { PetriNetEdgeEditPopover } from "./edgePopovers/PetriNetEdgeEditPopover"
import {
  registerInspector,
  registerInspectorFallback,
  registerInspectors,
  resolveElementInspector,
} from "../inspectors/registry"
import "../inspectors/nodeTypeInspectorAliases"
import { InspectorLockGate } from "../inspectors/_shared/InspectorLockGate"
import { TraceabilityLink } from "../inspectors/shared/TraceabilityLink"
import {
  ElementGiveFeedbackPopover,
  ElementSeeFeedbackPopover,
} from "./ElementFeedbackPopovers"

type NodePopoverType =
  | "class"
  // Free-standing OCL constraint node.
  | "ClassOCLConstraint"
  | "objectName"
  | "communicationObjectName"
  | "default"
  | "Component"
  | "ComponentSubsystem"
  | "FlowchartTerminal"
  | "FlowchartProcess"
  | "FlowchartDecision"
  | "FlowchartInputOutput"
  | "FlowchartFunctionCall"
  | "DeploymentComponent"
  | "DeploymentNode"
  | "SyntaxTreeNonterminal"
  | "SyntaxTreeTerminal"
  | "PetriNetPlace"
  | "BPMNTask"
  | "BPMNStartEvent"
  | "BPMNIntermediateEvent"
  | "BPMNEndEvent"
  | "BPMNGateway"
  | "BPMNSubprocess"
  | "BPMNTransaction"
  | "BPMNCallActivity"
  | "BPMNAnnotation"
  | "BPMNDataObject"
  | "BPMNDataStore"
  | "BPMNPool"
  | "BPMNSwimlane"
  | "BPMNGroup"
  | "ReachabilityGraphMarking"
  | "Sfc"
  | "SfcActionTable"
  // BESSER StateMachineDiagram node types. PopoverManager only
  // resolves the inspector body via `getInspector(type, kind)` so the
  // additions here are purely a TypeScript widening — no body wiring
  // happens in this file.
  | "State"
  | "StateBody"
  | "StateFallbackBody"
  | "StateActionNode"
  | "StateObjectNode"
  | "StateInitialNode"
  | "StateFinalNode"
  | "StateMergeNode"
  | "StateForkNode"
  | "StateForkNodeHorizontal"
  | "StateCodeBlock"
  // BESSER AgentDiagram + UserDiagram node types.
  // removed `AgentStateBody` / `AgentStateFallbackBody` — bodies live
  // inline on the parent AgentState's `data.bodies` array. -
  // INLINE removed `AgentIntentBody` / `AgentIntentDescription` /
  // `AgentIntentObjectComponent` — same story, training phrases /
  // entity slots / description live inline on AgentIntent.data.
  // AgentState covers `stateType: 'standard'` and the folded
  // `stateType: 'reasoning'` mode — develop dropped the separate
  // `AgentReasoningState` popover type.
  | "AgentState"
  | "AgentIntent"
  | "AgentRagElement"
  // Capabilities primitives (develop parity). Registry pattern —
  // type widening only; inspector bodies resolve via
  // `getInspector(type, kind)`.
  | "AgentTool"
  | "AgentSkill"
  | "AgentWorkspace"
  | "UserModelName"
  | "UserModelAttribute"
  | "UserModelIcon"
  // Free-form sticky-note Comment ported from v3
  // `common/comments`. Same registry pattern — type widening only.
  | "comment"

type EdgePopoverType =
  | "ClassAggregation"
  | "ClassInheritance"
  | "ClassRealization"
  | "ClassComposition"
  | "ClassBidirectional"
  | "ClassUnidirectional"
  | "ClassDependency"
  // BESSER-specific class edges (restored). Both extend
  // UMLAssociation in v3 and share the same edit form.
  | "ClassOCLLink"
  | "ClassLinkRel"
  | "ActivityControlFlow"
  | "ObjectLink"
  | "CommunicationLink"
  | "UseCaseAssociation"
  | "UseCaseInclude"
  | "UseCaseExtend"
  | "UseCaseGeneralization"
  | "ComponentDependency"
  | "ComponentProvidedInterface"
  | "ComponentRequiredInterface"
  | "ComponentRequiredThreeQuarterInterface"
  | "ComponentRequiredQuarterInterface"
  | "BPMNSequenceFlow"
  | "BPMNMessageFlow"
  | "BPMNAssociationFlow"
  | "BPMNDataAssociationFlow"
  | "DeploymentAssociation"
  | "DeploymentDependency"
  | "DeploymentProvidedInterface"
  | "DeploymentRequiredInterface"
  | "DeploymentRequiredThreeQuarterInterface"
  | "DeploymentRequiredQuarterInterface"
  | "FlowChartFlowline"
  | "SyntaxTreeLink"
  | "SfcDiagramEdge"
  | "ReachabilityGraphArc"
  | "PetriNetArc"
  // StateMachineDiagram transition.
  | "StateTransition"
  // AgentDiagram + UserDiagram edges.
  | "AgentStateTransition"
  | "AgentStateTransitionInit"
  | "UserModelLink"
  // NNDiagram edges. Same registry pattern — type widening
  // only; inspector bodies resolve via `getInspector(type, kind)`.
  | "NNNext"
  | "NNComposition"
  | "NNAssociation"
  // CommentLink — dashed tether from a Comment to any
  // element (v3 `GeneralRelationshipType.Link`). Registry pattern —
  // type widening only; the stroke-styling body
  // (`inspectors/common/CommentLinkEditPanel`) resolves via
  // `getInspector(type, kind)`.
  | "CommentLink"

type PopoverType = NodePopoverType | EdgePopoverType

const editPopovers: {
  class: React.FC<PopoverProps>
  objectName: React.FC<PopoverProps>
  communicationObjectName: React.FC<PopoverProps>
  default: React.FC<PopoverProps>
  ClassAggregation: React.FC<PopoverProps>
  ClassInheritance: React.FC<PopoverProps>
  ClassRealization: React.FC<PopoverProps>
  ClassComposition: React.FC<PopoverProps>
  ClassBidirectional: React.FC<PopoverProps>
  ClassUnidirectional: React.FC<PopoverProps>
  ClassDependency: React.FC<PopoverProps>
  ClassOCLLink: React.FC<PopoverProps>
  ClassLinkRel: React.FC<PopoverProps>
  ActivityControlFlow: React.FC<PopoverProps>
  ObjectLink: React.FC<PopoverProps>
  CommunicationLink: React.FC<PopoverProps>
  UseCaseAssociation: React.FC<PopoverProps>
  UseCaseInclude: React.FC<PopoverProps>
  UseCaseExtend: React.FC<PopoverProps>
  UseCaseGeneralization: React.FC<PopoverProps>
  PetriNetArc: React.FC<PopoverProps>
  BPMNSequenceFlow: React.FC<PopoverProps>
  BPMNMessageFlow: React.FC<PopoverProps>
  BPMNAssociationFlow: React.FC<PopoverProps>
  BPMNDataAssociationFlow: React.FC<PopoverProps>
  SfcDiagramEdge: React.FC<PopoverProps>
  ComponentDependency: React.FC<PopoverProps>
  ComponentProvidedInterface: React.FC<PopoverProps>
  ComponentRequiredInterface: React.FC<PopoverProps>
  ComponentRequiredThreeQuarterInterface: React.FC<PopoverProps>
  ComponentRequiredQuarterInterface: React.FC<PopoverProps>
  DeploymentAssociation: React.FC<PopoverProps>
  DeploymentDependency: React.FC<PopoverProps>
  DeploymentProvidedInterface: React.FC<PopoverProps>
  DeploymentRequiredInterface: React.FC<PopoverProps>
  DeploymentRequiredThreeQuarterInterface: React.FC<PopoverProps>
  DeploymentRequiredQuarterInterface: React.FC<PopoverProps>
  FlowChartFlowline: React.FC<PopoverProps>
  SyntaxTreeLink: React.FC<PopoverProps>
  ReachabilityGraphArc: React.FC<PopoverProps>
  Component: React.FC<PopoverProps>
  ComponentSubsystem: React.FC<PopoverProps>
  FlowchartTerminal: React.FC<PopoverProps>
  FlowchartProcess: React.FC<PopoverProps>
  FlowchartDecision: React.FC<PopoverProps>
  FlowchartInputOutput: React.FC<PopoverProps>
  FlowchartFunctionCall: React.FC<PopoverProps>
  DeploymentComponent: React.FC<PopoverProps>
  DeploymentNode: React.FC<PopoverProps>
  SyntaxTreeNonterminal: React.FC<PopoverProps>
  SyntaxTreeTerminal: React.FC<PopoverProps>
  PetriNetPlace: React.FC<PopoverProps>
  BPMNTask: React.FC<PopoverProps>
  BPMNStartEvent: React.FC<PopoverProps>
  BPMNIntermediateEvent: React.FC<PopoverProps>
  BPMNEndEvent: React.FC<PopoverProps>
  BPMNGateway: React.FC<PopoverProps>
  BPMNSubprocess: React.FC<PopoverProps>
  BPMNTransaction: React.FC<PopoverProps>
  BPMNCallActivity: React.FC<PopoverProps>
  BPMNAnnotation: React.FC<PopoverProps>
  BPMNDataObject: React.FC<PopoverProps>
  BPMNDataStore: React.FC<PopoverProps>
  BPMNPool: React.FC<PopoverProps>
  BPMNSwimlane: React.FC<PopoverProps>
  BPMNGroup: React.FC<PopoverProps>
  ReachabilityGraphMarking: React.FC<PopoverProps>
  Sfc: React.FC<PopoverProps>
  SfcActionTable: React.FC<PopoverProps>
} = {
  class: ClassEditPopover,
  objectName: ObjectEditPopover,
  communicationObjectName: CommunicationObjectNameEditPopover,
  default: DefaultNodeEditPopover,
  ClassAggregation: EdgeEditPopover,
  ClassInheritance: EdgeEditPopover,
  ClassRealization: EdgeEditPopover,
  ClassComposition: EdgeEditPopover,
  ClassBidirectional: EdgeEditPopover,
  ClassUnidirectional: EdgeEditPopover,
  ClassDependency: EdgeEditPopover,
  ClassOCLLink: EdgeEditPopover,
  ClassLinkRel: EdgeEditPopover,
  ActivityControlFlow: ActivityDiagramEdgeEditPopover,
  ObjectLink: ObjectDiagramEdgeEditPopover,
  CommunicationLink: CommunicationDiagramEdgeEditPopover,
  UseCaseAssociation: UseCaseEdgeEditPopover,
  UseCaseInclude: UseCaseEdgeEditPopover,
  UseCaseExtend: UseCaseEdgeEditPopover,
  UseCaseGeneralization: UseCaseEdgeEditPopover,
  BPMNSequenceFlow: BPMNDiagramEdgeEditPopover,
  BPMNMessageFlow: BPMNDiagramEdgeEditPopover,
  BPMNAssociationFlow: BPMNDiagramEdgeEditPopover,
  BPMNDataAssociationFlow: BPMNDiagramEdgeEditPopover,
  PetriNetArc: PetriNetEdgeEditPopover,
  SfcDiagramEdge: SfcEdgeEditPopover,
  ComponentDependency: ComponentEdgeEditPopover,
  ComponentProvidedInterface: ComponentEdgeEditPopover,
  ComponentRequiredInterface: ComponentEdgeEditPopover,
  ComponentRequiredThreeQuarterInterface: ComponentEdgeEditPopover,
  ComponentRequiredQuarterInterface: ComponentEdgeEditPopover,
  DeploymentAssociation: DeploymentEdgeEditPopover,
  DeploymentDependency: DeploymentEdgeEditPopover,
  DeploymentProvidedInterface: DeploymentEdgeEditPopover,
  DeploymentRequiredInterface: DeploymentEdgeEditPopover,
  DeploymentRequiredThreeQuarterInterface: DeploymentEdgeEditPopover,
  DeploymentRequiredQuarterInterface: DeploymentEdgeEditPopover,
  FlowChartFlowline: FlowChartEdgeEditPopover,
  SyntaxTreeLink: SyntaxTreeEdgeEditPopover,
  ReachabilityGraphArc: ReachabilityGraphEdgeEditPopover,
  Component: ComponentEditPopover,
  ComponentSubsystem: ComponentSubsystemEditPopover,
  FlowchartTerminal: DefaultNodeEditPopover,
  FlowchartProcess: DefaultNodeEditPopover,
  FlowchartDecision: DefaultNodeEditPopover,
  FlowchartInputOutput: DefaultNodeEditPopover,
  FlowchartFunctionCall: DefaultNodeEditPopover,
  DeploymentComponent: DeploymentComponentEditPopover,
  DeploymentNode: DeploymentNodeEditPopover,
  SyntaxTreeNonterminal: SyntaxTreeNonterminalEditPopover,
  SyntaxTreeTerminal: SyntaxTreeTerminalEditPopover,
  PetriNetPlace: PetriNetPlaceEditPopover,
  BPMNTask: BPMNTaskEditPopover,
  BPMNStartEvent: BPMNStartEventEditPopover,
  BPMNIntermediateEvent: BPMNIntermediateEventEditPopover,
  BPMNEndEvent: BPMNEndEventEditPopover,
  BPMNGateway: BPMNGatewayEditPopover,
  BPMNSubprocess: BPMNSubprocessEditPopover,
  BPMNTransaction: BPMNTransactionEditPopover,
  BPMNCallActivity: BPMNCallActivityEditPopover,
  BPMNAnnotation: DefaultNodeEditPopover,
  BPMNDataObject: DefaultNodeEditPopover,
  BPMNDataStore: DefaultNodeEditPopover,
  BPMNPool: BPMNPoolEditPopover,
  BPMNSwimlane: BPMNSwimlaneEditPopover,
  BPMNGroup: DefaultNodeEditPopover,
  ReachabilityGraphMarking: ReachabilityGraphMarkingEditPopover,
  Sfc: DefaultNodeEditPopover,
  SfcActionTable: SfcActionTableEditPopover,
}

const giveFeedbackPopovers: {
  class: React.FC<PopoverProps>
  objectName: React.FC<PopoverProps>
  communicationObjectName: React.FC<PopoverProps>
  default: React.FC<PopoverProps>
  ClassAggregation: React.FC<PopoverProps>
  ClassInheritance: React.FC<PopoverProps>
  ClassRealization: React.FC<PopoverProps>
  ClassComposition: React.FC<PopoverProps>
  ClassBidirectional: React.FC<PopoverProps>
  ClassUnidirectional: React.FC<PopoverProps>
  ClassDependency: React.FC<PopoverProps>
  ClassOCLLink: React.FC<PopoverProps>
  ClassLinkRel: React.FC<PopoverProps>
  ActivityControlFlow: React.FC<PopoverProps>
  ObjectLink: React.FC<PopoverProps>
  CommunicationLink: React.FC<PopoverProps>
  UseCaseAssociation: React.FC<PopoverProps>
  UseCaseInclude: React.FC<PopoverProps>
  UseCaseExtend: React.FC<PopoverProps>
  UseCaseGeneralization: React.FC<PopoverProps>
  BPMNSequenceFlow: React.FC<PopoverProps>
  BPMNMessageFlow: React.FC<PopoverProps>
  BPMNAssociationFlow: React.FC<PopoverProps>
  BPMNDataAssociationFlow: React.FC<PopoverProps>
  ComponentDependency: React.FC<PopoverProps>
  ComponentProvidedInterface: React.FC<PopoverProps>
  ComponentRequiredInterface: React.FC<PopoverProps>
  ComponentRequiredThreeQuarterInterface: React.FC<PopoverProps>
  ComponentRequiredQuarterInterface: React.FC<PopoverProps>
  DeploymentAssociation: React.FC<PopoverProps>
  DeploymentDependency: React.FC<PopoverProps>
  DeploymentProvidedInterface: React.FC<PopoverProps>
  DeploymentRequiredInterface: React.FC<PopoverProps>
  DeploymentRequiredThreeQuarterInterface: React.FC<PopoverProps>
  DeploymentRequiredQuarterInterface: React.FC<PopoverProps>
  FlowChartFlowline: React.FC<PopoverProps>
  SyntaxTreeLink: React.FC<PopoverProps>
  ReachabilityGraphArc: React.FC<PopoverProps>
  PetriNetArc: React.FC<PopoverProps>
  Component: React.FC<PopoverProps>
  ComponentSubsystem: React.FC<PopoverProps>
  FlowchartTerminal: React.FC<PopoverProps>
  FlowchartProcess: React.FC<PopoverProps>
  FlowchartDecision: React.FC<PopoverProps>
  FlowchartInputOutput: React.FC<PopoverProps>
  FlowchartFunctionCall: React.FC<PopoverProps>
  DeploymentComponent: React.FC<PopoverProps>
  DeploymentNode: React.FC<PopoverProps>
  SyntaxTreeNonterminal: React.FC<PopoverProps>
  SyntaxTreeTerminal: React.FC<PopoverProps>
  PetriNetPlace: React.FC<PopoverProps>
  BPMNTask: React.FC<PopoverProps>
  BPMNStartEvent: React.FC<PopoverProps>
  BPMNIntermediateEvent: React.FC<PopoverProps>
  BPMNEndEvent: React.FC<PopoverProps>
  BPMNGateway: React.FC<PopoverProps>
  BPMNSubprocess: React.FC<PopoverProps>
  BPMNTransaction: React.FC<PopoverProps>
  BPMNCallActivity: React.FC<PopoverProps>
  BPMNAnnotation: React.FC<PopoverProps>
  BPMNDataObject: React.FC<PopoverProps>
  BPMNDataStore: React.FC<PopoverProps>
  BPMNPool: React.FC<PopoverProps>
  BPMNGroup: React.FC<PopoverProps>
  ReachabilityGraphMarking: React.FC<PopoverProps>
  Sfc: React.FC<PopoverProps>
  SfcActionTable: React.FC<PopoverProps>
  SfcDiagramEdge: React.FC<PopoverProps>
} = {
  class: ClassGiveFeedbackPopover,
  objectName: ObjectGiveFeedbackPopover,
  communicationObjectName: CommunicationObjectNameGiveFeedbackPopover,
  default: DefaultNodeGiveFeedbackPopover,
  ClassAggregation: EdgeGiveFeedbackPopover,
  ClassInheritance: EdgeGiveFeedbackPopover,
  ClassRealization: EdgeGiveFeedbackPopover,
  ClassComposition: EdgeGiveFeedbackPopover,
  ClassBidirectional: EdgeGiveFeedbackPopover,
  ClassUnidirectional: EdgeGiveFeedbackPopover,
  ClassDependency: EdgeGiveFeedbackPopover,
  ClassOCLLink: EdgeGiveFeedbackPopover,
  ClassLinkRel: EdgeGiveFeedbackPopover,
  ActivityControlFlow: EdgeGiveFeedbackPopover,
  ObjectLink: EdgeGiveFeedbackPopover,
  ReachabilityGraphArc: EdgeGiveFeedbackPopover,
  CommunicationLink: EdgeGiveFeedbackPopover,
  PetriNetArc: EdgeGiveFeedbackPopover,
  UseCaseAssociation: EdgeGiveFeedbackPopover,
  UseCaseInclude: EdgeGiveFeedbackPopover,
  UseCaseExtend: EdgeGiveFeedbackPopover,
  UseCaseGeneralization: EdgeGiveFeedbackPopover,
  BPMNSequenceFlow: EdgeGiveFeedbackPopover,
  BPMNMessageFlow: EdgeGiveFeedbackPopover,
  BPMNAssociationFlow: EdgeGiveFeedbackPopover,
  BPMNDataAssociationFlow: EdgeGiveFeedbackPopover,
  ComponentDependency: EdgeGiveFeedbackPopover,
  ComponentProvidedInterface: EdgeGiveFeedbackPopover,
  ComponentRequiredInterface: EdgeGiveFeedbackPopover,
  ComponentRequiredThreeQuarterInterface: EdgeGiveFeedbackPopover,
  ComponentRequiredQuarterInterface: EdgeGiveFeedbackPopover,
  DeploymentAssociation: EdgeGiveFeedbackPopover,
  DeploymentDependency: EdgeGiveFeedbackPopover,
  DeploymentProvidedInterface: EdgeGiveFeedbackPopover,
  DeploymentRequiredInterface: EdgeGiveFeedbackPopover,
  DeploymentRequiredThreeQuarterInterface: EdgeGiveFeedbackPopover,
  DeploymentRequiredQuarterInterface: EdgeGiveFeedbackPopover,
  FlowChartFlowline: EdgeGiveFeedbackPopover,
  SyntaxTreeLink: EdgeGiveFeedbackPopover,
  Component: DefaultNodeGiveFeedbackPopover,
  ComponentSubsystem: DefaultNodeGiveFeedbackPopover,
  FlowchartTerminal: DefaultNodeGiveFeedbackPopover,
  FlowchartProcess: DefaultNodeGiveFeedbackPopover,
  FlowchartDecision: DefaultNodeGiveFeedbackPopover,
  FlowchartInputOutput: DefaultNodeGiveFeedbackPopover,
  FlowchartFunctionCall: DefaultNodeGiveFeedbackPopover,
  DeploymentComponent: DefaultNodeGiveFeedbackPopover,
  DeploymentNode: DefaultNodeGiveFeedbackPopover,
  SyntaxTreeNonterminal: DefaultNodeGiveFeedbackPopover,
  SyntaxTreeTerminal: DefaultNodeGiveFeedbackPopover,
  PetriNetPlace: DefaultNodeGiveFeedbackPopover,
  BPMNTask: DefaultNodeGiveFeedbackPopover,
  BPMNStartEvent: DefaultNodeGiveFeedbackPopover,
  BPMNIntermediateEvent: DefaultNodeGiveFeedbackPopover,
  BPMNEndEvent: DefaultNodeGiveFeedbackPopover,
  BPMNGateway: DefaultNodeGiveFeedbackPopover,
  BPMNSubprocess: DefaultNodeGiveFeedbackPopover,
  BPMNTransaction: DefaultNodeGiveFeedbackPopover,
  BPMNCallActivity: DefaultNodeGiveFeedbackPopover,
  BPMNAnnotation: DefaultNodeGiveFeedbackPopover,
  BPMNDataObject: DefaultNodeGiveFeedbackPopover,
  BPMNDataStore: DefaultNodeGiveFeedbackPopover,
  BPMNPool: DefaultNodeGiveFeedbackPopover,
  BPMNGroup: DefaultNodeGiveFeedbackPopover,
  ReachabilityGraphMarking: DefaultNodeGiveFeedbackPopover,
  Sfc: DefaultNodeGiveFeedbackPopover,
  SfcActionTable: DefaultNodeGiveFeedbackPopover,
  SfcDiagramEdge: EdgeGiveFeedbackPopover,
}

const seeFeedbackPopovers: {
  class: React.FC<PopoverProps>
  objectName: React.FC<PopoverProps>
  communicationObjectName: React.FC<PopoverProps>
  default: React.FC<PopoverProps>
  ClassAggregation: React.FC<PopoverProps>
  ClassInheritance: React.FC<PopoverProps>
  ClassRealization: React.FC<PopoverProps>
  ClassComposition: React.FC<PopoverProps>
  ClassBidirectional: React.FC<PopoverProps>
  ClassUnidirectional: React.FC<PopoverProps>
  ClassDependency: React.FC<PopoverProps>
  ClassOCLLink: React.FC<PopoverProps>
  ClassLinkRel: React.FC<PopoverProps>
  ActivityControlFlow: React.FC<PopoverProps>
  ObjectLink: React.FC<PopoverProps>
  ReachabilityGraphArc: React.FC<PopoverProps>
  CommunicationLink: React.FC<PopoverProps>
  PetriNetArc: React.FC<PopoverProps>
  UseCaseAssociation: React.FC<PopoverProps>
  UseCaseInclude: React.FC<PopoverProps>
  UseCaseExtend: React.FC<PopoverProps>
  UseCaseGeneralization: React.FC<PopoverProps>
  BPMNSequenceFlow: React.FC<PopoverProps>
  BPMNMessageFlow: React.FC<PopoverProps>
  BPMNAssociationFlow: React.FC<PopoverProps>
  BPMNDataAssociationFlow: React.FC<PopoverProps>
  ComponentDependency: React.FC<PopoverProps>
  ComponentProvidedInterface: React.FC<PopoverProps>
  ComponentRequiredInterface: React.FC<PopoverProps>
  ComponentRequiredThreeQuarterInterface: React.FC<PopoverProps>
  ComponentRequiredQuarterInterface: React.FC<PopoverProps>
  DeploymentAssociation: React.FC<PopoverProps>
  DeploymentDependency: React.FC<PopoverProps>
  DeploymentProvidedInterface: React.FC<PopoverProps>
  DeploymentRequiredInterface: React.FC<PopoverProps>
  DeploymentRequiredThreeQuarterInterface: React.FC<PopoverProps>
  DeploymentRequiredQuarterInterface: React.FC<PopoverProps>
  FlowChartFlowline: React.FC<PopoverProps>
  SyntaxTreeLink: React.FC<PopoverProps>
  Component: React.FC<PopoverProps>
  ComponentSubsystem: React.FC<PopoverProps>
  FlowchartTerminal: React.FC<PopoverProps>
  FlowchartProcess: React.FC<PopoverProps>
  FlowchartDecision: React.FC<PopoverProps>
  FlowchartInputOutput: React.FC<PopoverProps>
  FlowchartFunctionCall: React.FC<PopoverProps>
  DeploymentComponent: React.FC<PopoverProps>
  DeploymentNode: React.FC<PopoverProps>
  SyntaxTreeNonterminal: React.FC<PopoverProps>
  SyntaxTreeTerminal: React.FC<PopoverProps>
  PetriNetPlace: React.FC<PopoverProps>
  BPMNTask: React.FC<PopoverProps>
  BPMNStartEvent: React.FC<PopoverProps>
  BPMNIntermediateEvent: React.FC<PopoverProps>
  BPMNEndEvent: React.FC<PopoverProps>
  BPMNGateway: React.FC<PopoverProps>
  BPMNSubprocess: React.FC<PopoverProps>
  BPMNTransaction: React.FC<PopoverProps>
  BPMNCallActivity: React.FC<PopoverProps>
  BPMNAnnotation: React.FC<PopoverProps>
  BPMNDataObject: React.FC<PopoverProps>
  BPMNDataStore: React.FC<PopoverProps>
  BPMNPool: React.FC<PopoverProps>
  BPMNGroup: React.FC<PopoverProps>
  ReachabilityGraphMarking: React.FC<PopoverProps>
  Sfc: React.FC<PopoverProps>
  SfcActionTable: React.FC<PopoverProps>
  SfcDiagramEdge: React.FC<PopoverProps>
} = {
  class: ClassSeeFeedbackPopover,
  objectName: ObjectSeeFeedbackPopover,
  communicationObjectName: CommunicationObjectNameSeeFeedbackPopover,
  default: DefaultNodeSeeFeedbackPopover,
  ClassAggregation: EdgeSeeFeedbackPopover,
  ClassInheritance: EdgeSeeFeedbackPopover,
  ClassRealization: EdgeSeeFeedbackPopover,
  ClassComposition: EdgeSeeFeedbackPopover,
  ClassBidirectional: EdgeSeeFeedbackPopover,
  ClassUnidirectional: EdgeSeeFeedbackPopover,
  ClassDependency: EdgeSeeFeedbackPopover,
  ClassOCLLink: EdgeSeeFeedbackPopover,
  ClassLinkRel: EdgeSeeFeedbackPopover,
  ActivityControlFlow: EdgeSeeFeedbackPopover,
  ObjectLink: EdgeSeeFeedbackPopover,
  ReachabilityGraphArc: EdgeSeeFeedbackPopover,
  CommunicationLink: EdgeSeeFeedbackPopover,
  PetriNetArc: EdgeSeeFeedbackPopover,
  UseCaseAssociation: EdgeSeeFeedbackPopover,
  UseCaseInclude: EdgeSeeFeedbackPopover,
  UseCaseExtend: EdgeSeeFeedbackPopover,
  UseCaseGeneralization: EdgeSeeFeedbackPopover,
  BPMNSequenceFlow: EdgeSeeFeedbackPopover,
  BPMNMessageFlow: EdgeSeeFeedbackPopover,
  BPMNAssociationFlow: EdgeSeeFeedbackPopover,
  BPMNDataAssociationFlow: EdgeSeeFeedbackPopover,
  ComponentDependency: EdgeSeeFeedbackPopover,
  ComponentProvidedInterface: EdgeSeeFeedbackPopover,
  ComponentRequiredInterface: EdgeSeeFeedbackPopover,
  ComponentRequiredThreeQuarterInterface: EdgeSeeFeedbackPopover,
  ComponentRequiredQuarterInterface: EdgeSeeFeedbackPopover,
  DeploymentAssociation: EdgeSeeFeedbackPopover,
  DeploymentDependency: EdgeSeeFeedbackPopover,
  DeploymentProvidedInterface: EdgeSeeFeedbackPopover,
  DeploymentRequiredInterface: EdgeSeeFeedbackPopover,
  DeploymentRequiredThreeQuarterInterface: EdgeSeeFeedbackPopover,
  DeploymentRequiredQuarterInterface: EdgeSeeFeedbackPopover,
  FlowChartFlowline: EdgeSeeFeedbackPopover,
  SyntaxTreeLink: EdgeSeeFeedbackPopover,
  Component: DefaultNodeSeeFeedbackPopover,
  ComponentSubsystem: DefaultNodeSeeFeedbackPopover,
  FlowchartTerminal: DefaultNodeSeeFeedbackPopover,
  FlowchartProcess: DefaultNodeSeeFeedbackPopover,
  FlowchartDecision: DefaultNodeSeeFeedbackPopover,
  FlowchartInputOutput: DefaultNodeSeeFeedbackPopover,
  FlowchartFunctionCall: DefaultNodeSeeFeedbackPopover,
  DeploymentComponent: DefaultNodeSeeFeedbackPopover,
  DeploymentNode: DefaultNodeSeeFeedbackPopover,
  SyntaxTreeNonterminal: DefaultNodeSeeFeedbackPopover,
  SyntaxTreeTerminal: DefaultNodeSeeFeedbackPopover,
  PetriNetPlace: DefaultNodeSeeFeedbackPopover,
  BPMNTask: DefaultNodeSeeFeedbackPopover,
  BPMNStartEvent: DefaultNodeSeeFeedbackPopover,
  BPMNIntermediateEvent: DefaultNodeSeeFeedbackPopover,
  BPMNEndEvent: DefaultNodeSeeFeedbackPopover,
  BPMNGateway: DefaultNodeSeeFeedbackPopover,
  BPMNSubprocess: DefaultNodeSeeFeedbackPopover,
  BPMNTransaction: DefaultNodeSeeFeedbackPopover,
  BPMNCallActivity: DefaultNodeSeeFeedbackPopover,
  BPMNAnnotation: DefaultNodeSeeFeedbackPopover,
  BPMNDataObject: DefaultNodeSeeFeedbackPopover,
  BPMNDataStore: DefaultNodeSeeFeedbackPopover,
  BPMNPool: DefaultNodeSeeFeedbackPopover,
  BPMNGroup: DefaultNodeSeeFeedbackPopover,
  ReachabilityGraphMarking: DefaultNodeSeeFeedbackPopover,
  Sfc: DefaultNodeSeeFeedbackPopover,
  SfcActionTable: DefaultNodeSeeFeedbackPopover,
  SfcDiagramEdge: EdgeSeeFeedbackPopover,
}

/**
 * Seed the central inspector registry with the upstream defaults so
 * `PropertiesPanel` (right rail) and this `PopoverManager` (floating popover)
 * read from the same source. BESSER (and any other consumer) can override
 * or extend slots via `registerInspector` / `registerInspectors` without
 * editing this file.
 *
 * Registration runs once on module load. Idempotent — re-importing this
 * module does not duplicate entries (Object.entries on the maps is stable).
 */
registerInspectors("edit", editPopovers)
registerInspectors("feedbackGive", giveFeedbackPopovers)
registerInspectors("feedbackSee", seeFeedbackPopovers)

// camelCase node-type aliases (package, activity*, useCase*, component*,
// deployment*, flowchart*, syntaxTree*, petriNet*, sfc*, bpmn*, …) live in
// `inspectors/nodeTypeInspectorAliases.ts` (side-effect import above) so
// the right-side `PropertiesPanel`, which looks up the React-Flow
// `node.type`, resolves the same body as this popover.

// Assessment: every node and edge is assessable (v3 `assessable.tsx`
// wrapped every element). Types without a dedicated feedback body —
// State*, Agent*, NN*, UserModel*, ClassOCLConstraint, comment and their
// edges — fall back to the generic node / edge feedback body.
registerInspectorFallback("feedbackGive", ElementGiveFeedbackPopover)
registerInspectorFallback("feedbackSee", ElementSeeFeedbackPopover)
// UserModelName carries an attribute table like ObjectName (v3 reused
// `UMLObjectName` for user nodes), so per-attribute scoring applies too.
registerInspector("UserModelName", "feedbackGive", ObjectGiveFeedbackPopover)
registerInspector("UserModelName", "feedbackSee", ObjectSeeFeedbackPopover)

interface PopoverManagerProps {
  elementId: string
  anchorEl: Element | null
  type: PopoverType
}

/**
 * Every node and edge mounts a PopoverManager. The gate subscribes only to
 * "is THIS element's popover open", so a closed manager does not re-render
 * on every diagram-store update (each drag frame) or viewport change (each
 * pan / zoom frame) -- with N elements on the canvas that was N wasted
 * renders per frame. The full manager mounts only while open.
 */
export const PopoverManager = (props: PopoverManagerProps) => {
  const isOpen = usePopoverStore(
    (state) => state.popoverElementId === props.elementId
  )
  if (!isOpen || !props.anchorEl) return null
  return <OpenPopoverManager {...props} />
}

const OpenPopoverManager = ({
  elementId,
  anchorEl,
  type,
}: PopoverManagerProps) => {
  const viewportCenter = useViewportCenter()
  const { nodes, edges } = useDiagramStore(
    useShallow((state) => ({
      nodes: state.nodes,
      edges: state.edges,
    }))
  )

  const { diagramMode, readonly } = useMetadataStore(
    useShallow((state) => ({
      diagramMode: state.mode,
      readonly: state.readonly,
    }))
  )
  const { popoverElementId, popupEnabled, setPopOverElementId } =
    usePopoverStore(
      useShallow((state) => ({
        popoverElementId: state.popoverElementId,
        popupEnabled: state.popupEnabled,
        setPopOverElementId: state.setPopOverElementId,
      }))
    )
  // When the right-side properties panel is the active
  // editing surface, suppress the floating popover so the user only sees
  // one inspector at a time. Per `propertiesPanelStore` design,
  // the two surfaces are mutually exclusive.
  const usePropertiesPanel = useUsePropertiesPanel()

  if (!anchorEl || !popupEnabled || usePropertiesPanel) {
    return null
  }

  const open = popoverElementId === elementId

  if (!open) {
    return null
  }
  const onClose = () => {
    setPopOverElementId(null)
  }

  let popoverOrigin: LocationPopover = {
    anchorOrigin: { vertical: "top", horizontal: "right" },
    transformOrigin: { vertical: "top", horizontal: "left" },
  }

  const node = nodes.find((node) => node.id === elementId)
  if (node && anchorEl && open) {
    const nodePositionOnCanvas = getPositionOnCanvas(node, nodes)
    const quadrant = getQuadrant(nodePositionOnCanvas, viewportCenter)
    popoverOrigin = getPopoverOrigin(quadrant)
  }

  let Component: React.ComponentType<PopoverProps> | null = null

  const isEditing = diagramMode === BesserMode.Modelling && !readonly
  const isGivingFeedback = diagramMode === BesserMode.Assessment && !readonly
  const isSeeingFeedback = diagramMode === BesserMode.Assessment && readonly

  // Read from the shared inspector registry (seeded above with upstream
  // defaults; BESSER and other consumers extend it via `registerInspector`).
  // The element's own React-Flow type wins (same key `PropertiesPanel`
  // uses, so both surfaces open the same body); the `type` prop the node
  // passed is the fallback.
  const elementType =
    node?.type ?? edges.find((edge) => edge.id === elementId)?.type
  if (isEditing) {
    Component = resolveElementInspector(elementType, "edit", type)
  } else if (isGivingFeedback) {
    Component = resolveElementInspector(elementType, "feedbackGive", type)
  } else if (isSeeingFeedback) {
    Component = resolveElementInspector(elementType, "feedbackSee", type)
  }

  return Component ? (
    <GenericPopover
      id={`popover-${elementId}`}
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={popoverOrigin.anchorOrigin}
      transformOrigin={popoverOrigin.transformOrigin}
      maxHeight={500}
      maxWidth={isEditing ? 278 : 400}
    >
      {isEditing ? (
        <>
          <InspectorLockGate elementId={elementId}>
            <Component elementId={elementId} />
          </InspectorLockGate>
          <TraceabilityLink elementId={elementId} />
        </>
      ) : (
        <Component elementId={elementId} />
      )}
    </GenericPopover>
  ) : null
}
