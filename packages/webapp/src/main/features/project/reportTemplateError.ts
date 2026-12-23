import i18n from '../../shared/i18n';
import { reportError } from '../../shared/services/errors/reportError';

/** Tell the user that a template did not open. */
export function reportTemplateError(error: unknown): void {
  const reason = error instanceof Error ? error.message : i18n.t('project.templates.unknownError');
  reportError(i18n.t('project.templates.toasts.loadFailed', { error: reason }), {
    error,
    // The id of the message that browser storage is full (ProjectStorageRepository): while that one, which says
    // what to do, is on screen, this one does not come on top of it.
    toastId: 'localStorage-save-failed-full',
  });
}
