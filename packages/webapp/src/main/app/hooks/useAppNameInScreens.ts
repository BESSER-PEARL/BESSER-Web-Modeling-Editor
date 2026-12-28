import { useFollowInPages } from './useFollowInPages';

/**
 * Keeps the header of the app's screens on the app's name, whatever changed it: the project's name, or, for a project
 * that has none, the title of its class diagram or the choice of another one.
 */
export function useAppNameInScreens(): void {
  useFollowInPages((tools, before, after) => {
    if (before) tools.renameAppInScreens(before, after);
  }, 'Renaming the app in its screens');
}
