import type { SupportedDiagramType } from '../types/project';
import { isModelArtifact } from '../types/traceability';
import type { ChangeKind, ModelArtifact, TraceArtifact, TraceFile } from '../types/traceability';
import { snapshotClassModel } from './classModelDiff';
import { COLUMN_METACLASSES } from './guiModelDiff';
import type { ClassModelLike } from './classModelDiff';
import { diffSnapshots, value } from './modelDiff';
import type { ElementChange, FeatureValue, Snapshot } from './modelDiff';
import { COMPONENT_TRACE_RULES } from './componentModelRules';

/**
 * What changed between two versions of a diagram of any type, element by element (compared in `modelDiff.ts`).
 *
 * - A class diagram has its own, richer builder (`classModelDiff.ts`), and a GUI its own (`guiModelDiff.ts`,
 *   recorded with its bindings by `recordGuiDiagramUpdate`).
 * - Every other UML diagram (object, user, state machine, agent, BPMN, neural network, component, deployment)
 *   goes through ONE generic builder over the v4 `{nodes, edges}` model, {@link snapshotUmlModel}, steered by a
 *   small table per diagram type ({@link UML_TABLES}): which node, row and edge types reach the B-UML model, under
 *   which B-UML metaclass (the names of `besser/BUML/metamodel/*`, as the backend's trace uses them), and which
 *   rows are folded into their node. A node type the table does not name (a comment, a colour legend) is layout,
 *   and not traced. An element's features are its own scalar `data` fields, minus the layout ones.
 * - A quantum circuit (`QuantumCircuitData`) and a knowledge graph (`KnowledgeGraphData`) are not UML models: each
 *   has a small builder of its own.
 */

/** The B-UML model class a diagram of each type is: the type of the diagram's own artifact in the trace. */
export const DIAGRAM_MODEL_TYPES: Record<SupportedDiagramType, string> = {
  ClassDiagram: 'DomainModel',
  ObjectDiagram: 'ObjectModel',
  UserDiagram: 'ObjectModel',
  StateMachineDiagram: 'StateMachine',
  AgentDiagram: 'Agent',
  GUINoCodeDiagram: 'GUIModel',
  QuantumCircuitDiagram: 'QuantumCircuit',
  NNDiagram: 'NN',
  BPMN: 'BPMNModel',
  ComponentDiagram: 'ComponentModel',
  DeploymentDiagram: 'DeploymentModel',
  KnowledgeGraphDiagram: 'KnowledgeGraph',
};

/* ------------------------------------------------------------------ UML (React Flow) models */

type Data = Record<string, unknown>;

export interface UmlNode {
  id: string;
  type: string;
  parentId?: string;
  data?: Data;
}

export interface UmlEdge {
  id: string;
  type: string;
  source: string;
  target: string;
  data?: Data;
}

/** An agent's off-canvas component (`model.components`): a flat entry with no geometry. */
export interface UmlComponent {
  id: string;
  type: string;
  name?: string;
  owner?: string | null;
  [field: string]: unknown;
}

/** A v4 diagram model: the fields read here. */
export interface UmlModelLike {
  nodes?: UmlNode[];
  edges?: UmlEdge[];
  /** An agent diagram's off-canvas components (intents, tools, RAGs ...), keyed by id. */
  components?: Record<string, UmlComponent>;
}

/**
 * How the rows of a `data` array (an object's attributes, a state's bodies) reach the model: as elements of their
 * own, under the row's id (the backend gives the element that id), or as one entry each of a list feature of the
 * node (the backend builds no element with the row's id); `describe` adds the row's scalar fields to the entry.
 */
type RowRule = { mode: 'element'; metaclass: string } | { mode: 'list'; feature: string; describe?: boolean };

/** How a node type (or an agent component type) reaches the B-UML model. */
interface ElementRule {
  /** Its B-UML metaclass, the class the backend's `json_to_buml` processor builds from it; a function when it
   *  depends on the element (an agent state's `stateType`, a BPMN task's `isAgentic`). */
  metaclass: string | ((data: Data) => string);
  /** The node's `data` arrays whose rows reach the model. */
  rows?: Record<string, RowRule>;
  /** A `data` record whose scalar entries are features of the node (an NN layer's `attributes`). */
  recordFeatures?: string;
  /** An agent component that is one entry of its owner's list feature (an intent's training sentences). */
  fold?: { feature: string };
  /**
   * `false`: the backend builds no element with this element's id (an LLM wrapper, a fork node, an NN
   * configuration), so generated code can never be linked to it. It is recorded as history, but the Coverage and
   * Requirements views do not count it as missing code ({@link UNTRACEABLE_METACLASSES}).
   */
  traceable?: false;
}

export interface UmlTable {
  /** Node type -> rule. */
  nodes: Record<string, ElementRule>;
  /** Agent component type -> rule. */
  components?: Record<string, ElementRule>;
  /** Edge type -> metaclass; a function when it depends on the edge (a dependency's stereotype) or on the nodes it
   *  connects (a deployment association). */
  edges: Record<string, string | ((edge: UmlEdge, nodes: Map<string, UmlNode>) => string)>;
  /** Non-scalar edge fields that the diagram records as features. */
  edgeFeatures?: Record<string, (
    edge: UmlEdge,
    metaclass: string,
    referenceId: (id: string) => FeatureValue,
  ) => Record<string, FeatureValue>>;
  /** Edge metaclasses with no backend element (see {@link ElementRule.traceable}). */
  untraceableEdges?: string[];
  /**
   * Pseudo-states that are no element of their own: a transition from an `initial` node marks its target state
   * initial, one to a `final` node marks its source final (the backend's state machine and agent processors), and
   * neither the node nor the transition is recorded.
   */
  pseudoStates?: { initial: string; final?: string };
}

