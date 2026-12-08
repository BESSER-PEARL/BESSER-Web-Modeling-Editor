/**
 * Split a v4 `UserDiagram` model into its **user profiles**: one per `User` box, with every box reachable from it
 * through links, where **Users are walls** (traversal never crosses another `User` box, so a box linked to two Users
 * belongs to both profiles). Also holds the box and row readers the other profile helpers in
 * `user-profile-graph.ts` share. Split out of `user-profile-graph.ts`, which re-exports the public names.
 */

import type { BesserEdge, BesserNode, UMLModel } from '@besser/wme';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Root class name of the user metamodel — the element that heads a profile. */
export const ROOT_CLASS_NAME = 'User';
/** Identity attribute on the root `User` element that names the profile. */
export const USER_NAME_ATTRIBUTE = 'name';
/** Node type of a profile box. */
export const USER_NODE_TYPE = 'UserModelName';

export interface ProfileSubModel {
  /** Id of the root `User` box this profile is built from. */
  rootBoxId: string;
  /** Profile name from the root User's `name` attribute; '' when unset. */
  name: string;
  /** Self-contained `UserDiagram` model for just this profile's subgraph. */
  model: UMLModel;
}

export const isBox = (node: any): boolean => node?.type === USER_NODE_TYPE;

export const rowsOf = (box: any): any[] => (Array.isArray(box?.data?.attributes) ? box.data.attributes : []);

/**
 * Return `name` if unused, else the next free `<base><n>` (incrementing a
 * trailing number, or appending `_2`, `_3`, … when there isn't one). Mirrors the
 * editor's create-time uniquifier so an already-saved model with duplicate box
 * names still exports a valid (unique-named) object model to the backend.
 */
export const uniqueBoxName = (name: string, taken: Set<string>): string => {
  if (!taken.has(name)) return name;
  const match = name.match(/^(.*?)(\d+)$/);
  const base = match ? match[1] : `${name}_`;
  let n = match ? parseInt(match[2], 10) + 1 : 2;
  let candidate = `${base}${n}`;
  while (taken.has(candidate)) candidate = `${base}${++n}`;
  return candidate;
};

/** Copy of a box with a new `data.name`. */
export const renamed = (box: any, name: string): any => ({ ...box, data: { ...box.data, name } });

/** Undirected box adjacency over the model's edges. */
export const boxAdjacency = (boxById: Record<string, any>, edges: any[]): Record<string, Set<string>> => {
  const adjacency: Record<string, Set<string>> = {};
  edges.forEach((edge: any) => {
    const s = edge?.source;
    const t = edge?.target;
    if (typeof s === 'string' && typeof t === 'string' && boxById[s] && boxById[t]) {
      (adjacency[s] ||= new Set()).add(t);
      (adjacency[t] ||= new Set()).add(s);
    }
  });
  return adjacency;
};

/** Split a criterion like `age >= 18` into its name and value (a bare `age` has no value). */
export const parseCriterion = (raw: string): { name: string; value: string } => {
  const match = String(raw).match(/^(.*?)(?:<=|>=|==|=|<|>)(.*)$/);
  return { name: (match ? match[1] : raw).trim(), value: (match ? match[2] : '').trim() };
};

/**
 * Read the value of the named criterion from a row: rows carry a bare `name`
 * with the value in `value`; legacy rows embed it (`name = Alice`) in `name`.
 * Returns null when the row is another attribute.
 */
export const rowValue = (row: any, attributeName: string): string | null => {
  const parsed = parseCriterion(typeof row?.name === 'string' ? row.name : '');
  if (parsed.name !== attributeName) return null;
  const value = row?.value;
  return value !== undefined && value !== null && String(value).trim() !== '' ? String(value).trim() : parsed.value;
};

/**
 * Read the profile name carried by a `User` box's `name` row. Returns '' when
 * the row is unset/absent — the live source of truth for the profile name
 * (canvas/form edits update this row). `nodes` adds legacy standalone
 * `UserModelAttribute` nodes parented to the box.
 */
