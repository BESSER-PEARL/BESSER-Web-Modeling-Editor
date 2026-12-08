import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAgentChanges,
  diffDiagramModels,
  dropLatestAgentIteration,
  MAX_AGENT_ITERATIONS,
  recordAgentIteration,
} from '../agentChanges';
import { readAgentChanges } from '../../storage/agentChangeMarks';

type Row = Record<string, unknown> & { id: string; name: string };
const classNode = (id: string, name: string, x = 0, attributes: Row[] = [], extra: Record<string, unknown> = {}) => ({
  id,
  type: 'class',
  position: { x, y: 0 },
  width: 100,
  height: 60,
  data: { name, attributes, methods: [] as Row[], ...extra },
});
type Node = ReturnType<typeof classNode> & Record<string, unknown>;
const edge = (id: string, source: string, target: string, data: Record<string, unknown> = {}) => ({
  id,
  type: 'ClassBidirectional',
  source,
  target,
  sourceHandle: 'right',
  targetHandle: 'left',
  data: {
    name: '',
    points: [
      { x: 100, y: 30 },
      { x: 300, y: 30 },
    ],
    ...data,
  } as Record<string, unknown>,
});
const model = (nodes: Node[], edges: ReturnType<typeof edge>[] = []) => ({
  version: '4.0.0',
  id: 'm',
  title: '',
  type: 'ClassDiagram',
  nodes,
  edges,
  assessments: {},
});

const title = { id: 'a1', name: 'title', attributeType: 'str' };
const book = classNode('c1', 'Book', 0, [title]);
const loan = classNode('c2', 'Loan', 300);
const lends = edge('r1', 'c1', 'c2');

