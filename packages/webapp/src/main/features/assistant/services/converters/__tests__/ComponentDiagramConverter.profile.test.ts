import { describe, expect, it } from 'vitest';

import { ComponentDiagramConverter } from '../ComponentDiagramConverter';

const convert = (dependencies: Array<Record<string, string>>, components = [
  { id: 'writer', name: 'Writer', stereotype: 'solution' },
  { id: 'retriever', name: 'Retriever', stereotype: 'solution' },
  { id: 'planner', name: 'Planner', stereotype: 'supervision' },
]) => new ComponentDiagramConverter().convertCompleteSystem({ components, dependencies });

describe('ComponentDiagramConverter agentic profile', () => {
  it('refuses a dependency whose endpoint roles the backend rejects', () => {
    expect(() => convert([{ source: 'writer', target: 'retriever', stereotype: 'supervises' }])).toThrow(/roles/);
    expect(() => convert([{ source: 'writer', target: 'writer', stereotype: 'collaborates' }])).toThrow(/roles/);
    expect(() => convert([{ source: 'planner', target: 'writer', stereotype: 'collaborates' }])).toThrow(/roles/);
  });

  it('keeps one collaboration per pair and folds opposite directions into a reciprocal one', () => {
    const model = convert([
      { source: 'writer', target: 'retriever', stereotype: 'collaborates' },
      { source: 'retriever', target: 'writer', stereotype: 'collaborates' },
      { source: 'writer', target: 'retriever', stereotype: 'collaborates', collaborationDirection: 'directed' },
    ]);
    const edges = model.edges;
    expect(edges).toHaveLength(1);
    expect(edges[0].data).toMatchObject({ stereotype: 'collaborates', collaborationDirection: 'reciprocal' });
  });

  it('reads the retired kinds an older agent sends as typed edges only where the roles fit', () => {
    const model = convert(
      [
        { source: 'writer', target: 'search', stereotype: 'has' },
        { source: 'writer', target: 'planner', stereotype: 'revises' },
        { source: 'planner', target: 'writer', stereotype: 'delegates' },
        { source: 'writer', target: 'retriever', stereotype: 'revises' },
        { source: 'retriever', target: 'writer', stereotype: 'delegates' },
        { source: 'writer', target: 'repo', stereotype: 'has' },
        { source: 'writer', target: 'repo', stereotype: 'granted' },
        { source: 'retriever', target: 'repo', stereotype: 'implements' },
      ],
      [
        { id: 'writer', name: 'Writer', stereotype: 'solution' },
        { id: 'retriever', name: 'Retriever', stereotype: 'solution' },
        { id: 'planner', name: 'Planner', stereotype: 'supervision' },
        { id: 'search', name: 'Search', stereotype: 'skill' },
        { id: 'repo', name: 'Repo', stereotype: 'tool' },
      ],
    );
    expect(model.edges.map((edge: any) => edge.data.stereotype)).toEqual([
      'knows',
      'submits',
      'supervises',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('checks roles after an unset component stereotype defaults to solution', () => {
    const model = convert(
      [{ source: 'a', target: 'b', stereotype: 'collaborates' }],
      [
        { id: 'a', name: 'Peer A' },
        { id: 'b', name: 'Peer B' },
      ] as any,
    );
    expect(model.edges).toEqual([
      expect.objectContaining({ data: expect.objectContaining({ stereotype: 'collaborates' }) }),
    ]);
  });

  it('lets a Subsystem own an interface, as develop did, and still rejects unknown owners', () => {
    const model = new ComponentDiagramConverter().convertCompleteSystem({
      subsystems: [{ id: 'core', name: 'Core' }],
      components: [{ id: 'writer', name: 'Writer', owner: 'core', stereotype: 'solution' }],
      interfaces: [{ id: 'api', name: 'API', providedBy: ['core'], requiredBy: ['writer'] }],
      dependencies: [],
    });
    const subsystem = model.nodes.find((n: any) => n.type === 'componentSubsystem')!;
    const iface = model.nodes.find((n: any) => n.type === 'componentInterface')!;
    expect(model.edges).toContainEqual(
      expect.objectContaining({ type: 'ComponentProvidedInterface', source: subsystem.id, target: iface.id }),
    );
    expect(() =>
      new ComponentDiagramConverter().convertCompleteSystem({
        components: [],
        interfaces: [{ id: 'api', name: 'API', providedBy: ['ghost'] }],
      }),
    ).toThrow(/Unknown component 'ghost'/);
  });
});
