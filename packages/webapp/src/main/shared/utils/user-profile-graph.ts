/**
 * Split a v4 `UserDiagram` model into its constituent **user profiles**.
 *
 * A single canvas can hold several profiles. A profile is a `User` box (a
 * `UserModelName` node whose `data.className` is `User`) plus every box
 * reachable from it through links — with one rule: **Users are walls**.
 * Traversal never crosses another `User` box, so a box linked to two different
 * Users (e.g. a shared "french" `Culture`) belongs to *both* profiles without
 * being duplicated. Each root's reachability is computed independently, which
 * is exactly what makes shared boxes land in every profile that links to them.
 *
 * The per-profile `model` this returns is a self-contained v4 `UserDiagram`
 * (its member boxes, any legacy child nodes parented to them, and the edges
 * among member boxes). It is the same envelope `buildUserDiagramModel`
 * produces, so downstream aggregation / generation / deploy consume it
 * unchanged — each personalization-mapping entry ships a whole `user_profile`
 * model, so shipping a per-profile sub-model needs no backend contract change.
 *
 * NOTE: this lives in `shared/` because the form, generation, and deploy all
 * consume it. It must not import from any feature (keeps the layering clean),
 * so it carries its own tiny criterion parser rather than reusing the form's.
 */

import type { BesserEdge, BesserNode, UMLModel } from '@besser/wme';
import { isHiddenUserModelContainer, userMetaModel } from '@besser/wme';
import {
  ROOT_CLASS_NAME,
  USER_NAME_ATTRIBUTE,
  USER_NODE_TYPE,
  boxAdjacency,
  isBox,
  parseCriterion,
  renamed,
  rowValue,
  rowsOf,
  splitUserDiagramIntoProfiles,
  uniqueBoxName,
} from './user-profile-split';

// Splitting a diagram into its profiles lives in `user-profile-split.ts`; re-exported for existing callers.
export { readUserBoxName, splitUserDiagramIntoProfiles, uniquifyNames } from './user-profile-split';
export type { ProfileSubModel } from './user-profile-split';

/** Edge type the editor and the form draw between a container box and a part. */
const USER_LINK_TYPE = 'UserModelLink';
/** Link types between profile boxes (v3 canvases migrate their links as `ObjectLink`). */
const LINK_TYPES = new Set([USER_LINK_TYPE, 'ObjectLink']);

/* eslint-disable @typescript-eslint/no-explicit-any */

const isUserDiagram = (model: any): boolean => !!model && model.type === 'UserDiagram' && Array.isArray(model.nodes);

/**
 * Return a copy of a `UserDiagram` model in which every `UserModelName` box has
 * a **diagram-wide-unique** `data.name`. The backend converts a UserDiagram to a
 * B-UML object model and rejects duplicate object names; palette drops all
 * carry a fixed `<class>_1` name, so a canvas saved before create-time
 * uniquification can hold clashes like two `user_1` boxes.
 *
 * Pure: the input model is never mutated, and any box whose name is unchanged
 * keeps its original object reference. Non-UserDiagram models pass through
 * untouched, so callers can apply this unconditionally before sending.
 */
export const uniquifyUserModelNames = (model: any): any => {
  if (!isUserDiagram(model)) return model;

  const taken = new Set<string>();
  let changed = false;
  const nodes = (model.nodes as any[]).map((node) => {
    if (!isBox(node) || typeof node.data?.name !== 'string') return node;
    const resolved = uniqueBoxName(node.data.name, taken);
    taken.add(resolved);
    if (resolved === node.data.name) return node;
    changed = true;
    return renamed(node, resolved);
  });

  return changed ? { ...model, nodes } : model;
};

/* ------------------------------------------------------------------ */
/*  Metamodel-aware singleton merge (backend payload only)             */
/* ------------------------------------------------------------------ */

type Multiplicity = 'single' | 'multiple';

