import { diffSnapshots, value } from './modelDiff';
import type { ElementChange, FeatureValue, Snapshot } from './modelDiff';

/**
 * What changed between two versions of a class diagram, element by element (compared in `modelDiff.ts`).
 *
 * Only what reaches the B-UML model is compared: layout (position, size,
 * colours, edge points) is ignored. A reference to
 * another element (an attribute's owner, an association end) is compared by
 * id and reported by name, so renaming a class does not show up as a change of
 * every association attached to it.
 */

type Data = Record<string, unknown>;
/** A row of a classifier: an attribute, a method or an enumeration literal. */
type Row = Data & { id?: unknown; name?: unknown };

/** Minimal view of a class diagram (v4 `{nodes, edges}`): the fields read here. */
export interface ClassModelLike {
  nodes?: Array<{ id: string; type: string; data?: Data }>;
  edges?: Array<{ id: string; type: string; source: string; target: string; data?: Data }>;
}

const ASSOCIATION_TYPES = new Set(['ClassBidirectional', 'ClassUnidirectional', 'ClassComposition', 'ClassAggregation']);
/** Row field -> recorded feature, with the value the editor assumes when the field is absent
 *  (a model written by the assistant may omit what the canvas fills in, and that is not a change). */
const PROPERTY_FIELDS: Record<string, { feature: string; absent: unknown }> = {
  attributeType: { feature: 'type', absent: 'str' },
  visibility: { feature: 'visibility', absent: 'public' },
  isOptional: { feature: 'isOptional', absent: false },
  isDerived: { feature: 'isDerived', absent: false },
  isId: { feature: 'isId', absent: false },
  isExternalId: { feature: 'isExternalId', absent: false },
  defaultValue: { feature: 'defaultValue', absent: '' },
  // The optional value range of an int or float attribute: no bound is the empty value.
  minValue: { feature: 'minValue', absent: '' },
  maxValue: { feature: 'maxValue', absent: '' },
  // The optional maximum length of a str attribute: no length is the empty value.
  maxLength: { feature: 'maxLength', absent: '' },
  // The optional (precision, scale) of a float attribute: no pair is the empty value.
  precision: { feature: 'precision', absent: '' },
  scale: { feature: 'scale', absent: '' },
};

/** A constraint name made from the start of its OCL is cut at this length. */
const CONSTRAINT_NAME_CHARS = 60;

/** What a constraint box is called in the trace: the names of the invariants it holds (`context Room inv
 *  positivePrice: ...` gives `positivePrice`), else its own name, else the first line of its OCL; the editor
 *  gives the box no name of its own. */
function constraintName(name: string, ocl: unknown): string {
  const text = typeof ocl === 'string' ? ocl : '';
  const invariants = [...text.matchAll(/\binv\s+(\w+)\s*:/g)].map((match) => match[1]);
  if (invariants.length > 0) return invariants.join(', ');
  if (name.trim()) return name;
  const firstLine = text.trim().split('\n')[0].trim();
  if (!firstLine) return 'constraint';
  return firstLine.length > CONSTRAINT_NAME_CHARS ? `${firstLine.slice(0, CONSTRAINT_NAME_CHARS)}…` : firstLine;
}

const reference = (id: string | null | undefined, names: Map<string, string>): FeatureValue => ({
  key: id ?? '',
  display: (id && names.get(id)) || '',
});

const text = (raw: unknown): string => (typeof raw === 'string' ? raw : '');
const rowsOf = (data: Data | undefined, field: string): Row[] =>
  (Array.isArray(data?.[field]) ? (data![field] as unknown[]) : []).filter(
    (row): row is Row => !!row && typeof row === 'object' && typeof (row as Row).id === 'string',
  );
/** A class node's kind (`data.stereotype`, compared case-insensitively like the backend). */
const kindOf = (data: Data | undefined): string => text(data?.stereotype).trim().toLowerCase();

function constraintSnapshot(name: string, ocl: unknown): Snapshot {
  return {
    elementType: 'Constraint', name: constraintName(name, ocl), parentElementId: null, rank: 1,
    features: { name: value(name), constraint: value(ocl) },
  };
}

/**
 * The class diagram's elements that reach the B-UML model, by the id the backend gives them: a class or
 * enumeration node's id, an attribute, method, literal or constraint row's id, a constraint node's id, an edge's id.
 */
