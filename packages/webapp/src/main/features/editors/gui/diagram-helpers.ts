import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { isUMLModel, getActiveDiagram, getReferencedDiagram } from '../../../shared/types/project';
import { ClassMetadata, AttributeMetadata, EndMetadata, isNumericType, isStringType } from './utils/classBindingHelpers';
import { withRequiredLinks } from '../../../shared/utils/requiredLinks';
import i18n from '@/main/shared/i18n';
import { parseMultiplicity, resolveAssociationNavigability, supportsNavigability, type UMLModel } from '@besser/wme';

/**
 * Remove UML visibility characters (+, -, #, ~) from the beginning of a string
 * @param name - The name that may contain visibility prefix
 * @returns The name without visibility prefix
 */
function stripVisibility(name: string): string {
  if (!name) return name;
  // Remove leading visibility characters (+, -, #, ~) followed by optional space
  return name.replace(/^[+\-#~]\s*/, '');
}

let givenClassDiagram: { model: UMLModel | undefined } | undefined;

/** Run something with this class diagram instead of the one of the open GUI diagram. */
export function withClassDiagram<T>(model: unknown, run: () => T): T {
  const outer = givenClassDiagram;
  givenClassDiagram = { model: withRequiredLinks(model as UMLModel) };
  try {
    return run();
  } finally {
    givenClassDiagram = outer;
  }
}

/** Run something that reads the class diagram of the open GUI diagram many times: it is looked up once. */
export const withOneClassDiagram = <T>(run: () => T): T => withClassDiagram(getClassDiagramModel(), run);

/**
 * Get the ClassDiagram model referenced by the currently active GUI diagram.
 * Uses the GUI diagram's per-diagram `references.ClassDiagram` to find the
 * correct ClassDiagram, falling back to the global `currentDiagramIndices`.
 * A link the generated API requires counts as one the class can follow, as in the web app (`withRequiredLinks`).
 */
function getClassDiagramModel() {
  if (givenClassDiagram) return givenClassDiagram.model;
  const project = ProjectStorageRepository.getCurrentProject();
  if (!project) return undefined;
  const activeGUI = getActiveDiagram(project, 'GUINoCodeDiagram');
  return withRequiredLinks(getReferencedDiagram(project, activeGUI, 'ClassDiagram')?.model);
}

/**
 * Get the AgentDiagram model referenced by the currently active GUI diagram.
 * Uses the GUI diagram's per-diagram `references.AgentDiagram` to find the
 * correct AgentDiagram, falling back to the global `currentDiagramIndices`.
 */
function getAgentDiagramModel() {
  const project = ProjectStorageRepository.getCurrentProject();
  if (!project) return undefined;
  const activeGUI = getActiveDiagram(project, 'GUINoCodeDiagram');
  return getReferencedDiagram(project, activeGUI, 'AgentDiagram')?.model;
}

/**
 * V4 ClassDiagram nodes carry attribute/method rows inline on
 * `node.data.attributes` / `node.data.methods` (each row has `id`, `name`,
 * `attributeType`, `visibility`, ...). Previously v3 had each attribute /
 * method as a separate UMLElement with `owner === classId`.
 *
 * `node.type === 'class'` covers Class | AbstractClass | Interface |
 * Enumeration; the `data.stereotype` discriminates them.
 */
export function isPlainOrAbstractClassNode(node: any): boolean {
  if (!node) return false;
  if (node.type === 'class') {
    // ClassType casing ('Abstract'); older data may be lowercase.
    const stereo = node?.data?.stereotype;
    return !stereo || String(stereo).toLowerCase() === 'abstract';
  }
  return node.type === 'Class' || node.type === 'AbstractClass';
}

function classNodeName(node: any): string {
  return node?.data?.name ?? node?.name ?? '';
}

function classNodeAttributes(node: any): any[] {
  return Array.isArray(node?.data?.attributes) ? node.data.attributes : [];
}

function classNodeMethods(node: any): any[] {
  return Array.isArray(node?.data?.methods) ? node.data.methods : [];
}

export function getClassOptions(): { value: string; label: string }[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) {
    console.warn('[diagram-helpers] No UML class diagram data available');
    return [];
  }

  return classDiagram.nodes
    .filter((n: any) => isPlainOrAbstractClassNode(n))
    .map((n: any) => ({ value: n.id, label: classNodeName(n) }));
}

/** The values of the enumeration with this name, in order; undefined when the name is no enumeration. */
export const getEnumerationValues = (typeName: string): string[] | undefined =>
  getEnumerationLiterals(typeName)?.map(({ name }) => name);

/** The values of an enumeration with their ids. */
export function getEnumerationLiterals(typeName: string): { id: string; name: string }[] | undefined {
  const classDiagram = getClassDiagramModel();
  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) return undefined;
  const enumeration = classDiagram.nodes.find(
    (n: any) => String(n?.data?.stereotype).toLowerCase() === 'enumeration' && classNodeName(n) === typeName,
  );
  return enumeration && classNodeAttributes(enumeration).map(({ id, name }: any) => ({ id, name: stripVisibility(name) }));
}

