import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';
import {
  runConstraintSimplification,
  runIncrementalPreanalysis,
  withSimplifiedConstraints,
  withViolatingEvents,
} from '../constraintActions';
import { postConstraintSimplification, postIncrementalPreanalysis } from '../../../api/validation';

vi.mock('../../../api/validation', () => ({
  postConstraintSimplification: vi.fn(),
  postIncrementalPreanalysis: vi.fn(),
}));

const ORIGINAL = 'context Product inv: not (self.price <= 0)';
const SIMPLE = 'context Product inv: self.price > 0';

const box = (expression = ORIGINAL): any => ({
  id: 'ocl',
  type: 'ClassOCLConstraint',
  position: { x: 100, y: 40 },
  width: 200,
  height: 70,
  measured: { width: 200, height: 70 },
  data: { name: '', expression, description: 'Price' },
});
const product: any = { id: 'product', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 60, data: { name: 'Product' } };
const diagram = (...nodes: any[]): any => ({
  version: '4.0.0', id: 'd', title: 'D', type: 'ClassDiagram', nodes: [product, ...nodes], edges: [], assessments: {},
});
const simplified: any = {
  constraints: [{ elementId: 'ocl', changed: true, expression: SIMPLE, original: ORIGINAL }],
  warnings: [],
};
const analyzed: any = {
  constraints: [
    { name: 'a', elementId: 'ocl', source: ORIGINAL, warnings: [], events: [{ kind: 'InsertObject', class: 'Product' }] },
    { name: 'b', elementId: 'ocl', source: ORIGINAL, warnings: [], events: [{ kind: 'DeleteObject', class: 'Product' }] },
  ],
  warnings: [],
};

describe('withSimplifiedConstraints', () => {
  it('shows the simplified text and links the original as a comment', () => {
    const next = withSimplifiedConstraints(diagram(box()), simplified);

    expect(next.nodes.find((node) => node.id === 'ocl')?.data).toEqual({ name: '', expression: SIMPLE, description: 'Price' });
    const comment = next.nodes.find((node) => node.type === 'comment')!;
    expect(comment.data).toEqual({ name: ORIGINAL });
    expect(comment.position.x).toBeGreaterThan(300);
    expect(next.edges).toEqual([expect.objectContaining({ type: 'CommentLink', source: comment.id, target: 'ocl' })]);
  });

  it('does not repeat a comment that already holds the original', () => {
    const once = withSimplifiedConstraints(diagram(box()), simplified);
    const again = { ...once, nodes: once.nodes.map((node) => (node.id === 'ocl' ? box() : node)) };
    const twice = withSimplifiedConstraints(again as any, simplified);
    expect(twice.nodes.filter((node) => node.type === 'comment')).toHaveLength(1);
    expect(twice.edges).toHaveLength(1);
  });

  it('keeps a text edited while the request ran', () => {
    const model = diagram(box('context Product inv: self.price > 5'));
    expect(withSimplifiedConstraints(model, simplified)).toBe(model);
  });
});

describe('withViolatingEvents', () => {
  it('stores the events of every invariant in the box with the text they come from', () => {
    const data: any = withViolatingEvents(diagram(box()), analyzed).nodes[1].data;
    expect(data.violatingEvents).toEqual([
      { kind: 'InsertObject', class: 'Product' },
      { kind: 'DeleteObject', class: 'Product' },
    ]);
    expect(data.violatingEventsSource).toBe(ORIGINAL);
    expect(data.expression).toBe(ORIGINAL);
  });
});

describe('running an action', () => {
  const editorWith = (model: any): any => ({ model, applyModel: vi.fn() });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(postConstraintSimplification).mockResolvedValue(simplified);
    vi.mocked(postIncrementalPreanalysis).mockResolvedValue(analyzed);
  });

  it('applies the result as one undoable step', async () => {
    const editor = editorWith(diagram(box()));
    await runConstraintSimplification(() => editor, 'Shop');
    expect(postConstraintSimplification).toHaveBeenCalledWith({ title: 'Shop', model: editor.model });
    expect(editor.applyModel).toHaveBeenCalledTimes(1);

    await runIncrementalPreanalysis(() => editor, 'Shop');
    expect(editor.applyModel).toHaveBeenCalledTimes(2);
  });

  it('touches nothing when another diagram was opened meanwhile', async () => {
    const first = editorWith(diagram(box()));
    const second = editorWith(diagram(box()));
    const info = vi.spyOn(toast, 'info');
    const success = vi.spyOn(toast, 'success');
    let current = first;
    vi.mocked(postIncrementalPreanalysis).mockImplementation(async () => {
      current = second;
      return analyzed;
    });
    await runIncrementalPreanalysis(() => current, 'Shop');
    expect(first.applyModel).not.toHaveBeenCalled();
    expect(second.applyModel).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    expect(success).not.toHaveBeenCalled();
  });

  it('reports a failed request and leaves the diagram alone', async () => {
    const editor = editorWith(diagram(box()));
    const error = vi.spyOn(toast, 'error');
    vi.mocked(postConstraintSimplification).mockRejectedValue(new TypeError('Failed to fetch'));
    await runConstraintSimplification(() => editor, 'Shop');
    expect(error).toHaveBeenCalledTimes(1);
    expect(editor.applyModel).not.toHaveBeenCalled();
  });

  it('does not call the backend for another kind of diagram', async () => {
    vi.mocked(postIncrementalPreanalysis).mockClear();
    await runIncrementalPreanalysis(() => editorWith({ ...diagram(), type: 'ObjectDiagram' }), 'Shop');
    expect(postIncrementalPreanalysis).not.toHaveBeenCalled();
  });
});