const isContainerMult = (m?: string): boolean => typeof m === 'string' && m.trim().startsWith('1');
const isManyMult = (m?: string): boolean => typeof m === 'string' && m.trim().endsWith('*');

/** Class names by id from the bundled (v3-shaped) user metamodel. */
const metaClassNames = (): Record<string, string> => {
  const els: Record<string, any> = (userMetaModel as any)?.elements || {};
  const nameById: Record<string, string> = {};
  for (const [id, el] of Object.entries(els) as [string, any][]) {
    if ((el?.type === 'Class' || el?.type === 'AbstractClass') && typeof el.name === 'string') {
      nameById[id] = el.name;
    }
  }
  return nameById;
};

/** Every containment of the metamodel as `{ parent, child, childMult }`. */
const metaContainments = (): Array<{ parent: string; child: string; childMult?: string }> => {
  const nameById = metaClassNames();
  const rels: Record<string, any> = (userMetaModel as any)?.relationships || {};
  const out: Array<{ parent: string; child: string; childMult?: string }> = [];
  for (const rel of Object.values(rels) as any[]) {
    if (!rel || rel.type === 'ClassInheritance' || rel.type === 'ClassRealization') continue;
    const sn = nameById[rel.source?.element];
    const tn = nameById[rel.target?.element];
    if (!sn || !tn) continue;
    const sm = rel.source?.multiplicity;
    const tm = rel.target?.multiplicity;
    let entry: { parent: string; child: string; childMult?: string };
    if (isContainerMult(sm) && !isContainerMult(tm)) entry = { parent: sn, child: tn, childMult: tm };
    else if (isContainerMult(tm) && !isContainerMult(sm)) entry = { parent: tn, child: sn, childMult: sm };
    else entry = { parent: sn, child: tn, childMult: tm };
    if (entry.parent !== entry.child) out.push(entry);
  }
  return out;
};

let _containment: Map<string, Map<string, Multiplicity>> | null = null;

/**
 * Build (once) the containment multiplicity map from the bundled user metamodel:
 * `parentClassName -> childClassName -> 'single' | 'multiple'`. The container
 * end is the one whose multiplicity starts with `1`; the child is `multiple`
 * when its multiplicity ends with `*`. If a (parent, child) pair is ever
 * declared repeatable, it stays `multiple` (never fuse a repeatable). Mirrors
 * the rule in the form's `buildMetamodelTree`.
 */
const getContainmentMap = (): Map<string, Map<string, Multiplicity>> => {
  if (_containment) return _containment;
  const map = new Map<string, Map<string, Multiplicity>>();
  metaContainments().forEach(({ parent, child, childMult }) => {
    const inner = map.get(parent) ?? new Map<string, Multiplicity>();
    const mult: Multiplicity = isManyMult(childMult) ? 'multiple' : 'single';
    inner.set(child, inner.get(child) === 'multiple' ? 'multiple' : mult);
    map.set(parent, inner);
  });
  // Flatten hidden containers to match the canvas topology (re-nested for the
  // backend later by reinjectHiddenContainers).
  flattenContainmentMap(map);
  _containment = map;
  return map;
};

/**
 * Replace hidden-container children in the containment map with the container's
 * own children (recursively), mirroring `metamodel-tree`'s tree flatten so both
 * derivations agree. Mutates `map` in place; `visiting` guards container cycles.
 */
const flattenContainmentMap = (map: Map<string, Map<string, Multiplicity>>): void => {
  const resolve = (parent: string, visiting: Set<string>): Map<string, Multiplicity> => {
    const out = new Map<string, Multiplicity>();
    const inner = map.get(parent);
    if (!inner) return out;
    inner.forEach((mult, child) => {
      if (isHiddenUserModelContainer(child)) {
        if (visiting.has(child)) return; // cyclic
        visiting.add(child);
        resolve(child, visiting).forEach((m, gc) => {
          out.set(gc, out.get(gc) === 'multiple' ? 'multiple' : m);
        });
        visiting.delete(child);
      } else {
        out.set(child, out.get(child) === 'multiple' ? 'multiple' : mult);
      }
    });
    return out;
  };

  const flattened = new Map<string, Map<string, Multiplicity>>();
  for (const parent of map.keys()) {
    flattened.set(parent, resolve(parent, new Set<string>([parent])));
  }
  for (const [parent, inner] of flattened) {
    map.set(parent, inner);
  }
};

