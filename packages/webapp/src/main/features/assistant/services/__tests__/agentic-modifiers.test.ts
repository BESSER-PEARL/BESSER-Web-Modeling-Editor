import { describe, expect, it } from 'vitest';
import { BPMNDiagramModifier } from '../modifiers/BPMNDiagramModifier';
import { ComponentDiagramModifier } from '../modifiers/ComponentDiagramModifier';
import { DeploymentDiagramModifier } from '../modifiers/DeploymentDiagramModifier';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';

const node = (id: string, type: string, name: string, parentId?: string, x = 0) => ({
  id,
  type,
  position: { x, y: 0 },
  width: 100,
  height: 60,
  measured: { width: 100, height: 60 },
  data: { name },
  ...(parentId ? { parentId } : {}),
});

const edge = (id: string, type: string, source: string, target: string) => ({
  id,
  type,
  source,
  target,
  sourceHandle: 'right',
  targetHandle: 'left',
  data: { name: '', label: '', points: [] },
});

const model = (type: string, nodes: any[], edges: any[] = []) =>
  ({ version: '4.0.0', id: '', title: '', type, nodes, edges, assessments: {} }) as unknown as BESSERModel;

const nodeIds = (m: BESSERModel) => ((m as any).nodes as any[]).map((n) => n.id).sort();
const edgeIds = (m: BESSERModel) => ((m as any).edges as any[]).map((e) => e.id);
const byName = (m: BESSERModel, name: string) => ((m as any).nodes as any[]).find((n) => n.data?.name === name);

const pooledBpmn = () =>
  model(
    'BPMNDiagram',
    [
      node('pool', 'bpmnPool', 'Shop'),
      node('lane', 'bpmnSwimlane', 'Sales', 'pool'),
      node('other', 'bpmnSwimlane', 'Billing', 'pool'),
      node('t1', 'bpmnTask', 'Quote', 'lane'),
      node('t2', 'bpmnTask', 'Invoice', 'other'),
      node('outside', 'bpmnTask', 'Outside'),
    ],
    [edge('f1', 'BPMNSequenceFlow', 't1', 't2'), edge('f2', 'BPMNSequenceFlow', 'outside', 'outside')],
  );

const mod = (action: ModelModification['action'], target: ModelModification['target'], changes = {}) =>
  ({ action, target, changes }) satisfies ModelModification;

