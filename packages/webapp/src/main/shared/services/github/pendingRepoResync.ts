/**
 * The re-sync of a linked project from its repository's `.sql` file, waiting for the user's review.
 *
 * "Continue from GitHub" on a repo a project already links to reads the repo's `.sql` again and merges it into that
 * project like a re-sync. The merge is computed there, the review needs React: this holds the result between the
 * two, for the host (`RepoResyncHost`) to show once the project is open.
 */
import type { components } from '../../api/generated/besser-openapi';

export type RepoResyncResponse = components['schemas']['DbResyncResponse'];

export interface PendingRepoResync {
  projectId: string;
  /** The `.sql` file the repo was read from, kept as the import's name. */
  fileName: string;
  /** The user ticked "Record a trace of this import": applying turns recording on if the project has it off. */
  recordTrace: boolean;
  response: RepoResyncResponse;
}

let pending: PendingRepoResync | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export const getPendingRepoResync = (): PendingRepoResync | null => pending;

export function setPendingRepoResync(next: PendingRepoResync | null): void {
  pending = next;
  notify();
}

export function subscribePendingRepoResync(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
