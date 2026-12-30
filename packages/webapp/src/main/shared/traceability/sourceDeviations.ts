import type { SourceImportDeviation } from '../types/project';
import { isCodeArtifact } from '../types/traceability';
import type { TraceArtifact } from '../types/traceability';
import type { TraceIndex } from './traceQueries';

/** Whether a model was recovered from this artifact: a file or schema a `ModelExtraction` read, not a generated one. */
export function isRecoverySource(index: TraceIndex, artifact: TraceArtifact): boolean {
  if (!isCodeArtifact(artifact) || artifact.parentId) return false;
  return index.trace.operations.some((operation) => operation.type === 'ModelExtraction' && operation.reads.includes(artifact.id));
}

/** Whether an artifact is the source file a model was recovered from, or a fragment of it. */
export function inRecoverySource(index: TraceIndex, artifact: TraceArtifact): boolean {
  let top = artifact;
  // The step cap guards against a parent cycle in a hand-edited trace.
  for (let steps = 0; top.parentId && steps <= index.artifacts.size; steps += 1) {
    const parent = index.artifacts.get(top.parentId);
    if (!parent) break;
    top = parent;
  }
  return isRecoverySource(index, top);
}