describe('BPMNDiagramModifier pools and lanes', () => {
  const modifier = new BPMNDiagramModifier();

  it('removing a lane removes its tasks and the flows touching them', () => {
    const result = modifier.applyModification(pooledBpmn(), mod('remove_swimlane', { swimlaneName: 'Sales' }));
    expect(nodeIds(result)).toEqual(['other', 'outside', 'pool', 't2']);
    expect(edgeIds(result)).toEqual(['f2']);
  });

  it('removing a pool removes its lanes, their contents and their flows', () => {
    const result = modifier.applyModification(pooledBpmn(), mod('remove_pool', { poolName: 'Shop' }));
    expect(nodeIds(result)).toEqual(['outside']);
    expect(edgeIds(result)).toEqual(['f2']);
  });

  it('throws for a lane or pool that does not exist', () => {
    expect(() => modifier.applyModification(pooledBpmn(), mod('remove_swimlane', { swimlaneName: 'Nope' }))).toThrow(
      /not found/,
    );
    expect(() => modifier.applyModification(pooledBpmn(), mod('modify_swimlane', { swimlaneName: 'Nope' }))).toThrow(
      /not found/,
    );
    expect(() => modifier.applyModification(pooledBpmn(), mod('remove_pool', { poolName: 'Nope' }))).toThrow(
      /not found/,
    );
    expect(() =>
      modifier.applyModification(pooledBpmn(), mod('add_task', { nodeName: 'X' }, { owner: 'Nope' })),
    ).toThrow(/not found/);
  });

  it('adds a plain lane unless the change asks for an agentic one', () => {
    const plain = modifier.applyModification(pooledBpmn(), mod('add_swimlane', { nodeName: 'Ops' }, { poolName: 'Shop' }));
    expect(byName(plain, 'Ops')).toMatchObject({ type: 'bpmnSwimlane', parentId: 'pool' });
    expect(byName(plain, 'Ops').data).not.toHaveProperty('isAgentic');

    const agentic = modifier.applyModification(
      pooledBpmn(),
      mod('add_swimlane', { nodeName: 'Bot' }, { poolName: 'Shop', isAgentic: true }),
    );
    expect(byName(agentic, 'Bot')).toMatchObject({ data: { isAgentic: true } });
  });

  it('migrates a legacy lane role and clamps lane numbers', () => {
    const added = modifier.applyModification(
      pooledBpmn(),
      mod('add_swimlane', { nodeName: 'Boss' }, { poolName: 'Shop', isAgentic: true, role: 'manager', trustScore: 150, multiplicity: 0 }),
    );
    expect(byName(added, 'Boss').data).toMatchObject({ role: 'supervision', trustScore: 100, multiplicity: 1 });

    const modified = modifier.applyModification(
      pooledBpmn(),
      mod('modify_swimlane', { swimlaneName: 'Sales' }, { isAgentic: true, role: 'worker', trustScore: -5, multiplicity: 3 }),
    );
    expect(byName(modified, 'Sales').data).toMatchObject({ role: 'solution', trustScore: 0, multiplicity: 3 });
  });

  it('puts a task added to a lane inside that lane', () => {
    const result = modifier.applyModification(pooledBpmn(), mod('add_task', { nodeName: 'Ship' }, { owner: 'Billing' }));
    const task = byName(result, 'Ship');
    expect(task.parentId).toBe('other');
    const lane = byName(result, 'Billing');
    expect(task.position.x + task.width).toBeLessThanOrEqual(lane.width);
  });

  it('makes a flow between different pools a message flow', () => {
    const twoPools = model('BPMNDiagram', [
      node('p1', 'bpmnPool', 'Customer'),
      { ...node('p2', 'bpmnPool', 'Shop'), position: { x: 0, y: 300 } },
      node('a', 'bpmnTask', 'Order', 'p1'),
      node('b', 'bpmnTask', 'Receive', 'p2'),
    ]);
    const result = modifier.applyModification(twoPools, mod('add_flow', {}, { source: 'Order', target: 'Receive' }));
    expect((result as any).edges[0]).toMatchObject({
      type: 'BPMNMessageFlow',
      sourceHandle: 'bottom',
      targetHandle: 'top',
    });
  });
});