/**
 * Fuse same-class sibling boxes that the metamodel caps at **one per parent**
 * into a single object, for the backend payload only.
 *
 * The attribute-granular palette drops each design attribute (age, nationality,
 * gender) as its **own** `Personal_Information` box carrying a single criterion.
 * That is deliberate on the canvas (each is an editable icon), but the backend
 * turns every box into an object, so one User linked to `age` + `nationality`
 * would yield two `Personal_Information` objects. This merges those boxes:
 * within each profile, boxes of the same class sharing a parent are fused
 * (rows + icon + box-level personalization folded onto the first) **only when
 * that (parentClass, childClass) is a `single` containment**. Repeatable
 * children (`Skill`, `Disability`, `Language` at `0..*`) stay distinct.
 *
 * Pure: the input model is never mutated; returns the same reference when there
 * is nothing to merge.
 */
export const mergeSingletonBoxes = (model: any): any => {
  if (!isUserDiagram(model)) return model;

  const containment = getContainmentMap();
  const nodes: any[] = model.nodes;
  const edges: any[] = model.edges || [];

  const boxById: Record<string, any> = {};
  nodes.forEach((node) => {
    if (isBox(node)) boxById[node.id] = node;
  });

  const isUser = (b: any): boolean => b?.data?.className === ROOT_CLASS_NAME;
  const adjacency = boxAdjacency(boxById, edges);

  // Assign a parent to every non-User box via BFS from each User (walls = other
  // Users), so we can group a box's children by class under it.
  const parentOf: Record<string, string> = {};
  Object.values(boxById)
    .filter(isUser)
    .forEach((root: any) => {
      const queue: string[] = [root.id];
      const seen = new Set<string>([root.id]);
      while (queue.length) {
        const cur = queue.shift()!;
        (adjacency[cur] ? Array.from(adjacency[cur]) : []).forEach((nb) => {
          if (seen.has(nb)) return;
          const nbBox = boxById[nb];
          if (!nbBox || isUser(nbBox)) return; // wall
          seen.add(nb);
          if (parentOf[nb] === undefined) parentOf[nb] = cur;
          queue.push(nb);
        });
      }
    });

  // Group children by (parent, className); a group of ≥2 of a `single` child
  // class is fused into its first box.
  const childrenByParent: Record<string, Record<string, string[]>> = {};
  Object.entries(parentOf).forEach(([boxId, pid]) => {
    const cn = boxById[boxId]?.data?.className;
    if (!cn) return;
    childrenByParent[pid] ||= {};
    (childrenByParent[pid][cn] ||= []).push(boxId);
  });

  const mergeInto: Record<string, string> = {}; // merged box id -> surviving target id
  Object.entries(childrenByParent).forEach(([pid, byClass]) => {
    const parentClass = boxById[pid]?.data?.className;
    const inner = parentClass ? containment.get(parentClass) : undefined;
    Object.entries(byClass).forEach(([cn, ids]) => {
      if (ids.length < 2) return;
      if (inner?.get(cn) !== 'single') return; // only fuse capped-at-one children
      const [target, ...rest] = ids;
      rest.forEach((r) => (mergeInto[r] = target));
    });
  });

  if (Object.keys(mergeInto).length === 0) return model;

  // Same notion of "set" and "equal" as collectPersonalizationConflicts, so a
  // value the validator accepts never throws here; different values are caught
  // (with a localized message) by the validator before this runs.
  const isUnset = (v: any, field: string): boolean =>
    v === undefined ||
    v === null ||
    (field.startsWith('gui.presentation.') && (v === '' || v === 'original')) ||
    (field === 'presentation.color' && v === '');
  const normalize = (v: any): string => (Array.isArray(v) ? [...v].sort().join(',') : String(v));
  const mergeSpecs = (left: any, right: any, path = ''): any => {
    if (!right || typeof right !== 'object' || Array.isArray(right)) return left;
    const result = { ...(left || {}) };
    for (const [key, value] of Object.entries(right)) {
      const field = path ? `${path}.${key}` : key;
      if (isUnset(value, field)) continue;
      const previous = result[key];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        result[key] = mergeSpecs(previous, value, field);
      } else if (isUnset(previous, field)) {
        result[key] = value;
      } else if (normalize(previous) !== normalize(value)) {
        throw new Error(`Personalization field "${field}" is set to different values on multiple boxes.`);
      }
    }
    return result;
  };

  // Clone each target box so its rows can grow without mutating the input.
  const targets: Record<string, any> = {};
  Object.values(mergeInto).forEach((tid) => {
    if (!targets[tid] && boxById[tid]) {
      targets[tid] = { ...boxById[tid], data: { ...boxById[tid].data, attributes: [...rowsOf(boxById[tid])] } };
    }
  });

  // Fold each merged box's rows / icon / box-personalization onto its target.
  Object.entries(mergeInto).forEach(([mid, target]) => {
    const mBox = boxById[mid];
    const tBox = targets[target];
    if (!tBox) return;
    tBox.data.attributes.push(...rowsOf(mBox));
    if (!tBox.data.icon && mBox.data?.icon) tBox.data.icon = mBox.data.icon;
    if (mBox.data?.personalization) {
      tBox.data.personalization = mergeSpecs(tBox.data.personalization, mBox.data.personalization);
    }
  });

  const newNodes = nodes
    .filter((node) => !(isBox(node) && mergeInto[node.id]))
    .map((node) => {
      if (targets[node.id]) return targets[node.id];
      // Legacy child nodes (standalone rows / icons) follow their box.
      if (node.parentId && mergeInto[node.parentId]) return { ...node, parentId: mergeInto[node.parentId] };
      return node;
    });

  // Rewire edges: redirect endpoints off merged boxes onto their target, then
  // drop self-links and duplicate box↔box links the merge produced.
  const seenPairs = new Set<string>();
  const newEdges: any[] = [];
  edges.forEach((edge: any) => {
    const s0 = edge?.source;
    const t0 = edge?.target;
    if (typeof s0 !== 'string' || typeof t0 !== 'string') {
      newEdges.push(edge);
      return;
    }
    const s = mergeInto[s0] ?? s0;
    const t = mergeInto[t0] ?? t0;
    if (s === t) return; // collapsed to a self-link
    if (boxById[s] && boxById[t]) {
      const key = s < t ? `${s}|${t}` : `${t}|${s}`;
      if (seenPairs.has(key)) return; // duplicate parent↔target link
      seenPairs.add(key);
    }
    newEdges.push(s === s0 && t === t0 ? edge : { ...edge, source: s, target: t });
  });

  return { ...model, nodes: newNodes, edges: newEdges };
};