describe('diffDiagramModels', () => {
  it('finds what was added, modified and deleted', () => {
    const before = model([book, loan], [lends]);
    const after = model([classNode('c1', 'Novel', 0, [title]), classNode('c3', 'Member', 600)]);

    const changes = diffDiagramModels(before, after);

    expect(changes.added).toEqual(['c3']);
    expect(changes.modified).toEqual(['c1']);
    expect(changes.deleted).toEqual([
      { id: 'c2', label: 'Loan', bounds: { x: 300, y: 0, width: 100, height: 60 } },
      {
        id: 'r1',
        label: 'Book – Loan',
        relationship: true,
        points: [
          { x: 100, y: 30 },
          { x: 300, y: 30 },
        ],
      },
    ]);
  });

  it('draws a deleted edge the editor routed between its ends', () => {
    const changes = diffDiagramModels(
      model([book, loan], [edge('r1', 'c1', 'c2', { points: [] })]),
      model([book, loan]),
    );
    expect(changes.deleted).toEqual([
      {
        id: 'r1',
        label: 'Book – Loan',
        relationship: true,
        points: [
          { x: 50, y: 30 },
          { x: 350, y: 30 },
        ],
      },
    ]);
  });

  it('places a deleted child node at its absolute position', () => {
    const sub = { ...classNode('s', 'Sub', 100), type: 'componentSubsystem' };
    const child = { ...classNode('k', 'Kid', 20), parentId: 's' };
    expect(diffDiagramModels(model([sub, child]), model([sub])).deleted).toEqual([
      { id: 'k', label: 'Kid', bounds: { x: 120, y: 0, width: 100, height: 60 } },
    ]);
  });

  it("marks only the new class when a JSON copy drops the editor's unset fields", () => {
    // The editor keeps unset fields as undefined; the assistant's modifier deep-copies through JSON, which drops them.
    const unset = { fillColor: undefined, strokeColor: undefined, textColor: undefined, description: undefined };
    const before = model(
      [
        classNode('c1', 'Book', 0, [{ ...title, visibility: undefined }], unset),
        classNode('c2', 'Loan', 300, [], unset),
      ],
      [edge('r1', 'c1', 'c2', { sourceMultiplicity: undefined })],
    );
    const after = JSON.parse(JSON.stringify(before));
    after.nodes.push(classNode('c3', 'Human', 600));

    expect(diffDiagramModels(before, after)).toEqual({ added: ['c3'], modified: [], deleted: [] });
  });

  it('ignores moves, resizes and re-routed lines', () => {
    const before = model([book, loan], [lends]);
    const after = model(
      [
        { ...book, position: { x: 50, y: 50 }, width: 140 },
        { ...loan, position: { x: 400, y: 90 }, measured: { width: 100, height: 60 } },
      ],
      [
        {
          ...lends,
          sourceHandle: 'bottom',
          data: {
            ...lends.data,
            points: [
              { x: 0, y: 0 },
              { x: 5, y: 80 },
            ],
            isManuallyLayouted: true,
          },
        },
      ],
    );

    expect(diffDiagramModels(before, after)).toEqual({ added: [], modified: [], deleted: [] });
  });

  it('marks a new row alone, and its class changed when a row is deleted', () => {
    const isbn = { id: 'a2', name: 'isbn', attributeType: 'str' };
    expect(diffDiagramModels(model([book]), model([classNode('c1', 'Book', 0, [title, isbn])]))).toEqual({
      added: ['a2'],
      modified: [],
      deleted: [],
    });

    const changes = diffDiagramModels(model([book]), model([classNode('c1', 'Book')]));
    expect(changes.modified).toEqual(['c1']);
    // A deleted row is listed but not drawn: the rows below it moved up.
    expect(changes.deleted).toEqual([{ id: 'a1', label: 'Book.title' }]);
  });

  it('marks a changed row, not its class', () => {
    const changes = diffDiagramModels(
      model([book]),
      model([classNode('c1', 'Book', 0, [{ ...title, attributeType: 'int' }])]),
    );
    expect(changes).toEqual({ added: [], modified: ['a1'], deleted: [] });
  });

  it('marks a relationship whose end or multiplicity changed', () => {
    const before = model([book, loan], [lends]);
    const after = model([book, loan], [edge('r1', 'c1', 'c2', { targetMultiplicity: '0..*' })]);
    expect(diffDiagramModels(before, after).modified).toEqual(['r1']);
    expect(diffDiagramModels(before, model([book, loan], [{ ...lends, target: 'c1' }])).modified).toEqual(['r1']);
  });

  it('marks everything added in an empty diagram', () => {
    expect(diffDiagramModels(null, model([book])).added).toEqual(['c1', 'a1']);
  });

  it('lists but does not draw what went when the whole model was rewritten with new ids', () => {
    const changes = diffDiagramModels(model([loan]), model([{ ...loan, id: 'x2' }]));
    expect(changes.added).toEqual(['x2']);
    expect(changes.deleted).toEqual([{ id: 'c2', label: 'Loan' }]);
  });
});

describe('the assistant iterations', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the last few edits, newest first, and drops one on undo', () => {
    let current = model([]);
    for (let index = 0; index < MAX_AGENT_ITERATIONS + 1; index += 1) {
      const next = model([...current.nodes, classNode(`c${index}`, `C${index}`)]);
      recordAgentIteration('p1', 'd1', current, next);
      current = next;
    }
    expect(readAgentChanges('p1', 'd1').map(({ added }) => added)).toEqual([['c3'], ['c2'], ['c1']]);

    dropLatestAgentIteration('p1', 'd1');
    expect(readAgentChanges('p1', 'd1').map(({ added }) => added)).toEqual([['c2'], ['c1']]);

    clearAgentChanges('p1', 'd1');
    expect(readAgentChanges('p1', 'd1')).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it('notes nothing for an edit that changed nothing', () => {
    recordAgentIteration('p1', 'd1', model([book]), model([{ ...book, position: { x: 9, y: 9 } }]));
    expect(readAgentChanges('p1', 'd1')).toEqual([]);
  });
});