export function snapshotClassModel(model: ClassModelLike | null | undefined): Map<string, Snapshot> {
  const nodes = Array.isArray(model?.nodes) ? model!.nodes : [];
  const classes = nodes.filter((node) => node?.type === 'class');
  const names = new Map<string, string>();
  for (const node of nodes) names.set(node.id, text(node.data?.name));
  for (const node of classes) {
    for (const row of [...rowsOf(node.data, 'attributes'), ...rowsOf(node.data, 'methods')]) names.set(row.id as string, text(row.name));
  }
  const result = new Map<string, Snapshot>();
  const members: Array<[string, Snapshot]> = [];

  for (const node of nodes) {
    if (node?.type === 'ClassOCLConstraint') {
      result.set(node.id, constraintSnapshot(text(node.data?.name), node.data?.expression ?? node.data?.constraint));
      continue;
    }
    if (node?.type !== 'class') continue;
    const name = text(node.data?.name);
    const kind = kindOf(node.data);
    const isEnumeration = kind === 'enumeration';
    result.set(node.id, isEnumeration
      ? { elementType: 'Enumeration', name, parentElementId: null, rank: 0, features: { name: value(name) } }
      : {
        elementType: 'Class', name, parentElementId: null, rank: 0,
        features: { name: value(name), isAbstract: value(kind === 'abstract') },
      });
    const owner = reference(node.id, names);
    for (const row of rowsOf(node.data, 'attributes')) {
      const rowName = text(row.name);
      if (isEnumeration) {
        members.push([row.id as string, {
          elementType: 'EnumerationLiteral', name: rowName, parentElementId: node.id, rank: 1,
          features: { name: value(rowName), owner },
        }]);
        continue;
      }
      const features: Record<string, FeatureValue> = { name: value(rowName), owner };
      for (const [field, { feature, absent }] of Object.entries(PROPERTY_FIELDS)) features[feature] = value(row[field], absent);
      members.push([row.id as string, { elementType: 'Property', name: rowName, parentElementId: node.id, rank: 1, features }]);
    }
    if (!isEnumeration) {
      for (const row of rowsOf(node.data, 'methods')) {
        const rowName = text(row.name);
        members.push([row.id as string, {
          elementType: 'Method', name: rowName, parentElementId: node.id, rank: 1,
          features: { name: value(rowName), owner, visibility: value(row.visibility, 'public'), code: value(row.code) },
        }]);
      }
    }
    for (const row of rowsOf(node.data, 'oclConstraints')) {
      members.push([row.id as string, constraintSnapshot(text(row.name), row.expression ?? row.constraint)]);
    }
  }
  for (const [id, snapshot] of members) result.set(id, snapshot);

  for (const edge of Array.isArray(model?.edges) ? model!.edges : []) {
    if (!edge) continue;
    const data = edge.data ?? {};
    const source = names.get(edge.source) ?? '';
    const target = names.get(edge.target) ?? '';
    if (ASSOCIATION_TYPES.has(edge.type)) {
      // A legacy unidirectional association's source end is not navigable unless it says so.
      const sourceDefault = edge.type !== 'ClassUnidirectional';
      result.set(edge.id, {
        elementType: 'BinaryAssociation', name: text(data.name) || `${source} – ${target}`, parentElementId: null, rank: 2,
        features: {
          name: value(data.name),
          associationKind: value(edge.type),
          source: reference(edge.source, names),
          target: reference(edge.target, names),
          sourceRole: value(data.sourceRole),
          sourceMultiplicity: value(data.sourceMultiplicity),
          sourceNavigable: value(data.sourceNavigable, sourceDefault),
          targetRole: value(data.targetRole),
          targetMultiplicity: value(data.targetMultiplicity),
          targetNavigable: value(data.targetNavigable, true),
        },
      });
    } else if (edge.type === 'ClassInheritance') {
      result.set(edge.id, {
        elementType: 'Generalization', name: `${source} → ${target}`, parentElementId: null, rank: 2,
        features: { specific: reference(edge.source, names), general: reference(edge.target, names) },
      });
    }
  }
  return result;
}

/** The changes that turn `previous` into `next`; empty when only the layout changed. */
export function diffClassModel(
  previous: ClassModelLike | null | undefined,
  next: ClassModelLike | null | undefined,
): ElementChange[] {
  return diffSnapshots(snapshotClassModel(previous), snapshotClassModel(next));
}

/** An element named the way the modeling assistant names it: its B-UML metaclass, its name, and the
 *  class holding it (an attribute's or method's class, an invariant's context, an association's source). */
export interface NamedElementRef {
  type: string;
  name: string;
  owner?: string;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function namesElement(found: Snapshot, ref: NamedElementRef, snapshots: Map<string, Snapshot>): boolean {
  switch (found.elementType) {
    case 'Method': // a method row is named bare; an older one by its signature, `checkOut(day: int)`
      return found.name.replace(/\(.*$/, '').trim() === ref.name && ownerMatches(found, ref, snapshots);
    case 'Constraint': // one box holds every invariant of a context: find it by the invariant's name
      return new RegExp(`\\binv\\s+${escapeRegExp(ref.name)}\\s*:`).test(found.features.constraint?.key ?? '');
    case 'BinaryAssociation':
      return found.features.name?.key === ref.name && (!ref.owner || found.features.source?.display === ref.owner);
    default:
      return found.name === ref.name && ownerMatches(found, ref, snapshots);
  }
}

function ownerMatches(found: Snapshot, ref: NamedElementRef, snapshots: Map<string, Snapshot>): boolean {
  if (!ref.owner) return found.parentElementId === null;
  return found.parentElementId !== null && snapshots.get(found.parentElementId)?.name === ref.owner;
}

/** The id of the element of `model` that `ref` names, or undefined when it names none. */
export function findNamedElement(model: ClassModelLike | null | undefined, ref: NamedElementRef): string | undefined {
  const snapshots = snapshotClassModel(model);
  for (const [id, found] of snapshots) {
    if (found.elementType === ref.type && namesElement(found, ref, snapshots)) return id;
  }
  return undefined;
}
