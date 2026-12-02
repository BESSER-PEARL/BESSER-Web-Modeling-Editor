/**
 * The sync core: pure conversion between the form's profile `Instance` trees and
 * a v4 `UserDiagram` `UMLModel`.
 *
 * The output shape is the library's canonical UserDiagram form — one
 * `UserModelName` node per profile box with its criteria inline on
 * `data.attributes` (`{id, name, attributeOperator, value, attributeId,
 * personalization}` rows), the metamodel icon on `data.icon`, the box-level
 * personalization on `data.personalization`, and `UserModelLink` edges between
 * a container and its parts. It is identical to what the assistant's
 * `UserDiagramConverter` and the graphical editor produce, so a profile
 * authored in the form is indistinguishable from one drawn by hand.
 *
 * One canvas can hold several profiles (each a `User` box plus its reachable
 * subgraph, see `shared/utils/user-profile-graph`).
 *
 * Reading is tolerant: legacy v3 payloads (`elements` / `relationships`
 * records with separate `UserModelAttribute` children) are lifted through
 * the library's v3 → v4 migrator before parsing.
 */

import { convertV3ToV4, isHiddenUserModelContainer, isPersonalizationSpecEmpty, isUserPersonalizationSpec } from '@besser/wme';
import type { BesserEdge, BesserNode, UMLModel, UserPersonalizationSpec } from '@besser/wme';
import { AttrValue, Instance, OPERATORS, Operator } from './types';
import { MetaNode, MetaTree, ROOT_CLASS_NAME } from './metamodel-tree';
import { uuid } from '../../../shared/utils/uuid';
import {
  getContainerRoutes,
  makeUserModelLink,
  splitUserDiagramIntoProfiles,
} from '../../../shared/utils/user-profile-graph';

/** React Flow node type of a profile box. */
export const USER_NODE_TYPE = 'UserModelName';
/** Edge type linking a container box to one of its parts (rendered like ObjectLink). */
export const USER_LINK_TYPE = 'UserModelLink';

/** Name of the identity attribute on the root User element (see the metamodel). */
export const USER_NAME_ATTRIBUTE = 'name';

const NODE_WIDTH = 200;
const HEADER_HEIGHT = 50;
const ROW_HEIGHT = 30;

/**
 * Stable, order-insensitive JSON of a personalization spec for change-detection.
 * Recursively sorts object keys so semantically-equal specs always stringify
 * identically. Returns '' for an empty/absent spec.
 */
const personalizationSignature = (spec?: UserPersonalizationSpec | null): string => {
  if (isPersonalizationSpecEmpty(spec)) return '';
  const sortValue = (value: any): any => {
    if (Array.isArray(value)) return value.map(sortValue);
    if (value && typeof value === 'object') {
      return Object.keys(value)
        .sort()
        .reduce((acc: Record<string, any>, k) => {
          acc[k] = sortValue(value[k]);
          return acc;
        }, {});
    }
    return value;
  };
  return JSON.stringify(sortValue(spec));
};

let keyCounter = 0;
/** Unique, deterministic-per-session React key for a form instance. */
export const makeInstanceKey = (className: string): string => `${className}-k${keyCounter++}`;

const normalizeOperator = (raw?: string): Operator => {
  if (typeof raw !== 'string') return '==';
  const op = raw.trim() === '=' ? '==' : raw.trim();
  return (OPERATORS as readonly string[]).includes(op) ? (op as Operator) : '==';
};

/** Split a criterion name like `age >= 18` into its parts (a bare `age` yields an empty value). */
const parseCriterion = (raw?: string): { name: string; operator: Operator; value: string } => {
  if (!raw) return { name: '', operator: '==', value: '' };
  const m = raw.match(/^(.*?)(<=|>=|==|=|<|>)(.*)$/);
  if (!m) return { name: raw.trim(), operator: '==', value: '' };
  return {
    name: m[1].trim(),
    operator: normalizeOperator(m[2]),
    value: m[3].trim(),
  };
};

const hasValue = (value: unknown): boolean => value !== undefined && value !== null && String(value).trim() !== '';