/** A class the default screens can show: one that has records of its own and something to show of them. */
export interface ScreenClass {
  value: string;
  label: string;
  /** Names of the classes it is a part of (composition). */
  partOf: string[];
  /** Whether its records link two others (an association class). */
  isLink: boolean;
}

/** The id of a class and those of the classes it inherits from. */
const lineageOf = (id: string, edges: any[], seen: string[] = []): string[] => (seen.includes(id) ? seen : edges
  .filter((edge) => edge?.type === 'ClassInheritance' && edge.source === id)
  .reduce((ids, edge) => lineageOf(edge.target, edges, ids), [...seen, id]));

export function getScreenClasses(): ScreenClass[] {
  const { nodes = [], edges = [] } = (getClassDiagramModel() ?? {}) as { nodes?: any[]; edges?: any[] };
  return nodes
    // An abstract class has no records of its own: they are on the pages of its subclasses
    .filter((node) => isPlainOrAbstractClassNode(node) && node.type !== 'AbstractClass' && !node.data?.stereotype)
    .filter((node) => getClassMetadata(node.id)?.attributes.length || getEndsByClassId(node.id).length)
    .map((node) => {
      const classIds = lineageOf(node.id, edges);
      const wholes = edges.filter((edge) => edge?.type === 'ClassComposition' && classIds.includes(edge.source) && !classIds.includes(edge.target));
      return {
        value: node.id,
        label: classNodeName(node),
        partOf: [...new Set(wholes.map((edge) => classNodeName(nodes.find((n) => n?.id === edge.target))))],
        isLink: getLinkedEnds(node.id).length > 0,
      };
    });
}

/** The attributes of a class, inherited ones first, whose value is one of a list (an enumeration). */
export function getEnumAttributes(classId: string): AttributeMetadata[] {
  const nodes: any[] = (getClassDiagramModel() as any)?.nodes ?? [];
  const enumerations = nodes.filter((node) => String(node?.data?.stereotype).toLowerCase() === 'enumeration').map(classNodeName);
  const metadata = getClassMetadata(classId);
  return metadata ? inheritedFirst(metadata).filter(({ type }) => enumerations.includes(type)) : [];
}

export function getAttributeOptionsByClassId(classId: string): { value: string; label: string }[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) {
    return [];
  }

  const classNode = classDiagram.nodes.find((n: any) => n.id === classId);
  if (!classNode) return [];

  return classNodeAttributes(classNode).map((attr: any) => {
    const cleanName = stripVisibility(attr.name);
    // Extract just the attribute name (without type suffix if present in legacy format)
    const justName = cleanName?.split(':')[0]?.trim() || cleanName;
    return { value: attr.id, label: justName };
  });
}

/**
 * Get attribute options filtered by type compatibility
 */
export function getAttributeOptionsByType(classId: string, requireNumeric: boolean = false): { value: string; label: string; type: string }[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) {
    return [];
  }

  const classNode = classDiagram.nodes.find((n: any) => n.id === classId);
  if (!classNode) return [];

  const attributes = classNodeAttributes(classNode).map((attr: any) => {
    const cleanName = stripVisibility(attr.name);
    // Use attributeType property if available (new format), otherwise parse from name (legacy)
    const type = attr.attributeType || cleanName?.split(':')[1]?.trim() || 'str';
    // Extract just the attribute name (without type suffix)
    const justName = cleanName?.split(':')[0]?.trim() || cleanName;
    return {
      value: attr.id,
      label: justName,
      type: type
    };
  });

  if (requireNumeric) {
    return attributes.filter(attr => isNumericType(attr.type));
  }

  return attributes;
}

function toAttributeMetadata(attr: any): AttributeMetadata {
  const cleanName = stripVisibility(attr.name);
  // Use attributeType property if available (new format), otherwise parse from name (legacy)
  const type = attr.attributeType || cleanName?.split(':')[1]?.trim() || 'str';
  return {
    id: attr.id,
    // Just the attribute name (without type suffix)
    name: cleanName?.split(':')[0]?.trim() || cleanName,
    type,
    isNumeric: isNumericType(type),
    isString: isStringType(type),
    isId: attr.isId === true,
    isExternalId: attr.isExternalId === true,
    isOptional: attr.isOptional === true,
    defaultValue: attr.defaultValue === '' ? undefined : (attr.defaultValue ?? undefined),
  };
}

/**
 * Get full class metadata including attributes with types
 * @param classId - The ID of the class
 * @param includeInherited - Whether to include inherited attributes from parent classes (default: true)
 */
