import { describe, expect, it } from 'vitest';
import { diffDiagramModel, snapshotDiagramModel } from '../diagramModelDiff';
import type { SupportedDiagramType } from '../../types/project';

/**
 * The backend's v4 `json_to_buml` gives each B-UML element the editor id of what it was built from: a node id
 * (class, object, state, layer, task, component ...), a row id (attribute, method, literal) or an edge id
 * (association, link, transition, flow). A v4 edit must be recorded under that id and metaclass, or generated
 * code is never linked to it.
 */

type Data = Record<string, unknown>;
const node = (id: string, type: string, data: Data = {}, parentId?: string) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  width: 100,
  height: 60,
  measured: { width: 100, height: 60 },
  data: { name: id, ...data },
  ...(parentId ? { parentId } : {}),
});
const edge = (id: string, type: string, source: string, target: string, data: Data = {}) => ({
  id,
  type,
  source,
  target,
  sourceHandle: 'Right',
  targetHandle: 'Left',
  data: { points: [], ...data },
});
const model = (type: string, nodes: unknown[], edges: unknown[] = [], extra: Data = {}) => ({
  version: '4.0.0',
  id: 'm',
  title: '',
  type,
  nodes,
  edges,
  assessments: {},
  ...extra,
});
const created = (diagramType: SupportedDiagramType, next: unknown) =>
  diffDiagramModel(diagramType, model(diagramType, []), next, 'd')
    .filter((c) => c.kind === 'CREATED')
    .map((c) => [c.elementId, c.elementType]);

