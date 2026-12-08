import type { ClassModelLike } from '../classModelDiff';

/** Builders of v4 class diagrams for the trace tests: class nodes with their member rows, and edges. */

type Data = Record<string, unknown>;
type RowField = 'attributes' | 'methods' | 'oclConstraints';

export type ClassItem =
  | { kind: 'class'; id: string; data: Data }
  | { kind: 'row'; id: string; owner: string; field: RowField; row: Data }
  | { kind: 'node'; id: string; type: string; data: Data };

export type ClassEdge = NonNullable<ClassModelLike['edges']>[number];

/** A class node; `data.stereotype` makes it abstract (`Abstract`), an interface or an enumeration. */
export const cls = (id: string, name: string, data: Data = {}): ClassItem => ({
  kind: 'class',
  id,
  data: { name, ...data },
});
export const enumeration = (id: string, name: string): ClassItem => cls(id, name, { stereotype: 'Enumeration' });
export const attr = (id: string, owner: string, name: string, extra: Data = {}): ClassItem => ({
  kind: 'row',
  id,
  owner,
  field: 'attributes',
  row: { id, name, attributeType: 'str', visibility: 'public', ...extra },
});
/** An attribute row as the assistant may write it: no type nor visibility. */
export const bareAttr = (id: string, owner: string, name: string): ClassItem => ({
  kind: 'row',
  id,
  owner,
  field: 'attributes',
  row: { id, name },
});
export const literal = (id: string, owner: string, name: string): ClassItem => bareAttr(id, owner, name);
export const method = (id: string, owner: string, name: string, extra: Data = {}): ClassItem => ({
  kind: 'row',
  id,
  owner,
  field: 'methods',
  row: { id, name, attributeType: 'any', visibility: 'public', ...extra },
});
export const oclBox = (id: string, expression: string): ClassItem => ({
  kind: 'node',
  id,
  type: 'ClassOCLConstraint',
  data: { name: '', expression },
});

const handles = { sourceHandle: 'Right', targetHandle: 'Left' };
export const assoc = (id: string, source: string, target: string, data: Data = {}): ClassEdge =>
  ({ id, type: 'ClassBidirectional', source, target, ...handles, data: { points: [], ...data } }) as ClassEdge;
export const generalization = (id: string, source: string, target: string): ClassEdge =>
  ({ id, type: 'ClassInheritance', source, target, ...handles, data: { points: [] } }) as ClassEdge;

/** A v4 class diagram: each row goes into its class's `data` array, in the order given. */
export function classModel(items: ClassItem[], edges: ClassEdge[] = []): ClassModelLike {
  const nodes = items.flatMap((item) => {
    if (item.kind === 'class') {
      return [
        { id: item.id, type: 'class', position: { x: 0, y: 0 }, data: { attributes: [], methods: [], ...item.data } },
      ];
    }
    if (item.kind === 'node') return [{ id: item.id, type: item.type, position: { x: 0, y: 0 }, data: item.data }];
    return [];
  });
  for (const item of items) {
    if (item.kind !== 'row') continue;
    const owner = nodes.find((node) => node.id === item.owner);
    if (!owner) throw new Error(`no class ${item.owner} for row ${item.id}`);
    const data = owner.data as Data;
    data[item.field] = [...((data[item.field] as Data[] | undefined) ?? []), item.row];
  }
  return { nodes, edges };
}