export function getClassMetadata(classId: string, includeInherited: boolean = true): ClassMetadata | undefined {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) {
    return undefined;
  }

  const classNode = classDiagram.nodes.find(
    (n: any) => isPlainOrAbstractClassNode(n) && n.id === classId,
  ) as any;

  if (!classNode) {
    return undefined;
  }

  const attributes = classNodeAttributes(classNode).map(toAttributeMetadata);
  let inheritedIds: string[] = [];

  // Add inherited attributes (walk inheritance edges to parent classes)
  if (includeInherited && Array.isArray(classDiagram.edges)) {
    // Collect parent class IDs by walking ClassInheritance edges (source = child).
    const visited = new Set<string>();
    const collectParents = (currentId: string): string[] => {
      if (visited.has(currentId)) return [];
      visited.add(currentId);
      const parents = (classDiagram.edges as any[])
        .filter((e: any) => e?.type === 'ClassInheritance' && e?.source === currentId)
        .map((e: any) => e.target);
      return parents.reduce<string[]>((acc, parentId) => {
        acc.push(parentId);
        acc.push(...collectParents(parentId));
        return acc;
      }, []);
    };
    const parentIds = collectParents(classId);
    if (parentIds.length > 0) {
      const parentNodes = classDiagram.nodes.filter((n: any) => parentIds.includes(n.id));
      for (const parentNode of parentNodes) {
        attributes.push(...classNodeAttributes(parentNode).map(toAttributeMetadata));
      }
      inheritedIds = [...parentIds].reverse()
        .flatMap((id) => classNodeAttributes(parentNodes.find((n: any) => n.id === id)).map((attr) => attr.id));
    }
  }

  return {
    id: classNode.id,
    name: classNodeName(classNode),
    attributes,
    inheritedIds,
  };
}

type EndRoles = Map<string, { source: string; target: string }>;

/**
 * What a GUI stores to name each association end, by the id of its association: its role, or without one the name of the
 * class it leads to. A flight that has two airports has them under the names the generated app gives them, "airport" and
 * "airport_1" (BESSER's `_dedupe_end_name`): their class name would mean the first one twice. A subclass has the ends of
 * its superclasses, so a name is unique among all that a subclass of the end's class reaches.
 */
function getEndRoles(nodes: any[], edges: any[]): EndRoles {
  const className = (id: string): string => classNodeName(nodes.find((node) => node?.id === id));
  const ends = edges
    .filter((edge) => edge && supportsNavigability(edge.type))
    .flatMap(({ id, source, target, data }) => [
      { id, side: 'source', from: lineageOf(target, edges), to: source, role: data?.sourceRole?.trim(), name: '' },
      { id, side: 'target', from: lineageOf(source, edges), to: target, role: data?.targetRole?.trim(), name: '' },
    ]);
  const lineages = nodes.map((node) => lineageOf(node?.id, edges));
  const taken = new Set<string>();
  const roles: EndRoles = new Map();
  ends.forEach((end) => {
    const wanted = end.role || className(end.to).toLowerCase();
    end.name = wanted;
    const reached = lineages.filter((lineage) => lineage.includes(end.from[0])).flat();
    for (let count = 1; reached.some((classId) => taken.has(`${classId} ${end.name}`)); count++) end.name = `${wanted}_${count}`;
    taken.add(`${end.from[0]} ${end.name}`);
    // Without roles, the two ends of a class linked to itself count as one: see getNavigableEndsForClassIds
    const isOneOfSeveral = ends.some((other) =>
      other !== end && (other.id !== end.id || other.role) && other.to === end.to
      && (other.from.includes(end.from[0]) || end.from.includes(other.from[0])));
    const isClassName = !end.role && !isOneOfSeveral && end.name === wanted;
    roles.set(end.id, { ...roles.get(end.id)!, [end.side]: isClassName ? className(end.to) : end.name });
  });
  return roles;
}

/**
 * Map a v4 edge to the association ends navigable from any of the given classes: one, or both when the
 * association links a class to itself.
 * Only real association types (bidirectional, legacy unidirectional, composition,
 * aggregation) produce ends, and only towards an end that is navigable
 * (`edge.data.sourceNavigable` / `targetNavigable`; legacy data without the
 * flags falls back to the old ClassUnidirectional/ClassBidirectional rule) —
 * inheritance, OCL links and any other edge kinds never do, and an end
 * pointing at an OCL constraint node is never navigable.
 *
 * v4 edge mapping (per migrations/uml-v4-shape.md ClassDiagram §):
 *   - source/target are node ids on the edge itself.
 *   - role / multiplicity live on edge.data.{sourceRole, sourceMultiplicity,
 *     targetRole, targetMultiplicity}.
 */
