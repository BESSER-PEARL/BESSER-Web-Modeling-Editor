/**
 * Take an edit of the assistant out of a diagram the user may have changed since.
 *
 * What only the assistant changed goes back, what only the user changed stays, element by element and field by field
 * (elements, attributes and links are matched by their id). A clash is what both changed. Pages have a merge of their
 * own (`shared/utils/guiAssistantEdit.ts`).
 */
import { sameGuiPart as same } from '../../../shared/utils/guiAssistantEdit';

type Item = { id: string } & Record<string, any>;

export interface UndoneModel {
  model: unknown;
  /** Names of what both changed: gone back like the rest, or left to the user with `keep`. */
  clashes: string[];
}

/** Where and how large an element is drawn. The canvas rewrites this by itself, so it is no change to ask about. */
const DRAWING = new Set([
  'position', 'width', 'height', 'measured', 'sourceHandle', 'targetHandle', 'points', 'isManuallyLayouted', 'zIndex',
]);

const isObject = (value: unknown): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isItemList = (value: unknown): value is Item[] =>
  Array.isArray(value) && value.every((item) => isObject(item) && typeof item.id === 'string');
const withoutDrawing = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (key, item) => (DRAWING.has(key) ? undefined : item)));
const itemsOf = (model: any, key: 'nodes' | 'edges'): Item[] => (isItemList(model?.[key]) ? model[key] : []);

export function undoMerge(before: unknown, after: unknown, live: unknown, options: { title?: string; keep?: boolean } = {}): UndoneModel {
  const clashes = new Set<string>();
  const nodeNames = new Map([before, after, live].flatMap((model) =>
    itemsOf(model, 'nodes').map((node) => [node.id, String(node.data?.name || node.type || '')])));
  const nameOf = (item: Item): string =>
    item.source && item.target
      ? item.data?.name || item.data?.label || `${nodeNames.get(item.source) ?? '?'} - ${nodeNames.get(item.target) ?? '?'}`
      : item.data?.name || item.name || item.type || item.id;

  // An element of the assistant that something of the user hangs on cannot go without it.
  const known = new Set([...itemsOf(after, 'nodes'), ...itemsOf(after, 'edges')].map((item) => item.id));
  const heldByUser = new Set([
    ...itemsOf(live, 'edges').filter((edge) => !known.has(edge.id)).flatMap((edge) => [edge.source, edge.target]),
    ...itemsOf(live, 'nodes').filter((node) => !known.has(node.id) && node.parentId).map((node) => node.parentId),
  ]);

  const clash = (name: string, b: unknown, l: unknown) => {
    clashes.add(name);
    return options.keep ? l : b;
  };

  const merge = (b: any, a: any, l: any, name: string, key = ''): any => {
    if (b === undefined && isObject(l) && heldByUser.has(l.id)) return a === undefined ? l : clash(name, b, l);
    if (same(a, l) && !(key === 'nodes' && heldByUser.size > 0)) return b;
    if (same(b, a) || same(b, l)) return l;
    if (isObject(b) && isObject(a) && isObject(l)) {
      const keys = [...new Set([...Object.keys(l), ...Object.keys(b), ...Object.keys(a)])];
      return Object.fromEntries(
        keys.map((one) => [one, merge(b[one], a[one], l[one], name, one)]).filter(([, value]) => value !== undefined));
    }
    if (isItemList(b) && isItemList(a) && isItemList(l)) return mergeItems(b, a, l, key === 'nodes' || key === 'edges' ? '' : name);
    if (l === undefined || DRAWING.has(key)) return l;
    if (b === undefined && same(withoutDrawing(a), withoutDrawing(l))) return b;
    return clash(name, b, l);
  };

  const mergeItems = (b: Item[], a: Item[], l: Item[], owner: string): Item[] => {
    const [was, made, now] = [b, a, l].map((items) => new Map(items.map((item) => [item.id, item])));
    const merged = new Map<string, Item>();
    for (const id of new Set([...now.keys(), ...was.keys()])) {
      const item = (now.get(id) ?? was.get(id))!;
      const value = merge(was.get(id), made.get(id), now.get(id), owner ? `${owner}.${nameOf(item)}` : nameOf(item));
      if (value !== undefined) merged.set(id, value);
    }
    const order = l.map((item) => item.id).filter((id) => merged.has(id));
    b.forEach((item, index) => {
      if (merged.has(item.id) && !now.has(item.id)) order.splice(index, 0, item.id);
    });
    return order.map((id) => merged.get(id)!);
  };

  if (!isObject(live) || !isItemList(live.nodes)) {
    return { model: merge(before, after, live, options.title ?? ''), clashes: [...clashes] };
  }
  const [b, a] = [before, after].map((model) => (isObject(model) ? model : {}));
  const model: Record<string, any> = { ...live };
  for (const key of new Set([...Object.keys(b), ...Object.keys(a), ...Object.keys(live)])) {
    const none = key === 'nodes' || key === 'edges' ? [] : key === 'components' ? {} : undefined;
    // The rest (id, title, version) is written by the canvas too: no change to ask about.
    if (none) model[key] = merge(b[key] ?? none, a[key] ?? none, live[key] ?? none, options.title ?? '', key);
    else if (key in b && same(a[key], live[key])) model[key] = b[key];
  }
  // What hung on an element that is gone goes with it.
  const isGone = (id: unknown) => typeof id === 'string' && nodeNames.has(id) && !model.nodes.some((node: Item) => node.id === id);
  for (let count = -1; count !== model.nodes.length;) {
    count = model.nodes.length;
    model.nodes = model.nodes.filter((node: Item) => !isGone(node.parentId));
  }
  if (isItemList(model.edges)) model.edges = model.edges.filter((edge) => !isGone(edge.source) && !isGone(edge.target));
  return { model, clashes: [...clashes] };
}
