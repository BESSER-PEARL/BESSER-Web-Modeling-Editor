/**
 * Merge the component diagram of an imported database (`componentDiagram` of the import, re-sync and
 * application-view responses) into the project's component diagram.
 *
 * Elements the import draws have ids starting with `db:`; the user's own do not, and are never touched. The
 * generated elements are one layout: a box that appears, goes or changes its tagged values moves every other box
 * and changes its size. So when the set of `db:` ids or the facts of one of them changed (a generator ran, a count
 * moved), the generated elements are replaced by the new build with the layout it gives, and an edge of theirs with
 * it. When nothing changed, they stay as the user left them (position, size, edits). Either way a name the user
 * gave is kept, and a name in the generated form (`<group> (N tables)`, `Views (N)`) follows the new count.
 */
type Json = Record<string, unknown>;

const IMPORTED_ID = /^db:/;
/** The name the import gives a group, a layer or a list of skipped constructs: `orders (7 tables)`, `Views (2)`. */
const GENERATED_NAME = /^.+ \(\d+ (tables?|entity|entities)\)$|^(Views|Triggers|Procedures) \(\d+\)$/;

interface DiagramPart {
  id: string;
  source?: string;
  target?: string;
  data?: { name?: string } & Json;
}

/** What a box shows of the build, apart from its name. */
const FACTS = ['tags', 'shownTags', 'stereotype'] as const;

const factsChanged = (before: DiagramPart, fresh: DiagramPart): boolean =>
  FACTS.some((key) => JSON.stringify(before.data?.[key]) !== JSON.stringify(fresh.data?.[key]));

const partsOf = (model: Json, key: 'nodes' | 'edges'): DiagramPart[] =>
  Array.isArray(model[key]) ? (model[key] as DiagramPart[]) : [];

export function mergeComponentDiagram(existing: Json | undefined, incoming: Json): Json {
  const current = existing ?? {};
  const incomingNodes = new Map(partsOf(incoming, 'nodes').map((node) => [node.id, node]));
  const incomingEdges = new Map(partsOf(incoming, 'edges').map((edge) => [edge.id, edge]));

  const imported = partsOf(current, 'nodes').filter((node) => IMPORTED_ID.test(node.id));
  const gone = new Set(imported.filter((node) => !incomingNodes.has(node.id)).map((node) => node.id));
  const rebuilt =
    gone.size > 0 ||
    [...incomingNodes.keys()].some((id) => IMPORTED_ID.test(id) && !imported.some((node) => node.id === id)) ||
    imported.some((node) => factsChanged(node, incomingNodes.get(node.id) as DiagramPart));

  const keptNodes = partsOf(current, 'nodes')
    .filter((node) => !gone.has(node.id))
    .map((node) => {
      const fresh = incomingNodes.get(node.id);
      if (!fresh) return node;
      const base = rebuilt ? fresh : node;
      const name = node.data?.name;
      const follows = typeof name === 'string' && GENERATED_NAME.test(name);
      return { ...base, data: { ...base.data, name: follows ? fresh.data?.name : name } } as DiagramPart;
    });
  const knownNodes = new Set(keptNodes.map((node) => node.id));
  const keptEdges = partsOf(current, 'edges')
    .filter((edge) => !(IMPORTED_ID.test(edge.id) && !incomingEdges.has(edge.id)) && !gone.has(edge.source ?? '') && !gone.has(edge.target ?? ''))
    .map((edge) => (rebuilt && incomingEdges.has(edge.id) ? incomingEdges.get(edge.id)! : edge));
  const knownEdges = new Set(keptEdges.map((edge) => edge.id));

  return {
    ...incoming,
    ...current,
    version: incoming.version,
    type: incoming.type,
    nodes: [...keptNodes, ...[...incomingNodes.values()].filter((node) => !knownNodes.has(node.id))],
    edges: [...keptEdges, ...[...incomingEdges.values()].filter((edge) => !knownEdges.has(edge.id))],
  };
}

/**
 * Refresh the pipeline diagram (View A) of an imported database from a new read.
 *
 * View A is a report: its statuses and tags follow the source, so the new read replaces the whole diagram. Only
 * the layout the user gave is kept, by id (position, size), so a re-sync does not undo a move.
 */
export function refreshPipelineDiagram(existing: Json | undefined, incoming: Json): Json {
  const placed = new Map(partsOf(existing ?? {}, 'nodes').map((node) => [node.id, node as DiagramPart & Json]));
  const nodes = partsOf(incoming, 'nodes').map((node) => {
    const before = placed.get(node.id);
    if (!before) return node;
    const { position, width, height, measured } = before as Json;
    return { ...node, ...(position ? { position } : {}), ...(width ? { width } : {}), ...(height ? { height } : {}), ...(measured ? { measured } : {}) };
  });
  return { ...incoming, nodes };
}
