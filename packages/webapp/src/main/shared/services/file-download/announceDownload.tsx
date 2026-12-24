/**
 * What the user reads once a generated file is downloaded: its name and, for a web app, what to do with it.
 */
import React, { type ReactNode } from 'react';
import { toast, type Id, type ToastOptions } from 'react-toastify';
import i18n from '../../i18n';
import { promptForGitHubStarOnce } from '../githubStarPrompt';

/** A phone or a tablet: it can hold the ZIP of a web app, but not start the app. */
const isTouchDevice = (): boolean => window.matchMedia?.('(pointer: coarse)')?.matches === true;

/** The shown message about a web app: it stays open, so the next one takes its place. */
let webAppMessage: Id | undefined;

/**
 * Say that `fileName`, made by `generatorType`, was downloaded. The message about a web app also says how to get from
 * the ZIP to the running app: every web app has a README, while many other results have none or are no app. It stays
 * until the user closes it, and only then asks for a GitHub star, so that nothing competes with the next step.
 *
 * `show` displays the message, by default as a success toast.
 */
export function announceDownload(
  generatorType: string | undefined,
  fileName: string,
  show: (message: ReactNode, options?: ToastOptions) => Id = toast.success,
): void {
  if (generatorType !== 'web_app') {
    show(i18n.t('generation.toasts.fileDownloaded', { file: fileName }));
    return;
  }
  if (webAppMessage !== undefined) toast.dismiss(webAppMessage);
  webAppMessage = show(
    <div className="flex flex-col gap-1 [overflow-wrap:anywhere]">
      <p className="font-medium">{i18n.t('generation.toasts.webAppDownloaded', { file: fileName })}</p>
      <p className="text-sm">
        {i18n.t(isTouchDevice() ? 'generation.toasts.webAppNextStepPhone' : 'generation.toasts.webAppNextStep')}
      </p>
    </div>,
    { autoClose: false, closeOnClick: false, onClose: promptForGitHubStarOnce },
  );
}
