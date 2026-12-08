/**
 * What the assistant changed in a diagram: the elements and relationships it added, modified and
 * deleted, kept for its last few edits so the canvas can mark them, newest first. Only the marks
 * are kept, in this browser (`agentChangeMarks.ts`); the model is never touched. Reads v4
 * `{nodes, edges}` models; a node's rows (attributes, methods, bodies ...) are elements of their own.
 */
import { isUMLModel } from '../../types/project';
import { bareMemberName } from '../github/modelAttribution';
import { readAgentChanges, writeAgentChanges } from '../storage/agentChangeMarks';

// How many of the assistant's edits stay marked; older ones are drawn fainter.
export const MAX_AGENT_ITERATIONS = 3;

// Where a node or an edge is drawn is not a change to it; nor is the editor's view state.
const NODE_LAYOUT_KEYS = new Set([
  'position',
  'width',
  'height',
  'measured',
  'selected',
  'dragging',
  'zIndex',
  'style',
  'resizing',
]);
const EDGE_LAYOUT_KEYS = new Set(['sourceHandle', 'targetHandle', 'selected', 'zIndex', 'style']);
const EDGE_DATA_LAYOUT_KEYS = new Set(['points', 'isManuallyLayouted']);

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An element or relationship the assistant deleted, with where it was, to draw it as a ghost. */
export interface DeletedMark {
  id: string;
  label: string;
  relationship?: boolean;
  /** Where it was, in model coordinates; absent when it cannot be drawn where it was. */
  bounds?: Bounds;
  /** A relationship's line, in model coordinates. */
  points?: { x: number; y: number }[];
}

export interface AgentIteration {
  at: string;
  added: string[];
  modified: string[];
  deleted: DeletedMark[];
}

type Loose = Record<string, unknown>;

/** A node, an edge, or a row a node keeps in its data (an attribute, a method, a body ...), by id. */
export interface ModelItem {
  kind: 'node' | 'edge' | 'row';
  item: Loose;
  /** A row's node. */
  ownerId?: string;
}

const isObject = (value: unknown): value is Loose => !!value && typeof value === 'object' && !Array.isArray(value);

/** The rows of a node's data: the objects with an id in its array fields. */
const rowsOf = (data: Loose): Loose[] =>
  Object.values(data).flatMap((field) =>
    Array.isArray(field) ? field.filter((row): row is Loose => isObject(row) && typeof row.id === 'string') : [],
  );

/** Every node, edge and row of a v4 model, by id. */
export function modelItems(model: unknown): Map<string, ModelItem> {
  const items = new Map<string, ModelItem>();
  if (!isUMLModel(model)) return items;
  for (const node of model.nodes as unknown as Loose[]) {
    if (!isObject(node) || typeof node.id !== 'string') continue;
    items.set(node.id, { kind: 'node', item: node });
    for (const row of rowsOf(isObject(node.data) ? node.data : {})) {
      items.set(row.id as string, { kind: 'row', item: row, ownerId: node.id });
    }
  }
  for (const edge of model.edges as unknown as Loose[]) {
    if (isObject(edge) && typeof edge.id === 'string') items.set(edge.id, { kind: 'edge', item: edge });
  }
  return items;
}

/**
 * JSON with sorted keys, so two equal objects read the same whatever order their keys came in. An undefined
 * key is left out, as JSON does: the editor keeps unset fields as undefined, a JSON copy of the model drops them.
 */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (isObject(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const without = (record: Loose, keys: Set<string>): Loose =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));

/**
 * What a node, edge or row is, without where it is drawn. A node's rows are left out: a new or deleted row is
 * marked on its own.
 */
function content({ kind, item }: ModelItem): string {
  if (kind === 'row') return stable(item);
  if (kind === 'edge') {
    const data = isObject(item.data) ? without(item.data, EDGE_DATA_LAYOUT_KEYS) : {};
    return stable({ ...without(item, EDGE_LAYOUT_KEYS), data });
  }
  const data = isObject(item.data) ? item.data : {};
  const ownFields = Object.fromEntries(
    Object.entries(data).filter(
      ([, field]) => !(Array.isArray(field) && field.some((row) => isObject(row) && typeof row.id === 'string')),
    ),
  );
  return stable({ ...without(item, NODE_LAYOUT_KEYS), data: ownFields });
}

const nameOf = (item: Loose | undefined): string => {
  const data = isObject(item?.data) ? item.data : item;
  return typeof data?.name === 'string' ? data.name.trim() : '';
};

/** How an element reads in a list: `Book`, or `Book.title` for a row. */
export function elementName(id: string, items: Map<string, ModelItem>): string {
  const found = items.get(id);
  const name = nameOf(found?.item) || (typeof found?.item.type === 'string' ? found.item.type : id);
  const owner = found?.ownerId ? nameOf(items.get(found.ownerId)?.item) : '';
  return owner ? `${owner}.${bareMemberName(name)}` : name;
}

