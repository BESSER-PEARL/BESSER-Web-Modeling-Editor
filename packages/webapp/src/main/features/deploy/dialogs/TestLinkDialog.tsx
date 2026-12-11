/**
 * Test link: the project's web app on a temporary link (state in `useTestLink`).
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Check, Copy, ExternalLink, Link2, Loader2, PanelRight, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { reportError } from '../../../shared/services/errors/reportError';
import { DeployError } from '../components/DeployError';
import { DeployWarnings } from '../components/DeployWarnings';
import type { TestLinkView } from '../hooks/useTestLink';

interface TestLinkDialogProps {
  open: boolean;
  view: TestLinkView;
  /** What may not work behind the test link, from the last deploy; shown with the ready app. */
  warnings: string[];
  /** The app host's lifetime of an app, once a deploy or status said it. */
  lifetimeHours: number | null;
  removing: boolean;
  onOpenChange: (open: boolean) => void;
  /** Deploys the generator's web app. */
  onDeploy: () => void;
  /** Tries the failed deploy again. */
  onRetry: () => void;
  onRemove: () => void;
  /** Shows the app in the editor's side panel; undefined where there is no room for it. */
  onShowInEditor?: () => void;
}

const CopyLinkButton: React.FC<{ url: string }> = ({ url }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1.5"
      onClick={() =>
        navigator.clipboard.writeText(url).then(
          () => setCopied(true),
          // The browser refused (no permission): the link above can still be selected.
          () => reportError(t('assistant.chatKit.copyFailed')),
        )
      }
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? t('deploy.testLink.copied') : t('deploy.testLink.copy')}
    </Button>
  );
};

export const TestLinkDialog: React.FC<TestLinkDialogProps> = ({
  open,
  view,
  warnings,
  lifetimeHours,
  removing,
  onOpenChange,
  onDeploy,
  onRetry,
  onRemove,
  onShowInEditor,
}) => {
  const { t, i18n } = useTranslation();
  const busy = view.kind === 'checking' || view.kind === 'starting' || view.kind === 'deploying';

  const lifetime =
    lifetimeHours === null
      ? null
      : lifetimeHours % 24 === 0
        ? t('deploy.testLink.days', { count: lifetimeHours / 24 })
        : t('deploy.testLink.hours', { count: lifetimeHours });

  const facts = (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground">
      <li>{t('deploy.testLink.anyone')}</li>
      <li>{t('deploy.testLink.technology')}</li>
      <li>{t('deploy.testLink.testDataOnly')}</li>
      <li>{t('deploy.testLink.noData')}</li>
      <li>{t('deploy.testLink.dataOnUpdate')}</li>
      <li>
        {lifetime ? t('deploy.testLink.removedAfter', { duration: lifetime }) : t('deploy.testLink.removedLater')}
      </li>
    </ul>
  );

  const progress = (label: string, hint?: string) => (
    <div role="status" className="flex items-start gap-3 rounded-md border border-border/70 bg-muted/40 px-3 py-3">
      <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-brand" />
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
    </div>
  );

  const closeButton = (
    <Button variant="outline" onClick={() => onOpenChange(false)}>
      {t('common.close')}
    </Button>
  );

  const deployButton = (label: string, onClick = onDeploy) => (
    <Button onClick={onClick} className="gap-1.5">
      <Link2 className="size-4" />
      {label}
    </Button>
  );

  let body: React.ReactNode;
  let footer: React.ReactNode;
  switch (view.kind) {
    case 'checking':
      body = progress(t('deploy.testLink.checking'));
      footer = closeButton;
      break;
    case 'starting':
    case 'deploying':
      body = view.previous
        ? progress(t('deploy.appPreview.updating'), t('deploy.appPreview.updatingHint'))
        : progress(t('deploy.testLink.deploying'), t('deploy.testLink.deployingHint'));
      footer = closeButton;
      break;
    case 'ready': {
      const expires = view.expires
        ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
            new Date(view.expires * 1000),
          )
        : null;
      body = (
        <>
          <div className="flex items-center gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-success">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{t('deploy.testLink.ready')}</span>
          </div>
          <DeployWarnings warnings={warnings} className="rounded-md border px-3 py-2" />
          <div className="flex flex-col gap-2 rounded-md border border-border/70 px-3 py-2.5">
            <div className="flex flex-col gap-0.5">
              <a
                href={view.url}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all font-mono text-xs text-foreground underline-offset-4 hover:underline"
              >
                {view.url}
              </a>
              <span className="text-xs text-muted-foreground">
                {t(view.source === 'agent_run' ? 'deploy.testLink.fromAgentRun' : 'deploy.testLink.fromGenerator')}
                {expires && ` · ${t('deploy.testLink.expires', { date: expires })}`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" className="gap-1.5">
                <a href={view.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-4" />
                  {t('deploy.testLink.open')}
                </a>
              </Button>
              {onShowInEditor && (
                <Button variant="outline" size="sm" className="gap-1.5" onClick={onShowInEditor}>
                  <PanelRight className="size-4" />
                  {t('deploy.appPreview.show')}
                </Button>
              )}
              <CopyLinkButton url={view.url} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('deploy.testLink.redeployHint')} {t('deploy.testLink.dataOnUpdate')}
          </p>
        </>
      );
      footer = (
        <>
          <Button variant="outline" onClick={onRemove} disabled={removing} className="gap-1.5 sm:mr-auto">
            {removing ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            {t('deploy.testLink.remove')}
          </Button>
          <Button variant="outline" onClick={onDeploy} disabled={removing} className="gap-1.5">
            <RefreshCw className="size-4" />
            {t('deploy.testLink.deployAgain')}
          </Button>
          <Button onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
        </>
      );
      break;
    }
    case 'failed':
      body = (
        <>
          <DeployError message={view.message} />
          {view.previous && <p className="text-xs text-muted-foreground">{t('deploy.testLink.previousStillOnline')}</p>}
        </>
      );
      footer = (
        <>
          {closeButton}
          {deployButton(t('common.retry'), onRetry)}
        </>
      );
      break;
    case 'expired':
      body = (
        <>
          <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-warning">
            {t('deploy.testLink.expired')}
          </p>
          {facts}
        </>
      );
      footer = (
        <>
          {closeButton}
          {deployButton(t('deploy.testLink.get'))}
        </>
      );
      break;
    default:
      body = facts;
      footer = (
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          {deployButton(t('deploy.testLink.get'))}
        </>
      );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="size-5" />
            {t('deploy.testLink.title')}
          </DialogTitle>
          <DialogDescription>{t('deploy.testLink.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm" aria-busy={busy}>
          {body}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
