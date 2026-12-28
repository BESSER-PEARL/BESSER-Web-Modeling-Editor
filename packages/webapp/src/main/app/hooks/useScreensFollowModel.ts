import { useFollowInPages } from './useFollowInPages';

/** Keeps the pages of the project on the names of its class diagram, whatever changed it: a person, the assistant, an import. */
export function useScreensFollowModel(): void {
  useFollowInPages(
    (tools, before, after) => tools.followModelInScreens(before, after),
    'Following the class diagram in the screens',
  );
}
