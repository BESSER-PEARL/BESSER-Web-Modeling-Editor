import React, { useSyncExternalStore } from 'react';
import { useAppSelector } from '../../app/store/hooks';
import { selectProject } from '../../app/store/workspaceSlice';
import {
  getPendingRepoResync,
  setPendingRepoResync,
  subscribePendingRepoResync,
} from '../../shared/services/github/pendingRepoResync';
import { ReSyncDialog } from './ReSyncDialog';

/**
 * The review of a repository's `.sql` file merged into the open project (see `pendingRepoResync`). It waits until the
 * project the merge was computed for is the open one.
 */
export const RepoResyncHost: React.FC = () => {
  const pending = useSyncExternalStore(subscribePendingRepoResync, getPendingRepoResync);
  const project = useAppSelector(selectProject);
  if (!pending || !project || project.id !== pending.projectId) return null;
  return (
    <ReSyncDialog
      project={project}
      open
      onOpenChange={(open) => {
        if (!open) setPendingRepoResync(null);
      }}
      read={{ response: pending.response, fileName: pending.fileName, recordTrace: pending.recordTrace }}
    />
  );
};