/** Pseudo-nodes the backend ignores: kept as history, never linked to code. */
const IGNORED_STATE_NODES: Record<string, ElementRule> = {
  StateForkNode: { metaclass: 'ForkNode', traceable: false },
  StateForkNodeHorizontal: { metaclass: 'ForkNode', traceable: false },
  StateMergeNode: { metaclass: 'MergeNode', traceable: false },
  StateActionNode: { metaclass: 'ActionNode', traceable: false },
  StateObjectNode: { metaclass: 'ObjectNode', traceable: false },
};

const STATE_PSEUDO_STATES = { initial: 'StateInitialNode', final: 'StateFinalNode' };

/** An «agentic» BPMN element (`isAgentic`) is the agentic subclass the backend builds. */
const agenticOr = (agentic: string, plain: string) => (data: Data): string => (data.isAgentic ? agentic : plain);

/** NN layer and section node types -> metaclass (`besser/BUML/metamodel/nn/neural_network.py`); a layer's
 *  `data.attributes` are its features. */
const NN_NODES: Record<string, ElementRule> = Object.fromEntries(Object.entries({
  LinearLayer: 'LinearLayer',
  FlattenLayer: 'FlattenLayer',
  EmbeddingLayer: 'EmbeddingLayer',
  DropoutLayer: 'DropoutLayer',
  LayerNormalizationLayer: 'LayerNormLayer',
  BatchNormalizationLayer: 'BatchNormLayer',
  RNNLayer: 'SimpleRNNLayer',
  LSTMLayer: 'LSTMLayer',
  GRULayer: 'GRULayer',
  PoolingLayer: 'PoolingLayer',
  Conv1DLayer: 'Conv1D',
  Conv2DLayer: 'Conv2D',
  Conv3DLayer: 'Conv3D',
  TensorOp: 'TensorOp',
  TrainingDataset: 'Dataset',
  TestDataset: 'Dataset',
}).map(([type, metaclass]) => [type, { metaclass, recordFeatures: 'attributes' }]));

/** A deployment association is a communication path between two nodes, else an artifact's (or component's)
 *  deployment on a node (`deployment_diagram_processor.py::_build_deployment_relationship`). */
function deploymentAssociation(edge: UmlEdge, nodes: Map<string, UmlNode>): string {
  return nodes.get(edge.source)?.type === 'deploymentNode' && nodes.get(edge.target)?.type === 'deploymentNode'
    ? 'CommunicationPath'
    : 'DeploymentRelation';
}

/** An object's attribute rows: an `AttributeLink` each, under the row's id. */
const ATTRIBUTE_LINKS: Record<string, RowRule> = { attributes: { mode: 'element', metaclass: 'AttributeLink' } };

