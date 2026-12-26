import { parseMultiplicity, resolveAssociationNavigability, supportsNavigability } from '@besser/wme';
import { isUMLModel, type BesserProject } from '../types/project';

type End = 'source' | 'target';

/** How many records `end` of a class diagram edge stands for. No multiplicity is 1 to the backend. */
function boundsOf(edge: any, end: End): { min: number; max: number } {
  const { min, max } = parseMultiplicity(edge.data?.[`${end}Multiplicity`] || '1') ?? { min: '0', max: '*' };
  return { min: Number(min) || 0, max: max === '*' ? Infinity : Number(max) };
}

/**
 * The end of `edge` a new record of the class at the other end must name, whatever way the arrow points: that class
 * holds the key of the link. Mirrors the generators' `get_foreign_keys` (BESSER, `structural_utils.py`).
 */
function requiredEnd(edge: any, classNames: Map<string, string>): End | undefined {
  const names = { source: classNames.get(edge.source), target: classNames.get(edge.target) };
  if (!supportsNavigability(edge.type) || names.source === undefined || names.target === undefined) return undefined;
  if (edge.source === edge.target) return undefined;
  const bounds = { source: boundsOf(edge, 'source'), target: boundsOf(edge, 'target') };
  return (['source', 'target'] as const).find((far) => {
    const near = far === 'source' ? 'target' : 'source';
    if (bounds[far].min < 1 || bounds[far].max !== 1) return false;
    // Of two classes that need exactly one of each other, the first in the alphabet holds the key.
    return bounds[near].max > 1 || bounds[near].min === 0 || names[near]! < names[far]!;
  });
}

/**
 * Ids of the associations with an association class. The `ClassLinkRel` that attaches the class has the id of the
 * association at one end, whichever one: the backend reads both.
 */
function withAssociationClass(edges: any[], classNames: Map<string, string>): Set<string> {
  return new Set(
    edges
      .filter((edge) => edge.type === 'ClassLinkRel')
      .flatMap(({ source, target }) => (classNames.has(target) ? [source] : classNames.has(source) ? [target] : [])),
  );
}

/** The ends of a class diagram's associations that `withRequiredLinks` makes one a class can follow, by association. */
function endsToOpen(model: unknown): Map<any, End> {
  if (!isUMLModel(model) || model.type !== 'ClassDiagram' || !Array.isArray(model.nodes) || !Array.isArray(model.edges)) {
    return new Map();
  }
  const classNames = new Map<string, string>(
    model.nodes.filter((node: any) => node.type === 'class').map((node: any) => [node.id, node.data?.name ?? '']),
  );
  const attached = withAssociationClass(model.edges, classNames);
  const needs = model.edges.flatMap((edge: any) => {
    const end = attached.has(edge.id) ? undefined : requiredEnd(edge, classNames);
    return end ? [{ edge, end, from: edge[end === 'source' ? 'target' : 'source'], to: edge[end] }] : [];
  });
  const leadsTo = (from: string, to: string): boolean => {
    const reached = new Set([from]);
    // A Set also visits what is added while it is being read.
    for (const id of reached) needs.forEach((need) => need.from === id && reached.add(need.to));
    return reached.has(to);
  };

  return new Map(
    needs
      .filter(({ edge, end, from, to }) => !resolveAssociationNavigability(edge)[end] && !leadsTo(to, from))
      .map(({ edge, end }) => [edge, end]),
  );
}

/**
 * A class diagram whose required links can be followed from the class that needs them.
 *
 * The API of a generated app refuses a record without them, also when the association is one-way and points the other
 * way, but its forms only ask for the links a class can follow: such a record could never be added. A circle of
 * classes that need each other stays as it is, since asking for all its links would leave none to start with. So does
 * an association with an association class: the link is a record of that class, and the API asks for it there.
 * Returns `model` itself when there is nothing to change.
 */
export function withRequiredLinks<M>(model: M): M {
  const missing = endsToOpen(model);
  if (missing.size === 0) return model;
  const edges = (model as any).edges.map((edge: any) =>
    missing.has(edge) ? { ...edge, data: { ...edge.data, [`${missing.get(edge)}Navigable`]: true } } : edge,
  );
  return { ...model, edges };
}

/** An end of an association that is open in what an app is generated from, and not in the diagram. */
export interface OpenedLink {
  diagram: string;
  edge: string;
  end: End;
}

/** What `withRequiredLinksInForms(project)` opens. */
export function openedLinks(project: BesserProject): OpenedLink[] {
  const diagrams = project.diagrams?.ClassDiagram;
  if (!Array.isArray(diagrams)) return [];
  return diagrams.flatMap(({ id, model }) => [...endsToOpen(model)].map(([edge, end]) => ({ diagram: id, edge: edge.id, end })));
}

/**
 * A project, or its export, with the `opened` links as they are drawn: a run gives the model back, to the editor and
 * to GitHub, as it was sent to it. Returns `data` itself when none of them is open in it.
 */
export function withLinksAsDrawn<T>(data: T, opened: OpenedLink[] = []): T {
  if (opened.length === 0) return data;
  const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);
  const copy = structuredClone(data) as any;
  const diagrams = listOf((copy?.project ?? copy)?.diagrams?.ClassDiagram);
  let isChanged = false;
  opened.forEach(({ diagram, edge, end }) => {
    const edges = listOf(diagrams.find((one) => one?.id === diagram)?.model?.edges);
    const ends = edges.find((one) => one?.id === edge)?.data;
    if (ends?.[`${end}Navigable`] !== true) return;
    ends[`${end}Navigable`] = false;
    isChanged = true;
  });
  return isChanged ? copy : data;
}

/** `project` as an app is generated from it: its forms ask for every link its API requires. */
export function withRequiredLinksInForms(project: BesserProject): BesserProject {
  const diagrams = project.diagrams?.ClassDiagram;
  if (!Array.isArray(diagrams)) return project;
  return {
    ...project,
    diagrams: {
      ...project.diagrams,
      ClassDiagram: diagrams.map((diagram) => ({ ...diagram, model: withRequiredLinks(diagram.model) })),
    },
  };
}
