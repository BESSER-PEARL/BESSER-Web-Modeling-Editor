import { describe, expect, it } from 'vitest';
import { snapshotDiagramModel, diffDiagramModel } from '../diagramModelDiff';
import { elementView, isV4Model } from '../v4ModelView';
import type { Snapshot } from '../modelDiff';
import { migrateUMLModelV3ToV4 } from '../../services/storage/migrate-uml-v3-to-v4';
import type { SupportedDiagramType } from '../../types/project';

/**
 * The editor stores v4 models; the trace builders read them through `elementView`. Each family is checked against
 * the same model in the v3 element form: the same element ids, metaclasses, names and owners come out, so a trace
 * recorded from either form names the same elements.
 */

const bounds = { x: 0, y: 0, width: 100, height: 40 };
const el = (id: string, type: string, name = '', extra: Record<string, unknown> = {}) => ({
  id,
  type,
  name,
  owner: null as string | null,
  bounds,
  ...extra,
});
const rel = (id: string, type: string, source: string, target: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  name: '',
  source: { element: source, direction: 'Right', bounds },
  target: { element: target, direction: 'Left', bounds },
  path: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ],
  bounds,
  ...extra,
});
type Row = { id: string } & Record<string, unknown>;
const v3 = (type: string, elements: Row[], relationships: Row[] = []) => ({
  version: '3.0.0',
  type,
  size: { width: 1000, height: 800 },
  interactive: { elements: {}, relationships: {} },
  elements: Object.fromEntries(elements.map((e) => [e.id, e])),
  relationships: Object.fromEntries(relationships.map((r) => [r.id, r])),
  assessments: {},
});

const summary = (snapshots: Map<string, Snapshot>) =>
  [...snapshots]
    .map(([id, s]) => [id, s.elementType, s.name, s.parentElementId] as const)
    .sort(([a], [b]) => a.localeCompare(b));

function expectSameElements(diagramType: SupportedDiagramType, model: ReturnType<typeof v3>) {
  const v4 = migrateUMLModelV3ToV4(model, diagramType);
  expect(isV4Model(v4)).toBe(true);
  const fromV3 = summary(snapshotDiagramModel(diagramType, model, 'd'));
  const fromV4 = summary(snapshotDiagramModel(diagramType, v4, 'd'));
  expect(fromV3.length).toBeGreaterThan(0);
  expect(fromV4).toEqual(fromV3);
  return v4;
}

