import { describe, expect, it } from 'vitest';
import {
  diffDiagramModel,
  elementsMatchedByName,
  isTraceableType,
  snapshotDiagramModel,
  snapshotKnowledgeGraph,
  snapshotQuantumModel,
  snapshotUmlModel,
} from '../diagramModelDiff';
import { diffSnapshots } from '../modelDiff';
import type { Snapshot } from '../modelDiff';
import type { UmlModelLike } from '../diagramModelDiff';

type Data = Record<string, unknown>;
const node = (id: string, type: string, name = '', data: Data = {}, parentId?: string) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  width: 10,
  height: 10,
  data: { name, ...data },
  ...(parentId ? { parentId } : {}),
});
const edge = (id: string, type: string, source: string, target: string, data: Data = {}) => ({
  id,
  type,
  source,
  target,
  sourceHandle: 'Up',
  targetHandle: 'Down',
  data: { name: '', points: [{ x: 0, y: 0 }], ...data },
});
type Item = { id: string } & Record<string, unknown>;
const model = (nodes: Item[], edges: Item[] = [], extra: Data = {}): UmlModelLike =>
  ({ nodes, edges, ...extra }) as unknown as UmlModelLike;
const summary = (snapshots: Map<string, Snapshot>) =>
  [...snapshots].map(([id, s]) => [id, s.elementType, s.name, s.parentElementId]);