/* ------------------------------------------------------------------ */
/*  v4 wire-shape helpers                                              */
/* ------------------------------------------------------------------ */

/** One criterion row as stored on `UserModelName.data.attributes`. */
interface UserAttributeRow {
  id: string;
  name: string;
  attributeType?: string;
  attributeOperator?: string;
  attributeId?: string;
  value?: unknown;
  personalization?: UserPersonalizationSpec;
}

interface UserNodeData {
  name?: string;
  className?: string;
  classId?: string;
  icon?: string;
  view?: 'icon' | 'attributes';
  attributes?: UserAttributeRow[];
  methods?: unknown[];
  personalization?: UserPersonalizationSpec;
}

type UserNode = BesserNode & { data: UserNodeData };

// The UserDiagram node types are registered at runtime, so compare on the raw string.
const isUserNode = (node: BesserNode | undefined): node is UserNode =>
  (node?.type as string | undefined) === USER_NODE_TYPE;

/**
 * Lift whatever the caller hands us to v4 `{nodes, edges}`. `editor.model`
 * is always v4; legacy v3 payloads (persisted before the migration) are run
 * through the library migrator so the parser only walks node arrays.
 */
const toV4 = (model: unknown): UMLModel | null => {
  if (!model || typeof model !== 'object') return null;
  const m = model as Record<string, any>;
  if (Array.isArray(m.nodes)) return m as unknown as UMLModel;
  if (m.elements && typeof m.elements === 'object') {
    try {
      return convertV3ToV4({
        version: '3.0.0',
        type: 'UserDiagram',
        size: { width: 0, height: 0 },
        interactive: { elements: {}, relationships: {} },
        assessments: {},
        relationships: {},
        ...m,
      } as any);
    } catch {
      return null;
    }
  }
  return null;
};

const specOrUndefined = (value: unknown): UserPersonalizationSpec | undefined =>
  isUserPersonalizationSpec(value) && !isPersonalizationSpecEmpty(value as UserPersonalizationSpec)
    ? (value as UserPersonalizationSpec)
    : undefined;

/* ------------------------------------------------------------------ */
/*  Form Instance factory                                              */
/* ------------------------------------------------------------------ */

/** Build a fresh, empty instance for a metamodel class (no criteria, no parts). */
export const createEmptyInstance = (metaNode: MetaNode): Instance => ({
  key: makeInstanceKey(metaNode.className),
  boxId: crypto.randomUUID(),
  className: metaNode.className,
  classId: metaNode.classId,
  icon: metaNode.icon,
  attributes: metaNode.attributes.map((a) => ({
    attributeId: a.id,
    name: a.name,
    type: a.type,
    enumValues: a.enumValues,
    operator: '==' as Operator,
    value: '',
  })),
  children: {},
});

/* ------------------------------------------------------------------ */
/*  Instance trees  ->  UMLModel                                       */
/* ------------------------------------------------------------------ */

const instanceDisplayName = (className: string, ordinal: number): string =>
  `${className.charAt(0).toLowerCase() + className.slice(1)}_${ordinal + 1}`;

/** Read the value of the root User `name` attribute from a form instance. */
const rootNameValue = (instance: Instance): string => {
  const attr = instance.attributes.find((a) => a.name === USER_NAME_ATTRIBUTE);
  return attr && attr.value != null ? String(attr.value).trim() : '';
};

/**
 * Build a criterion row for the canvas. The bare attribute name is kept in
 * `name`; the comparator and the value live in their own fields (the node
 * renderer composes `age >= 18` for display, the inspector edits them apart).
 * `value` is only written when set, so an untouched field stays a plain row.
 */
const buildAttributeRow = (attr: AttrValue, id: string): UserAttributeRow => {
  const row: UserAttributeRow = {
    id,
    name: attr.name,
    attributeOperator: attr.operator,
  };
  if (attr.type) row.attributeType = attr.type;
  if (attr.attributeId) row.attributeId = attr.attributeId;
  if (hasValue(attr.value)) row.value = attr.value;
  if (!isPersonalizationSpecEmpty(attr.personalization)) row.personalization = attr.personalization;
  return row;
};

