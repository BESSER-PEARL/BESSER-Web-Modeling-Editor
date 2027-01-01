/**
 * Shifts all top-level nodes so their combined bounding box is centered at
 * canvas origin (0, 0). Mirrors the same transform in
 * bpmn-xml-importer.ts::centerOnOrigin so templates load centered in the
 * viewport — the same way imported .bpmn files do.
 *
 * Only root nodes move: React Flow child positions are relative to their
 * parent, so nested nodes (pool lanes, intent rows, …) follow automatically.
 * Absolute edge waypoints (`data.points`) are shifted by the same delta.
 * Anything that is not a v4 model is returned untouched.
 */
export function centerModelOnOrigin<T>(model: T): T {
  const m = model as unknown as {
    nodes?: Array<{
      parentId?: string;
      position: { x: number; y: number };
      width?: number;
      height?: number;
      measured?: { width?: number; height?: number };
    }>;
    edges?: Array<{ data?: { points?: Array<{ x: number; y: number }> } }>;
  };
  if (!Array.isArray(m?.nodes) || !Array.isArray(m?.edges)) return model;
  const roots = m.nodes.filter((n) => !n.parentId && n.position);
  if (roots.length === 0) return model;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const n of roots) {
    const width = n.width ?? n.measured?.width ?? 0;
    const height = n.height ?? n.measured?.height ?? 0;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + width);
    maxY = Math.max(maxY, n.position.y + height);
  }
  const dx = -Math.round((minX + maxX) / 2);
  const dy = -Math.round((minY + maxY) / 2);
  if (dx === 0 && dy === 0) return model;
  const nodes = m.nodes.map((n) =>
    n.parentId || !n.position ? n : { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } },
  );
  const edges = m.edges.map((e) =>
    Array.isArray(e.data?.points) && e.data.points.length > 0
      ? { ...e, data: { ...e.data, points: e.data.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) } }
      : e,
  );
  return { ...(model as object), nodes, edges } as T;
}
