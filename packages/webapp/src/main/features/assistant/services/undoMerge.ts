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
  'multiplicitiesAsDrawn',
]);

/** What an element is attached to: the two ends of a link, the container a node is in. */
const HANGS_ON = ['source', 'target', 'parentId'] as const;

const isObject = (value: unknown): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isItemList = (value: unknown): value is Item[] =>
  Array.isArray(value) && value.every((item) => isObject(item) && typeof item.id === 'string');
const withoutDrawing = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (key, item) => (DRAWING.has(key) ? undefined : item)));
const itemsOf = (model: any, key: 'nodes' | 'edges'): Item[] => (isItemList(model?.[key]) ? model[key] : []);

/** Whether nobody edited the multiplicities of a relation: the canvas sets them, by its type and the relations around it. */
const isAsDrawn = (item?: Item): boolean => Boolean(item?.data?.multiplicitiesAsDrawn);
const multiplicitiesOf = ({ data }: Item) =>
  ({ sourceMultiplicity: data.sourceMultiplicity, targetMultiplicity: data.targetMultiplicity });

/** The containers a node is in, the closest first. */
function containersOf(node: Item, items: Map<string, Item>): Item[] {
  const found: Item[] = [];
  for (let one = items.get(node.parentId); one && !found.includes(one); one = items.get(one.parentId)) found.push(one);
  return found;
}

export function undoMerge(before: unknown, after: unknown, live: unknown, options: { title?: string; keep?: boolean } = {}): UndoneModel {
  const clashes = new Set<string>();
  const nodeNames = new Map([before, after, live].flatMap((model) =>
    itemsOf(model, 'nodes').map((node) => [node.id, String(node.data?.name || node.type || '')])));
  const nameOf = (item: Item): string =>
    item.source && item.target
      ? item.data?.name || item.data?.label || `${nodeNames.get(item.source) ?? '?'} - ${nodeNames.get(item.target) ?? '?'}`
      : item.data?.name || item.name || item.type || item.id;

  // An element of the assistant that the user hung something on, new or older, cannot go without it. What such an
  // element hangs on itself has to stay with it.
  const [older, made, now] = [before, after, live].map((model) =>
    new Map([...itemsOf(model, 'nodes'), ...itemsOf(model, 'edges')].map((item) => [item.id, item])));
  const heldByUser = new Set<string>();
  const hold = (id?: string): void => {
    if (!id || heldByUser.has(id)) return;
    heldByUser.add(id);
    HANGS_ON.forEach((end) => hold(now.get(id)?.[end]));
  };
  now.forEach((item, id) => HANGS_ON.forEach((end) => {
    if (item[end] !== made.get(id)?.[end]) hold(item[end]);
  }));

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

  /** One element. The multiplicities the canvas sets are changed by no one: they go with the relation. */
  const mergeItem = (b: Item | undefined, a: Item | undefined, l: Item | undefined, name: string): Item | undefined => {
    const drawn = [b, a, l].find(isAsDrawn);
    if (!drawn) return merge(b, a, l, name);
    const [was, made, now] = [b, a, l].map((item) =>
      item && isAsDrawn(item) ? { ...item, data: { ...item.data, ...multiplicitiesOf(drawn) } } : item);
    const value: Item | undefined = merge(was, made, now, name);
    if (!value || !l) return value;
    if (isAsDrawn(l)) {
      const { multiplicitiesAsDrawn } = l.data;
      return value.type === l.type ? { ...value, data: { ...value.data, ...multiplicitiesOf(l), multiplicitiesAsDrawn } } : value;
    }
    // The user typed one since. Left to the user, it stays with the type it was typed for, and the canvas must not set it.
    if (options.keep && clashes.has(name) && value.type !== l.type) return l;
    return isAsDrawn(value) && !same(multiplicitiesOf(value), multiplicitiesOf(drawn))
      ? { ...value, data: { ...value.data, multiplicitiesAsDrawn: undefined } }
      : value;
  };

  const mergeItems = (b: Item[], a: Item[], l: Item[], owner: string): Item[] => {
    const [was, made, now] = [b, a, l].map((items) => new Map(items.map((item) => [item.id, item])));
    const merged = new Map<string, Item>();
    for (const id of new Set([...now.keys(), ...was.keys()])) {
      const item = (now.get(id) ?? was.get(id))!;
      const value = mergeItem(was.get(id), made.get(id), now.get(id), owner ? `${owner}.${nameOf(item)}` : nameOf(item));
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
  // What hung on an element that is gone goes with it. What was there before the edit is put back in its old place, or
  // stays where it is when that place is gone too.
  let there = new Map<string, Item>();
  const isGone = (id: unknown) =>
    typeof id === 'string' && !there.has(id) && [older, made, now].some((items) => items.has(id));
  const isLoose = (item: Item) => HANGS_ON.some((end) => isGone(item[end]));
  const settle = (item: Item): Item[] => {
    if (!isLoose(item)) return [item];
    const [was, is] = [older.get(item.id), now.get(item.id)];
    if (!was || !is) return [];
    const place = [was, is].find((one) => !isLoose(one) && !containersOf(one, there).some(({ id }) => id === item.id));
    if (!item.source) {
      const onCanvas = containersOf(is, now).reduce(
        (at, { position }) => ({ x: at.x + position.x, y: at.y + position.y }), is.position);
      return [{ ...item, parentId: place?.parentId, position: place?.position ?? onCanvas }];
    }
    if (!place) return [];
    const { source, target, sourceHandle, targetHandle, data } = place;
    return [{ ...item, source, target, sourceHandle, targetHandle, data: { ...data, ...item.data, points: data?.points } }];
  };
  for (let count = -1; count !== there.size;) {
    count = there.size;
    there = new Map([...model.nodes, ...itemsOf(model, 'edges')].map((item: Item) => [item.id, item]));
    model.nodes = model.nodes.flatMap(settle);
    if (isItemList(model.edges)) model.edges = model.edges.flatMap(settle);
  }
  // The canvas needs a container before what is in it.
  const placeInList = new Map<string, number>(model.nodes.map((node: Item, index: number) => [node.id, index]));
  if (model.nodes.some((node: Item, index: number) => (placeInList.get(node.parentId) ?? -1) > index)) {
    const depth = (node: Item) => containersOf(node, there).length;
    model.nodes = [...model.nodes].sort((one, other) => depth(one) - depth(other));
  }
  return { model, clashes: [...clashes] };
}