describe('the generic UML snapshot', () => {
  it('names object-diagram elements by their B-UML metaclass and files attribute rows under their object', () => {
    const objects = model(
      [
        node('o1', 'objectName', 'b : Book', {
          attributes: [{ id: 'a1', name: 'title = "Dune"' }],
          methods: [],
          icon: '<svg/>',
        }),
      ],
      [edge('l1', 'ObjectLink', 'o1', 'o1')],
    );
    expect(summary(snapshotUmlModel('ObjectDiagram', objects))).toEqual([
      ['o1', 'Object', 'b : Book', null],
      ['a1', 'AttributeLink', 'title = "Dune"', 'o1'],
      ['l1', 'Link', 'b : Book → b : Book', null],
    ]);
    // The icon is layout: not traced.
    expect(snapshotUmlModel('ObjectDiagram', objects).get('o1')!.features).not.toHaveProperty('icon');
  });

  it('ignores layout: moving or recolouring an element is no change', () => {
    const before = model(
      [node('s1', 'State', 'Idle', { bodies: [], fallbackBodies: [] })],
      [edge('t1', 'StateTransition', 's1', 's1')],
    );
    const after = model(
      [
        {
          ...node('s1', 'State', 'Idle', { bodies: [], fallbackBodies: [], fillColor: '#f00' }),
          position: { x: 50, y: 50 },
          width: 99,
        },
      ],
      [edge('t1', 'StateTransition', 's1', 's1', { points: [{ x: 5, y: 5 }], isManuallyLayouted: true })],
    );
    expect(diffDiagramModel('StateMachineDiagram', before, after, 'sm')).toEqual([]);
  });

  it('records no change when an edge only gets its points or label back from a round trip', () => {
    const layers = [node('l1', 'Conv2DLayer', 'conv1'), node('l2', 'Conv2DLayer', 'conv2')];
    const template = model(layers, [edge('e1', 'NNNext', 'l1', 'l2')]);
    const loaded = model(layers, [
      edge('e1', 'NNNext', 'l1', 'l2', {
        points: [
          { x: 3, y: 3 },
          { x: 9, y: 9 },
        ],
        label: '',
      }),
    ]);
    expect(diffDiagramModel('NNDiagram', template, loaded, 'nn')).toEqual([]);
    // Naming the edge is recorded.
    const named = model(layers, [edge('e1', 'NNNext', 'l1', 'l2', { name: 'next' })]);
    expect(diffDiagramModel('NNDiagram', loaded, named, 'nn').map((c) => c.feature)).toEqual(['name']);
  });

  it('records a state machine edit as a change of the state and its transition', () => {
    const before = model(
      [
        node('s1', 'State', 'Idle', { bodies: [], fallbackBodies: [] }),
        node('s2', 'State', 'Busy', { bodies: [], fallbackBodies: [] }),
      ],
      [edge('t1', 'StateTransition', 's1', 's2')],
    );
    const after = model(
      [
        node('s1', 'State', 'Waiting', { bodies: [], fallbackBodies: [] }),
        node('s2', 'State', 'Busy', { bodies: [{ id: 'b1', name: 'print()' }], fallbackBodies: [] }),
      ],
      [edge('t1', 'StateTransition', 's1', 's2', { name: 'go' })],
    );
    const changes = diffDiagramModel('StateMachineDiagram', before, after, 'sm');
    // A state's body names a code block: it is part of the state (the backend builds no element for it).
    expect(changes.map((c) => [c.kind, c.elementType, c.elementId, c.feature ?? null, c.newValue ?? null])).toEqual([
      ['UPDATED', 'State', 's1', 'name', 'Waiting'],
      ['UPDATED', 'State', 's2', 'body', 'print()'],
      ['UPDATED', 'Transition', 't1', 'name', 'go'],
    ]);
  });

  it('folds agent intent training sentences into their intent, and reads off-canvas components', () => {
    const agent = model([], [], {
      components: {
        i1: { id: 'i1', type: 'AgentIntent', name: 'greet' },
        b2: { id: 'b2', type: 'AgentIntentBody', name: 'hi', owner: 'i1' },
        b1: { id: 'b1', type: 'AgentIntentBody', name: 'hello', owner: 'i1' },
        r1: { id: 'r1', type: 'AgentRagElement', name: 'docs' },
      },
    });
    const snapshots = snapshotUmlModel('AgentDiagram', agent);
    expect(snapshots.get('i1')).toMatchObject({ elementType: 'Intent' });
    expect(snapshots.get('i1')!.features.trainingSentences.key).toBe('hello\nhi'); // ordered by id
    expect(snapshots.has('b1')).toBe(false);
    expect(snapshots.get('r1')).toMatchObject({ elementType: 'RAG', name: 'docs' });
  });

  it('records an NN layer’s attributes as features of the layer', () => {
    const nn = model([node('L', 'Conv2DLayer', 'conv', { attributes: { name: 'conv', kernel_dim: '3' } })]);
    const before = snapshotUmlModel('NNDiagram', nn);
    expect(before.get('L')).toMatchObject({ elementType: 'Conv2D' });
    const after = model([node('L', 'Conv2DLayer', 'conv', { attributes: { name: 'conv', kernel_dim: '5' } })]);
    const changes = diffDiagramModel('NNDiagram', nn, after, 'nn');
    expect(changes).toEqual([
      expect.objectContaining({ kind: 'UPDATED', elementId: 'L', feature: 'kernel_dim', oldValue: '3', newValue: '5' }),
    ]);
  });

  it('types a BPMN flow by its edge type, and maps component, deployment and user elements', () => {
    const bpmn = model(
      [node('t', 'bpmnTask', 'Pay'), node('p', 'bpmnPool', 'Shop')],
      [edge('f', 'BPMNMessageFlow', 't', 'p')],
    );
    expect(summary(snapshotUmlModel('BPMN', bpmn)).map((s) => s[1])).toEqual(['Task', 'Participant', 'MessageFlow']);
    const components = model(
      [node('c', 'component', 'API'), node('i', 'componentInterface', 'REST')],
      [edge('p', 'ComponentProvidedInterface', 'c', 'i')],
    );
    expect(summary(snapshotUmlModel('ComponentDiagram', components)).map((s) => s[1])).toEqual([
      'Component',
      'Interface',
      'InterfaceProvided',
    ]);
    const deployment = model(
      [
        node('n', 'deploymentNode', 'Server'),
        node('m', 'deploymentNode', 'DB'),
        node('a', 'deploymentArtifact', 'app.jar'),
      ],
      [edge('x', 'DeploymentAssociation', 'n', 'm'), edge('y', 'DeploymentAssociation', 'a', 'n')],
    );
    expect(summary(snapshotUmlModel('DeploymentDiagram', deployment)).map((s) => s[1])).toEqual([
      'Node',
      'Node',
      'Artifact',
      'CommunicationPath',
      'DeploymentRelation',
    ]);
    const user = model([
      node('u', 'UserModelName', 'me : User', {
        attributes: [{ id: 'ua', name: 'age', attributeOperator: '==', value: 3 }],
      }),
    ]);
    expect(summary(snapshotUmlModel('UserDiagram', user)).map((s) => s[1])).toEqual(['Object', 'AttributeLink']);
  });

  it('dispatches by diagram type (a GUI is left to its own recorder)', () => {
    expect(snapshotDiagramModel('GUINoCodeDiagram', { pages: [] }, 'g').size).toBe(0);
    expect(
      snapshotDiagramModel(
        'ClassDiagram',
        { nodes: [{ id: 'c', type: 'class', data: { name: 'Book', attributes: [], methods: [] } }] },
        'cd',
      ).get('c'),
    ).toMatchObject({ elementType: 'Class' });
  });
});