function getNavigableEndsForClassIds(edge: any, classIds: string[], nodes: any[], roles: EndRoles): EndMetadata[] {
  if (!edge || !supportsNavigability(edge.type)) return [];
  const navigable = resolveAssociationNavigability(edge);
  const ends: EndMetadata[] = [];
  const addEnd = (otherId: string, side: 'source' | 'target', multiplicityText: string | undefined) => {
    const otherNode = nodes.find((n: any) => n?.id === otherId);
    if (otherNode?.type === 'ClassOCLConstraint') return;
    const role = roles.get(edge.id)![side];
    const multiplicity = multiplicityText?.trim() || '1';
    const max = parseMultiplicity(multiplicity)?.max;
    ends.push({ value: otherId, label: role, associationId: edge.id, role, multiplicity, isMany: max === '*' || Number(max) > 1 });
  };
  // Without roles nothing tells a reader which end of a class linked to itself is which: one is enough
  const isSame = edge.source === edge.target && navigable.source && !edge.data?.sourceRole?.trim() && !edge.data?.targetRole?.trim();
  if (navigable.target && classIds.includes(edge.source) && !isSame) {
    addEnd(edge.target, 'target', edge.data?.targetMultiplicity);
  }
  if (navigable.source && classIds.includes(edge.target)) {
    addEnd(edge.source, 'source', edge.data?.sourceMultiplicity);
  }
  return ends;
}

/** The attributes of a class, what it inherits before what it adds. */
export function inheritedFirst({ attributes, inheritedIds }: ClassMetadata): AttributeMetadata[] {
  const inherited = inheritedIds.flatMap((id) => attributes.find((attr) => attr.id === id) ?? []);
  return [...new Set([...inherited, ...attributes])];
}

/**
 * Pick the attribute that labels a record among others of its class: an external id, "email", "name", the first
 * text that is not the key (a required one first), then any other. The same order as the generators'
 * `display_attribute`; both are tested on `display_attribute_cases.json`.
 */
export function getDisplayAttribute(classMetadata: ClassMetadata | undefined): AttributeMetadata | undefined {
  const attributes = classMetadata ? inheritedFirst(classMetadata) : [];
  const isKey = (attr: AttributeMetadata) => attr.isId || attr.name === 'id';
  const texts = attributes.filter(attr => attr.isString && !isKey(attr));
  return (
    attributes.find(attr => attr.isExternalId && !isKey(attr)) ??
    attributes.find(attr => attr.name === 'email') ??
    attributes.find(attr => attr.name === 'name') ??
    texts.find(attr => !attr.isOptional) ??
    texts[0] ??
    attributes.find(attr => !isKey(attr)) ??
    attributes[0]
  );
}

/** The two ends of the association a class describes (an association class): each record links one record of each. */
export function getLinkedEnds(classId: string): EndMetadata[] {
  const classDiagram = getClassDiagramModel();
  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.edges)) return [];
  const edges = classDiagram.edges as any[];
  const nodes: any[] = classDiagram.nodes ?? [];
  // Attached to the line of the association: one end of the link is that edge
  const link = edges.find((edge) => edge?.type === 'ClassLinkRel' && [edge.source, edge.target].includes(classId));
  const association = link && edges.find((edge) => [link.source, link.target].includes(edge.id));
  if (!association) return [];
  const roles = getEndRoles(nodes, edges).get(association.id);
  if (!roles) return [];
  const end = (value: string, role: string): EndMetadata =>
    ({ value, label: role, associationId: association.id, role, multiplicity: '1', isMany: false });
  return [end(association.source, roles.source), end(association.target, roles.target)];
}

export function getEndsByClassId(classId: string, includeInherited: boolean = true): EndMetadata[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.edges)) {
    return [];
  }

  // Only return association ends with navigability from the given class
  const nodes = classDiagram.nodes ?? [];
  const roles = getEndRoles(nodes, classDiagram.edges);
  const directEnds = [
    ...getLinkedEnds(classId),
    ...(classDiagram.edges as any[]).flatMap((edge: any) => getNavigableEndsForClassIds(edge, [classId], nodes, roles)),
  ];

  // Add inherited association ends if requested
  if (includeInherited) {
    const inheritedEnds = getInheritedEndsByClassId(classId);
    return [...directEnds, ...inheritedEnds];
  }

  return directEnds;
}

/** The id of an association end: an association has one, its ends have none. */
export function endId({ associationId, role, value }: EndMetadata): string {
  const { nodes = [], edges = [] } = (getClassDiagramModel() ?? {}) as { nodes?: any[]; edges?: any[] };
  const roles = getEndRoles(nodes, edges).get(associationId);
  const source = edges.find(({ id }) => id === associationId)?.source;
  return `${associationId}:${roles?.source === role && (roles.target !== role || source === value) ? 'source' : 'target'}`;
}

/**
 * The names a page can hold, by the id of what they name: "Customer", "Customer.email", "Customer.orders" and, for a
 * value of an enumeration, "Status.PAID".
 */