/** The per-type tables of the generic UML builder. The class diagram has its own builder. */
export const UML_TABLES: Partial<Record<SupportedDiagramType, UmlTable>> = {
  ObjectDiagram: {
    nodes: { objectName: { metaclass: 'Object', rows: ATTRIBUTE_LINKS } },
    edges: { ObjectLink: 'Link' },
  },
  UserDiagram: {
    nodes: { UserModelName: { metaclass: 'Object', rows: ATTRIBUTE_LINKS } },
    // Links of a canvas drawn before `UserModelLink` are object links.
    edges: { UserModelLink: 'Link', ObjectLink: 'Link' },
  },
  /**
   * State machine (`state_machine_processor.py`): a state's bodies are references to code blocks by name, folded
   * into the state; a code block is the `Body` the backend builds. Initial and final nodes are pseudo-states.
   */
  StateMachineDiagram: {
    nodes: {
      State: {
        metaclass: 'State',
        rows: { bodies: { mode: 'list', feature: 'body' }, fallbackBodies: { mode: 'list', feature: 'fallbackBody' } },
      },
      StateCodeBlock: { metaclass: 'Body' },
      ...IGNORED_STATE_NODES,
    },
    edges: { StateTransition: 'Transition' },
    pseudoStates: STATE_PSEUDO_STATES,
  },
  /**
   * Agent (`agent_diagram_processor.py`): a state is a `ReasoningState` when its `stateType` is `reasoning`; its
   * actions and fallback actions make one `Body` each, which the backend builds without an id, so they are folded
   * into the state (an edit of an action is a change of the state, which is linked to code). The initial state is
   * its `data.initial` flag. Intents, RAGs, tools, skills and workspaces are off-canvas components.
   */
  AgentDiagram: {
    nodes: {
      ...IGNORED_STATE_NODES,
      AgentState: {
        metaclass: (data) => (data.stateType === 'reasoning' ? 'ReasoningState' : 'AgentState'),
        rows: {
          bodies: { mode: 'list', feature: 'actions', describe: true },
          fallbackBodies: { mode: 'list', feature: 'fallbackActions', describe: true },
        },
      },
    },
    components: {
      AgentIntent: { metaclass: 'Intent' },
      AgentIntentBody: { metaclass: 'Intent', fold: { feature: 'trainingSentences' } },
      AgentRagElement: { metaclass: 'RAG' },
      AgentTool: { metaclass: 'Tool' },
      AgentSkill: { metaclass: 'Skill' },
      AgentWorkspace: { metaclass: 'Workspace' },
      // The backend makes an LLM wrapper from it by name, with no id.
      AgentLLM: { metaclass: 'LLMWrapper', traceable: false },
    },
    edges: { AgentStateTransition: 'Transition', AgentStateTransitionInit: 'Transition' },
    pseudoStates: STATE_PSEUDO_STATES,
  },
  BPMN: {
    nodes: {
      bpmnTask: { metaclass: agenticOr('AgenticTask', 'Task') },
      bpmnSubprocess: { metaclass: 'SubProcess' },
      bpmnTransaction: { metaclass: 'Transaction' },
      bpmnCallActivity: { metaclass: 'CallActivity' },
      bpmnAnnotation: { metaclass: 'TextAnnotation' },
      bpmnStartEvent: { metaclass: 'StartEvent' },
      bpmnIntermediateEvent: { metaclass: 'IntermediateEvent' },
      bpmnEndEvent: { metaclass: 'EndEvent' },
      bpmnGateway: { metaclass: agenticOr('AgenticGateway', 'Gateway') },
      bpmnDataObject: { metaclass: 'DataObject' },
      bpmnDataStore: { metaclass: 'DataStore' },
      bpmnPool: { metaclass: 'Participant' },
      bpmnSwimlane: { metaclass: agenticOr('AgenticLane', 'Lane') },
      bpmnGroup: { metaclass: 'Group' },
    },
    // One edge type per flow kind (`bpmn_diagram_processor.py::_build_flow`).
    edges: {
      BPMNSequenceFlow: 'SequenceFlow',
      BPMNMessageFlow: 'MessageFlow',
      BPMNAssociationFlow: 'Association',
      BPMNDataAssociationFlow: 'DataAssociation',
    },
  },
  NNDiagram: {
    nodes: {
      ...NN_NODES,
      NNContainer: { metaclass: 'NN' },
      // `nn_diagram_processor.py` gives these no id: the configuration sets the network's training, a reference adds
      // the referenced network as a sub-network.
      Configuration: { metaclass: 'Configuration', recordFeatures: 'attributes', traceable: false },
      NNReference: { metaclass: 'NNReference', traceable: false },
    },
    // Next/composition/association edges order and group the layers; the B-UML network has no element for them,
    // so a change shows as the edge's own artifact (named after its ends), never linked to code.
    edges: { NNNext: 'LayerOrder', NNComposition: 'NNComposition', NNAssociation: 'NNAssociation' },
    untraceableEdges: ['LayerOrder', 'NNComposition', 'NNAssociation'],
  },
  ComponentDiagram: COMPONENT_TRACE_RULES,
  DeploymentDiagram: {
    nodes: {
      deploymentNode: { metaclass: 'Node' },
      deploymentComponent: { metaclass: 'DeploymentComponent' },
      deploymentArtifact: { metaclass: 'Artifact' },
      deploymentInterface: { metaclass: 'Interface' },
    },
    edges: {
      DeploymentAssociation: deploymentAssociation,
      DeploymentProvidedInterface: 'InterfaceProvided',
      DeploymentRequiredInterface: 'InterfaceRequired',
      DeploymentRequiredQuarterInterface: 'InterfaceRequired',
      DeploymentRequiredThreeQuarterInterface: 'InterfaceRequired',
      DeploymentDependency: 'DeploymentDependency',
    },
  },
};

const metaclassOf = (rule: ElementRule, data: Data): string =>
  (typeof rule.metaclass === 'function' ? rule.metaclass(data) : rule.metaclass);

/** Fields that are layout or editor state, never compared. */
const LAYOUT_FIELDS = new Set([
  'id', 'type', 'owner', 'name', 'label', 'points', 'highlight', 'fillColor', 'strokeColor', 'textColor', 'lineColor',
  'isManuallyLayouted', 'assessmentNote', 'selected', 'hovered', 'resizable', 'movable', 'timestamp',
  'sourceTimestamp', 'targetTimestamp', 'view', 'icon', 'isComponentHeaderShown', 'isComponentSubsystemHeaderShown',
  'deviderPosition', 'hasBody', 'hasFallbackBody', 'isExpanded',
]);

const isScalar = (raw: unknown): raw is string | number | boolean =>
  typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean';

const isRecord = (raw: unknown): raw is Data => !!raw && typeof raw === 'object' && !Array.isArray(raw);

/** The scalar fields of `record` that reach the model. */
function scalarFeatures(record: Data | undefined): Record<string, FeatureValue> {
  const features: Record<string, FeatureValue> = {};
  for (const [field, raw] of Object.entries(record ?? {})) {
    if (LAYOUT_FIELDS.has(field) || !isScalar(raw)) continue;
    features[field] = value(raw);
  }
  return features;
}

const reference = (id: string | null | undefined, names: Map<string, string>): FeatureValue => ({
  key: id ?? '',
  display: (id && names.get(id)) || '',
});

const nameOf = (data: Data | undefined): string => (typeof data?.name === 'string' ? data.name : '');

const rowsOf = (data: Data | undefined, field: string): Data[] =>
  (Array.isArray(data?.[field]) ? (data![field] as unknown[]) : []).filter(
    (row): row is Data => isRecord(row) && typeof row.id === 'string',
  );

/** A folded row or component as one entry of its owner's list: its name, then its other scalar fields. */
function describeMember(member: Data): string {
  const fields = Object.entries(scalarFeatures(member))
    .filter(([, field]) => field.key !== '' && field.key !== 'false')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([field, entry]) => `${field}=${entry.display}`);
  return fields.length > 0 ? `${nameOf(member)} (${fields.join(', ')})` : nameOf(member);
}

const appendEntry = (snapshot: Snapshot, feature: string, entry: string) => {
  const previous = snapshot.features[feature]?.key;
  snapshot.features[feature] = value(previous ? `${previous}\n${entry}` : entry);
};

