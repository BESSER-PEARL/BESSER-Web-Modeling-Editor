import type { BesserEdge, BesserNode, UMLModel } from '@besser/wme';

/** v4 UserDiagram fixtures: `UserModelName` boxes with inline criterion rows, `UserModelLink` edges. */

export type Row = {
  id: string;
  name: string;
  value?: string;
  attributeOperator?: string;
  attributeId?: string;
  personalization?: unknown;
};

/** A criterion row: bare attribute name, comparator and value in their own fields. */
export const row = (id: string, name: string, value?: string, extra: Partial<Row> = {}): Row => ({
  id,
  name,
  attributeOperator: '==',
  ...(value !== undefined ? { value } : {}),
  ...extra,
});

export const box = (
  id: string,
  className: string,
  opts: {
    name?: string;
    rows?: Row[];
    personalization?: unknown;
    icon?: string;
    displayLabel?: string;
  } = {},
): BesserNode =>
  ({
    id,
    type: 'UserModelName',
    position: { x: 0, y: 0 },
    width: 200,
    height: 50,
    data: {
      name: opts.name ?? `${className.charAt(0).toLowerCase()}${className.slice(1)}_1`,
      className,
      attributes: opts.rows ?? [],
      methods: [],
      ...(opts.personalization ? { personalization: opts.personalization } : {}),
      ...(opts.icon ? { icon: opts.icon } : {}),
      ...(opts.displayLabel ? { displayLabel: opts.displayLabel } : {}),
    },
  }) as unknown as BesserNode;

export const link = (id: string, source: string, target: string): BesserEdge =>
  ({
    id,
    type: 'UserModelLink',
    source,
    target,
    sourceHandle: 'right',
    targetHandle: 'left',
    data: { points: [] },
  }) as unknown as BesserEdge;

export const userDiagram = (nodes: BesserNode[], edges: BesserEdge[] = []): UMLModel =>
  ({
    version: '4.0.0',
    id: 'user-diagram',
    title: 'Users',
    type: 'UserDiagram',
    nodes,
    edges,
    assessments: {},
  }) as unknown as UMLModel;

/** Nodes of a model, by id. */
export const nodeById = (model: any, id: string): any => (model.nodes as any[]).find((n) => n.id === id);

/** `UserModelName` boxes of a model. */
export const boxesOf = (model: any): any[] => (model.nodes as any[]).filter((n) => n.type === 'UserModelName');

/** True when an edge joins `a` and `b` (either direction). */
export const linked = (model: any, a: string, b: string): boolean =>
  (model.edges as any[]).some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