export function getModelNames(): Record<string, string> {
  const { nodes = [], edges = [] } = (getClassDiagramModel() ?? {}) as { nodes?: any[]; edges?: any[] };
  const names: Record<string, string> = {};
  const isEnumeration = (node: any) => String(node?.data?.stereotype).toLowerCase() === 'enumeration';
  nodes.filter((node) => isPlainOrAbstractClassNode(node) || isEnumeration(node)).forEach((node) => {
    const owner = classNodeName(node);
    names[node.id] = owner;
    const attributes = classNodeAttributes(node).map(toAttributeMetadata);
    attributes.forEach(({ id, name }) => { names[id] = `${owner}.${name ?? ''}`; });
    if (!isEnumeration(node)) getMethodsByClassId(node.id).forEach(({ id, name }) => { names[id] = `${owner}.${name}`; });
  });
  const className = (id: string) => classNodeName(nodes.find((node) => node?.id === id));
  getEndRoles(nodes, edges).forEach((roles, id) => {
    const { source, target } = edges.find((edge) => edge.id === id);
    names[`${id}:source`] = `${className(target)}.${roles.source}`;
    names[`${id}:target`] = `${className(source)}.${roles.target}`;
  });
  return names;
}

/** What a form can fill in for a record of a class: an attribute, or the related records of an association end. */
export interface FormField {
  /** The id of the attribute, which survives a rename; none for an end. */
  id?: string;
  /** What the form stores: the name of the attribute, or the role of the end. */
  name: string;
  /** The type of the attribute; for an end the name of the class it leads to. */
  type: string;
  isEnd: boolean;
  /** What it is called instead of its name: the class a link joins, whose role names several records. */
  label?: string;
  isMany: boolean;
  isRequired: boolean;
  /** What the class gives a new record without a value. */
  defaultValue?: unknown;
  /** Whether a new form of the class gets it: not an optional end whose records are usually chosen on their own form. */
  isUsual: boolean;
  /** Whether its records can each belong to several records of the class: the end of a many-to-many relation. */
  isShared?: boolean;
}

