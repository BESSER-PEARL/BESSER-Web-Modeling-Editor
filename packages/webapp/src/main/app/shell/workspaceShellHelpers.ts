// addDiagramThunk's message when a project already holds the maximum number
// of diagrams of a type.
export const DIAGRAM_LIMIT_REACHED = /limit of \d+ reached/i;

/** Message of a rejected thunk: `.unwrap()` rethrows a SerializedError (a plain object), not an Error. */
export const thunkErrorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return String(err);
};

export const isModelEmpty = (model: unknown): boolean => {
  if (!model || typeof model !== 'object') {
    return true;
  }
  // v4 models carry `nodes` / `edges` arrays; legacy v3 models `elements` / `relationships` records.
  const { nodes, edges, elements, relationships } = model as {
    nodes?: unknown[];
    edges?: unknown[];
    elements?: Record<string, unknown>;
    relationships?: Record<string, unknown>;
  };
  const hasNodes = Array.isArray(nodes) && nodes.length > 0;
  const hasEdges = Array.isArray(edges) && edges.length > 0;
  const hasElements = !!elements && Object.keys(elements).length > 0;
  const hasRelationships = !!relationships && Object.keys(relationships).length > 0;
  return !hasNodes && !hasEdges && !hasElements && !hasRelationships;
};