/**
 * Serialise one or more profile `Instance` trees into a single `UserDiagram`
 * `UMLModel` (boxes + criteria rows + links). Multiple roots share one canvas.
 *
 * Shared boxes: an instance that carries a `boxId` already emitted by an earlier
 * profile (a box reachable from two Users) is emitted **once** — the first
 * profile wins its attributes/personalization/subtree — and every later parent
 * simply gets its own link to that existing box. This preserves sharing
 * on a build → parse → build round-trip instead of duplicating the box.
 */
export const buildUserDiagramModel = (
  profiles: Instance | Instance[] | null,
  tree: MetaTree,
  existingModel?: UMLModel | null,
): UMLModel => {
  const roots = (Array.isArray(profiles) ? profiles : profiles ? [profiles] : []).filter(Boolean);

  const existing = toV4(existingModel);
  const existingNodes = existing?.nodes ?? [];
  const existingEdges = existing?.edges ?? [];
  const existingById = new Map(existingNodes.map((n) => [n.id, n]));

  const nodes: BesserNode[] = [];
  const edges: BesserEdge[] = [];
  const emittedById = new Map<string, UserNode>();

  // Boxes of the existing model the form does not represent (hidden containers
  // such as Accessibility, boxes reachable from no User) are carried through
  // unchanged, with their rows, icon and links, so a form edit never deletes them.
  const understood = new Set<string>();
  const collectBoxIds = (instance: Instance): void => {
    if (instance.boxId) understood.add(instance.boxId);
    Object.values(instance.children).forEach((children) => children.forEach(collectBoxIds));
  };
  if (existing) parseUserDiagramProfiles(existing, tree).forEach(collectBoxIds);
  const carried = new Set(existingNodes.filter((n) => isUserNode(n) && !understood.has(n.id)).map((n) => n.id));
  // `${parentBoxId}::${containerClass}` -> carried container box linked to that parent.
  const carriedContainerByParent = new Map<string, string>();
  existingEdges.forEach((edge) => {
    [[edge.source, edge.target], [edge.target, edge.source]].forEach(([p, c]) => {
      const child = existingById.get(c);
      if (carried.has(c) && isUserNode(child)) carriedContainerByParent.set(`${p}::${child.data.className}`, c);
    });
  });
  // The carried container a new `childClass` box under `parentBoxId` belongs in, if any.
  const carriedContainerFor = (parentBoxId: string, childClass: string): string | undefined => {
    const parentClass = emittedById.get(parentBoxId)?.data.className;
    const route = parentClass ? getContainerRoutes().get(parentClass)?.get(childClass) : undefined;
    return route ? carriedContainerByParent.get(`${parentBoxId}::${route.containerClass}`) : undefined;
  };

  const addLink = (parentBoxId: string, childBoxId: string) => edges.push(makeUserModelLink(uuid(), parentBoxId, childBoxId));

  const ordinalByClass: Record<string, number> = {};
  const xCursorByDepth: Record<number, number> = {};

  const emit = (instance: Instance, parentBoxId: string | null, depth: number, rootIndex: number): void => {
    if (instance.boxId && emittedById.has(instance.boxId)) {
      if (parentBoxId) addLink(parentBoxId, instance.boxId);
      return; // shared box already emitted (with its subtree) — just link
    }

    const ord = ordinalByClass[instance.className] ?? 0;
    ordinalByClass[instance.className] = ord + 1;

    // Emit every metamodel attribute as a row (not just the ones with a value),
    // so all fields are present on the canvas box and can be edited manually
    // there. Unset attributes render without a value.
    const rows = instance.attributes.map((attr) => buildAttributeRow(attr, uuid()));
    const height = HEADER_HEIGHT + rows.length * ROW_HEIGHT;

    // Position: reuse the existing layout by box identity when we can, else
    // place on a simple grid (each profile's User offset across the top, parts
    // in rows below; the depth cursor is shared so profiles don't overlap).
    const preserved = instance.boxId ? existingById.get(instance.boxId)?.position : undefined;
    let x: number;
    let y: number;
    if (preserved) {
      x = preserved.x;
      y = preserved.y;
    } else if (depth === 0) {
      x = 600 + rootIndex * 320;
      y = 40;
    } else {
      const col = xCursorByDepth[depth] ?? 0;
      xCursorByDepth[depth] = col + 1;
      x = 40 + col * 260;
      y = 40 + depth * 200;
    }

    // The root User box is labelled with the profile name (its `name` attribute)
    // so the canvas node reads meaningfully even in icon-view where attribute
    // rows are hidden; other boxes keep the generated `class_n` display name.
    const rootName = instance.className === ROOT_CLASS_NAME ? rootNameValue(instance) : '';
    const boxId = instance.boxId || uuid();
    const data: UserNodeData = {
      name: rootName || instanceDisplayName(instance.className, ord),
      attributes: rows,
      methods: [],
      // Profile boxes render in icon view (the editor's preferred UserDiagram preview).
      view: 'icon',
    };
    if (instance.className) data.className = instance.className;
    if (instance.classId) data.classId = instance.classId;
    if (typeof instance.icon === 'string' && instance.icon.trim() !== '') data.icon = instance.icon;
    if (!isPersonalizationSpecEmpty(instance.personalization)) data.personalization = instance.personalization;

    const node = {
      id: boxId,
      type: USER_NODE_TYPE as any,
      position: { x, y },
      width: NODE_WIDTH,
      height,
      measured: { width: NODE_WIDTH, height },
      data: data as Record<string, any>,
    } as UserNode;
    nodes.push(node);
    emittedById.set(boxId, node);

    // A child reached through a carried container keeps that container's links instead.
    // A new child goes under the parent's carried container of its class, else the
    // backend would get a second container for the same parent.
    const viaCarried = !!instance.viaBoxId && carried.has(instance.viaBoxId);
    if (parentBoxId && !viaCarried) addLink(carriedContainerFor(parentBoxId, instance.className) ?? parentBoxId, boxId);

    Object.values(instance.children).forEach((list) => {
      list.forEach((child) => emit(child, boxId, depth + 1, rootIndex));
    });
  };

  roots.forEach((root, rootIndex) => emit(root, null, 0, rootIndex));

  const kept = (id: string) => carried.has(id) || emittedById.has(id);
  existingEdges.forEach((edge) => {
    if ((carried.has(edge.source) || carried.has(edge.target)) && kept(edge.source) && kept(edge.target)) edges.push(edge);
  });
  // A hidden container left with no link (its profile was removed) would be an
  // ownerless object the backend rejects, and no later write could reach it.
  const linkedIds = new Set(edges.flatMap((e) => [e.source, e.target]));
  carried.forEach((id) => {
    const node = existingById.get(id);
    if (isUserNode(node) && isHiddenUserModelContainer(node.data.className) && !linkedIds.has(id)) carried.delete(id);
  });
  const keptNodes = existingNodes.filter((n) => carried.has(n.id) || (!!n.parentId && carried.has(n.parentId)));

  return {
    version: '4.0.0',
    id: existing?.id ?? '',
    title: existing?.title ?? '',
    type: 'UserDiagram',
    nodes: [...nodes, ...keptNodes],
    edges,
    assessments: existing?.assessments ?? {},
  } as unknown as UMLModel;
};