/** Whether a one-to-one relation is stored with the records at this end: only their form can set it (`get_foreign_keys`). */
function isStoredAtOtherEnd(edge: any, end: EndMetadata): boolean {
  if (!edge || edge.source === edge.target) return false;
  const [first, second] = [[edge.source, edge.data?.sourceMultiplicity], [edge.target, edge.data?.targetMultiplicity]]
    .map(([id, multiplicity]) => ({ id, name: getElementNameById(id) ?? '', ...parseMultiplicity(multiplicity?.trim() || '1') }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  if (![first, second].every(({ max }) => Number(max) === 1)) return false;
  // The record that needs the other one stores it, else the first class by name
  const storing = Number(first.min) > 0 && Number(second.min) === 0 ? second : first;
  return storing.id === end.value;
}

/** The ends that are not navigable, but that a new record has to name: it stores them (BESSER's `required_hidden_ends`). */
function getRequiredHiddenEnds(classId: string, nodes: any[], edges: any[]): EndMetadata[] {
  const classIds = nodes.map(({ id }) => id).filter((id) => isKindOf(classId, id));
  const roles = getEndRoles(nodes, edges);
  return edges.flatMap((edge) => {
    if (!edge || !supportsNavigability(edge.type)) return [];
    const { source, target } = resolveAssociationNavigability(edge);
    if (source && target) return [];
    const hidden = { ...edge, data: { ...edge.data, sourceNavigable: !source, targetNavigable: !target } };
    return getNavigableEndsForClassIds(hidden, classIds, nodes, roles)
      .filter((end) => !end.isMany && Number(parseMultiplicity(end.multiplicity)?.min) > 0);
  });
}

/** The ends a form of the class can fill in. */
export function getFormEnds(classId: string): EndMetadata[] {
  const { nodes = [], edges = [] } = (getClassDiagramModel() ?? {}) as { nodes?: any[]; edges?: any[] };
  return [...getEndsByClassId(classId), ...getRequiredHiddenEnds(classId, nodes, edges)];
}

/** The fields the backend takes for a new record of a class (BESSER's `is_server_owned_attribute` and `form_ends`). */
export function getFormFields(classId: string): FormField[] {
  const model = getClassDiagramModel() as { nodes?: any[]; edges?: any[] } | undefined;
  const attributes = getClassMetadata(classId)?.attributes ?? [];
  const rows = new Map((model?.nodes ?? []).flatMap(classNodeAttributes).map((row: any) => [row.id, row]));
  const isServerOwned = ({ id, name, isId }: AttributeMetadata) =>
    !isId && (/^(id|created_?at|updated_?at)$/i.test(name) || rows.get(id)?.isDerived || rows.get(id)?.isReadOnly);
  const edges = model?.edges ?? [];
  // The links of an association class have values of their own: they are not a choice in a list
  const hasLinkClass = (id: string) =>
    edges.some((edge) => edge?.type === 'ClassLinkRel' && [edge.source, edge.target].includes(id));
  const linked = getLinkedEnds(classId);
  const joinsOneClass = new Set(linked.map(({ value }) => value)).size < linked.length;
  const roles = getEndRoles(model?.nodes ?? [], edges);
  return [
    ...attributes.filter((attribute) => !isServerOwned(attribute)).map(({ id, name, type, isOptional, defaultValue }) => ({
      id, name, type, isEnd: false, isMany: false, isUsual: true, defaultValue,
      isRequired: !isOptional && defaultValue === undefined && !/^bool(ean)?$/i.test(type),
    })),
    ...getFormEnds(classId).filter((end) => (hasLinkClass(end.associationId)
      ? !end.isMany : !isStoredAtOtherEnd(edges.find(({ id }) => id === end.associationId), end))).map((end) => {
      const edge = edges.find(({ id }) => id === end.associationId);
      // The two ends of a class linked to itself lead to the same class: its role says which one this is
      const isSourceEnd = edge?.source === edge?.target ? roles.get(end.associationId)?.source === end.role : edge?.target !== end.value;
      const near = edge?.data?.[isSourceEnd ? 'targetMultiplicity' : 'sourceMultiplicity'];
      const nearMax = parseMultiplicity(near?.trim() || '1')?.max;
      const isRequired = Number(parseMultiplicity(end.multiplicity)?.min) > 0;
      return {
        name: end.role, type: getElementNameById(end.value) ?? '', isEnd: true,
        ...(!joinsOneClass && linked.some(({ associationId }) => associationId === end.associationId)
          && { label: getElementNameById(end.value) ?? undefined }),
        isMany: end.isMany, isRequired,
        isUsual: isRequired || nearMax === '*' || Number(nearMax) > 1,
        isShared: end.isMany && (nearMax === '*' || Number(nearMax) > 1),
      };
    }),
  ];
}

/** Whether a class has no records of its own. */
export function isAbstractClass(classId: string): boolean {
  const { nodes = [] } = (getClassDiagramModel() ?? {}) as { nodes?: any[] };
  const node = nodes.find(({ id }) => id === classId);
  return node?.type === 'AbstractClass' || String(node?.data?.stereotype).toLowerCase() === 'abstract';
}

/** Whether a class is the given one or inherits from it. */
export function isKindOf(classId: string, ancestorId: string): boolean {
  if (classId === ancestorId) return true;
  const classDiagram = getClassDiagramModel();
  const edges: any[] = isUMLModel(classDiagram) ? classDiagram.edges ?? [] : [];
  const seen = new Set([classId]);
  for (const id of seen) {
    edges.filter((edge) => edge?.type === 'ClassInheritance' && edge.source === id).forEach((edge) => seen.add(edge.target));
  }
  return seen.has(ancestorId);
}

export function getElementNameById(elementId: string): string | null {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) {
    return null;
  }

  const node = classDiagram.nodes.find((n: any) => n.id === elementId);
  if (!node) return null;
  return classNodeName(node) || null;
}

/**
 * Get attributes inherited from parent classes (traverse up the inheritance tree)
 */
export function getInheritedAttributeOptionsByClassId(classId: string): { value: string; label: string }[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes) || !Array.isArray(classDiagram.edges)) {
    return [];
  }

  // Walk inheritance edges (source = child class, target = parent class).
  function getParentClassIds(currentId: string, visited = new Set<string>()): string[] {
    if (visited.has(currentId)) return [];
    visited.add(currentId);
    const parents = ((classDiagram as any).edges as any[])
      .filter((edge: any) => edge?.type === 'ClassInheritance' && edge?.source === currentId)
      .map((edge: any) => edge.target);
    return parents.reduce((acc: string[], parentId: string) => {
      acc.push(parentId);
      acc.push(...getParentClassIds(parentId, visited));
      return acc;
    }, []);
  }

  const parentIds = getParentClassIds(classId);
  if (parentIds.length === 0) return [];

  const inheritedAttributes: { value: string; label: string }[] = [];
  for (const parentNode of (classDiagram.nodes as any[]).filter((n: any) => parentIds.includes(n.id))) {
    for (const attr of classNodeAttributes(parentNode)) {
      const cleanName = stripVisibility(attr.name);
      const justName = cleanName?.split(':')[0]?.trim() || cleanName;
      inheritedAttributes.push({ value: attr.id, label: justName });
    }
  }
  return inheritedAttributes;
}

/**
 * Get relationships inherited from parent classes (traverse up the inheritance tree)
 */