/* ------------------------------------------------------------------ */
/*  Hidden-container re-injection (backend payload only)               */
/* ------------------------------------------------------------------ */

interface ContainerRoute {
  containerClass: string;
  containerClassId: string;
}

let _routes: Map<string, Map<string, ContainerRoute>> | null = null;

/**
 * Build (once) the re-nesting routes from the bundled user metamodel:
 * `parentClassName -> childClassName -> { containerClass, containerClassId }`.
 * For each hidden grouping container `C` (see the library's `hidden-containers`)
 * with a metamodel-parent `P` and metamodel-children `{X}`, `route[P][X] = C`.
 * This is the inverse of the canvas/tree flatten: the canvas draws `P → X`
 * directly, and on the way to the backend we re-insert `C` so the transmitted
 * B-UML model reads `P → C → X`, matching the original metamodel.
 */
export const getContainerRoutes = (): Map<string, Map<string, ContainerRoute>> => {
  if (_routes) return _routes;
  const routes = new Map<string, Map<string, ContainerRoute>>();
  const nameById = metaClassNames();
  const idByName: Record<string, string> = {};
  Object.entries(nameById).forEach(([id, name]) => {
    idByName[name] = id;
  });

  // Raw (unflattened) containment.
  const childrenOf = new Map<string, Set<string>>();
  const parentsOf = new Map<string, Set<string>>();
  metaContainments().forEach(({ parent, child }) => {
    (childrenOf.get(parent) ?? childrenOf.set(parent, new Set()).get(parent)!).add(child);
    (parentsOf.get(child) ?? parentsOf.set(child, new Set()).get(child)!).add(parent);
  });

  // For each hidden container, route each of its children up to its parent(s).
  for (const containerClass of Object.keys(idByName)) {
    if (!isHiddenUserModelContainer(containerClass)) continue;
    const containerClassId = idByName[containerClass];
    const parents = parentsOf.get(containerClass) ?? new Set<string>();
    const children = childrenOf.get(containerClass) ?? new Set<string>();
    parents.forEach((parent) => {
      const inner = routes.get(parent) ?? routes.set(parent, new Map()).get(parent)!;
      children.forEach((child) => inner.set(child, { containerClass, containerClassId }));
    });
  }

  _routes = routes;
  return routes;
};

