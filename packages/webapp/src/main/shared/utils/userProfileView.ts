/**
 * The user-profile helpers (`user-profile-graph.ts`, `personalization-aggregation.ts`,
 * `validate-user-profile-personalization.ts`) walk a `UserDiagram` in the element form: one
 * `UserModelName` element per box, its criteria as `UserModelAttribute` elements whose `name` holds the
 * whole criterion (`age >= 18`), and the links as relationships. The editor stores v4 models (rows inline on
 * `data.attributes`, with the value in its own field), so a v4 model is read through this view and the
 * result written back to v4.
 *
 * The view keeps every id (boxes, rows, links), and each view element carries the v4 node, row or edge it
 * came from, so an element the helpers did not change comes back as the very same object.
 */
import type { BesserEdge, BesserNode, UMLModel } from '@besser/wme';

type Loose = Record<string, any>;

/** View elements remember what they were read from; these keys never reach a stored model. */
const SOURCE = '__v4';
const COMPOSED = '__composed';
const ICON_SUFFIX = '__icon';

/** True for a v4 `UserDiagram` model (`nodes` / `edges`). */
export const isV4UserModel = (model: unknown): model is UMLModel =>
  !!model &&
  typeof model === 'object' &&
  (model as Loose).type === 'UserDiagram' &&
  Array.isArray((model as Loose).nodes);

const OPERATOR_PATTERN = /^(.*?)(<=|>=|==|=|<|>)(.*)$/;

const hasValue = (value: unknown): boolean => value !== undefined && value !== null && String(value).trim() !== '';

/** A row's criterion as the element form writes it: `age >= 18`, `gender = female`, or the bare name. */
const composeCriterion = (row: Loose): string => {
  const name = typeof row.name === 'string' ? row.name : '';
  if (!hasValue(row.value) || OPERATOR_PATTERN.test(name)) return name;
  const operator = typeof row.attributeOperator === 'string' ? row.attributeOperator : '==';
  return `${name} ${operator === '==' ? '=' : operator} ${String(row.value).trim()}`;
};

const parseCriterion = (raw: string): { name: string; operator?: string; value: string } => {
  const match = raw.match(OPERATOR_PATTERN);
  if (!match) return { name: raw.trim(), value: '' };
  const operator = match[2] === '=' ? '==' : match[2];
  return { name: match[1].trim(), operator, value: match[3].trim() };
};

