/**
 * Split a `UserDiagram` model into its **user profiles**: one per `User` box, with every element reachable
 * from it through links, where **Users are walls** (traversal never crosses another `User` box, so a box
 * linked to two Users belongs to both profiles). See `user-profile-graph.ts` for the other profile helpers.
 */

import type { UMLModel } from '@besser/wme';
import { isV4UserModel, fromProfileView, toProfileView } from './userProfileView';

/** Root class name of the user metamodel — the element that heads a profile. */
const ROOT_CLASS_NAME = 'User';
/** Identity attribute on the root `User` element that names the profile. */
const USER_NAME_ATTRIBUTE = 'name';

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

export interface ProfileSubModel {
  /** Id of the root `User` box this profile is built from. */
  rootBoxId: string;
  /** Profile name from the root User's `name` attribute; '' when unset. */
  name: string;
  /** Self-contained `UserDiagram` model for just this profile's subgraph. */
  model: UMLModel;
}

/** Read the value of a named criterion (`name = Alice`) from a raw criterion string. */
export const criterionValue = (raw: string, attributeName: string): string | null => {
  const match = String(raw).match(/^(.*?)(?:<=|>=|==|=|<|>)(.*)$/);
  const name = (match ? match[1] : raw).trim();
  if (name !== attributeName) return null;
  return (match ? match[2] : '').trim();
};

/**
 * Read the profile name carried by a `User` box's own sibling `name`
 * `UserModelAttribute`. Returns '' when the attribute is unset/absent — the
 * live source of truth for the profile name (canvas/form edits update this row).
 */
export const readUserBoxName = (box: any, elements: Record<string, any>): string => {
  const attrIds: string[] = Array.isArray(box?.attributes) ? box.attributes : [];
  for (const id of attrIds) {
    const el = elements[id];
    if (el?.type !== 'UserModelAttribute') continue;
    const value = criterionValue(el.name ?? '', USER_NAME_ATTRIBUTE);
    if (value !== null) return value;
  }
  return '';
};

/**
 * Split a `UserDiagram` model into one `ProfileSubModel` per `User` box, using
 * "Users are walls" reachability (see file header). Returns [] when there is no
 * `User` box.
 */
const splitUserDiagramIntoProfilesView = (model: UMLModel | null | undefined): ProfileSubModel[] => {
  const elements = ((model as any)?.elements || {}) as Record<string, any>;
  const relationships = ((model as any)?.relationships || {}) as Record<string, any>;

  const boxes = Object.values(elements).filter((el: any) => el?.type === 'UserModelName');
  const boxById: Record<string, any> = {};
  boxes.forEach((box: any) => {
    boxById[box.id] = box;
  });

  const isUserBox = (box: any): boolean => box?.className === ROOT_CLASS_NAME;

  // Undirected adjacency between boxes (attributes hang off `box.attributes`,
  // not relationships, so only box↔box links matter here).
  const adjacency: Record<string, Set<string>> = {};
  const addEdge = (a: string, b: string) => {
    if (!boxById[a] || !boxById[b]) return;
    (adjacency[a] ||= new Set()).add(b);
    (adjacency[b] ||= new Set()).add(a);
  };
  Object.values(relationships).forEach((rel: any) => {
    const s = rel?.source?.element;
    const t = rel?.target?.element;
    if (typeof s === 'string' && typeof t === 'string') addEdge(s, t);
  });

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

    // Assemble a self-contained model: member boxes + their attribute/icon
    // children, plus the links whose both endpoints are members.
    // Box display names must be unique within the emitted object model (the
    // backend rejects duplicate object names). Newly-drawn boxes already get a
    // unique name at create time, but a model saved before that fix can still
    // hold collisions — de-dup here on the way out, cloning any box we rename so
    // the shared canvas model is never mutated.
    const takenNames = new Set<string>();
    const subElements: Record<string, any> = {};
    memberBoxIds.forEach((boxId) => {
      const box = boxById[boxId];
      if (!box) return;
      const resolved = typeof box.name === 'string' ? uniqueBoxName(box.name, takenNames) : box.name;
      if (typeof resolved === 'string') takenNames.add(resolved);
      subElements[boxId] = resolved !== box.name ? { ...box, name: resolved } : box;
      const attrIds: string[] = Array.isArray(box.attributes) ? box.attributes : [];
      attrIds.forEach((aid) => {
        if (elements[aid]) subElements[aid] = elements[aid];
      });
      if (box.icon && elements[box.icon]) subElements[box.icon] = elements[box.icon];
    });

    const subRelationships: Record<string, any> = {};
    Object.entries(relationships).forEach(([rid, rel]: [string, any]) => {
      const s = rel?.source?.element;
      const t = rel?.target?.element;
      if (memberBoxIds.has(s) && memberBoxIds.has(t)) subRelationships[rid] = rel;
    });

    const subModel = {
      version: (model as any)?.version ?? '3.0.0',
      type: 'UserDiagram',
      size: (model as any)?.size ?? { width: 1400, height: 740 },
      elements: subElements,
      relationships: subRelationships,
      interactive: { elements: {}, relationships: {} },
      assessments: {},
    } as unknown as UMLModel;

    return {
      rootBoxId: rootBox.id,
      name: readUserBoxName(rootBox, elements),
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

/** Split a `UserDiagram` (either form) into its profiles; each sub-model has the input's form. */
export const splitUserDiagramIntoProfiles = (model: UMLModel | null | undefined): ProfileSubModel[] => {
  if (!isV4UserModel(model)) return splitUserDiagramIntoProfilesView(model);
  return splitUserDiagramIntoProfilesView(toProfileView(model)).map((profile) => ({
    ...profile,
    model: fromProfileView(profile.model),
  }));
};