/** Lower-case the first letter, matching the editor's `class_n` box-name style. */
const lowerFirst = (s: string): string => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** A plain profile link between two boxes; the editor routes it (no points). */
export const makeUserModelLink = (id: string, parentBoxId: string, childBoxId: string): BesserEdge => ({
  id,
  type: USER_LINK_TYPE as BesserEdge['type'],
  source: parentBoxId,
  target: childBoxId,
  sourceHandle: 'right',
  targetHandle: 'left',
  data: { label: '', isManuallyLayouted: false, points: [] },
});

/**
 * Re-insert hidden grouping containers into a (per-profile) `UserDiagram` so the
 * backend receives the original metamodel nesting. The canvas connects e.g.
 * `User → Disability` and `User → Skill` directly (containers suppressed); this
 * rewrites those links to `User → Accessibility → Disability` and
 * `User → Competence → Skill`, creating **one** container box per
 * `(parent box, container class)` that all its children share.
 *
 * Pure: returns the same reference when there is nothing to re-nest. Links whose
 * endpoint classes match no route pass through untouched. Container box names
 * are left for the final {@link uniquifyUserModelNames} pass to make unique.
 */
export const reinjectHiddenContainers = (model: any): any => {
  if (!isUserDiagram(model)) return model;
  const routes = getContainerRoutes();
  if (routes.size === 0) return model;

  const boxById: Record<string, any> = {};
  (model.nodes as any[]).forEach((node) => {
    if (isBox(node)) boxById[node.id] = node;
  });

  const newNodes: any[] = [...model.nodes];
  const newEdges: any[] = [];
  const containerBoxByKey = new Map<string, string>(); // `${parentBoxId}::${containerClass}` -> boxId
  let seq = 0;
  const genId = (p: string) => `reinject_${p}_${seq++}`;

  const ensureContainer = (parentBoxId: string, route: ContainerRoute): string => {
    const key = `${parentBoxId}::${route.containerClass}`;
    const existing = containerBoxByKey.get(key);
    if (existing) return existing;
    const boxId = genId('name');
    newNodes.push({
      id: boxId,
      type: USER_NODE_TYPE,
      position: { x: 0, y: 0 },
      width: 200,
      height: 50,
      measured: { width: 200, height: 50 },
      data: {
        name: `${lowerFirst(route.containerClass)}_1`,
        attributes: [],
        methods: [],
        className: route.containerClass,
        classId: route.containerClassId,
      },
    });
    containerBoxByKey.set(key, boxId);
    newEdges.push(makeUserModelLink(genId('link'), parentBoxId, boxId));
    return boxId;
  };

  ((model.edges as any[]) || []).forEach((edge: any) => {
    const a = edge?.source;
    const b = edge?.target;
    if (!LINK_TYPES.has(edge?.type) || !boxById[a] || !boxById[b]) {
      newEdges.push(edge);
      return;
    }
    const cnA = boxById[a].data?.className;
    const cnB = boxById[b].data?.className;
    const routeAB = cnA && cnB ? routes.get(cnA)?.get(cnB) : undefined;
    const routeBA = cnA && cnB ? routes.get(cnB)?.get(cnA) : undefined;
    // parent is the endpoint whose class contains the other via a hidden container.
    const match = routeAB
      ? { parent: a, child: b, route: routeAB }
      : routeBA
        ? { parent: b, child: a, route: routeBA }
        : null;
    if (!match) {
      newEdges.push(edge);
      return;
    }
    const containerId = ensureContainer(match.parent, match.route);
    // Re-point this link to container → child (keep its other fields).
    newEdges.push({ ...edge, source: containerId, target: match.child });
  });

  if (containerBoxByKey.size === 0) return model;
  return { ...model, nodes: newNodes, edges: newEdges };
};