/** Copy `key` from `from` onto `to`, or drop it from `to` when `from` has none. */
const carry = (to: Loose, from: Loose, key: string): void => {
  if (from[key] !== undefined && from[key] !== null) to[key] = from[key];
  else delete to[key];
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Read a v4 `UserDiagram` in the element form (a model already in that form is returned as it is). */
export function toProfileView(model: unknown): any {
  if (!isV4UserModel(model)) return model;
  const elements: Record<string, Loose> = {};
  const relationships: Record<string, Loose> = {};

  for (const node of model.nodes as BesserNode[]) {
    const data = (node.data ?? {}) as Loose;
    const bounds = {
      x: node.position?.x ?? 0,
      y: node.position?.y ?? 0,
      width: node.width ?? node.measured?.width ?? 200,
      height: node.height ?? node.measured?.height ?? 50,
    };
    if ((node.type as string) !== 'UserModelName') {
      elements[node.id] = {
        id: node.id,
        type: node.type,
        name: data.name ?? '',
        owner: node.parentId ?? null,
        bounds,
        ...data,
        [SOURCE]: node,
      };
      continue;
    }
    const rows: Loose[] = Array.isArray(data.attributes) ? data.attributes : [];
    const box: Loose = {
      id: node.id,
      type: 'UserModelName',
      name: data.name ?? '',
      owner: null,
      bounds,
      attributes: rows.map((row) => row.id),
      methods: [],
      [SOURCE]: node,
    };
    for (const key of ['className', 'classId', 'displayLabel', 'personalization', 'profilePersonalizationRules']) {
      if (data[key] !== undefined) box[key] = data[key];
    }
    for (const row of rows) {
      const composed = composeCriterion(row);
      elements[row.id] = {
        id: row.id,
        type: 'UserModelAttribute',
        name: composed,
        owner: node.id,
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        ...(row.attributeOperator !== undefined && { attributeOperator: row.attributeOperator }),
        ...(row.attributeId !== undefined && { attributeId: row.attributeId }),
        ...(row.attributeType !== undefined && { attributeType: row.attributeType }),
        ...(row.personalization !== undefined && { personalization: row.personalization }),
        [SOURCE]: row,
        [COMPOSED]: composed,
      };
    }
    if (typeof data.icon === 'string' && data.icon.trim() !== '') {
      const iconId = `${node.id}${ICON_SUFFIX}`;
      elements[iconId] = {
        id: iconId,
        type: 'UserModelIcon',
        name: '',
        owner: node.id,
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        icon: data.icon,
      };
      box.icon = iconId;
    }
    elements[node.id] = box;
  }

  for (const edge of model.edges as BesserEdge[]) {
    relationships[edge.id] = {
      id: edge.id,
      type: edge.type,
      name: (edge.data as Loose | undefined)?.name ?? '',
      source: { element: edge.source },
      target: { element: edge.target },
      [SOURCE]: edge,
    };
  }

  const envelope: Loose = { ...(model as Loose) };
  delete envelope.nodes;
  delete envelope.edges;
  return {
    version: '3.0.0',
    type: 'UserDiagram',
    size: { width: 1400, height: 740 },
    elements,
    relationships,
    interactive: { elements: {}, relationships: {} },
    assessments: {},
    [SOURCE]: envelope,
  };
}

/** One criterion row of a v4 box, from a view attribute element. */
function rowFromView(element: Loose): Loose {
  const source = element[SOURCE] as Loose | undefined;
  const row: Loose = source ? { ...source } : { id: element.id };
  row.id = element.id;
  if (!source || element.name !== element[COMPOSED]) {
    const parsed = parseCriterion(typeof element.name === 'string' ? element.name : '');
    row.name = parsed.name;
    if (hasValue(parsed.value)) row.value = parsed.value;
    else delete row.value;
    const operator = element.attributeOperator ?? parsed.operator;
    if (operator !== undefined) row.attributeOperator = operator;
  } else if (element.attributeOperator !== undefined) {
    row.attributeOperator = element.attributeOperator;
  }
  carry(row, element, 'attributeId');
  carry(row, element, 'attributeType');
  carry(row, element, 'personalization');
  return source && same(row, source) ? source : row;
}

/** Write a view back to a v4 `UserDiagram` (anything not a view is returned as it is). */
export function fromProfileView(view: any): any {
  if (!view || typeof view !== 'object' || !view.elements || isV4UserModel(view)) return view;
  const elements = view.elements as Record<string, Loose>;
  const ownedByBox = (element: Loose) =>
    (element.type === 'UserModelAttribute' || element.type === 'UserModelIcon') &&
    elements[element.owner]?.type === 'UserModelName';

  const nodes: BesserNode[] = [];
  for (const element of Object.values(elements)) {
    if (!element || ownedByBox(element)) continue;
    const source = element[SOURCE] as BesserNode | undefined;
    if (element.type !== 'UserModelName') {
      if (source) nodes.push(source);
      continue;
    }
    const sourceData = (source?.data ?? {}) as Loose;
    const data: Loose = { ...sourceData, name: element.name ?? '' };
    data.attributes = (Array.isArray(element.attributes) ? element.attributes : [])
      .map((id: string) => elements[id])
      .filter((child: Loose | undefined) => child?.type === 'UserModelAttribute')
      .map(rowFromView);
    if (!Array.isArray(data.methods)) data.methods = [];
    for (const key of ['className', 'classId', 'displayLabel', 'personalization', 'profilePersonalizationRules']) {
      carry(data, element, key);
    }
    const iconElement = typeof element.icon === 'string' ? elements[element.icon] : undefined;
    if (iconElement?.type === 'UserModelIcon' && typeof iconElement.icon === 'string') data.icon = iconElement.icon;
    else if (typeof element.icon === 'string' && element.icon.trim().startsWith('<')) data.icon = element.icon;
    else delete data.icon;
    if (data.view === undefined) data.view = 'icon';

    const bounds = element.bounds ?? { x: 0, y: 0, width: 200, height: 50 };
    const moved = !source || source.position?.x !== bounds.x || source.position?.y !== bounds.y;
    const node: BesserNode = {
      ...(source ?? {}),
      id: element.id,
      type: 'UserModelName',
      position: moved ? { x: bounds.x, y: bounds.y } : source!.position,
      width: source?.width ?? bounds.width,
      height: source?.height ?? bounds.height,
      data,
    } as BesserNode;
    if (!source) node.measured = { width: bounds.width, height: bounds.height };
    nodes.push(source && same(node, source) ? source : node);
  }

  const edges: BesserEdge[] = [];
  for (const relationship of Object.values((view.relationships ?? {}) as Record<string, Loose>)) {
    if (!relationship) continue;
    const source = relationship[SOURCE] as BesserEdge | undefined;
    const from = relationship.source?.element;
    const to = relationship.target?.element;
    if (source) {
      const unchanged = source.id === relationship.id && source.source === from && source.target === to;
      edges.push(unchanged ? source : { ...source, id: relationship.id, source: from, target: to });
      continue;
    }
    edges.push({
      id: relationship.id,
      type: (relationship.type === 'ObjectLink' ? 'UserModelLink' : relationship.type) as BesserEdge['type'],
      source: from,
      target: to,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: { label: '', isManuallyLayouted: false, points: [] },
    } as BesserEdge);
  }

  const envelope = (view[SOURCE] ?? { id: '', title: '', assessments: {} }) as Loose;
  return { ...envelope, version: '4.0.0', type: 'UserDiagram', nodes, edges } as unknown as UMLModel;
}

/**
 * Run an element-form helper on a model of either form and return the result in the input's form.
 * A v3 model goes through as it is.
 */
export function inProfileView<A extends unknown[]>(
  fn: (view: any, ...args: A) => any,
): (model: any, ...args: A) => any {
  return (model: any, ...args: A) =>
    isV4UserModel(model) ? fromProfileView(fn(toProfileView(model), ...args)) : fn(model, ...args);
}