/* ------------------------------------------------------------------ */
/*  UMLModel  ->  Instance trees                                       */
/* ------------------------------------------------------------------ */

/**
 * All criterion rows of a box: the inline `data.attributes` rows plus any
 * legacy standalone `UserModelAttribute` node still parented to the box.
 */
const criterionRowsOf = (box: UserNode, allNodes: BesserNode[]): UserAttributeRow[] => {
  const inline = Array.isArray(box.data.attributes) ? box.data.attributes : [];
  const standalone = allNodes
    .filter((n) => (n.type as string) === 'UserModelAttribute' && n.parentId === box.id)
    .map((n) => {
      const d = (n.data ?? {}) as Record<string, any>;
      return {
        id: n.id,
        name: typeof d.name === 'string' ? d.name : '',
        attributeType: d.attributeType,
        attributeOperator: d.attributeOperator,
        attributeId: d.attributeId,
        value: d.value,
        personalization: d.personalization,
      } as UserAttributeRow;
    });
  return [...inline, ...standalone];
};

/** Read an instance's attribute values, overlaying stored criteria onto the metamodel attributes. */
const readAttributes = (metaNode: MetaNode, box: UserNode, allNodes: BesserNode[]): AttrValue[] => {
  // Start from the metamodel attributes (defaults), so the form always offers
  // the full set of fields even when only some carry criteria.
  const result: AttrValue[] = metaNode.attributes.map((a) => ({
    attributeId: a.id,
    name: a.name,
    type: a.type,
    enumValues: a.enumValues,
    operator: '==' as Operator,
    value: '',
  }));

  criterionRowsOf(box, allNodes).forEach((row) => {
    if (!row) return;
    // Rows normally carry a bare name with the comparator / value in their
    // own fields; legacy rows embed the whole criterion (`age >= 18`) in
    // `name`. Explicit fields win over anything parsed from the name.
    const parsed = parseCriterion(typeof row.name === 'string' ? row.name : '');
    const operator = row.attributeOperator ? normalizeOperator(row.attributeOperator) : parsed.operator;
    const value = hasValue(row.value) ? String(row.value).trim() : parsed.value;
    const personalization = specOrUndefined(row.personalization);

    // Match to a metamodel attribute by id first, then by name.
    const target =
      (row.attributeId && result.find((r) => r.attributeId === row.attributeId)) ||
      result.find((r) => r.name === parsed.name);

    if (target) {
      target.operator = operator;
      target.value = value;
      if (personalization) target.personalization = personalization;
    } else if (parsed.name) {
      // Criterion not present in the metamodel — keep it so nothing is lost.
      result.push({
        attributeId: row.attributeId,
        name: parsed.name,
        type: row.attributeType,
        operator,
        value,
        ...(personalization ? { personalization } : {}),
      });
    }
  });

  return result;
};