/** Deadline written for every Goal: far enough out to never expire (`datetime` format). */
const GOAL_DEFAULT_DEADLINE = '2100-01-01T00:00';

/**
 * Fill the hidden `Goal` attributes the editor never asks for: `name` becomes
 * `goal_1`, `goal_2`, … (diagram-wide, in node order) and `deadline` becomes
 * {@link GOAL_DEFAULT_DEADLINE}. Values the user already set are kept. Missing
 * rows are created (with their metamodel `attributeId`). Pure — returns the
 * same reference when the model has no Goal box.
 */
export const applyGoalDefaults = (model: any): any => {
  if (!isUserDiagram(model)) return model;
  const goalIds = (model.nodes as any[]).filter((n) => isBox(n) && n.data?.className === 'Goal').map((n) => n.id);
  if (goalIds.length === 0) return model;

  const metaEls = ((userMetaModel as any)?.elements || {}) as Record<string, any>;
  const goalClass: any = Object.values(metaEls).find((e: any) => e?.type === 'Class' && e.name === 'Goal');
  const metaAttrId = (name: string): string | undefined =>
    (goalClass?.attributes || []).find((id: string) => metaEls[id]?.name === name);

  let seq = 0;
  const nodes = (model.nodes as any[]).map((box) => {
    const index = goalIds.indexOf(box.id);
    if (index < 0) return box;
    const defaults: Record<string, string> = {
      name: `goal_${index + 1}`,
      deadline: GOAL_DEFAULT_DEADLINE,
    };
    const rows: any[] = [...rowsOf(box)];
    Object.entries(defaults).forEach(([attrName, value]) => {
      const at = rows.findIndex((row) => rowValue(row, attrName) !== null);
      if (at >= 0) {
        if (rowValue(rows[at], attrName)) return; // user-set value wins
        rows[at] = { ...rows[at], name: attrName, value, attributeOperator: '==' };
        return;
      }
      const attributeId = metaAttrId(attrName);
      rows.push({
        id: `goal_default_${box.id}_${seq++}`,
        name: attrName,
        value,
        attributeOperator: '==',
        ...(attributeId ? { attributeId } : {}),
      });
    });
    return { ...box, data: { ...box.data, attributes: rows } };
  });
  return { ...model, nodes };
};