/** How a relationship reads in a list: its name, else `Guest – Review`. */
export function relationshipName(id: string, items: Map<string, ModelItem>): string {
  const edge = items.get(id)?.item;
  const data = isObject(edge?.data) ? edge.data : {};
  const name = [data.name, data.label].find(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  if (name) return name.trim();
  const end = (side: unknown) => (typeof side === 'string' && nameOf(items.get(side)?.item)) || '?';
  return `${end(edge?.source)} – ${end(edge?.target)}`;
}

/** A node's box in model coordinates: its position is relative to its parent's. */
export function nodeBounds(id: string, items: Map<string, ModelItem>): Bounds | undefined {
  const node = items.get(id)?.item;
  const width = Number(node?.width ?? (isObject(node?.measured) ? node.measured.width : NaN));
  const height = Number(node?.height ?? (isObject(node?.measured) ? node.measured.height : NaN));
  let x = 0;
  let y = 0;
  for (let current = node, depth = 0; current && depth < 20; depth += 1) {
    const position = isObject(current.position) ? current.position : {};
    x += Number(position.x);
    y += Number(position.y);
    current = typeof current.parentId === 'string' ? items.get(current.parentId)?.item : undefined;
  }
  return [x, y, width, height].every(Number.isFinite) && width > 0 ? { x, y, width, height } : undefined;
}

/** The changes from `before` to `after`, two v4 models; everything is added when there was no model. */
export function diffDiagramModels(before: unknown, after: unknown): Omit<AgentIteration, 'at'> {
  const base = modelItems(before);
  const head = modelItems(after);
  const added: string[] = [];
  const modified = new Set<string>();
  const deleted: DeletedMark[] = [];

  for (const [id, item] of head) {
    const previous = base.get(id);
    if (!previous) added.push(id);
    else if (content(previous) !== content(item)) modified.add(id);
  }

  const baseNodes = [...base].filter(([, { kind }]) => kind === 'node').map(([id]) => id);
  // A model rewritten with new ids would be all ghosts under all new elements: list what went, draw nothing.
  const replaced = baseNodes.length > 0 && baseNodes.every((id) => !head.has(id));
  for (const [id, { kind, item, ownerId }] of base) {
    if (head.has(id)) continue;
    if (kind === 'row') {
      // A deleted row would be drawn over the rows that moved up: mark its node changed instead.
      if (ownerId && head.has(ownerId)) {
        modified.add(ownerId);
        deleted.push({ id, label: elementName(id, base) });
      }
      // Deleted with its node, it goes with the node's ghost.
      continue;
    }
    if (kind === 'node') {
      const parentId = typeof item.parentId === 'string' ? item.parentId : undefined;
      // A child deleted with its parent is part of the parent's ghost.
      if (parentId && base.has(parentId) && !head.has(parentId)) continue;
      const bounds = replaced ? undefined : nodeBounds(id, base);
      deleted.push({ id, label: elementName(id, base), ...(bounds ? { bounds } : {}) });
      continue;
    }
    const data = isObject(item.data) ? item.data : {};
    let points =
      !replaced && Array.isArray(data.points)
        ? data.points.filter(isObject).map((point) => ({ x: Number(point.x), y: Number(point.y) }))
        : [];
    if (!replaced && points.length < 2) {
      // An edge the editor routes keeps no points: draw it between its ends' centres.
      const centre = (end: unknown) => {
        const box = typeof end === 'string' ? nodeBounds(end, base) : undefined;
        return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : undefined;
      };
      const ends = [centre(item.source), centre(item.target)];
      points = ends.every(Boolean) ? (ends as { x: number; y: number }[]) : [];
    }
    deleted.push({
      id,
      label: relationshipName(id, base),
      relationship: true,
      ...(points.length > 1 && points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)) ? { points } : {}),
    });
  }
  return { added, modified: [...modified].filter((id) => !added.includes(id)), deleted };
}

export const hasAgentChanges = ({ added, modified, deleted }: Omit<AgentIteration, 'at'>): boolean =>
  added.length + modified.length + deleted.length > 0;

/** Note one assistant edit of a diagram: its changes become the newest marks. */
export function recordAgentIteration(
  projectId: string,
  diagramId: string,
  before: unknown,
  after: unknown,
  at = new Date(),
): void {
  if (!isUMLModel(after)) return;
  const changes = diffDiagramModels(before, after);
  if (!hasAgentChanges(changes)) return;
  const iterations = [{ at: at.toISOString(), ...changes }, ...readAgentChanges(projectId, diagramId)];
  writeAgentChanges(projectId, diagramId, iterations.slice(0, MAX_AGENT_ITERATIONS));
}

/** The user undid the assistant's last edit: its marks go with it. */
export function dropLatestAgentIteration(projectId: string, diagramId: string): void {
  const iterations = readAgentChanges(projectId, diagramId);
  if (iterations.length) writeAgentChanges(projectId, diagramId, iterations.slice(1));
}

export const clearAgentChanges = (projectId: string, diagramId: string): void =>
  writeAgentChanges(projectId, diagramId, []);