/**
 * The elements of a v4 model of `diagramType` that reach its B-UML model, by the id the backend gives them: the
 * generic builder of every UML diagram but the class diagram (which has its own) and the GUI.
 */
export function snapshotUmlModel(diagramType: SupportedDiagramType, model: UmlModelLike | null | undefined): Map<string, Snapshot> {
  const table = UML_TABLES[diagramType];
  const result = new Map<string, Snapshot>();
  if (!table || !model) return result;
  const nodes = (Array.isArray(model.nodes) ? model.nodes : []).filter((n): n is UmlNode => !!n && typeof n.type === 'string');
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const components = Object.values(isRecord(model.components) ? model.components : {})
    .filter((c): c is UmlComponent => isRecord(c) && typeof c.type === 'string' && typeof c.id === 'string');
  const names = new Map<string, string>([
    ...components.map((c): [string, string] => [c.id, c.name ?? '']),
    ...nodes.map((n): [string, string] => [n.id, nameOf(n.data)]),
  ]);

  // Off-canvas components first: top-level, then those folded into their owner (sorted, so a list feature has one
  // order whatever order the components map keeps).
  const folded: UmlComponent[] = [];
  for (const component of components) {
    const rule = table.components?.[component.type];
    if (!rule) continue;
    if (rule.fold) {
      folded.push(component);
      continue;
    }
    const name = component.name ?? '';
    result.set(component.id, {
      elementType: metaclassOf(rule, component), name, parentElementId: null, rank: 0,
      features: { name: value(name), ...scalarFeatures(component) },
    });
  }
  folded.sort((a, b) => a.id.localeCompare(b.id));
  for (const member of folded) {
    const owner = member.owner ? result.get(member.owner) : undefined;
    const rule = table.components![member.type];
    if (owner && rule.fold) appendEntry(owner, rule.fold.feature, member.name ?? '');
  }

  /** How deep a node sits among traced nodes: the rank orders creations (owners first). */
  const depthOf = (node: UmlNode): number => {
    let depth = 0;
    for (let parent = node.parentId; parent && nodeById.has(parent) && depth < 20; parent = nodeById.get(parent)!.parentId) depth += 1;
    return depth;
  };
  const rows: Array<[string, Snapshot]> = [];
  for (const node of nodes) {
    const rule = table.nodes[node.type];
    if (!rule) continue;
    const data = node.data ?? {};
    const name = nameOf(data);
    const parent = node.parentId && nodeById.has(node.parentId) && table.nodes[nodeById.get(node.parentId)!.type]
      ? node.parentId
      : null;
    const rank = depthOf(node);
    const snapshot: Snapshot = {
      elementType: metaclassOf(rule, data), name, parentElementId: parent, rank,
      features: { name: value(name), ...(parent ? { owner: reference(parent, names) } : {}), ...scalarFeatures(data) },
    };
    const record = rule.recordFeatures ? data[rule.recordFeatures] : undefined;
    if (isRecord(record)) Object.assign(snapshot.features, scalarFeatures({ ...record, name: undefined }));
    result.set(node.id, snapshot);
    for (const [field, rowRule] of Object.entries(rule.rows ?? {})) {
      for (const row of rowsOf(data, field)) {
        if (rowRule.mode === 'list') {
          appendEntry(snapshot, rowRule.feature, rowRule.describe ? describeMember(row) : nameOf(row));
          continue;
        }
        const rowName = nameOf(row);
        names.set(row.id as string, rowName);
        rows.push([row.id as string, {
          elementType: rowRule.metaclass, name: rowName, parentElementId: node.id, rank: rank + 1,
          features: { name: value(rowName), owner: reference(node.id, names), ...scalarFeatures(row) },
        }]);
      }
    }
  }
  for (const [id, row] of rows) result.set(id, row);

  const pseudo = table.pseudoStates;
  for (const edge of Array.isArray(model.edges) ? model.edges : []) {
    if (!edge || typeof edge.type !== 'string') continue;
    const mapped = table.edges[edge.type];
    if (!mapped) continue;
    if (pseudo) {
      // A transition from the initial node marks its target initial, one to a final node its source final.
      const from = nodeById.get(edge.source)?.type;
      const to = nodeById.get(edge.target)?.type;
      if (from === pseudo.initial || (pseudo.final !== undefined && to === pseudo.final)) {
        const state = result.get(from === pseudo.initial ? edge.target : edge.source);
        if (state) state.features[from === pseudo.initial ? 'initial' : 'final'] = value('true');
        continue;
      }
    }
    const data = edge.data ?? {};
    const metaclass = typeof mapped === 'function' ? mapped(edge, nodeById) : mapped;
    const label = nameOf(data) || `${names.get(edge.source) || '?'} → ${names.get(edge.target) || '?'}`;
    result.set(edge.id, {
      elementType: metaclass, name: label, parentElementId: null, rank: 100,
      features: {
        name: value(data.name),
        source: reference(edge.source, names),
        target: reference(edge.target, names),
        ...scalarFeatures(data),
        ...table.edgeFeatures?.[edge.type]?.(edge, metaclass, (id) => reference(id, names)),
      },
    });
  }
  return result;
}

/* ------------------------------------------------------------------ quantum circuits */

export interface QuantumModelLike {
  cols?: unknown[][];
  gateMetadata?: Record<string, GateMetadata | undefined>;
  initialStates?: unknown[];
}

/** Symbols of a column that are no gate: the column's gates are controlled by them (`ControlState`). */
const CONTROL_SYMBOLS = new Set(['•', '◦']);