describe('the trace reads v4 models through the element view', () => {
  it('class diagram: classes, members, enumerations, associations and generalizations', () => {
    const model = v3(
      'ClassDiagram',
      [
        el('c1', 'Class', 'Order'),
        el('a1', 'ClassAttribute', 'total', { owner: 'c1', attributeType: 'float', visibility: 'public' }),
        el('m1', 'ClassMethod', 'pay', { owner: 'c1', visibility: 'public' }),
        el('c2', 'AbstractClass', 'Document'),
        el('e1', 'Enumeration', 'Status'),
        el('l1', 'ClassAttribute', 'OPEN', { owner: 'e1' }),
      ],
      [
        rel('r1', 'ClassBidirectional', 'c1', 'c2', {
          source: { element: 'c1', direction: 'Right', role: 'order', multiplicity: '1', bounds },
          target: { element: 'c2', direction: 'Left', role: 'docs', multiplicity: '*', bounds },
        }),
        rel('g1', 'ClassInheritance', 'c1', 'c2'),
      ],
    );
    const v4 = expectSameElements('ClassDiagram', model);
    // A rename of a member is a change of that member only.
    const renamed = structuredClone(v4);
    const order = renamed.nodes.find((n) => n.id === 'c1')!;
    (order.data as { attributes: { id: string; name: string }[] }).attributes[0].name = 'amount';
    const changes = diffDiagramModel('ClassDiagram', v4, renamed, 'd');
    expect(changes.map((c) => [c.elementId, c.kind])).toEqual([['a1', 'UPDATED']]);
  });

  it('BPMN: tasks in lanes, events and the flow kinds', () => {
    const model = v3(
      'BPMNDiagram',
      [
        el('pool', 'BPMNPool', 'Shop'),
        el('lane', 'BPMNSwimlane', 'Sales', { owner: 'pool' }),
        el('t1', 'BPMNTask', 'Pay', { owner: 'lane', taskType: 'default', marker: 'none' }),
        el('s1', 'BPMNStartEvent', 'Start', { owner: 'lane', eventType: 'default' }),
        el('d1', 'BPMNDataObject', 'Invoice', { owner: 'lane' }),
      ],
      [
        rel('f1', 'BPMNFlow', 's1', 't1', { flowType: 'sequence' }),
        rel('f2', 'BPMNFlow', 't1', 'd1', { flowType: 'data association' }),
      ],
    );
    const v4 = expectSameElements('BPMN', model);
    const kinds = new Map([...snapshotDiagramModel('BPMN', v4, 'd')].map(([id, s]) => [id, s.elementType]));
    expect(kinds.get('f1')).toBe('SequenceFlow');
    expect(kinds.get('f2')).toBe('DataAssociation');
  });

  it('component diagram: components, interfaces and dependencies', () => {
    expectSameElements(
      'ComponentDiagram',
      v3(
        'ComponentDiagram',
        [el('k1', 'Component', 'Payment'), el('k2', 'Component', 'Orders'), el('i1', 'ComponentInterface', 'IPay')],
        [rel('p1', 'ComponentInterfaceProvided', 'k1', 'i1'), rel('dep', 'ComponentDependency', 'k2', 'k1')],
      ),
    );
  });

  it('deployment diagram: nodes, artifacts, and a communication path between nodes', () => {
    const v4 = expectSameElements(
      'DeploymentDiagram',
      v3(
        'DeploymentDiagram',
        [
          el('n1', 'DeploymentNode', 'Server'),
          el('n2', 'DeploymentNode', 'DB'),
          el('a1', 'DeploymentArtifact', 'app.war'),
        ],
        [rel('c1', 'DeploymentAssociation', 'n1', 'n2'), rel('c2', 'DeploymentAssociation', 'a1', 'n1')],
      ),
    );
    const kinds = new Map(
      [...snapshotDiagramModel('DeploymentDiagram', v4, 'd')].map(([id, s]) => [id, s.elementType]),
    );
    expect(kinds.get('c1')).toBe('CommunicationPath');
    expect(kinds.get('c2')).toBe('DeploymentRelation');
  });

  it('state machine: states with bodies, code blocks, and the initial pseudo-state', () => {
    expectSameElements(
      'StateMachineDiagram',
      v3(
        'StateMachineDiagram',
        [
          el('init', 'StateInitialNode'),
          el('s1', 'State', 'Idle'),
          el('b1', 'StateBody', 'greet', { owner: 's1' }),
          el('s2', 'State', 'Busy'),
          el('cb', 'StateCodeBlock', 'greet', { code: 'def greet(): pass', language: 'python' }),
        ],
        [rel('t0', 'StateTransition', 'init', 's1'), rel('t1', 'StateTransition', 's1', 's2', { name: 'go' })],
      ),
    );
  });

  it('agent diagram: states with actions and transitions', () => {
    expectSameElements(
      'AgentDiagram',
      v3(
        'AgentDiagram',
        [
          el('init', 'StateInitialNode'),
          el('s1', 'AgentState', 'Greeting'),
          el('b1', 'AgentStateBody', 'Hello', { owner: 's1', replyType: 'text' }),
          el('s2', 'AgentState', 'Help'),
        ],
        [
          rel('t0', 'AgentStateTransitionInit', 'init', 's1'),
          rel('t1', 'AgentStateTransition', 's1', 's2', {
            transitionType: 'predefined',
            predefined: { predefinedType: 'auto' },
          }),
        ],
      ),
    );
  });

  it('a model in the element form is read as it is; anything else reads as empty', () => {
    const model = v3('ClassDiagram', [el('c1', 'Class', 'Order')]);
    expect(elementView('ClassDiagram', model)).toBe(model);
    expect(elementView('ClassDiagram', null)).toEqual({});
    expect(elementView('BPMN', { nodes: 'not an array' })).toEqual({ nodes: 'not an array' });
  });
});
