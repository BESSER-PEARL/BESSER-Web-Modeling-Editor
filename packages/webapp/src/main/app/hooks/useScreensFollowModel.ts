import { useEffect, useRef } from 'react';
import { followModelInScreens } from '../../features/editors/gui/followModelInProject';
import { notifyError } from '../../shared/services/errors/reportError';
import { useAppSelector } from '../store/hooks';
import { selectProject } from '../store/workspaceSlice';

/** Keeps the pages of the project on the names of its class diagram, whatever changed it: a person, the assistant, an import. */
export function useScreensFollowModel(): void {
  const project = useAppSelector(selectProject);
  const previousRef = useRef<typeof project>(null);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = project;
    if (!project) return;
    try {
      followModelInScreens(previous?.id === project.id ? previous : undefined, project);
    } catch (error) {
      notifyError('Following the class diagram in the screens')(error);
    }
  }, [project]);
}