describe('metaclasses as the backend builds them', () => {
  const types = (diagramType: Parameters<typeof snapshotUmlModel>[0], m: UmlModelLike) =>
    Object.fromEntries([...snapshotUmlModel(diagramType, m)].map(([id, s]) => [id, s.elementType]));

  it('types an agent’s reasoning state, folds its actions into it, and marks the initial state', () => {
    const state = (bodies: Data[]) =>
      node('s', 'AgentState', 'Greet', {
        initial: true,
        bodies,
        fallbackBodies: [{ id: 'f1', name: 'Sorry', replyType: 'text' }],
      });
    const agent = model(
      [
        state([{ id: 'b1', name: 'Hello', replyType: 'text' }]),
        node('r', 'AgentState', 'Think', { stateType: 'reasoning', bodies: [], fallbackBodies: [] }),
      ],
      [edge('t1', 'AgentStateTransition', 's', 'r')],
    );
    expect(types('AgentDiagram', agent)).toEqual({ s: 'AgentState', r: 'ReasoningState', t1: 'Transition' });
    const greet = snapshotUmlModel('AgentDiagram', agent).get('s')!;
    expect(greet.features.actions.key).toBe('Hello (replyType=text)');
    expect(greet.features.fallbackActions.key).toBe('Sorry (replyType=text)');
    expect(greet.features.initial.key).toBe('true');
    // Editing an action is a change of its state, which is what code is linked to.
    const edited = {
      ...agent,
      nodes: [state([{ id: 'b1', name: 'Hi there', replyType: 'text' }]), agent.nodes![1]],
    } as UmlModelLike;
    expect(diffDiagramModel('AgentDiagram', agent, edited, 'ag').map((c) => [c.kind, c.elementId, c.feature])).toEqual([
      ['UPDATED', 's', 'actions'],
    ]);
  });

  it('marks an agent’s initial state from its initial node, recording neither the node nor its init transition', () => {
    const agent = model(
      [node('s__initial', 'StateInitialNode'), node('s', 'AgentState', 'Greet', { bodies: [], fallbackBodies: [] })],
      [edge('s__initial-edge', 'AgentStateTransitionInit', 's__initial', 's')],
    );
    expect(types('AgentDiagram', agent)).toEqual({ s: 'AgentState' });
    expect(snapshotUmlModel('AgentDiagram', agent).get('s')!.features.initial.key).toBe('true');
  });

  it('marks a state machine’s initial and final states instead of recording the pseudo-states', () => {
    const sm = model(
      [
        node('i', 'StateInitialNode'),
        node('a', 'State', 'A', { bodies: [], fallbackBodies: [] }),
        node('f', 'StateFinalNode'),
        node('k', 'StateForkNode', 'fork'),
      ],
      [edge('t0', 'StateTransition', 'i', 'a'), edge('t1', 'StateTransition', 'a', 'f')],
    );
    const snapshots = snapshotUmlModel('StateMachineDiagram', sm);
    expect(types('StateMachineDiagram', sm)).toEqual({ a: 'State', k: 'ForkNode' });
    expect([snapshots.get('a')!.features.initial.key, snapshots.get('a')!.features.final.key]).toEqual([
      'true',
      'true',
    ]);
  });

  it('types agentic BPMN elements and data associations', () => {
    const bpmn = model(
      [
        node('t', 'bpmnTask', 'Review', { isAgentic: true }),
        node('g', 'bpmnGateway', 'Decide', { isAgentic: true }),
        node('l', 'bpmnSwimlane', 'Bots', { isAgentic: true }),
        node('p', 'bpmnTask', 'Pay'),
        node('d', 'bpmnDataObject', 'Order'),
      ],
      [edge('a', 'BPMNDataAssociationFlow', 'd', 'p')],
    );
    expect(types('BPMN', bpmn)).toEqual({
      t: 'AgenticTask',
      g: 'AgenticGateway',
      l: 'AgenticLane',
      p: 'Task',
      d: 'DataObject',
      a: 'DataAssociation',
    });
  });

  it('types agentic components and edges by their stereotype, as the backend reads it', () => {
    const components = model(
      [
        node('a', 'component', 'Planner', { stereotype: '«none»' }),
        node('s', 'component', 'Search', { stereotype: 'skill solution' }),
        node('d', 'component', 'Store', { stereotype: '«db»' }),
        node('c', 'component', 'API', { stereotype: '«component»' }),
      ],
      [
        edge('e', 'ComponentDependency', 'a', 's', { stereotype: 'knows' }),
        edge('u', 'ComponentDependency', 'c', 'd', { stereotype: 'revises' }),
      ],
    );
    expect(types('ComponentDiagram', components)).toEqual({
      a: 'AgenticComponent',
      s: 'Skill',
      d: 'Database',
      c: 'Component',
      e: 'AgenticEdge',
      u: 'ComponentDependency',
    });
  });

  it('types consensus and collaboration agents as AgenticComponent, like the backend AgentCategory', () => {
    const components = model([
      node('k', 'component', 'Jury', { stereotype: 'consensus' }),
      node('c', 'component', 'Peers', { stereotype: 'collaboration' }),
    ]);
    expect(types('ComponentDiagram', components)).toEqual({ k: 'AgenticComponent', c: 'AgenticComponent' });
  });

  it('tracks a capability binding by interface ID even when two interfaces share a name', () => {
    const nodes = [
      node('agent', 'component', 'Planner', { stereotype: 'solution' }),
      node('skill', 'component', 'Search', { stereotype: 'skill' }),
      node('query', 'componentInterface', 'Query'),
      node('local', 'componentInterface', 'Lookup'),
      node('remote', 'componentInterface', 'Lookup'),
    ];
    const capable = (provided: string) =>
      model(nodes, [
        edge('knows', 'ComponentDependency', 'agent', 'skill', {
          stereotype: 'knows',
          interfaceBinding: { required: 'query', provided },
        }),
      ]);
    const local = capable('local');
    const binding = snapshotUmlModel('ComponentDiagram', local).get('knows')?.features;
    expect(binding?.['interfaceBinding.required']).toEqual({ key: 'query', display: 'Query' });
    expect(binding?.['interfaceBinding.provided']).toEqual({ key: 'local', display: 'Lookup' });
    expect(
      diffDiagramModel('ComponentDiagram', local, capable('remote'), 'cd').map((change) => change.feature),
    ).toEqual(['interfaceBinding.provided']);
  });

  it('knows which metaclasses can never be linked to code', () => {
    for (const untraceable of [
      'LLMWrapper',
      'Qubit',
      'Configuration',
      'NNReference',
      'LayerOrder',
      'NNAssociation',
      'ForkNode',
      'FieldColumn',
      'ControlState',
    ]) {
      expect(isTraceableType(untraceable)).toBe(false);
    }
    for (const traceable of ['Class', 'AgentState', 'ReasoningState', 'HadamardGate', 'NN', 'Task', 'Association'])
      expect(isTraceableType(traceable)).toBe(true);
  });
});