export function getInheritedEndsByClassId(classId: string): EndMetadata[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.edges)) {
    return [];
  }

  function getParentClassIds(currentId: string, visited = new Set<string>()): string[] {
    if (visited.has(currentId)) return [];
    visited.add(currentId);
    const parents = ((classDiagram as any).edges as any[])
      .filter((edge: any) => edge?.type === 'ClassInheritance' && edge?.source === currentId)
      .map((edge: any) => edge.target);
    return parents.reduce((acc: string[], parentId: string) => {
      acc.push(parentId);
      acc.push(...getParentClassIds(parentId, visited));
      return acc;
    }, []);
  }

  const parentIds = getParentClassIds(classId);
  if (parentIds.length === 0) return [];

  // Collect association ends from all parent classes — same navigability and
  // OCL filtering as the direct ends in getEndsByClassId
  const roles = getEndRoles(classDiagram.nodes ?? [], classDiagram.edges);
  const inheritedEnds = (classDiagram.edges as any[])
    .flatMap((edge: any) => getNavigableEndsForClassIds(edge, parentIds, classDiagram.nodes ?? [], roles));

  return inheritedEnds;
}

/**
 * Get attributes from related classes via relationships (e.g., "measure.value" for Metric->Measure)
 * Returns options like { value: "relationshipRole.attributeId", label: "relationshipRole.attributeName" }
 */
export function getRelatedClassAttributeOptions(classId: string): { value: string; label: string }[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes) || !Array.isArray(classDiagram.edges)) {
    return [];
  }

  const relatedOptions: { value: string; label: string }[] = [];
  
  // Get all relationships where this class is involved (direct and inherited)
  const allEnds = getEndsByClassId(classId, true);
  
  // For each relationship end, get the attributes of the related class
  allEnds.forEach(end => {
    const relatedClassId = end.value;
    const relationshipRole = end.label;
    
    if (!relationshipRole) return;
    
    // Get attributes of the related class (including inherited)
    const relatedAttrs = getAttributeOptionsByClassId(relatedClassId);
    const relatedInheritedAttrs = getInheritedAttributeOptionsByClassId(relatedClassId);
    const allRelatedAttrs = [...relatedAttrs, ...relatedInheritedAttrs];
    
    // Create options like "measure.value"
    allRelatedAttrs.forEach(attr => {
      relatedOptions.push({
        value: `${relationshipRole}.${attr.value}`,
        label: `${relationshipRole}.${attr.label}`
      });
    });
  });
  
  return relatedOptions;
}

/**
 * Get agent options for the AgentComponent dropdown.
 *
 * Returns every AgentDiagram in the project, so multi-agent projects can
 * bind different GUI components to different agents. Previously this helper
 * returned only the GUI diagram's per-diagram reference, which silently
 * collapsed every project to a single selectable agent.
 */
export function getAgentOptions(): { value: string; label: string }[] {
  const project = ProjectStorageRepository.getCurrentProject();
  if (!project) {
    return [];
  }
  const agents = project.diagrams.AgentDiagram ?? [];
  return agents
    .filter((d) => !!d?.title)
    .map((d) => ({ value: d.title as string, label: d.title as string }));
}

/** The agent of the project that a chat widget names. After an import from Python a name has "_" for its spaces. */
export const findAgent = (name: unknown, agents: { value: string }[]): string | undefined => {
  const key = (text: unknown) => String(text ?? '').replace(/\s+/g, '_');
  return agents.find(({ value }) => key(value) === key(name))?.value;
};

/**
 * Get methods for a specific class
 */
export interface MethodMetadata {
  id: string;
  name: string;
  isInstanceMethod: boolean;
  /** Runs on the class and not on one record: written as code without "self", as BESSER's `is_class_level` reads it. */
  isClassLevel: boolean;
  /** Whether it says what it gives back; one that does not is run for what it changes. */
  returnsValue: boolean;
  parameters: MethodParameter[];
}

export interface MethodParameter {
  name: string;
  type: string;
  hasDefault: boolean;
  defaultValue?: any;
}

