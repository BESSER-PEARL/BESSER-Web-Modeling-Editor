/**
 * Who last made each element of an imported class diagram: the source (as the import left it) or the user.
 * The editor's diagram is compared with the copy the import kept; layout (positions, sizes, routes) and the
 * defaults the editor adds are not changes. The ids are the ones the import derives from the source (`db:table:order`), so they match one to one.
 */

export type ElementOrigin = 'source' | 'manual';

/** Keys that only place things on the canvas (the backend's merge ignores the same ones). */
const LAYOUT_KEYS = new Set([
  'bounds', 'position', 'measured', 'width', 'height', 'path', 'direction',
  'exportedAt', 'lastUpdate', 'updatedAt', 'lastModified',
  // React Flow's own state and routing on a node or an edge (v4 shape).
  'selected', 'dragging', 'resizing', 'positionAbsolute', 'zIndex', 'sourceHandle', 'targetHandle', 'points',
]);

/**
 * Whether `current` still says what the import said. Only what the import recorded counts: the editor fills in
 * defaults of its own on every element it opens (`code: ""`, `visibility: "public"`, `stereotype: "enumeration"`)
 * and these are not edits. A value the import left empty (null) claims nothing either.
 */
/** The editor drops this stereotype from an enumeration when it opens it: its type already says so. */
const ENUMERATION_STEREOTYPE = 'enumeration';

const holds = (imported: unknown, current: unknown): boolean => {
  if (imported === null || imported === undefined) return true;
  if (Array.isArray(imported)) {
    return Array.isArray(current) && imported.length === current.length && imported.every((item, at) => holds(item, current[at]));
  }
  if (typeof imported === 'object') {
    const now = (current ?? {}) as Record<string, unknown>;
    return Object.entries(imported as Record<string, unknown>)
      .filter(([key, value]) => !LAYOUT_KEYS.has(key) && !(key === 'stereotype' && value === ENUMERATION_STEREOTYPE))
      .every(([key, value]) => holds(value, now[key]));
  }
  return imported === current;
};

/** The origin of a lineage row that is a model element, if the project records one. */
export const elementOriginOf = (
  row: { subject: { kind: string; artifact?: { type?: string; elementId?: string } } },
  origins?: Map<string, ElementOrigin>,
): ElementOrigin | undefined => {
  const artifact = row.subject.kind === 'artifact' ? row.subject.artifact : undefined;
  return artifact?.type === 'ModelArtifact' && artifact.elementId ? origins?.get(artifact.elementId) : undefined;
};

/** The rows of a v4 class node that are elements of their own: its attributes and methods (or an enumeration's literals). */
const MEMBER_KEYS = ['attributes', 'methods'] as const;

/**
 * A v4 node holds its members in its data. Each member is an element of its own, so an edited attribute is the
 * attribute's change and not the class's; the node keeps the ids of its members (one added or removed is its change).
 */
const addWithMembers = (byId: Map<string, unknown>, node: { id?: string; data?: Record<string, unknown> }) => {
  const data = node.data;
  if (!data || !MEMBER_KEYS.some((key) => Array.isArray(data[key]))) {
    byId.set(node.id as string, node);
    return;
  }
  const own: Record<string, unknown> = { ...data };
  for (const key of MEMBER_KEYS) {
    const rows = data[key];
    if (!Array.isArray(rows)) continue;
    own[key] = rows.map((row: { id?: string }) => row?.id ?? row);
    for (const row of rows as { id?: string }[]) if (typeof row?.id === 'string') byId.set(row.id, row);
  }
  byId.set(node.id as string, { ...node, data: own });
};

/** The elements of a diagram by id: the v4 `nodes` and `edges` (arrays), or the v3 `elements` and `relationships` (records). */
const elementsById = (diagram: Record<string, unknown>): Map<string, unknown> => {
  const byId = new Map<string, unknown>();
  for (const section of ['nodes', 'edges'] as const) {
    const items = diagram[section];
    if (Array.isArray(items)) {
      for (const item of items as { id?: string }[]) if (typeof item?.id === 'string') addWithMembers(byId, item);
    }
  }
  for (const section of ['elements', 'relationships'] as const) {
    const items = diagram[section];
    if (items && typeof items === 'object' && !Array.isArray(items)) {
      for (const [id, item] of Object.entries(items as Record<string, unknown>)) byId.set(id, item);
    }
  }
  return byId;
};

/** `source` for an element left as the import made it, `manual` for one the user added or edited. */
export const elementOrigins = (
  base: Record<string, unknown> | undefined,
  current: Record<string, unknown> | undefined,
): Map<string, ElementOrigin> => {
  const origins = new Map<string, ElementOrigin>();
  if (!base || !current) return origins;
  const before = elementsById(base);
  for (const [id, element] of elementsById(current)) {
    origins.set(id, before.has(id) && holds(before.get(id), element) ? 'source' : 'manual');
  }
  return origins;
};
