import { useEffect, useRef } from 'react';
import { renameAppInScreens } from '../../features/editors/gui/appNameInProject';
import { notifyError } from '../../shared/services/errors/reportError';
import { useAppSelector } from '../store/hooks';
import { selectProject } from '../store/workspaceSlice';

/**
 * Keeps the header of the app's screens on the app's name, whatever changed it: the project's name, or, for a project
 * that has none, the title of its class diagram or the choice of another one.
 */
export function useAppNameInScreens(): void {
  const project = useAppSelector(selectProject);
  const previousRef = useRef(project);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = project;
    if (!project || previous?.id !== project.id) return;
    try {
      renameAppInScreens(previous, project);
    } catch (error) {
      notifyError('Renaming the app in its screens')(error);
    }
  }, [project]);
}