describe('the quantum circuit snapshot', () => {
  it('records qubits and gates by their cell, with the column’s controls as a feature of its gates', () => {
    const circuit = {
      cols: [
        ['H', 1],
        ['•', 'X'],
      ],
      gates: [],
      initialStates: ['0', '1'],
    };
    const snapshots = snapshotQuantumModel(circuit, 'qc');
    expect(summary(snapshots)).toEqual([
      ['qc:qubit:0', 'Qubit', 'q0', null],
      ['qc:qubit:1', 'Qubit', 'q1', null],
      ['qc:gate:0:0', 'HadamardGate', 'H', 'qc:qubit:0'],
      ['qc:gate:1:1', 'PauliXGate', 'X', 'qc:qubit:1'],
    ]);
    expect(snapshots.get('qc:gate:1:1')!.features.controls.key).toBe('q0 •');
    const changes = diffDiagramModel(
      'QuantumCircuitDiagram',
      circuit,
      {
        ...circuit,
        cols: [
          ['H', 'Z'],
          ['•', 'X'],
        ],
      },
      'qc',
    );
    expect(changes.map((c) => [c.kind, c.elementType])).toEqual([['CREATED', 'PauliZGate']]);
    // Adding a control changes the gate it controls.
    const controlled = diffDiagramModel(
      'QuantumCircuitDiagram',
      circuit,
      {
        ...circuit,
        cols: [
          ['H', 1],
          ['◦', 'X'],
        ],
      },
      'qc',
    );
    expect(controlled.map((c) => [c.kind, c.elementId, c.feature])).toEqual([['UPDATED', 'qc:gate:1:1', 'controls']]);
  });

  it('records no change when the editor fills in the default initial states of a loaded template', () => {
    // Live: Bell State template, then "initialState 0 → |0⟩" on q0 and q1 by the user a second later.
    const template = {
      cols: [
        ['H', 1],
        ['•', 'X'],
      ],
      gates: [],
    };
    expect(
      diffDiagramModel('QuantumCircuitDiagram', template, { ...template, initialStates: ['|0⟩', '|0⟩'] }, 'qc'),
    ).toEqual([]);
  });

  it('records a gate over several wires once, at its first wire, under the backend’s metaclass', () => {
    const circuit = {
      cols: [
        ['Swap', 'Swap', 'S'],
        ['RZZ', 1, 'RZZ'],
        ['__FUNC__f', '__FUNC__f', 'Measure'],
        ['QFT', 'Rx(0.5)', 'mystery'],
      ],
      gateMetadata: { '2_0': { label: 'f', isFunctionGate: true, height: 2, nestedCircuit: { cols: [] } } },
    };
    expect(
      summary(snapshotQuantumModel(circuit, 'qc'))
        .filter((s) => s[1] !== 'Qubit')
        .map((s) => [s[0], s[1]]),
    ).toEqual([
      ['qc:gate:0:0', 'SwapGate'],
      ['qc:gate:0:2', 'SGate'],
      ['qc:gate:1:0', 'RZZGate'],
      ['qc:gate:2:0', 'FunctionGate'],
      ['qc:gate:2:2', 'Measurement'],
      ['qc:gate:3:0', 'QFTGate'],
      ['qc:gate:3:1', 'RXGate'],
      ['qc:gate:3:2', 'CustomGate'],
    ]);
    expect(snapshotQuantumModel(circuit, 'qc').get('qc:gate:0:0')!.features.wires.key).toBe('q0, q1');
  });
});