describe('ComponentDiagramModifier', () => {
  const modifier = new ComponentDiagramModifier();
  const components = () =>
    model(
      'ComponentDiagram',
      [
        node('sub', 'componentSubsystem', 'Core'),
        node('c1', 'component', 'Planner', 'sub'),
        node('c2', 'component', 'Gateway', undefined, 200),
      ],
      [edge('d1', 'ComponentDependency', 'c2', 'c1')],
    );

  it('removing a Subsystem removes its Components and their dependencies', () => {
    const result = modifier.applyModification(components(), mod('remove_element', { elementName: 'Core' }));
    expect(nodeIds(result)).toEqual(['c2']);
    expect(edgeIds(result)).toEqual([]);
  });

  it('throws for elements and dependencies that do not exist', () => {
    expect(() => modifier.applyModification(components(), mod('modify_element', { elementName: 'Nope' }))).toThrow(
      /not found/,
    );
    expect(() =>
      modifier.applyModification(components(), mod('remove_dependency', {}, { source: 'Planner', target: 'Gateway' })),
    ).toThrow(/No dependency/);
  });

  it('adds a component inside the named Subsystem and a stereotyped dependency', () => {
    // A supervises dependency runs from a supervision role to a solution role.
    const planned = components();
    (planned as any).nodes.find((n: any) => n.id === 'c1').data.stereotype = 'solution';
    let result = modifier.applyModification(
      planned,
      mod('add_component', { elementName: 'Reviewer' }, { owner: 'Core', stereotype: 'supervision' }),
    );
    result = modifier.applyModification(
      result,
      mod('add_dependency', {}, { source: 'Reviewer', target: 'Planner', dependencyStereotype: 'supervises' }),
    );
    const reviewer = byName(result, 'Reviewer');
    expect(reviewer).toMatchObject({ type: 'component', parentId: 'sub', data: { stereotype: 'supervision' } });
    const sub = byName(result, 'Core');
    expect(reviewer.position.y + reviewer.height).toBeLessThanOrEqual(sub.height);
    expect((result as any).edges.at(-1)).toMatchObject({
      type: 'ComponentDependency',
      source: reviewer.id,
      target: 'c1',
      data: { stereotype: 'supervises' },
    });
  });

  const nodeOf = (m: BESSERModel, id: string) => ((m as any).nodes as any[]).find((n) => n.id === id);
  const edgeOf = (m: BESSERModel, id: string) => ((m as any).edges as any[]).find((e) => e.id === id);
  const edgesOf = (m: BESSERModel) => (m as any).edges as any[];
  const withRoles = (m: BESSERModel, roles: Record<string, string>) => {
    for (const [id, stereotype] of Object.entries(roles)) nodeOf(m, id).data.stereotype = stereotype;
    return m;
  };

  it('adds and removes a selected interface binding without changing its ownership links', () => {
    const original = components();
    (original as any).nodes.push(
      { ...node('query', 'componentInterface', 'Query'), width: 30, height: 30 },
      { ...node('read', 'componentInterface', 'Read'), width: 30, height: 30 },
    );
    (original as any).edges.push(
      edge('required', 'ComponentRequiredInterface', 'c1', 'query'),
      edge('provided', 'ComponentProvidedInterface', 'c2', 'read'),
      { ...edge('shorthand', 'ComponentDependency', 'c1', 'c2'), data: { name: '', label: '', points: [], stereotype: 'uses' } },
    );
    const snapshot = JSON.parse(JSON.stringify(original));
    const changes = {
      source: 'Planner',
      target: 'Gateway',
      dependencyStereotype: 'uses',
      interfaceBinding: { required: 'query', provided: 'read' },
    };
    const updated = modifier.applyModification(original, mod('add_dependency', {}, changes));
    const dependency = edgesOf(updated).find((e) => e.data?.interfaceBinding);
    expect(dependency).toMatchObject({
      type: 'ComponentDependency',
      source: 'c1',
      target: 'c2',
      data: { interfaceBinding: { required: 'query', provided: 'read' } },
    });
    const removed = modifier.applyModification(updated, mod('remove_dependency', {}, changes));
    expect((removed as any).nodes).toEqual(snapshot.nodes);
    expect((removed as any).edges).toEqual(snapshot.edges);
  });

  /** Planner (agent) -d1-> GPT; the backend wants `knows` for a skill and `uses` for any other resource. */
  const resource = (stereotype: string, kind: string) => {
    const m = model(
      'ComponentDiagram',
      [node('c1', 'component', 'Planner'), node('c2', 'component', 'GPT', undefined, 300)],
      [{ ...edge('d1', 'ComponentDependency', 'c1', 'c2'), data: { name: 'n', label: '', points: [{ x: 1, y: 2 }], stereotype: kind, interfaceBinding: { required: 'q', provided: 'r' } } }],
    );
    return withRoles(m, { c1: 'solution', c2: stereotype });
  };
  const retype = (m: BESSERModel, elementId: string, stereotype: string) =>
    modifier.applyModification(m, mod('modify_element', { elementId }, { stereotype }));

  // Changing GPT from llm to skill left `uses`, which the backend refuses for a skill.
  it.each([
    ['llm', 'uses', 'skill', 'knows'],
    ['skill', 'knows', 'tool', 'uses'],
    ['llm', 'uses', 'tool', 'uses'],
    ['llm', 'uses audited', 'skill', 'knows audited'],
  ])('a %s with a %s dependency that becomes a %s gets %s', (before, kind, after, expected) => {
    const original = resource(before, kind);
    const untouched = JSON.parse(JSON.stringify(edgeOf(original, 'd1')));
    expect(edgeOf(retype(original, 'c2', after), 'd1')).toEqual({
      ...untouched, data: { ...untouched.data, stereotype: expected },
    });
  });

  it('refuses a type that a knows or uses dependency cannot have at that end', () => {
    expect(() => retype(resource('llm', 'uses'), 'c2', 'solution')).toThrow(/would invalidate d1/);
    expect(() => retype(resource('llm', 'uses'), 'c1', 'tool')).toThrow(/would invalidate d1/);
  });

  it('does not block on a dependency that was wrong before', () => {
    const original = withRoles(resource('llm', 'uses'), { c1: 'tool', c2: 'llm' });
    expect(nodeOf(retype(original, 'c1', 'db'), 'c1').data.stereotype).toBe('db');
  });

  it('requires review before an assistant role edit would invalidate collaboration', () => {
    const original = withRoles(components(), { c1: 'supervision', c2: 'supervision' });
    edgeOf(original, 'd1').data.stereotype = 'collaborates';

    expect(() =>
      modifier.applyModification(original, mod('modify_element', { elementId: 'c1' }, { stereotype: 'solution' })),
    ).toThrow(/Changing the role would invalidate d1/);
    expect(nodeOf(original, 'c1').data.stereotype).toBe('supervision');
    expect(edgeOf(original, 'd1').data.stereotype).toBe('collaborates');
  });

  it('matches a directed collaboration only in its stored direction', () => {
    const original = withRoles(components(), { c1: 'solution', c2: 'solution' });
    const originalEdges = JSON.parse(JSON.stringify(edgesOf(original)));
    const forward = { source: 'c1', target: 'c2', dependencyStereotype: 'collaborates' };
    const reverse = { ...forward, source: 'c2', target: 'c1' };
    const directed = modifier.applyModification(
      original,
      mod('add_dependency', {}, { ...forward, collaborationDirection: 'directed' }),
    );
    expect(edgesOf(directed)).toContainEqual(
      expect.objectContaining({ data: expect.objectContaining({ stereotype: 'collaborates', collaborationDirection: 'directed' }) }),
    );
    expect(() => modifier.applyModification(directed, mod('remove_dependency', {}, reverse))).toThrow(/No dependency/);
    expect(edgesOf(modifier.applyModification(directed, mod('remove_dependency', {}, forward)))).toEqual(originalEdges);

    const reciprocal = modifier.applyModification(withRoles(components(), { c1: 'solution', c2: 'solution' }), mod('add_dependency', {}, forward));
    expect(edgesOf(modifier.applyModification(reciprocal, mod('remove_dependency', {}, reverse)))).toEqual(originalEdges);
  });

  it('refuses a dependency whose endpoint roles the agentic profile rejects', () => {
    const original = withRoles(components(), { c1: 'solution', c2: 'solution' });
    const add = (changes: Record<string, string>) => () =>
      modifier.applyModification(JSON.parse(JSON.stringify(original)), mod('add_dependency', {}, changes));

    expect(add({ source: 'Planner', target: 'Gateway', dependencyStereotype: 'supervises' })).toThrow(/roles/);
    expect(add({ source: 'Planner', target: 'Gateway', dependencyStereotype: 'submits' })).toThrow(/roles/);
    expect(add({ source: 'Planner', target: 'Planner', dependencyStereotype: 'collaborates' })).toThrow(/roles/);
    nodeOf(original, 'c2').data.stereotype = 'supervision';
    expect(add({ source: 'Planner', target: 'Gateway', dependencyStereotype: 'collaborates' })).toThrow(/roles/);
    expect(add({ source: 'Planner', target: 'Gateway', dependencyStereotype: 'submits' })).not.toThrow();
  });

  it('reads a retired kind from an older agent as its successor only where the roles fit', () => {
    const original = withRoles(components(), { c1: 'solution', c2: 'supervision' });
    (original as any).edges = [];
    (original as any).nodes.push({ ...node('c3', 'component', 'Search', undefined, 400), data: { name: 'Search', stereotype: 'skill' } });
    const added = (source: string, target: string, dependencyStereotype: string) =>
      edgesOf(
        modifier.applyModification(JSON.parse(JSON.stringify(original)), mod('add_dependency', {}, { source, target, dependencyStereotype })),
      )[0];

    expect(added('Planner', 'Search', 'has').data).toMatchObject({ stereotype: 'knows' });
    expect(added('Planner', 'Gateway', 'revises').data).toMatchObject({ stereotype: 'submits' });
    expect(added('Gateway', 'Planner', 'delegates').data).toMatchObject({ stereotype: 'supervises' });
    for (const [source, target, retired] of [
      ['Gateway', 'Planner', 'revises'],
      ['Planner', 'Gateway', 'delegates'],
      ['Planner', 'Gateway', 'has'],
      ['Planner', 'Search', 'granted'],
      ['Planner', 'Gateway', 'implements'],
    ]) {
      expect(added(source, target, retired).data).not.toHaveProperty('stereotype');
    }
  });

  it('names the stereotype filter the agent can send when several dependencies match', () => {
    const original = components();
    edgesOf(original).push({ ...edge('d2', 'ComponentDependency', 'c2', 'c1'), data: { name: '', label: '', points: [], stereotype: 'uses' } });
    expect(() =>
      modifier.applyModification(original, mod('remove_dependency', {}, { source: 'Gateway', target: 'Planner' })),
    ).toThrow(/dependencyStereotype/);
  });

  it('keeps one collaboration per pair: the reverse direction makes it reciprocal', () => {
    const fresh = () => {
      const m = withRoles(components(), { c1: 'solution', c2: 'solution' });
      Object.assign(edgeOf(m, 'd1').data, { stereotype: 'collaborates', collaborationDirection: 'directed' });
      return m;
    };
    const add = (source: string, target: string) =>
      modifier.applyModification(fresh(), mod('add_dependency', {}, { source, target, dependencyStereotype: 'collaborates' }));

    const reversed = add('Planner', 'Gateway');
    expect(edgesOf(reversed).map((e) => e.id)).toEqual(['d1']);
    expect(edgeOf(reversed, 'd1')).toMatchObject({ source: 'c2', data: { collaborationDirection: 'reciprocal' } });
    expect(() => add('Gateway', 'Planner')).toThrow(/already collaborate/);
  });
});

