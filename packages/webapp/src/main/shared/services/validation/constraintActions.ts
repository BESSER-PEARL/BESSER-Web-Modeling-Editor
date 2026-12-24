import { toast } from 'react-toastify';
import type { BesserEditor, UMLModel } from '@besser/wme';
import {
  postConstraintSimplification,
  postIncrementalPreanalysis,
  type ConstraintSimplificationResponse,
  type IncrementalPreanalysisResponse,
} from '../../api/validation';
import i18n from '../../i18n';
import { describeRequestFailure } from '../errors/describeRequestFailure';
import { reportError } from '../errors/reportError';

type Node = UMLModel['nodes'][number];
type Edge = UMLModel['edges'][number];

const TOAST_ID = 'constraint-action';
const WARNING_TOAST_ID = 'constraint-action-warnings';
const COMMENT = { width: 300, gap: 36, lineLength: 34, lineHeight: 16, padding: 28, maxHeight: 240 };

const isConstraintBox = (node: Node | undefined): node is Node => node?.type === 'ClassOCLConstraint';
const expressionOf = (node: Node): string => (node.data as { expression?: string }).expression ?? '';

/** Stores the events of each box, with the text they were computed from. */
export function withViolatingEvents(model: UMLModel, result: IncrementalPreanalysisResponse): UMLModel {
  const analyzed = new Map<string, { events: unknown[]; source: string }>();
  for (const item of result.constraints) {
    if (!item.elementId) continue;
    // One box can hold several invariants.
    const box = analyzed.get(item.elementId) ?? { events: [], source: item.source ?? '' };
    box.events.push(...item.events);
    analyzed.set(item.elementId, box);
  }
  const nodes = model.nodes.map((node) => {
    const box = analyzed.get(node.id);
    if (!box || !isConstraintBox(node)) return node;
    return { ...node, data: { ...node.data, violatingEvents: box.events, violatingEventsSource: box.source } };
  });
  return nodes.some((node, index) => node !== model.nodes[index]) ? { ...model, nodes } : model;
}

/** Shows the simplified text in each box and keeps the original in a comment linked to it. */
export function withSimplifiedConstraints(model: UMLModel, result: ConstraintSimplificationResponse): UMLModel {
  const nodes = [...model.nodes];
  const edges = [...model.edges];
  for (const item of result.constraints) {
    if (!item.changed || !item.expression || !item.original) continue;
    const index = nodes.findIndex((node) => node.id === item.elementId);
    const box = nodes[index];
    // The text can have been edited while the request ran: that edit wins.
    if (!isConstraintBox(box) || expressionOf(box) !== item.original) continue;
    nodes[index] = { ...box, data: { ...box.data, expression: item.expression } } as Node;
    if (hasComment(nodes, edges, box.id, item.original)) continue;

    const lines = item.original.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / COMMENT.lineLength)), 0);
    const size = {
      width: COMMENT.width,
      height: Math.min(COMMENT.maxHeight, COMMENT.padding + Math.max(2, lines) * COMMENT.lineHeight),
    };
    const comment = {
      id: crypto.randomUUID(),
      type: 'comment',
      ...(box.parentId && { parentId: box.parentId }),
      position: { x: box.position.x + box.width + COMMENT.gap, y: box.position.y },
      ...size,
      measured: size,
      data: { name: item.original },
    } as Node;
    nodes.push(comment);
    edges.push({
      id: crypto.randomUUID(),
      type: 'CommentLink',
      source: comment.id,
      target: box.id,
      sourceHandle: 'left',
      targetHandle: 'right',
      data: { points: [] },
    } as Edge);
  }
  return nodes.some((node, index) => node !== model.nodes[index]) ? { ...model, nodes, edges } : model;
}

function hasComment(nodes: Node[], edges: Edge[], boxId: string, text: string): boolean {
  return edges.some((edge) => {
    if (edge.source !== boxId && edge.target !== boxId) return false;
    const other = nodes.find((node) => node.id === (edge.source === boxId ? edge.target : edge.source));
    return other?.type === 'comment' && (other.data as { name?: string }).name === text;
  });
}

/** `getEditor` gives the editor on screen now: it changes when another diagram is opened. */
type GetEditor = () => BesserEditor | undefined;

async function runConstraintAction<Result extends { constraints: unknown[]; warnings: string[] }>(
  getEditor: GetEditor,
  title: string,
  textKey: 'menu.generate.preanalysis' | 'menu.generate.simplification',
  request: (body: { title: string; model: any }) => Promise<Result>,
  apply: (model: UMLModel, result: Result) => UMLModel,
  doneKey: (result: Result) => string,
): Promise<void> {
  const editor = getEditor();
  if (editor?.model.type !== 'ClassDiagram') {
    reportError(i18n.t(`${textKey}.notClassDiagram`));
    return;
  }
  toast.dismiss(WARNING_TOAST_ID);
  toast.loading(i18n.t(`${textKey}.running`), { toastId: TOAST_ID, closeButton: false });
  try {
    const result = await request({ title, model: editor.model });
    if (getEditor() !== editor) {
      toast.info(i18n.t('menu.generate.constraints.diagramClosed'));
      return;
    }
    const model = editor.model;
    const next = apply(model, result);
    if (next !== model) editor.applyModel(next);
    if (result.warnings.length > 0) {
      toast.warning(result.warnings.join('\n'), { toastId: WARNING_TOAST_ID, autoClose: false });
    }
    toast.success(i18n.t(`${textKey}.${result.constraints.length > 0 ? doneKey(result) : 'none'}`));
  } catch (error) {
    reportError(describeRequestFailure(error), { error });
  } finally {
    toast.dismiss(TOAST_ID);
  }
}

/** Asks which structural events may violate each invariant and stores them on the OCL boxes. */
export const runIncrementalPreanalysis = (getEditor: GetEditor, title: string): Promise<void> =>
  runConstraintAction(
    getEditor, title, 'menu.generate.preanalysis', postIncrementalPreanalysis, withViolatingEvents, () => 'done',
  );

/** Rewrites every invariant into its normal form. */
export const runConstraintSimplification = (getEditor: GetEditor, title: string): Promise<void> =>
  runConstraintAction(
    getEditor, title, 'menu.generate.simplification', postConstraintSimplification, withSimplifiedConstraints,
    (result) => (result.constraints.some((item) => item.changed) ? 'done' : 'unchanged'),
  );
