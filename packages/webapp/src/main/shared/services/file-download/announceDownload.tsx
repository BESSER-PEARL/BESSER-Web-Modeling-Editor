/**
 * What the user reads once a generated file is downloaded: its name and, for a web app, how to start it.
 */
import React, { useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Check, Copy } from 'lucide-react';
import { toast, type Id, type ToastOptions } from 'react-toastify';
import { Button } from '@/components/ui/button';
import i18n from '../../i18n';
import { promptForGitHubStarOnce } from '../githubStarPrompt';
import { hasAccounts, hasStartScript, startCommand, terminalOf, webAppFileName } from './webAppStart';

/** A phone or a tablet: it can hold the ZIP of a web app, but not start the app. */
const isTouchDevice = (): boolean => window.matchMedia?.('(pointer: coarse)')?.matches === true;

/** The name to save a generated file under: the server's, and for a web app one of its own (`webAppFileName`). */
export const downloadName = (generatorType: string | undefined, fileName: string): string =>
  generatorType === 'web_app' ? webAppFileName(fileName) : fileName;

const Download: React.FC<{ href: string; children?: ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">
    {children}
  </a>
);

/** From the downloaded ZIP to the running app: what the computer needs, and the one command. */
const StartWebApp: React.FC<{ fileName: string; accounts: boolean }> = ({ fileName, accounts }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const commandRef = useRef<HTMLElement>(null);
  const command = startCommand(fileName);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard, as on a page without HTTPS: the command is selected, ready for the user's own copy.
      if (commandRef.current) window.getSelection()?.selectAllChildren(commandRef.current);
    }
  };

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        <Trans
          i18nKey="generation.toasts.webAppNeeds"
          components={{
            python: <Download href="https://www.python.org/downloads/" />,
            node: <Download href="https://nodejs.org/en/download" />,
          }}
        />
      </p>
      <p>{t('generation.toasts.webAppCommand', { terminal: terminalOf() })}</p>
      <div className="flex flex-col items-end gap-1.5 rounded-md border border-border bg-muted/50 p-2">
        <code ref={commandRef} className="w-full select-text break-words font-mono text-xs leading-relaxed text-foreground">{command}</code>
        <Button type="button" size="xs" onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span aria-live="polite">{t(copied ? 'generation.toasts.webAppCommandCopied' : 'generation.toasts.webAppCopyCommand')}</span>
        </Button>
      </div>
      {accounts && <p>{t('generation.toasts.webAppFirstAccount')}</p>}
      <p className="text-xs text-muted-foreground">{t('generation.toasts.webAppCommandNote')}</p>
    </div>
  );
};

/** The shown message about a web app: it stays open, so the next one takes its place. */
let webAppMessage: Id | undefined;

/**
 * Say that `file`, made by `generatorType`, was downloaded as `fileName` (from `downloadName`). The message about a web
 * app also says how to get from the ZIP to the running app, as many other results are no app: with one command, or with
 * the README inside where there is no single app to start. It stays until the user closes it, and only then asks for a
 * GitHub star, so that nothing competes with the next step.
 *
 * `show` displays the message, by default as a success toast.
 */
export async function announceDownload(
  generatorType: string | undefined,
  fileName: string,
  file: Blob,
  show: (message: ReactNode, options?: ToastOptions) => Id = toast.success,
): Promise<void> {
  if (generatorType !== 'web_app') {
    show(i18n.t('generation.toasts.fileDownloaded', { file: fileName }));
    return;
  }
  const onPhone = isTouchDevice();
  const canStart = !onPhone && (await hasStartScript(file).catch(() => false));
  const accounts = canStart && (await hasAccounts(file).catch(() => false));
  if (webAppMessage !== undefined) toast.dismiss(webAppMessage);
  webAppMessage = show(
    <div className="flex flex-col gap-1 [overflow-wrap:anywhere]">
      <p className="font-medium">{i18n.t('generation.toasts.webAppDownloaded', { file: fileName })}</p>
      {canStart ? (
        <StartWebApp fileName={fileName} accounts={accounts} />
      ) : (
        <p className="text-sm">{i18n.t(onPhone ? 'generation.toasts.webAppNextStepPhone' : 'generation.toasts.webAppNextStep')}</p>
      )}
    </div>,
    { autoClose: false, closeOnClick: false, onClose: promptForGitHubStarOnce },
  );
}