export function getMethodsByClassId(classId: string): MethodMetadata[] {
  const classDiagram = getClassDiagramModel();

  if (!isUMLModel(classDiagram) || !Array.isArray(classDiagram.nodes)) {
    return [];
  }

  // Find class by id or name (classId might be a name now)
  const classNode: any = classDiagram.nodes.find(
    (n: any) => isPlainOrAbstractClassNode(n) && (n.id === classId || classNodeName(n) === classId),
  );

  if (!classNode) {
    return [];
  }

  return classNodeMethods(classNode)
    .map((method: any) => {
      const isClassLevel = method.implementationType === 'code' && /\S/.test(method.code ?? '') && !/\(\s*self/.test(method.code);
      const returnType = String(method.returnType || method.attributeType || /\)\s*(?:->|:)\s*(\w+)/.exec(method.name)?.[1] || '');
      const returnsValue = returnType !== '' && !/^(any|none|void)$/i.test(returnType);
      // Current shape: a bare name plus structured `parameters[]` (imported v3
      // methods are normalised to it too). `self` / `session` are supplied by
      // the runtime, not by the GUI.
      if (Array.isArray(method.parameters) && method.parameters.length > 0) {
        const structured: any[] = method.parameters;
        return {
          id: method.id,
          name: String(method.name || '').replace(/\(.*$/, '').trim(),
          isInstanceMethod: structured[0]?.name === 'self',
          isClassLevel,
          returnsValue,
          parameters: structured
            .filter((p) => p?.name && p.name !== 'self' && p.name !== 'session')
            .map((p) => {
              const hasDefault = p.defaultValue !== undefined && p.defaultValue !== null && p.defaultValue !== '';
              return {
                name: String(p.name),
                type: p.parameterType || 'str',
                hasDefault,
                defaultValue: hasDefault ? p.defaultValue : undefined,
              };
            }),
        };
      }

      // Older data: the whole signature lives in the name, e.g. "renew(self, weeks: int = 2)".
      const methodName = method.name || '';
      const isInstanceMethod = methodName.includes('(self') || methodName.includes('(session');
      
      // Extract method name (before parentheses)
      const nameMatch = methodName.match(/^([^(]+)/);
      const cleanName = nameMatch ? nameMatch[1].trim() : methodName;
      
      // Extract parameters from signature like "method_name(param1: type1 = default1, param2: type2)"
      const paramsMatch = methodName.match(/\(([^)]*)\)/);
      const parameters: MethodParameter[] = [];
      
      if (paramsMatch && paramsMatch[1]) {
        const paramString = paramsMatch[1];
        const paramParts = paramString.split(',').map((p: string) => p.trim());
        
        for (const part of paramParts) {
          // Skip 'self' and 'session' parameters
          if (part.startsWith('self') || part.startsWith('session')) {
            continue;
          }
          
          // Parse "param_name: type = default" or "param_name: type" or "param_name"
          const paramMatch = part.match(/^([^:=]+)(?::\s*([^=]+))?(?:=\s*(.+))?$/);
          if (paramMatch) {
            const paramName = paramMatch[1].trim();
            const paramType = paramMatch[2]?.trim() || 'str';
            const defaultValue = paramMatch[3]?.trim();
            
            parameters.push({
              name: paramName,
              type: paramType,
              hasDefault: !!defaultValue,
              defaultValue: defaultValue
            });
          }
        }
      }
      
      return {
        id: method.id,
        name: cleanName,
        isInstanceMethod: isInstanceMethod,
        isClassLevel,
        returnsValue,
        parameters: parameters
      };
    });
}

/**
 * Get method options for dropdown (formatted as value: label)
 */
export function getMethodOptions(classId: string): { value: string; label: string; isInstanceMethod: boolean }[] {
  const methods = getMethodsByClassId(classId);
  return methods.map(method => {
    // Remove visibility prefix (+ or -) from method name
    const cleanName = method.name.replace(/^[+-]\s*/, '');
    return {
      value: method.id,  // Store the method ID
      label: cleanName,  // Show only the clean method name without (static) suffix
      isInstanceMethod: method.isInstanceMethod
    };
  });
}

/**
 * Get table options from the GrapesJS editor (current page only); with a class, only the tables that show its records
 * Returns an array of { value: tableId, label: "TableTitle (table)" }
 */
export function getTableOptions(editor: any, classId?: string): { value: string; label: string }[] {
  const options: Array<{ value: string; label: string }> = [
    { value: '', label: i18n.t('editors.gui.utils.selectSource') }
  ];
  
  if (!editor) return options;
  
  try {
    // Get the current page's main component instead of global wrapper
    const currentPage = editor.Pages?.getSelected();
    const pageWrapper = currentPage?.getMainComponent();
    
    if (!pageWrapper) return options;
    
    // Find all table components in the current page using both class selector and type check.
    // The class selector works for manually dropped tables; the type-based walk
    // catches auto-generated tables whose class may not survive serialization.
    const tablesByClass = pageWrapper.find('.table-component') || [];
    const seenIds = new Set<string>();

    const processTable = (table: any) => {
      try {
        const attrs = table.getAttributes();
        if (classId && !isKindOf(attrs['data-source'], classId)) return;
        const title = attrs['chart-title'] || table.get('chart-title') || 'Untitled Table';
        const tableId = attrs['id'] || table.getId();
        if (seenIds.has(tableId)) return;
        seenIds.add(tableId);

        options.push({
          value: tableId,
          label: `${title} (table)`,
        });
      } catch (err) {
        console.warn('[getTableOptions] Error processing table:', err);
      }
    };

    // 1. Tables found by CSS class
    tablesByClass.forEach(processTable);

    // 2. Walk the component tree to find tables by GrapesJS component type
    const walkComponents = (parent: any) => {
      const children = parent.components?.() || parent.get?.('components');
      if (!children) return;
      children.forEach((child: any) => {
        if (child.get('type') === 'table') {
          processTable(child);
        }
        walkComponents(child);
      });
    };
    walkComponents(pageWrapper);

  } catch (err) {
    console.warn('[getTableOptions] Error getting page wrapper:', err);
  }
  
  return options;
}
