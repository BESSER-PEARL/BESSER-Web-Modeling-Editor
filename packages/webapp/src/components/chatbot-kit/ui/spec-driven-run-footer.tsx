/**
 * The run card's footer: the live runtime meter and the run controls
 * (download, save to GitHub, finish now, stop). Split out of spec-driven-card.tsx.
 */
import { Download, FastForward, Github, Loader2, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useFinishNowOffered } from '@/components/chatbot-kit/hooks/use-finish-now-offered';
import type { useSpecDrivenCardActions } from '@/components/chatbot-kit/hooks/use-spec-driven-card-actions';
import { formatDuration } from '@/components/chatbot-kit/ui/spec-driven-run-meta';

export function RunControlsFooter({
  runId,
  elapsedSeconds,
  maxRuntime,
  showStop,
  checksBegun,
  canRedownload,
  canPush,
  needsDownload,
  onPushToGithub,
  actions,
}: {
  runId?: string;
  /** The runtime so far; the meter is hidden when undefined. */
  elapsedSeconds?: number;
  maxRuntime?: number;
  showStop: boolean;
  /** The run reached its checks: finishing early no longer applies. */
  checksBegun: boolean;
  canRedownload: boolean;
  canPush: boolean;
  needsDownload?: boolean;
  onPushToGithub?: (runId: string) => void;
  actions: ReturnType<typeof useSpecDrivenCardActions>;
}) {
  const { t } = useTranslation();
  const finishNowOffered = useFinishNowOffered();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border bg-muted/60 px-3 py-1.5 text-xs">
      {elapsedSeconds !== undefined ? (
        <span className="font-mono tabular-nums text-muted-foreground">
          {formatDuration(elapsedSeconds)}
          {typeof maxRuntime === 'number' ? ` / ${formatDuration(maxRuntime)}` : ''}
        </span>
      ) : null}
      <span className="ml-auto flex items-center gap-2">
        {actions.redownloadState === 'failed' ? (
          <span className="text-2xs text-red-600 dark:text-red-400">Retry failed</span>
        ) : null}
        {actions.canDetDownload ? (
          <Button
            type="button"
            size="xs"
            variant={actions.hasDownloaded ? 'outline' : 'default'}
            onClick={actions.handleDeterministicDownload}
          >
            <Download />
            {actions.hasDownloaded ? 'Download again' : 'Download'}
          </Button>
        ) : null}
        {canRedownload
          ? (() => {
              // First save vs. re-download. Before the user has saved
              // the artifact (the run no longer auto-downloads), show a
              // prominent primary "Download" button to signal the
              // pending action; afterwards fall back to a subtle
              // "Download again".
              const isFirstSave = needsDownload === true && !actions.hasDownloaded;
              return (
                <Button
                  type="button"
                  size="xs"
                  variant={isFirstSave ? 'default' : 'outline'}
                  onClick={() => void actions.handleRedownload()}
                  disabled={actions.redownloadState === 'busy'}
                >
                  {actions.redownloadState === 'busy' ? <Loader2 className="animate-spin" /> : <Download />}
                  {isFirstSave ? 'Download' : 'Download again'}
                </Button>
              );
            })()
          : null}
        {canPush && onPushToGithub && runId ? (
          <Button type="button" size="xs" variant="outline" onClick={() => onPushToGithub(runId)}>
            <Github />
            Save to GitHub
          </Button>
        ) : null}
        {showStop && finishNowOffered ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={actions.handleFinish}
            disabled={actions.finishRequested || actions.stopRequested || checksBegun}
            title={t(checksBegun ? 'assistant.runCard.finishNowChecksBegun' : 'assistant.runCard.finishNowHint')}
          >
            <FastForward />
            {actions.finishRequested ? t('assistant.runCard.finishing') : t('assistant.runCard.finishNow')}
          </Button>
        ) : null}
        {showStop ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={actions.handleStop}
            disabled={actions.stopRequested}
            className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-800/40 dark:text-red-400 dark:hover:bg-red-950/30 dark:hover:text-red-300"
          >
            <Square />
            {actions.stopRequested ? 'Stopping…' : 'Stop'}
          </Button>
        ) : null}
      </span>
      {showStop && actions.finishRequested && !checksBegun ? (
        <p className="w-full text-2xs text-muted-foreground">{t('assistant.runCard.finishingNote')}</p>
      ) : null}
      {showStop && actions.finishFailed && !actions.finishRequested && !actions.stopRequested && !checksBegun ? (
        <p className="w-full text-2xs text-red-600 dark:text-red-400">{t('assistant.runCard.finishNowFailed')}</p>
      ) : null}
    </div>
  );
}
