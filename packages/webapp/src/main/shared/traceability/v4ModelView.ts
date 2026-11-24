import {
  convertV3EdgeTypeToV4,
  convertV3NodeTypeToV4,
  convertV4ToV3Agent,
  convertV4ToV3Class,
  convertV4ToV3NN,
  convertV4ToV3StateMachine,
  convertV4ToV3User,
} from '@besser/wme';
import type { UMLModel } from '@besser/wme';
import type { SupportedDiagramType } from '../types/project';

/**
 * The element view the trace builders read (`classModelDiff.ts`, `diagramModelDiff.ts`): every model element in an
 * `elements` record keyed by id (a class's attributes and methods, a state's bodies, as elements of their own with an
 * `owner`), and every relationship in a `relationships` record with `source.element` / `target.element`.
 *
 * The editor stores v4 models (`{nodes, edges}`, members folded into their owner's `data`). The trace is keyed by the
 * same ids in both forms (a member row keeps its id), so a v4 model is read through this view and the trace builders
 * stay format-agnostic: a class, object, state machine, agent, user or NN diagram through the library's own
 * v4 → v3 converters (round-trip tested there), a BPMN, component or deployment diagram (nodes and edges are one-to-one
 * with v3 elements and relationships) through {@link genericView}. A model already in the element form (an unmigrated
 * v3 diagram) is returned as it is.
 */
export interface ElementView {
  elements?: Record<string, ViewElement>;
  relationships?: Record<string, ViewRelationship>;
  components?: Record<string, ViewElement>;
}

export interface ViewElement {
  id: string;
  type: string;
  name?: string;
  owner?: string | null;
  [field: string]: unknown;
}

export interface ViewRelationship {
  id: string;
  type: string;
  name?: string;
  source: { element: string; [field: string]: unknown };
  target: { element: string; [field: string]: unknown };
  [field: string]: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A v4 model: `nodes` and `edges` arrays. */
export function isV4Model(model: unknown): model is UMLModel {
  return isRecord(model) && Array.isArray(model.nodes) && Array.isArray(model.edges);
}

/** v3 element and relationship types of the diagrams read by {@link genericView}, by their v4 type. */
const GENERIC_V3_NODE_TYPES = [
  'BPMNTask',
  'BPMNSubprocess',
  'BPMNTransaction',
  'BPMNCallActivity',
  'BPMNAnnotation',
  'BPMNStartEvent',
  'BPMNIntermediateEvent',
  'BPMNEndEvent',
  'BPMNGateway',
  'BPMNDataObject',
  'BPMNDataStore',
  'BPMNPool',
  'BPMNSwimlane',
  'BPMNGroup',
  'Component',
  'Subsystem',
  'ComponentInterface',
  'DeploymentNode',
  'DeploymentComponent',
  'DeploymentArtifact',
  'DeploymentInterface',
];
const GENERIC_V3_EDGE_TYPES = [
  'ComponentDependency',
  'ComponentInterfaceProvided',
  'ComponentInterfaceRequired',
  'DeploymentDependency',
  'DeploymentAssociation',
  'DeploymentInterfaceProvided',
  'DeploymentInterfaceRequired',
];
/** v4 BPMN flow edge types -> the v3 `BPMNFlow.flowType` they were made from. */
const BPMN_FLOW_TYPES: Record<string, string> = {
  BPMNSequenceFlow: 'sequence',
  BPMNMessageFlow: 'message',
  BPMNAssociationFlow: 'association',
  BPMNDataAssociationFlow: 'data association',
};

let reverseTypes: { nodes: Map<string, string>; edges: Map<string, string> } | undefined;

/** v4 type -> v3 type, from the library's own v3 → v4 maps, so the two stay in step. */
function reverseTypeMaps() {
  if (!reverseTypes) {
    reverseTypes = {
      nodes: new Map(GENERIC_V3_NODE_TYPES.map((v3) => [convertV3NodeTypeToV4(v3), v3])),
      edges: new Map(GENERIC_V3_EDGE_TYPES.map((v3) => [convertV3EdgeTypeToV4(v3), v3])),
    };
  }
  return reverseTypes;
}

/** A BPMN, component or deployment diagram: one element per node (owner = parent), one relationship per edge. */
function genericView(model: UMLModel): ElementView {
  const { nodes: nodeTypes, edges: edgeTypes } = reverseTypeMaps();
  const elements: Record<string, ViewElement> = {};
  for (const node of model.nodes) {
    const data = (isRecord(node.data) ? node.data : {}) as Record<string, unknown>;
    const type = nodeTypes.get(node.type as string) ?? (node.type as string);
    elements[node.id] = {
      ...data,
      id: node.id,
      type,
      name: typeof data.name === 'string' ? data.name : '',
      owner: (node as { parentId?: string }).parentId ?? null,
    };
  }
  const relationships: Record<string, ViewRelationship> = {};
  for (const edge of model.edges) {
    const data = (isRecord(edge.data) ? edge.data : {}) as Record<string, unknown>;
    const edgeType = edge.type as string;
    const flowType = BPMN_FLOW_TYPES[edgeType];
    relationships[edge.id] = {
      ...data,
      id: edge.id,
      type: flowType ? 'BPMNFlow' : (edgeTypes.get(edgeType) ?? edgeType),
      ...(flowType ? { flowType } : {}),
      name: typeof data.name === 'string' ? data.name : '',
      source: { element: edge.source },
      target: { element: edge.target },
    };
  }
  return { elements, relationships };
}

const LIBRARY_CONVERTERS: Partial<Record<SupportedDiagramType, (model: UMLModel) => unknown>> = {
  ClassDiagram: convertV4ToV3Class,
  ObjectDiagram: convertV4ToV3Class,
  StateMachineDiagram: convertV4ToV3StateMachine,
  AgentDiagram: convertV4ToV3Agent,
  UserDiagram: convertV4ToV3User,
  NNDiagram: convertV4ToV3NN,
};

const GENERIC_TYPES = new Set<SupportedDiagramType>(['BPMN', 'ComponentDiagram', 'DeploymentDiagram']);

/**
 * The element view of a diagram model of `diagramType`. A model that is neither form, or one a converter cannot
 * read, gives an empty view (nothing to record) rather than throwing in the middle of a save.
 */
export function elementView(diagramType: SupportedDiagramType, model: unknown): ElementView {
  if (!isRecord(model)) return {};
  if (!isV4Model(model)) return model as ElementView;
  try {
    const convert = LIBRARY_CONVERTERS[diagramType];
    if (convert) return convert(model) as ElementView;
    if (GENERIC_TYPES.has(diagramType)) return genericView(model);
  } catch (error) {
    console.warn(`[traceability] could not read the ${diagramType} model for the trace:`, error);
  }
  return {};
}