/** Build the `Instance` tree for one profile sub-model by walking its links. */
const buildProfileInstance = (subModel: UMLModel, rootBoxId: string, tree: MetaTree): Instance | null => {
  const rootMeta = tree.root;
  if (!rootMeta) return null;

  const allNodes = subModel.nodes ?? [];
  const boxById: Record<string, UserNode> = {};
  allNodes.filter(isUserNode).forEach((node) => {
    boxById[node.id] = node;
  });

  // Undirected box adjacency within this profile.
  const adjacency: Record<string, string[]> = {};
  (subModel.edges ?? []).forEach((edge) => {
    const s = edge?.source;
    const t = edge?.target;
    if (typeof s !== 'string' || typeof t !== 'string') return;
    if (!boxById[s] || !boxById[t]) return;
    (adjacency[s] ||= []).push(t);
    (adjacency[t] ||= []).push(s);
  });

  const visited = new Set<string>();

  // Unvisited neighbour boxes, looking through hidden grouping containers the
  // tree has flattened away (develop-era canvases store User -> Accessibility
  // -> Disability); `via` is the container a box was reached through.
  const neighbours = (metaNode: MetaNode, boxId: string): Array<{ box: UserNode; via?: string }> => {
    const out: Array<{ box: UserNode; via?: string }> = [];
    (adjacency[boxId] || []).forEach((nid) => {
      const nbBox = boxById[nid];
      if (!nbBox || visited.has(nid)) return;
      const flattened = !metaNode.children.some((c) => c.className === nbBox.data.className);
      if (flattened && isHiddenUserModelContainer(nbBox.data.className)) {
        visited.add(nid);
        neighbours(metaNode, nid).forEach((n) => out.push({ box: n.box, via: n.via ?? nid }));
      } else {
        out.push({ box: nbBox });
      }
    });
    return out;
  };

  // Recursively build an instance from a box, matching linked neighbour boxes to
  // this class's metamodel children by className. `visited` is marked before
  // recursion so an in-profile diamond attaches each shared box to its first
  // parent only (first-parent-wins).
  const build = (metaNode: MetaNode, box: UserNode, via?: string): Instance => {
    visited.add(box.id);
    const personalization = specOrUndefined(box.data.personalization);
    const instance: Instance = {
      key: makeInstanceKey(metaNode.className),
      boxId: box.id,
      className: metaNode.className,
      classId: metaNode.classId,
      icon: metaNode.icon,
      attributes: readAttributes(metaNode, box, allNodes),
      children: {},
      ...(via ? { viaBoxId: via } : {}),
      ...(personalization ? { personalization } : {}),
    };

    // Group not-yet-visited neighbour boxes by class name.
    const neighboursByClass: Record<string, Array<{ box: UserNode; via?: string }>> = {};
    neighbours(metaNode, box.id).forEach((nb) => {
      const cn = nb.box.data.className || nb.box.data.name || '';
      if (!cn) return;
      (neighboursByClass[cn] ||= []).push(nb);
    });

    metaNode.children.forEach((childRef) => {
      const childMeta = tree.byClassName[childRef.className];
      if (!childMeta) return;
      const childBoxes = (neighboursByClass[childRef.className] || []).filter((cb) => !visited.has(cb.box.id));
      if (childBoxes.length === 0) return; // part not present -> disabled

      if (childRef.multiplicity === 'single') {
        instance.children[childRef.className] = [build(childMeta, childBoxes[0].box, childBoxes[0].via)];
      } else {
        instance.children[childRef.className] = childBoxes.map((cb) => build(childMeta, cb.box, cb.via));
      }
    });

    return instance;
  };

  const rootBox = boxById[rootBoxId];
  if (!rootBox) return null;
  return build(rootMeta, rootBox);
};

