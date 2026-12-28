import { useEffect, useRef } from 'react';
import { loadedPageTools, loadPageTools, type PageTools } from '../../features/editors';
import { notifyError } from '../../shared/services/errors/reportError';
import type { BesserProject } from '../../shared/types/project';
import { useAppSelector } from '../store/hooks';
import { selectProject } from '../store/workspaceSlice';

/**
 * Calls `follow` with the open project after each change, and with what it was before: undefined for a project just
 * opened. The page tools load with the first project; the changes made until then are followed as one.
 */
export function useFollowInPages(
  follow: (tools: PageTools, before: BesserProject | undefined, after: BesserProject) => void,
  context: string,
): void {
  const project = useAppSelector(selectProject);
  /** The project now, what it was at the last call, and whether `follow` got it as just opened. */
  const latestRef = useRef(project);
  const followedRef = useRef<typeof project>(null);
  const openedRef = useRef<string | null>(null);

  useEffect(() => {
    latestRef.current = project;
    if (!project) {
      followedRef.current = null;
      return;
    }
    // What the project was when it opened counts as before for what changes until the tools are there
    if (followedRef.current?.id !== project.id) {
      followedRef.current = project;
      openedRef.current = null;
    }
    const catchUp = (tools: PageTools) => {
      const [before, after] = [followedRef.current, latestRef.current];
      if (!before || !after || before.id !== after.id) return;
      followedRef.current = after;
      try {
        if (openedRef.current !== after.id) follow(tools, undefined, after);
        openedRef.current = after.id;
        if (before !== after) follow(tools, before, after);
      } catch (error) {
        notifyError(context)(error);
      }
    };
    const tools = loadedPageTools();
    if (tools) catchUp(tools);
    // Offline, say: the next change tries again, and nothing the user did has failed
    else loadPageTools().then(catchUp, (error) => console.warn(`[${context}] The page tools did not load`, error));
    // `follow` and `context` are constants of the caller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);
}