describe('the knowledge graph snapshot', () => {
  it('records nodes and edges, not their position or the view settings', () => {
    const graph = {
      nodes: [
        { id: 'n1', nodeType: 'class', label: 'Book', iri: 'ex:Book', position: { x: 1, y: 1 } },
        { id: 'n2', nodeType: 'property', label: 'title' },
      ],
      edges: [{ id: 'e1', source: 'n2', target: 'n1', label: 'domain' }],
      settings: { visibleIds: ['n1'] },
    };
    expect(summary(snapshotKnowledgeGraph(graph)).map((s) => s[1])).toEqual(['KGClass', 'KGProperty', 'KGEdge']);
    const moved = {
      ...graph,
      nodes: graph.nodes.map((n) => ({ ...n, position: { x: 9, y: 9 } })),
      settings: { visibleIds: [] },
    };
    expect(diffDiagramModel('KnowledgeGraphDiagram', graph, moved, 'kg')).toEqual([]);
  });

  it('matches a converted class diagram’s classes and attributes to the graph’s nodes by name', () => {
    const graph = {
      nodes: [
        { id: 'n1', nodeType: 'class', label: 'Book' },
        { id: 'n2', nodeType: 'property', label: 'title' },
      ],
      edges: [],
    };
    const classes = {
      nodes: [
        {
          id: 'c',
          type: 'class',
          data: { name: 'Book', attributes: [{ id: 'a', name: 'title', attributeType: 'str' }], methods: [] },
        },
        { id: 'x', type: 'class', data: { name: 'Other', attributes: [], methods: [] } },
      ],
    };
    expect(
      elementsMatchedByName(
        { diagramType: 'KnowledgeGraphDiagram', model: graph, id: 'kg' },
        { diagramType: 'ClassDiagram', model: classes, id: 'cd' },
      ),
    ).toEqual({ c: 'n1', a: 'n2' });
  });
});

describe('diffSnapshots', () => {
  const snap = (features: Record<string, string>): Map<string, Snapshot> =>
    new Map([
      [
        'e',
        {
          elementType: 'X',
          name: 'e',
          parentElementId: null,
          rank: 0,
          features: Object.fromEntries(Object.entries(features).map(([k, v]) => [k, { key: v, display: v }])),
        },
      ],
    ]);

  it('records a feature set for the first time, and one cleared', () => {
    expect(diffSnapshots(snap({}), snap({ guard: 'x > 1' }))).toEqual([
      expect.objectContaining({ kind: 'UPDATED', feature: 'guard', oldValue: '', newValue: 'x > 1' }),
    ]);
    expect(diffSnapshots(snap({ guard: 'x > 1' }), snap({}))).toEqual([
      expect.objectContaining({ kind: 'UPDATED', feature: 'guard', oldValue: 'x > 1', newValue: '' }),
    ]);
    expect(diffSnapshots(snap({}), snap({ guard: '' }))).toEqual([]);
  });
});
