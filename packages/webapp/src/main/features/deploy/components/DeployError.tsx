/**
 * Why a test-link deploy failed. The app host sends up to ten lines: the first
 * says what went wrong, the rest (a build log, a traceback) is detail, folded
 * away in a block that wraps and scrolls.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export const splitDeployError = (message: string): { summary: string; detail: string } => {
  const [summary = '', ...rest] = message.trim().split(/\r?\n/);
  return { summary, detail: rest.join('\n').trim() };
};

export const DeployError: React.FC<{ message: string; className?: string }> = ({ message, className }) => {
  const { t } = useTranslation();
  const { summary, detail } = splitDeployError(message);
  return (
    <div
      role="alert"
      className={cn(
        'flex min-w-0 flex-col gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive',
        className,
      )}
    >
      <p className="break-words">{summary}</p>
      {detail && (
        <details className="group text-xs">
          <summary className="cursor-pointer select-none text-destructive/80 hover:text-destructive">
            {t('deploy.testLink.errorDetails')}
          </summary>
          <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border/60 bg-background/80 p-2 font-mono text-[11px] leading-4 text-foreground/80">
            {detail}
          </pre>
        </details>
      )}
    </div>
  );
};