/** Two-wire gates: one gate over each two wires of the column that carry its symbol, keyed on the first. */
const PAIR_GATES: Array<[string[], string]> = [
  [['Swap'], 'SwapGate'],
  [['RXX', 'rxx'], 'RXXGate'],
  [['RZZ', 'rzz'], 'RZZGate'],
  [['RZX', 'rzx'], 'RZXGate'],
  [['RYY', 'ryy'], 'RYYGate'],
  [['Bell', 'BELL'], 'BellGate'],
  [['iSwap', 'ISWAP'], 'iSwapGate'],
  [['SqrtSwap', 'SQRT_SWAP'], 'SqrtSwapGate'],
];
const PAIR_METACLASS = new Map(PAIR_GATES.flatMap(([symbols, metaclass]) => symbols.map((symbol) => [symbol, metaclass] as const)));

/** One-wire symbols -> metaclass, as `quantum_diagram_processor.py::_create_gate` builds them. */
const GATE_SYMBOLS: Array<[string[], string]> = [
  [['H'], 'HadamardGate'],
  [['X'], 'PauliXGate'],
  [['Y'], 'PauliYGate'],
  [['Z'], 'PauliZGate'],
  [['S', 'Z^½'], 'SGate'],
  [['T', 'Z^¼'], 'TGate'],
  [['S_DAG', 'Z^-½', 'V', 'X^½', 'V_DAG', 'X^-½', 'SQRT_Y', 'Y^½', 'SQRT_Y_DAG', 'Y^-½', 'T_DAG', 'Z^-¼', 'SQRT_SQRT_X', 'X^¼',
    'SQRT_SQRT_X_DAG', 'X^-¼', 'SQRT_SQRT_Y', 'Y^¼', 'SQRT_SQRT_Y_DAG', 'Y^-¼'], 'ParametricGate'],
  [['Phase', 'PHASE'], 'PhaseGate'],
  [['X_POW'], 'RXGate'],
  [['Y_POW'], 'RYGate'],
  [['Z_POW'], 'RZGate'],
  [['EXP_X', 'exp(iXt)', 'EXP_Y', 'exp(iYt)', 'EXP_Z', 'exp(iZt)', 'Z_POW_T', 'Z^t', 'Z_POW_NEG_T', 'Z^-t', 'Y_POW_T', 'Y^t',
    'Y_POW_NEG_T', 'Y^-t', 'X_POW_T', 'X^t', 'X_POW_NEG_T', 'X^-t', 'Z_FUNC_T', 'RZ_FUNC_T', 'Y_FUNC_T', 'RY_FUNC_T',
    'X_FUNC_T', 'RX_FUNC_T', 'Exp(-iXt)', 'Exp(-iYt)', 'Exp(-iZt)'], 'TimeDependentGate'],
  [['TIME_SHIFT', 'TimeShift', 'TIME_SHIFT_INV', 'TimeShiftInv', 'CYCLE_BITS', 'Cycle', 'INTERLEAVE', 'Interleave',
    'DEINTERLEAVE', 'Deinterleave', 'REVERSE_BITS', 'Reverse', 'ROTATE_BITS_LEFT', 'RotateLeft', 'ROTATE_BITS_RIGHT',
    'RotateRight'], 'OrderGate'],
  [['Bloch', 'BLOCH', 'Density', 'DENSITY', 'Amps', 'Amplitude', 'AMPLITUDE', 'AMP', 'Chance', 'CHANCE', 'SAMPLE', 'Sample',
    'DETECT', 'Detect', 'AXIS_SAMPLE', 'AxisSample'], 'DisplayOperation'],
  [['Measure', 'MEASURE', 'MEASURE_X', 'MeasureX', 'Measure X', 'MEASURE_Y', 'MeasureY', 'Measure Y'], 'Measurement'],
  [['POST_SELECT_OFF', '|0⟩', 'POST_SELECT_ON', '|1⟩', 'POST_SELECT_X_OFF', '|+⟩', 'POST_SELECT_X_ON', '|−⟩',
    'POST_SELECT_Y_OFF', '|i⟩', 'POST_SELECT_Y_ON', '|-i⟩'], 'PostSelection'],
  [['RANDOM', 'Random'], 'InputGate'],
  [['QFT', 'qft', 'QFT_DAG', 'qft†', 'QFT†'], 'QFTGate'],
  [['PhaseGradient', 'PHASE_GRADIENT', 'PHASE_GRADIENT_DAG', 'PhaseGradient†', 'PHASE_GRADIENT_INV', 'PhaseGradientInv',
    'PHASE_GRADIENT_INV_DAG', 'PhaseGradientInv†', 'Grad', 'Grad†', 'Grad⁻¹', 'Grad⁻¹†'], 'PhaseGradientGate'],
  [['+1', 'INC', 'inc', 'DEC', 'dec', '+A', 'ADD', 'add', '-A', 'SUB', 'sub', '×A', 'MUL', 'mul', '+AB', 'ADD_AB', '-AB',
    'SUB_AB', '×A⁻¹', 'MUL_INV', 'COUNT_1S', 'Count', 'XOR', 'Xor', '+=1', '-=1', '+=A', '-=A', '*=A', 'Count 1s',
    '⊕'], 'ArithmeticGate'],
  [['MOD_INC', 'ModInc', 'MOD_DEC', 'ModDec', 'MOD_ADD', 'ModAdd', 'MOD_SUB', 'ModSub', 'MOD_MUL', 'ModMul', 'MOD_INV_MUL',
    'ModInvMul', 'MOD_MUL_B', 'ModMulB', 'MOD_MUL_B_INV', 'ModMulBInv', '+1 mod R', '-1 mod R', '+A mod R', '-A mod R',
    '*A mod R', '/A mod R', '*B mod R', '*B A⁻¹ mod R'], 'ModularArithmeticGate'],
  [['COMPARE', 'compare', '<', 'GREATER_THAN', '>', 'LESS_EQUAL', '<=', '≤', 'GREATER_EQUAL', '>=', '≥', 'EQUAL', '==', '=',
    'NOT_EQUAL', '!=', '≠', 'COMPARE_A_LT', 'A<', 'COMPARE_A_GT', 'A>', 'COMPARE_A_EQ', 'A=',
    'A < B', 'A > B', 'A ≤ B', 'A ≥ B', 'A = B', 'A ≠ B', 'Input < A', 'Input > A', 'Input = A'], 'ComparisonGate'],
  [['ONE', '1', 'MINUS_ONE', '-1', 'PHASE_I', 'i', 'PHASE_MINUS_I', '-i', 'PHASE_SQRT_I', '√i', 'PHASE_SQRT_MINUS_I', '√-i'], 'ScalarGate'],
  [['SPACER', '…', 'spacer'], 'SpacerGate'],
];
const GATE_METACLASS = new Map(GATE_SYMBOLS.flatMap(([symbols, metaclass]) => symbols.map((symbol) => [symbol, metaclass] as const)));