export const readUserBoxName = (box: any, nodes: any[] = []): string => {
  const legacy = nodes
    .filter((n) => n?.type === 'UserModelAttribute' && n.parentId === box?.id)
    .map((n) => ({ ...(n.data || {}), id: n.id }));
  for (const row of [...rowsOf(box), ...legacy]) {
    const value = rowValue(row, USER_NAME_ATTRIBUTE);
    if (value !== null) return value;
  }
  return '';
};

/**
 * Split a `UserDiagram` model into one `ProfileSubModel` per `User` box, using
 * "Users are walls" reachability (see file header). Returns [] when there is no
 * `User` box or the model is not v4.
 */
export const splitUserDiagramIntoProfiles = (model: UMLModel | null | undefined): ProfileSubModel[] => {
  const nodes: BesserNode[] = Array.isArray((model as any)?.nodes) ? (model as any).nodes : [];
  const edges: BesserEdge[] = Array.isArray((model as any)?.edges) ? (model as any).edges : [];

  const boxes = nodes.filter(isBox);
  const boxById: Record<string, any> = {};
  boxes.forEach((box) => {
    boxById[box.id] = box;
  });

  const isUserBox = (box: any): boolean => box?.data?.className === ROOT_CLASS_NAME;
  const adjacency = boxAdjacency(boxById, edges);

  const buildSubModel = (rootBox: any): ProfileSubModel => {
    // BFS from the root. Include the root; for each neighbour, skip-and-don't-
    // expand any *other* User box (a wall); include + expand every non-User box.
    const memberBoxIds = new Set<string>([rootBox.id]);
    const queue: string[] = [rootBox.id];
    while (queue.length) {
      const current = queue.shift()!;
      const neighbours = adjacency[current] ? Array.from(adjacency[current]) : [];
      for (const nb of neighbours) {
        if (memberBoxIds.has(nb)) continue;
        const nbBox = boxById[nb];
        if (!nbBox || isUserBox(nbBox)) continue; // wall: another User
        memberBoxIds.add(nb);
        queue.push(nb);
      }
    }

    // Member boxes (in model order), their legacy child nodes, and the edges
    // whose both ends are members. Box names must be unique within the emitted
    // object model (the backend rejects duplicate object names), so clashes left
    // by an older build are de-duplicated here on cloned boxes.
    const takenNames = new Set<string>();
    const subNodes: any[] = [];
    nodes.forEach((node: any) => {
      if (memberBoxIds.has(node.id)) {
        const name = node.data?.name;
        if (typeof name !== 'string') {
          subNodes.push(node);
          return;
        }
        const resolved = uniqueBoxName(name, takenNames);
        takenNames.add(resolved);
        subNodes.push(resolved !== name ? renamed(node, resolved) : node);
      } else if (node.parentId && memberBoxIds.has(node.parentId)) {
        subNodes.push(node);
      }
    });

    const subEdges = edges.filter((e) => memberBoxIds.has(e.source) && memberBoxIds.has(e.target));

    const subModel = {
      version: (model as any)?.version ?? '4.0.0',
      id: (model as any)?.id ?? '',
      title: (model as any)?.title ?? '',
      type: 'UserDiagram',
      nodes: subNodes,
      edges: subEdges,
      assessments: {},
    } as unknown as UMLModel;

    return {
      rootBoxId: rootBox.id,
      name: readUserBoxName(rootBox, nodes),
      model: subModel,
    };
  };

  return boxes.filter(isUserBox).map(buildSubModel);
};

/**
 * Give every entry a unique, non-empty `name`. Empty names fall back to
 * `user_<n>`; duplicates get a ` (2)`, ` (3)`, … suffix. Used by the mapping
 * builders so each personalization entry is addressable by a distinct name.
 */
export const uniquifyNames = <T extends { name: string }>(entries: T[]): T[] => {
  const used = new Set<string>();
  return entries.map((entry, index) => {
    const base = (entry.name || '').trim() || `user_${index + 1}`;
    let candidate = base;
    let n = 2;
    while (used.has(candidate)) candidate = `${base} (${n++})`;
    used.add(candidate);
    return { ...entry, name: candidate };
  });
};
