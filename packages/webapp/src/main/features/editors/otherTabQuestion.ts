import type { Store } from '@reduxjs/toolkit';
import type { RootState } from '../../app/store/store';
import { diagramChangedInOtherTab, selectActiveDiagram, selectProject, type DiagramTarget } from '../../app/store/workspaceSlice';
import i18n from '../../shared/i18n';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';

/** The diagrams whose version the user has not picked yet, by id; each ends once the picked one is in place. */
const open = new Map<string, Promise<void>>();

/** Whether the user is being asked which version stays: of this diagram, or of any. Nothing may write it until then. */
export const isAskedAbout = (diagramId?: string): boolean => (diagramId ? open.has(diagramId) : open.size > 0);

/** For a change that can wait until the user has picked: it then starts from the version that stayed. */
export async function untilVersionsPicked(): Promise<void> {
  while (open.size > 0) await Promise.allSettled(open.values());
}

/**
 * Two browser tabs changed a diagram: ask which version stays, and let `settle` put it in place. It returns whether the
 * editor that asked is still the open one. If not, an editor opened for the diagram meanwhile shows what is stored now.
 */
export function askWhichVersion(
  store: Pick<Store<RootState>, 'dispatch' | 'getState'>,
  { projectId, diagramId }: DiagramTarget,
  title: string,
  settle: (keepsThis: boolean) => Promise<boolean> | boolean,
): Promise<void> {
  const settled = globalConfirm({
    title: i18n.t('editors.changedInOtherTab.title', { title }),
    description: i18n.t('editors.changedInOtherTab.description'),
    confirmLabel: i18n.t('editors.changedInOtherTab.keepThis'),
    cancelLabel: i18n.t('editors.changedInOtherTab.loadOther'),
    needsAnswer: true,
  }).then(settle).finally(() => open.delete(diagramId)).then((isStillOpen) => {
    const state = store.getState();
    if (isStillOpen || selectProject(state)?.id !== projectId || selectActiveDiagram(state)?.id !== diagramId) return;
    store.dispatch(diagramChangedInOtherTab());
  });
  open.set(diagramId, settled);
  return settled;
}
