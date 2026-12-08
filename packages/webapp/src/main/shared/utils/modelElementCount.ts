/**
 * Element count of a v4 model as the analytics events report it: every node
 * plus every row a node holds (attributes, methods, bodies, ...), which the
 * v3 format stored as elements of their own.
 */
export function countModelElements(model: unknown): number {
  const nodes = (model as { nodes?: unknown })?.nodes;
  if (!Array.isArray(nodes)) return 0;
  let count = 0;
  for (const node of nodes) {
    count += 1;
    const data = (node as { data?: Record<string, unknown> })?.data;
    if (!data || typeof data !== 'object') continue;
    for (const value of Object.values(data)) {
      if (!Array.isArray(value)) continue;
      count += value.filter(
        (row) => row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string',
      ).length;
    }
  }
  return count;
}