const isSpec = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Transform a whole-canvas `UserDiagram` into the shape the backend accepts:
 * every object owned by exactly one `User` and every `single` containment
 * collapsed to one object.
 *
 * The backend converts a UserDiagram into a B-UML object model whose metamodel
 * (a) rejects duplicate object names and (b) caps each object at one owning
 * `User`. A raw canvas can violate both — a box shared by two Users, and the
 * attribute-granular chips that split one class across several boxes. This:
 *   1. splits the canvas into profiles ("Users are walls" reachability);
 *   2. merges each profile's `single`-cardinality siblings ({@link mergeSingletonBoxes});
 *   3. re-ids every profile's nodes, rows and edges behind a `p{i}_` prefix, so a
 *      shared box becomes a **private copy per User** (one owner each);
 *   4. carries through any node/edge reachable from no `User`;
 *   5. runs {@link uniquifyUserModelNames} so all object names are distinct.
 *
 * The root box of each profile carries `data.profilePersonalizationRules`: every
 * authored rule (profile, box and attribute level) before the merge, so rules of
 * fused boxes stay individually attributable.
 *
 * Non-UserDiagram models pass through untouched; a UserDiagram with no `User`
 * box falls back to name-uniquification only. Pure — never mutates the input.
 */
export const flattenUserDiagramForBackend = (model: any): any => {
  if (!isUserDiagram(model)) return model;
  model = applyGoalDefaults(model);

  const profiles = splitUserDiagramIntoProfiles(model);
  if (profiles.length === 0) return uniquifyUserModelNames(model);

  const mergedNodes: any[] = [];
  const mergedEdges: any[] = [];

  profiles.forEach((profile, i) => {
    const profilePersonalizationRules: Array<Record<string, unknown>> = [];
    (profile.model.nodes as any[]).filter(isBox).forEach((box) => {
      const className = box.data?.className || '';
      if (isSpec(box.data?.personalization)) {
        profilePersonalizationRules.push({
          source: box.id === profile.rootBoxId ? 'profile' : 'box',
          elementId: box.id,
          className,
          rules: box.data.personalization,
        });
      }
      rowsOf(box).forEach((row) => {
        if (!isSpec(row?.personalization)) return;
        profilePersonalizationRules.push({
          source: 'attribute',
          elementId: row.id,
          className,
          attribute: parseCriterion(row.name || '').name,
          rules: row.personalization,
        });
      });
    });

    // Fuse single-capped siblings, then re-nest the flat canvas back through the
    // hidden grouping containers so the backend receives the metamodel's shape.
    const merged = reinjectHiddenContainers(mergeSingletonBoxes(profile.model));
    const prefix = `p${i}_`;
    const remap = (id: string): string => `${prefix}${id}`;

    (merged.nodes as any[]).forEach((node) => {
      const clone: any = { ...node, id: remap(node.id) };
      if (node.parentId) clone.parentId = remap(node.parentId);
      if (isBox(node)) {
        clone.data = {
          ...node.data,
          attributes: rowsOf(node).map((row) => ({ ...row, id: remap(row.id) })),
        };
        if (node.id === profile.rootBoxId && profilePersonalizationRules.length) {
          clone.data.profilePersonalizationRules = profilePersonalizationRules;
        }
      }
      mergedNodes.push(clone);
    });
    (merged.edges as any[]).forEach((edge) => {
      mergedEdges.push({ ...edge, id: remap(edge.id), source: remap(edge.source), target: remap(edge.target) });
    });
  });

  // Nodes reachable from no User (and edges between two such orphans) keep
  // their original ids so nothing on the canvas is silently dropped.
  const claimed = new Set<string>();
  profiles.forEach((p) => (p.model.nodes as any[]).forEach((n) => claimed.add(n.id)));
  (model.nodes as any[]).forEach((node) => {
    if (!claimed.has(node.id)) mergedNodes.push(node);
  });
  ((model.edges || []) as any[]).forEach((edge) => {
    if (!claimed.has(edge?.source) && !claimed.has(edge?.target)) mergedEdges.push(edge);
  });

  return uniquifyUserModelNames({ ...model, nodes: mergedNodes, edges: mergedEdges });
};
