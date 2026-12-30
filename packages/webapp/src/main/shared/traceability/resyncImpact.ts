import type { TraceFile } from '../types/traceability';
import { isModelArtifact } from '../types/traceability';
import { generatedFrom, MAX_PARENT_DEPTH, traceIndexOf } from './traceQueries';

/** A generated file a re-sync's changes reach, with the lines generated from the changed elements. */
export interface AffectedFile {
  path: string;
  /** `[start, end]` line ranges, ascending; empty when a link points at the whole file. */
  lines: Array<[number, number]>;
}

/**
 * The generated files whose code came from the changed elements (or from the class that holds a changed member), by
 * the trace links of the latest generation of each file. Elements the trace does not know are skipped.
 */
export function affectedFiles(trace: TraceFile, changedElementIds: readonly string[]): AffectedFile[] {
  const index = traceIndexOf(trace);
  const byElement = new Map(trace.artifacts.filter(isModelArtifact).map((a) => [a.elementId, a]));
  const sources = new Set<string>();
  for (const elementId of changedElementIds) {
    let current = byElement.get(elementId);
    // The element and the owners up to, not including, the diagram: a changed column changes its table's code.
    for (let steps = 0; current?.parentId && steps < MAX_PARENT_DEPTH; steps += 1) {
      sources.add(current.id);
      current = index.artifacts.get(current.parentId) as typeof current;
    }
  }
  const reached = [...sources].flatMap((id) => generatedFrom(index, id));
  const pathOf = (entry: (typeof reached)[number]) => entry.file?.path ?? entry.fragment.path ?? entry.fragment.name;
  const newest = new Map<string, string>();
  for (const entry of reached) {
    const path = pathOf(entry);
    const known = newest.get(path);
    if (known === undefined || entry.link.timestamp > known) newest.set(path, entry.link.timestamp);
  }
  const files = new Map<string, Array<[number, number]>>();
  for (const entry of reached) {
    const path = pathOf(entry);
    if (entry.link.timestamp !== newest.get(path)) continue;
    const ranges = files.get(path) ?? [];
    const { startLine, endLine } = entry.fragment;
    if (startLine !== undefined && endLine !== undefined && !ranges.some(([a, b]) => a === startLine && b === endLine)) {
      ranges.push([startLine, endLine]);
    }
    files.set(path, ranges);
  }
  return [...files]
    .map(([path, lines]) => ({ path, lines: lines.sort((a, b) => a[0] - b[0]) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
