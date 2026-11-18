/**
 * The project snapshot the assistant sends: the agent reads the active diagram's model from it
 * (`diagrams[type][currentDiagramIndices[type]].model`; protocol 2.2 dropped `activeModel`).
 */

/**
 * `snapshot` with the model of `diagramType`'s active tab replaced by `model`, for a message sent
 * right after an edit, before the stored project has caught up. The input is not changed; a
 * snapshot without that tab is returned as it is.
 */
export function snapshotWithModel<T>(
  snapshot: T,
  diagramType: string,
  indices: Record<string, number> | undefined,
  model: unknown,
): T {
  const diagrams = (snapshot as { diagrams?: Record<string, unknown> } | undefined)?.diagrams;
  const tabs = diagrams?.[diagramType];
  if (!Array.isArray(tabs) || model === undefined) return snapshot;
  const index = indices?.[diagramType] ?? 0;
  const tab = tabs[index];
  if (!tab || typeof tab !== 'object') return snapshot;
  const nextTabs = tabs.map((t, i) => (i === index ? { ...(tab as object), model } : t));
  return { ...(snapshot as object), diagrams: { ...diagrams, [diagramType]: nextTabs } } as T;
}