describe('a v4 edit is recorded under the backend element id and metaclass', () => {
  it('class diagram: class, enumeration, rows, constraint box and row, association, generalization', () => {
    const classes = model(
      'ClassDiagram',
      [
        node('book', 'class', {
          name: 'Book',
          attributes: [{ id: 'title', name: 'title', attributeType: 'str', visibility: 'public' }],
          methods: [{ id: 'read', name: 'read', attributeType: 'any', visibility: 'public' }],
          oclConstraints: [{ id: 'ocl-row', name: 'c', expression: 'context Book inv positive: self.pages > 0' }],
        }),
        node('item', 'class', { name: 'Item', stereotype: 'Abstract', attributes: [], methods: [] }),
        node('genre', 'class', {
          name: 'Genre',
          stereotype: 'Enumeration',
          attributes: [{ id: 'fiction', name: 'Fiction' }],
          methods: [],
        }),
        node('box', 'ClassOCLConstraint', { name: '', expression: 'context Book inv titled: self.title <> ""' }),
        node('pkg', 'package', { name: 'P' }),
      ],
      [
        edge('has', 'ClassBidirectional', 'book', 'genre', { name: 'has', targetMultiplicity: '1' }),
        edge('isa', 'ClassInheritance', 'book', 'item'),
        edge('tether', 'ClassOCLLink', 'box', 'book'),
      ],
    );
    expect(created('ClassDiagram', classes)).toEqual([
      ['book', 'Class'],
      ['item', 'Class'],
      ['genre', 'Enumeration'],
      ['box', 'Constraint'],
      ['title', 'Property'],
      ['read', 'Method'],
      ['ocl-row', 'Constraint'],
      ['fiction', 'EnumerationLiteral'],
      ['has', 'BinaryAssociation'],
      ['isa', 'Generalization'],
    ]);
    const snapshot = snapshotDiagramModel('ClassDiagram', classes, 'd');
    expect(snapshot.get('item')!.features.isAbstract.key).toBe('true');
    expect(snapshot.get('title')!.parentElementId).toBe('book');
    expect(snapshot.get('box')!.name).toBe('titled');
    expect(snapshot.get('has')!.features.targetMultiplicity.key).toBe('1');
  });

  it('class diagram: a moved class or a changed edge route is no change', () => {
    const before = model(
      'ClassDiagram',
      [node('a', 'class', { attributes: [], methods: [] }), node('b', 'class', { attributes: [], methods: [] })],
      [edge('ab', 'ClassBidirectional', 'a', 'b')],
    );
    const after = model(
      'ClassDiagram',
      [
        { ...node('a', 'class', { attributes: [], methods: [], fillColor: '#f00' }), position: { x: 90, y: 90 } },
        node('b', 'class', { attributes: [], methods: [] }),
      ],
      [edge('ab', 'ClassBidirectional', 'a', 'b', { points: [{ x: 1, y: 1 }] })],
    );
    expect(diffDiagramModel('ClassDiagram', before, after, 'd')).toEqual([]);
  });

  it('object diagram: object, attribute row, link', () => {
    const objects = model(
      'ObjectDiagram',
      [node('o', 'objectName', { name: 'b: Book', attributes: [{ id: 'oa', name: 'title = "Dune"' }], methods: [] })],
      [edge('l', 'ObjectLink', 'o', 'o')],
    );
    expect(created('ObjectDiagram', objects)).toEqual([
      ['o', 'Object'],
      ['oa', 'AttributeLink'],
      ['l', 'Link'],
    ]);
  });

  it('user diagram: profile box, criterion row, link', () => {
    const users = model(
      'UserDiagram',
      [
        node('u', 'UserModelName', {
          name: 'ana',
          className: 'User',
          attributes: [{ id: 'ua', name: 'age', attributeOperator: '>=', value: 18 }],
        }),
        node('p', 'UserModelName', { name: 'info', className: 'Personal_Information', attributes: [] }),
      ],
      [edge('ul', 'UserModelLink', 'u', 'p')],
    );
    expect(created('UserDiagram', users)).toEqual([
      ['u', 'Object'],
      ['p', 'Object'],
      ['ua', 'AttributeLink'],
      ['ul', 'Link'],
    ]);
    const after = model(
      'UserDiagram',
      [
        node('u', 'UserModelName', {
          name: 'ana',
          className: 'User',
          attributes: [{ id: 'ua', name: 'age', attributeOperator: '>=', value: 21 }],
        }),
        node('p', 'UserModelName', { name: 'info', className: 'Personal_Information', attributes: [] }),
      ],
      [edge('ul', 'UserModelLink', 'u', 'p')],
    );
    expect(diffDiagramModel('UserDiagram', users, after, 'd').map((c) => [c.elementId, c.feature, c.newValue])).toEqual(
      [['ua', 'value', '21']],
    );
  });

  it('state machine: state with its bodies folded in, code block, transition', () => {
    const sm = model(
      'StateMachineDiagram',
      [
        node('i', 'StateInitialNode'),
        node('s', 'State', { bodies: [{ id: 'b', name: 'greet' }], fallbackBodies: [] }),
        node('code', 'StateCodeBlock', { code: 'def greet(): pass' }),
      ],
      [edge('t0', 'StateTransition', 'i', 's'), edge('t', 'StateTransition', 's', 's', { name: 'loop' })],
    );
    expect(created('StateMachineDiagram', sm)).toEqual([
      ['s', 'State'],
      ['code', 'Body'],
      ['t', 'Transition'],
    ]);
    const snapshot = snapshotDiagramModel('StateMachineDiagram', sm, 'd');
    expect(snapshot.get('s')!.features.body.key).toBe('greet');
    expect(snapshot.get('s')!.features.initial.key).toBe('true');
  });

  it('agent: states by stateType with their actions folded in, components, transition', () => {
    const agent = model(
      'AgentDiagram',
      [
        node('s', 'AgentState', {
          initial: true,
          bodies: [{ id: 'b', name: 'Hello', replyType: 'text' }],
          fallbackBodies: [],
        }),
        node('r', 'AgentState', { stateType: 'reasoning', bodies: [], fallbackBodies: [] }),
      ],
      [edge('t', 'AgentStateTransition', 's', 'r', { transitionType: 'predefined' })],
      {
        components: {
          i: { id: 'i', type: 'AgentIntent', name: 'greet', intent_description: '' },
          ib: { id: 'ib', type: 'AgentIntentBody', name: 'hi', owner: 'i' },
          llm: { id: 'llm', type: 'AgentLLM', name: 'gpt' },
          tool: { id: 'tool', type: 'AgentTool', name: 'search' },
        },
      },
    );
    expect(created('AgentDiagram', agent)).toEqual([
      ['i', 'Intent'],
      ['llm', 'LLMWrapper'],
      ['tool', 'Tool'],
      ['s', 'AgentState'],
      ['r', 'ReasoningState'],
      ['t', 'Transition'],
    ]);
    const snapshot = snapshotDiagramModel('AgentDiagram', agent, 'd');
    expect(snapshot.get('s')!.features.actions.key).toBe('Hello (replyType=text)');
    expect(snapshot.get('s')!.features.initial.key).toBe('true');
    expect(snapshot.get('i')!.features.trainingSentences.key).toBe('hi');
  });

  it('neural network: layers in their container, with their attributes as features', () => {
    const nn = model(
      'NNDiagram',
      [
        node('net', 'NNContainer'),
        node('conv', 'Conv2DLayer', { attributes: { name: 'conv', kernel_dim: '3' } }, 'net'),
        node('data', 'TrainingDataset', { attributes: { name: 'train' } }),
      ],
      [edge('n', 'NNNext', 'conv', 'conv')],
    );
    expect(created('NNDiagram', nn)).toEqual([
      ['net', 'NN'],
      ['data', 'Dataset'],
      ['conv', 'Conv2D'],
      ['n', 'LayerOrder'],
    ]);
    expect(snapshotDiagramModel('NNDiagram', nn, 'd').get('conv')!.parentElementId).toBe('net');
    const after = model(
      'NNDiagram',
      [
        node('net', 'NNContainer'),
        node('conv', 'Conv2DLayer', { attributes: { name: 'conv', kernel_dim: '5' } }, 'net'),
        node('data', 'TrainingDataset', { attributes: { name: 'train' } }),
      ],
      [edge('n', 'NNNext', 'conv', 'conv')],
    );
    expect(diffDiagramModel('NNDiagram', nn, after, 'd').map((c) => [c.elementId, c.feature, c.newValue])).toEqual([
      ['conv', 'kernel_dim', '5'],
    ]);
  });

  it('BPMN: pool, lane, agentic task, flows by edge type', () => {
    const bpmn = model(
      'BPMNDiagram',
      [
        node('pool', 'bpmnPool'),
        node('lane', 'bpmnSwimlane', { isAgentic: true }, 'pool'),
        node('t', 'bpmnTask', {}, 'lane'),
        node('g', 'bpmnGateway', { isAgentic: true }, 'lane'),
        node('d', 'bpmnDataObject'),
      ],
      [
        edge('sf', 'BPMNSequenceFlow', 't', 'g'),
        edge('mf', 'BPMNMessageFlow', 't', 'pool'),
        edge('af', 'BPMNAssociationFlow', 'd', 't'),
        edge('df', 'BPMNDataAssociationFlow', 'd', 't'),
      ],
    );
    expect(created('BPMN', bpmn)).toEqual([
      ['pool', 'Participant'],
      ['d', 'DataObject'],
      ['lane', 'AgenticLane'],
      ['t', 'Task'],
      ['g', 'AgenticGateway'],
      ['sf', 'SequenceFlow'],
      ['mf', 'MessageFlow'],
      ['af', 'Association'],
      ['df', 'DataAssociation'],
    ]);
  });

  it('component diagram: subsystem, typed components, interface, edges', () => {
    const components = model(
      'ComponentDiagram',
      [
        node('sub', 'componentSubsystem', { stereotype: 'subsystem' }),
        node('a', 'component', { stereotype: 'solution' }, 'sub'),
        node('s', 'component', { stereotype: 'skill' }),
        node('q', 'componentInterface'),
      ],
      [
        edge('k', 'ComponentDependency', 'a', 's', {
          stereotype: 'knows',
          interfaceBinding: { required: 'q', provided: 'q' },
        }),
        edge('p', 'ComponentProvidedInterface', 's', 'q'),
        edge('r', 'ComponentRequiredQuarterInterface', 'a', 'q'),
      ],
    );
    expect(created('ComponentDiagram', components)).toEqual([
      ['sub', 'Subsystem'],
      ['s', 'Skill'],
      ['q', 'Interface'],
      ['a', 'AgenticComponent'],
      ['k', 'AgenticEdge'],
      ['p', 'InterfaceProvided'],
      ['r', 'InterfaceRequired'],
    ]);
  });

  it('deployment diagram: nodes, artifact, communication path and deployment', () => {
    const deployment = model(
      'DeploymentDiagram',
      [
        node('n', 'deploymentNode'),
        node('m', 'deploymentNode'),
        node('a', 'deploymentArtifact', {}, 'n'),
        node('i', 'deploymentInterface'),
      ],
      [
        edge('x', 'DeploymentAssociation', 'n', 'm'),
        edge('y', 'DeploymentAssociation', 'a', 'n'),
        edge('p', 'DeploymentProvidedInterface', 'n', 'i'),
        edge('r', 'DeploymentRequiredThreeQuarterInterface', 'm', 'i'),
      ],
    );
    expect(created('DeploymentDiagram', deployment)).toEqual([
      ['n', 'Node'],
      ['m', 'Node'],
      ['i', 'Interface'],
      ['a', 'Artifact'],
      ['x', 'CommunicationPath'],
      ['y', 'DeploymentRelation'],
      ['p', 'InterfaceProvided'],
      ['r', 'InterfaceRequired'],
    ]);
  });
});
