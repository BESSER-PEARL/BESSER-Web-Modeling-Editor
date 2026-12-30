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

/** Two browser tabs changed a diagram: ask which version stays, and let `settle` put it in place. */
export function askWhichVersion(diagramId: string, title: string, settle: (keepsThis: boolean) => Promise<void> | void): Promise<void> {
  const settled = globalConfirm({
    title: i18n.t('editors.changedInOtherTab.title', { title }),
    description: i18n.t('editors.changedInOtherTab.description'),
    confirmLabel: i18n.t('editors.changedInOtherTab.keepThis'),
    cancelLabel: i18n.t('editors.changedInOtherTab.loadOther'),
    needsAnswer: true,
  }).then(settle).finally(() => open.delete(diagramId));
  open.set(diagramId, settled);
  return settled;
}