describe('DeploymentDiagramModifier', () => {
  const modifier = new DeploymentDiagramModifier();

  it('removing a Node removes its artifacts and their relationships', () => {
    const deployment = model(
      'DeploymentDiagram',
      [
        node('node', 'deploymentNode', 'Server'),
        node('art', 'deploymentArtifact', 'app.jar', 'node'),
        node('other', 'deploymentNode', 'DB', undefined, 300),
      ],
      [edge('d1', 'DeploymentDependency', 'art', 'other')],
    );
    const result = modifier.applyModification(deployment, mod('remove_element', { elementName: 'Server' }));
    expect(nodeIds(result)).toEqual(['other']);
    expect(edgeIds(result)).toEqual([]);
  });

  it('throws when an artifact names a Node that does not exist', () => {
    const empty = model('DeploymentDiagram', []);
    expect(() => modifier.applyModification(empty, mod('add_artifact', { elementName: 'a' }, { owner: 'Nope' }))).toThrow(
      /not found/,
    );
  });

  it('stacks an artifact inside the named Node', () => {
    const withNode = model('DeploymentDiagram', [node('node', 'deploymentNode', 'Server')]);
    const result = modifier.applyModification(withNode, mod('add_artifact', { elementName: 'app.jar' }, { owner: 'Server' }));
    const artifact = byName(result, 'app.jar');
    expect(artifact).toMatchObject({ type: 'deploymentArtifact', parentId: 'node', data: { manifests: [] } });
    expect(artifact.position.y + artifact.height).toBeLessThanOrEqual(byName(result, 'Server').height);
  });
});