/** The metaclass of a one-wire gate symbol, as `_create_gate` decides it (exact symbols, then prefixes); a symbol
 *  it does not know is a `CustomGate`. */
function gateMetaclass(symbol: string): string {
  const exact = GATE_METACLASS.get(symbol);
  if (exact) return exact;
  if (symbol.startsWith('Rx')) return 'RXGate';
  if (symbol.startsWith('Ry')) return 'RYGate';
  if (symbol.startsWith('Rz')) return 'RZGate';
  if (/^(input|Input|INPUT)/.test(symbol)) return 'InputGate';
  if (symbol.startsWith('<<') || symbol.startsWith('>>')) return 'OrderGate';
  return 'CustomGate';
}

/** A cell's gate metadata (`gateMetadata["<column>_<wire>"]`). */
interface GateMetadata {
  label?: unknown;
  type?: unknown;
  height?: unknown;
  isFunctionGate?: unknown;
  nestedCircuit?: unknown;
}

/**
 * The qubits and gates of a quantum circuit, as `quantum_diagram_processor.py` builds them. A circuit's cells have no
 * ids: a gate is known by its cell (column and wire, prefixed with the diagram id, as element ids are unique
 * project-wide), the cell the backend keys it on, so moving a gate is recorded as deleting it and creating it
 * elsewhere. A gate over several wires (a swap, a two-qubit rotation, a function gate of some height) is one gate,
 * at its first wire (`wires` lists them all); the control cells of a column are no gate but a feature (`controls`)
 * of each gate of the column. Qubits have no id in the backend: they are recorded for their initial state, never
 * linked to code.
 */
export function snapshotQuantumModel(model: QuantumModelLike | null | undefined, diagramId: string): Map<string, Snapshot> {
  const result = new Map<string, Snapshot>();
  const cols = Array.isArray(model?.cols) ? model!.cols : [];
  const wires = Math.max(0, ...cols.map((col) => (Array.isArray(col) ? col.length : 0)), model?.initialStates?.length ?? 0);
  for (let wire = 0; wire < wires; wire += 1) {
    result.set(`${diagramId}:qubit:${wire}`, {
      elementType: 'Qubit', name: `q${wire}`, parentElementId: null, rank: 0,
      // An unset state is the editor's default, |0⟩, which it writes in on load.
      features: { initialState: value(model?.initialStates?.[wire], '|0⟩') },
    });
  }
  cols.forEach((col, column) => {
    if (!Array.isArray(col)) return;
    const symbols = col.map((cell) => (cell === 1 || cell === '1' || cell === null || cell === undefined || cell === ''
      ? null
      : typeof cell === 'string' ? cell : JSON.stringify(cell)));
    const controls = symbols.flatMap((symbol, wire) => (symbol && CONTROL_SYMBOLS.has(symbol) ? [`q${wire} ${symbol}`] : []));
    const covered = new Set<number>();
    const gate = (wire: number, metaclass: string, symbol: string, gateWires: number[]) => {
      gateWires.forEach((w) => covered.add(w));
      const metadata = model?.gateMetadata?.[`${column}_${wire}`];
      const label = typeof metadata?.label === 'string' && metadata.label ? metadata.label : symbol;
      result.set(`${diagramId}:gate:${column}:${wire}`, {
        elementType: metaclass, name: label, parentElementId: `${diagramId}:qubit:${wire}`, rank: 1,
        features: {
          name: value(label),
          symbol: value(symbol),
          ...(gateWires.length > 1 ? { wires: value(gateWires.map((w) => `q${w}`).join(', ')) } : {}),
          ...(controls.length > 0 ? { controls: value(controls.join(', ')) } : {}),
        },
      });
    };
    const storedWires = (wire: number): number[] => {
      const height = model?.gateMetadata?.[`${column}_${wire}`]?.height;
      return Array.from({ length: typeof height === 'number' && height > 1 ? Math.floor(height) : 1 }, (_, i) => wire + i);
    };
    // Two-wire gates: at the first wire carrying them.
    for (const [kindSymbols, metaclass] of PAIR_GATES) {
      const kindWires = symbols.flatMap((symbol, wire) => (symbol && kindSymbols.includes(symbol) ? [wire] : []));
      // A cell with a stored height is a gate of its own (how the editor writes a swap); the others go in pairs.
      const unpaired = kindWires.filter((wire) => storedWires(wire).length === 1);
      kindWires.filter((wire) => !unpaired.includes(wire)).forEach((wire) => gate(wire, metaclass, symbols[wire]!, storedWires(wire)));
      for (let i = 0; i < unpaired.length; i += 2) gate(unpaired[i], metaclass, symbols[unpaired[i]]!, unpaired.slice(i, i + 2));
    }
    symbols.forEach((symbol, wire) => {
      if (!symbol || covered.has(wire) || CONTROL_SYMBOLS.has(symbol) || PAIR_METACLASS.has(symbol)) return;
      const metadata = model?.gateMetadata?.[`${column}_${wire}`];
      const isFunction = symbol.startsWith('__FUNC__') || metadata?.isFunctionGate === true;
      if (metadata?.nestedCircuit || metadata?.isFunctionGate || isFunction) {
        // A function gate spans `height` wires from this one; without a height, the wires with the same symbol.
        const gateWires = storedWires(wire).length > 1
          ? storedWires(wire)
          : symbols.flatMap((other, w) => (w === wire || (isFunction && !metadata && other === symbol) ? [w] : []));
        gate(wire, metadata?.nestedCircuit ? 'FunctionGate' : 'CustomGate', symbol, gateWires);
        return;
      }
      gate(wire, gateMetaclass(symbol), symbol, storedWires(wire));
    });
  });
  return result;
}

