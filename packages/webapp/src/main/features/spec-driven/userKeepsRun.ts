/**
 * The question before the user's action replaces the open project while a Spec-Driven run works on
 * it: the switch stops the run. Ask it before anything is stored, so that "no" leaves nothing behind.
 */
import i18n from '../../shared/i18n';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import { findProjectLinkedTo } from '../../shared/services/github/continueFromGithub';
import type { AppDispatch, RootState } from '../../app/store/store';

export interface ProjectSwitch {
  /** The project that opens, or the repository it is opened from, when known: the open project itself stops nothing. */
  projectId?: string;
  repo?: { owner: string; repo: string };
  /** The open project is deleted: its run's files go with it. */
  deleting?: boolean;
}

/** Whether the user keeps the run working, so the project must not be switched. False when no run works. */
export const userKeepsRun =
  ({ projectId, repo, deleting = false }: ProjectSwitch = {}) =>
  async (_dispatch: AppDispatch, getState: () => RootState): Promise<boolean> => {
    const { specDriven, workspace } = getState();
    // A run that is only being prepared has made nothing yet.
    if (specDriven.runStatus !== 'running') return false;
    const target = projectId ?? (repo && findProjectLinkedTo(repo.owner, repo.repo)?.id);
    if (target && target === workspace.project?.id) return false;
    const text = deleting ? 'assistant.leaveRun.deleting' : 'assistant.leaveRun.switching';
    return !(await globalConfirm({
      title: i18n.t('assistant.leaveRun.title'),
      description: i18n.t(`${text}.description`, { project: workspace.project?.name }),
      confirmLabel: i18n.t(`${text}.confirm`),
      cancelLabel: i18n.t('assistant.leaveRun.stay'),
      variant: 'danger',
    }));
  };
