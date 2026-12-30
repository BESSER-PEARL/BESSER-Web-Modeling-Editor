import { isCodeArtifact, isModelArtifact } from '../types/traceability';
import type { CodeArtifact, TraceArtifact } from '../types/traceability';
import { inRecoverySource } from './sourceDeviations';
import type { TraceIndex } from './traceQueries';
import { fragmentLines } from './traceQueries';

/** The source code to show for a selected row of the lineage: a block of the source file and the lines inside it to point at. */
export interface SourceView {
  /** The recovered source file (a dump, say). */
  file: CodeArtifact;
  /** The block shown: a table's statement. */
  block: CodeArtifact;
  /** The part of the block the selection was read from: the block itself, or a column inside it. */
  focus: CodeArtifact;
  /** The block's lines, or null when the file's content was not kept. */
  lines: string[] | null;
}

const isFragment = (artifact: TraceArtifact | undefined): artifact is CodeArtifact =>
  !!artifact && isCodeArtifact(artifact) && artifact.startLine !== undefined;

/** Whether the trace has a source file a model was recovered from, with fragments (tables) read from it. */
export function hasSourceFragments(index: TraceIndex): boolean {
  for (const artifact of index.artifacts.values()) {
    if (isFragment(artifact) && inRecoverySource(index, artifact)) return true;
  }
  return false;
}

/**
 * The source code behind a selected artifact: a fragment of the source file (a table or a column), or a model
 * element recovered from one (the class a table became). Null for anything else.
 */
export function sourceViewOf(index: TraceIndex, id: string | undefined): SourceView | null {
  const artifact = id ? index.artifacts.get(id) : undefined;
  if (!artifact) return null;
  let focus: CodeArtifact | undefined;
  if (isFragment(artifact) && inRecoverySource(index, artifact)) {
    focus = artifact;
  } else if (isModelArtifact(artifact)) {
    for (const link of index.linksByTarget.get(artifact.id) ?? []) {
      const source = index.artifacts.get(link.sourceId);
      if (isFragment(source) && inRecoverySource(index, source)) {
        focus = source;
        break;
      }
    }
  }
  if (!focus) return null;
  const parent = focus.parentId ? index.artifacts.get(focus.parentId) : undefined;
  const block = isFragment(parent) ? parent : focus;
  const file = block.parentId ? index.artifacts.get(block.parentId) : undefined;
  if (!isCodeArtifact(file)) return null;
  return { file, block, focus, lines: fragmentLines({ fragment: block, file }) };
}