/**
 * Parse every user profile on a `UserDiagram` into its own `Instance` tree.
 * A profile is a `User` box plus its reachable subgraph ("Users are walls" —
 * see user-profile-graph). Returns [] when there is no `User` box.
 */
export const parseUserDiagramProfiles = (model: UMLModel | null | undefined, tree: MetaTree): Instance[] => {
  if (!tree.root) return [];
  return splitUserDiagramIntoProfiles(toV4(model))
    .map((sub) => buildProfileInstance(sub.model, sub.rootBoxId, tree))
    .filter((instance): instance is Instance => instance !== null);
};

/**
 * Parse the *first* user profile on a model (single-profile view). Falls back
 * to an empty root instance when the diagram has no `User` box.
 */
export const parseUserDiagramModel = (model: UMLModel | null | undefined, tree: MetaTree): Instance | null => {
  const rootMeta = tree.root;
  if (!rootMeta) return null;
  const profiles = parseUserDiagramProfiles(model, tree);
  return profiles[0] ?? createEmptyInstance(rootMeta);
};

/**
 * Compact, order-insensitive signature of an instance tree used to detect
 * whether a reparsed model actually differs from the current form state
 * (so the live-sync listener can avoid redundant re-renders / write loops).
 */
export const instanceSignature = (instance: Instance | null): string => {
  if (!instance) return '';
  const attrs = instance.attributes
    // Keep an attribute if it carries a value OR a personalization spec —
    // otherwise a spec on an unset attribute would be invisible to
    // change-detection and the two views would silently drift.
    .filter(
      (a) =>
        (a.value != null && String(a.value).trim() !== '') ||
        !isPersonalizationSpecEmpty(a.personalization),
    )
    .map((a) => `${a.name}${a.operator}${a.value}#${personalizationSignature(a.personalization)}`)
    .sort()
    .join('|');
  const children = Object.keys(instance.children)
    .sort()
    .map((cn) => `${cn}:[${instance.children[cn].map(instanceSignature).sort().join(',')}]`)
    .join(';');
  return `${instance.className}{${attrs}}(${children})@${personalizationSignature(instance.personalization)}`;
};