/* ------------------------------------------------------------------ knowledge graphs */

export interface KnowledgeGraphModelLike {
  nodes?: Array<{ id: string; nodeType?: string; label?: string; iri?: string; value?: string; datatype?: string; metadata?: Record<string, unknown> }>;
  edges?: Array<{ id: string; source: string; target: string; label?: string; iri?: string }>;
}

/** KG node type -> B-UML metaclass (`besser/BUML/metamodel/kg/knowledge_graph.py`). */
const KG_METACLASSES: Record<string, string> = {
  class: 'KGClass',
  individual: 'KGIndividual',
  property: 'KGProperty',
  literal: 'KGLiteral',
  blank: 'KGBlank',
  nodeConstraint: 'KGNodeConstraint',
  propertyConstraint: 'KGPropertyConstraint',
};

/** The nodes and edges of a knowledge graph; layout (positions) and view settings (`settings`) are left out. */
export function snapshotKnowledgeGraph(model: KnowledgeGraphModelLike | null | undefined): Map<string, Snapshot> {
  const result = new Map<string, Snapshot>();
  const nodes = Array.isArray(model?.nodes) ? model!.nodes : [];
  const names = new Map(nodes.map((n) => [n.id, n.label ?? '']));
  for (const node of nodes) {
    const constraints = node.metadata?.constraintSpecs;
    result.set(node.id, {
      elementType: KG_METACLASSES[node.nodeType ?? ''] ?? 'KGNode', name: node.label ?? '', parentElementId: null, rank: 0,
      features: {
        name: value(node.label),
        iri: value(node.iri),
        value: value(node.value),
        datatype: value(node.datatype),
        ...(constraints !== undefined ? { constraints: value(JSON.stringify(constraints)) } : {}),
      },
    });
  }
  for (const edge of Array.isArray(model?.edges) ? model!.edges : []) {
    const label = edge.label || `${names.get(edge.source) ?? '?'} → ${names.get(edge.target) ?? '?'}`;
    result.set(edge.id, {
      elementType: 'KGEdge', name: label, parentElementId: null, rank: 1,
      features: {
        name: value(edge.label),
        iri: value(edge.iri),
        source: reference(edge.source, names),
        target: reference(edge.target, names),
      },
    });
  }
  return result;
}

/* ------------------------------------------------------------------ traceable elements */

/**
 * The metaclasses of elements the backend builds no element for, so generated code is never linked to them: the
 * rules marked `traceable: false` in {@link UML_TABLES}, a circuit's qubits, a GUI table's columns (known by
 * their table and field, not by an id), and those an earlier version of the editor recorded (`ControlState`, a
 * control cell, now a gate's `controls`; `Composition` and `LayerOrder`, NN edges before they were named apart). An
 * element of one of these is history only: the Coverage and Requirements views never count it as missing code.
 */
export const UNTRACEABLE_METACLASSES: ReadonlySet<string> = new Set([
  ...Object.values(UML_TABLES).flatMap((table) => [
    ...[...Object.values(table!.nodes), ...Object.values(table!.components ?? {})].flatMap((rule) =>
      (rule.traceable === false && typeof rule.metaclass === 'string' ? [rule.metaclass] : [])),
    ...(table!.untraceableEdges ?? []),
  ]),
  'Qubit',
  ...Object.values(COLUMN_METACLASSES),
  'ControlState', 'Composition',
]);

/** Whether generated code can be linked to an element of this metaclass (see {@link UNTRACEABLE_METACLASSES}). */
export const isTraceableType = (elementType: string): boolean => !UNTRACEABLE_METACLASSES.has(elementType);

/**
 * Bring the trace's artifacts of one diagram in line with what the current recording traces, from `snapshot`, the
 * diagram's elements as recorded now. An earlier version of the editor recorded some elements under another
 * metaclass (a reasoning state as an `AgentState`, an agentic task as a `Task`, an NN reference as an `NN`) or
 * recorded elements the backend has no counterpart for (an agent state's actions as `Body` artifacts, the transition
 * from an initial node, a control cell, each wire of a two-wire gate): an artifact whose element is in the snapshot
 * takes its metaclass (a relabelling, not a change of the model), and the changes returned (to record with the
 * diagram's next edit) delete each live artifact the editor recorded that the snapshot no longer has, so it no longer
 * shows as an element without code. Artifacts a generation's trace brought (never created by the editor) are left as
 * they are. Returns no change on a trace already in line, so it costs one pass over the trace per recorded edit.
 */
export function alignDiagramArtifacts(
  trace: TraceFile, diagramId: string, snapshot: Map<string, Snapshot>, previous: Map<string, Snapshot>,
): ElementChange[] {
  const byId = new Map(trace.artifacts.map((a) => [a.id, a]));
  const diagram = trace.artifacts.find((a): a is ModelArtifact => isModelArtifact(a) && a.elementId === diagramId && !a.parentId);
  if (!diagram) return [];
  const lifecycle = new Map<string, ChangeKind>();
  for (const operation of trace.operations) {
    if (operation.type !== 'ModelingSession') continue;
    for (const change of operation.changes) if (change.kind !== 'UPDATED') lifecycle.set(change.artifactId, change.kind);
  }
  const inDiagram = (artifact: TraceArtifact): boolean => {
    let current: TraceArtifact | undefined = artifact;
    for (let steps = 0; current?.parentId && steps < 64; steps += 1) {
      current = byId.get(current.parentId);
      if (current === diagram) return true;
    }
    return false;
  };
  const stale: ElementChange[] = [];
  for (const artifact of trace.artifacts) {
    if (!isModelArtifact(artifact) || artifact === diagram || !inDiagram(artifact)) continue;
    const now = snapshot.get(artifact.elementId);
    if (now) {
      if (now.elementType !== artifact.elementType) artifact.elementType = now.elementType;
      continue;
    }
    // Recorded by the editor, still live, and in neither version: an element the recording no longer traces.
    if (lifecycle.get(artifact.id) !== 'CREATED' || previous.has(artifact.elementId)) continue;
    stale.push({
      kind: 'DELETED', elementId: artifact.elementId, elementType: artifact.elementType, name: artifact.name,
      parentElementId: null, oldValue: artifact.name,
    });
  }
  return stale;
}

/* ------------------------------------------------------------------ any diagram */

/**
 * The elements of `model`, a model of a `diagramType` diagram, that reach its B-UML model. Empty for a GUI (whose
 * changes are recorded with their bindings, by `recordGuiDiagramUpdate`) and for an unknown type.
 */
export function snapshotDiagramModel(diagramType: SupportedDiagramType, model: unknown, diagramId: string): Map<string, Snapshot> {
  switch (diagramType) {
    case 'ClassDiagram':
      return snapshotClassModel(model as ClassModelLike);
    case 'QuantumCircuitDiagram':
      return snapshotQuantumModel(model as QuantumModelLike, diagramId);
    case 'KnowledgeGraphDiagram':
      return snapshotKnowledgeGraph(model as KnowledgeGraphModelLike);
    case 'GUINoCodeDiagram':
      return new Map();
    default:
      return snapshotUmlModel(diagramType, model as UmlModelLike);
  }
}

/** The changes that turn `previous` into `next`, two models of a `diagramType` diagram. */
export function diffDiagramModel(diagramType: SupportedDiagramType, previous: unknown, next: unknown, diagramId: string): ElementChange[] {
  return diffSnapshots(snapshotDiagramModel(diagramType, previous, diagramId), snapshotDiagramModel(diagramType, next, diagramId));
}

/** The element of `model` with id `elementId`, as the trace names it; undefined when it is not traced. */
export function tracedElement(
  diagramType: SupportedDiagramType, model: unknown, diagramId: string, elementId: string,
): { elementType: string; name: string; parentElementId: string | null } | undefined {
  const snapshot = snapshotDiagramModel(diagramType, model, diagramId).get(elementId);
  return snapshot && { elementType: snapshot.elementType, name: snapshot.name, parentElementId: snapshot.parentElementId };
}

/** Which source metaclasses a derived element of each metaclass may come from, when a derivation gives no
 *  element mapping and elements are matched by name (a class diagram converted from a knowledge graph). */
const NAME_MATCHES: Record<string, string[]> = {
  Class: ['KGClass'],
  Enumeration: ['KGClass'],
  Property: ['KGProperty'],
  BinaryAssociation: ['KGProperty'],
};

/**
 * Map the elements of a derived model to the elements of its source model that have the same name and a
 * matching metaclass (derived element id -> source element id): the lineage of a derivation that reports none.
 * An attribute is matched by its own name, whatever class holds it; a name the source has twice is not matched.
 */
export function elementsMatchedByName(
  source: { diagramType: SupportedDiagramType; model: unknown; id: string },
  derived: { diagramType: SupportedDiagramType; model: unknown; id: string },
): Record<string, string> {
  const byName = new Map<string, string | null>();
  for (const [id, element] of snapshotDiagramModel(source.diagramType, source.model, source.id)) {
    const key = `${element.elementType}:${element.name.trim().toLowerCase()}`;
    byName.set(key, byName.has(key) ? null : id);
  }
  const mapping: Record<string, string> = {};
  for (const [id, element] of snapshotDiagramModel(derived.diagramType, derived.model, derived.id)) {
    for (const metaclass of NAME_MATCHES[element.elementType] ?? []) {
      const sourceId = byName.get(`${metaclass}:${element.name.trim().toLowerCase()}`);
      if (sourceId) {
        mapping[id] = sourceId;
        break;
      }
    }
  }
  return mapping;
}
