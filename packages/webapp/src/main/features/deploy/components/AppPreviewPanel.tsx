/**
 * The project's test app inside the editor, beside the canvas. It shows the
 * same `useTestLink` state as the test-URL dialog; it only renders it. During
 * an update, and after one failed, it keeps showing the version that still runs.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppWindow, ExternalLink, Link2, Loader2, RotateCw, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { readAppPreviewWidth, writeAppPreviewWidth } from '../../../shared/services/storage/testAppStorage';
import { shownApp, type TestLinkView } from '../hooks/useTestLink';
import { DeployError } from './DeployError';
import { DeployWarnings } from './DeployWarnings';

/** Published so fixed elements (the assistant bubble) move out of the panel's way; the panel's own width. */
const PANEL_WIDTH_VAR = '--app-preview-width';
export const MIN_PANEL_WIDTH = 400;
/** What the panel leaves for the sidebar and the canvas. */
export const MIN_ROOM_BESIDE = 560;
const KEY_STEP = 32;

/** The panel's width in a window `viewport` wide: about half of it by default, within the bounds. */
export const clampPanelWidth = (width: number, viewport: number): number =>
  Math.round(Math.min(Math.max(width, MIN_PANEL_WIDTH), Math.max(MIN_PANEL_WIDTH, viewport - MIN_ROOM_BESIDE)));

interface AppPreviewPanelProps {
  view: TestLinkView;
  /** What may not work behind the test URL, from the last deploy; shown above the ready app until dismissed. */
  warnings: string[];
  /** The project has a web app (a class diagram and a GUI) to deploy. */
  canDeploy: boolean;
  /** Deploys the generator's web app. */
  onDeploy: () => void;
  /** Tries the failed deploy again. */
  onRetry: () => void;
  /** Removes the app from the app host: the URL stops working. */
  onRemove: () => void;
  onClose: () => void;
}

const IconButton: React.FC<{ label: string; children: React.ReactElement }> = ({ label, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="bottom">{label}</TooltipContent>
  </Tooltip>
);

/** The panel's width: chosen by dragging its left edge or with the arrow keys, kept for the tab. */
function usePanelWidth() {
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const [chosen, setChosen] = useState<number | null>(readAppPreviewWidth);
  const width = clampPanelWidth(chosen ?? viewport / 2, viewport);

  useEffect(() => {
    const handleResize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.style.setProperty(PANEL_WIDTH_VAR, `${width}px`);
  }, [width]);
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty(PANEL_WIDTH_VAR);
    },
    [],
  );

  const choose = (next: number, keep: boolean) => {
    const clamped = clampPanelWidth(next, viewport);
    setChosen(clamped);
    if (keep) writeAppPreviewWidth(clamped);
  };
  return { width, max: clampPanelWidth(Infinity, viewport), choose };
}

export const AppPreviewPanel: React.FC<AppPreviewPanelProps> = ({
  view,
  warnings,
  canDeploy,
  onDeploy,
  onRetry,
  onRemove,
  onClose,
}) => {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLElement>(null);
  const { width, max, choose } = usePanelWidth();
  const [dragging, setDragging] = useState(false);
  const [reloads, setReloads] = useState(0);
  const app = shownApp(view);
  /** Who wrote the app and its technology. */
  const stack = app
    ? t(app.source === 'agent_run' ? 'deploy.appPreview.fromAgentRun' : 'deploy.appPreview.fromGenerator')
    : '';
  // A new version (deployedAt) or the reload button loads the app again.
  const frameKey = app ? `${app.deployedAt ?? ''}:${reloads}` : null;
  const [loadedFrame, setLoadedFrame] = useState<string | null>(null);
  // The warnings dismissed; a new deploy's warnings are a new list, so they show again.
  const [dismissedWarnings, setDismissedWarnings] = useState<string[] | null>(null);
  const busy = view.kind === 'checking' || view.kind === 'starting' || view.kind === 'deploying';

  const widthAt = (clientX: number) => (panelRef.current?.getBoundingClientRect().right ?? window.innerWidth) - clientX;
  const endDrag = (event: React.PointerEvent) => {
    if (!dragging) return;
    setDragging(false);
    choose(widthAt(event.clientX), true);
  };
  const resizeHandle = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('deploy.appPreview.resize')}
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => dragging && choose(widthAt(event.clientX), false)}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={(event) => {
        const keys: Record<string, number> = {
          ArrowLeft: width + KEY_STEP,
          ArrowRight: width - KEY_STEP,
          Home: MIN_PANEL_WIDTH,
          End: max,
        };
        const next = keys[event.key];
        if (next === undefined) return;
        event.preventDefault();
        choose(next, true);
      }}
      className="group absolute inset-y-0 -left-1.5 z-20 flex w-3 cursor-col-resize justify-center focus-visible:outline-none"
    >
      <span
        className={`h-full w-0.5 transition-colors group-hover:bg-brand/60 group-focus-visible:bg-brand ${dragging ? 'bg-brand' : 'bg-transparent'}`}
      />
    </div>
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

  /** `gated`: deploys the generator's web app, so it needs one in the project. */
  const deployButton = (label: string, onClick: () => void, gated: boolean) => (
    <div className="flex flex-col items-start gap-1.5">
      <Button
        size="sm"
        className="gap-1.5"
        onClick={onClick}
        disabled={gated && !canDeploy}
        aria-describedby={gated && !canDeploy ? 'app-preview-needs-web-app' : undefined}
      >
        <Link2 className="size-4" />
        {label}
      </Button>
      {gated && !canDeploy && (
        <p id="app-preview-needs-web-app" className="text-xs text-muted-foreground">
          {t('menu.deploy.testLinkNeedsWebApp')}
        </p>
      )}
    </div>
  );

  // Above the running app: the update in progress, or why it failed.
  let notice: React.ReactNode = null;
  if (app && (view.kind === 'starting' || view.kind === 'deploying')) {
    notice = (
      <div
        role="status"
        className="flex shrink-0 items-center gap-2 border-b border-border/40 bg-muted/60 px-4 py-1.5 text-xs"
      >
        <Loader2 className="size-3.5 shrink-0 animate-spin text-brand" />
        <span className="font-medium">{t('deploy.appPreview.updating')}</span>
        <span className="truncate text-muted-foreground">{t('deploy.appPreview.updatingHint')}</span>
      </div>
    );
  } else if (view.kind === 'ready' && warnings !== dismissedWarnings) {
    notice = (
      <DeployWarnings
        warnings={warnings}
        onDismiss={() => setDismissedWarnings(warnings)}
        className="max-h-[45%] shrink-0 overflow-auto border-b py-2 pl-4 pr-2 text-xs"
      />
    );
  } else if (app && view.kind === 'failed') {
    notice = (
      <div className="flex max-h-[45%] shrink-0 flex-col gap-2 overflow-auto border-b border-border/40 bg-background p-3 text-sm">
        <p className="text-xs font-medium text-muted-foreground">{t('deploy.appPreview.updateFailed')}</p>
        <DeployError message={view.message} />
        <div>
          <Button size="sm" variant="outline" className="h-7 gap-1.5" onClick={onRetry}>
            <RotateCw className="size-3.5" />
            {t('common.retry')}
          </Button>
        </div>
      </div>
    );
  }

  let body: React.ReactNode = null;
  switch (view.kind) {
    case 'checking':
      body = progress(t('deploy.testLink.checking'));
      break;
    case 'starting':
    case 'deploying':
      body = progress(t('deploy.testLink.deploying'), t('deploy.appPreview.deployingHint'));
      break;
    case 'failed':
      body = (
        <>
          <DeployError message={view.message} />
          {deployButton(t('common.retry'), onRetry, false)}
        </>
      );
      break;
    case 'expired':
      body = (
        <>
          <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-warning">
            {t('deploy.testLink.expired')}
          </p>
          {deployButton(t('deploy.testLink.get'), onDeploy, true)}
        </>
      );
      break;
    case 'intro':
      body = (
        <>
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t('deploy.appPreview.noApp')}</p>
            <p className="text-muted-foreground">{t('deploy.appPreview.noAppHint')}</p>
          </div>
          {deployButton(t('deploy.testLink.get'), onDeploy, true)}
        </>
      );
      break;
  }

  return (
    <aside
      ref={panelRef}
      aria-label={t('deploy.appPreview.title')}
      className="relative flex min-h-0 w-[var(--app-preview-width)] shrink-0 flex-col border-l border-border/50 bg-background"
    >
      {resizeHandle}
      {/* While dragging, the frame (another page) and the canvas must not take the pointer. */}
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize select-none" />}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/40 pl-4 pr-2">
        <AppWindow className="size-4 shrink-0 text-brand" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="shrink-0 text-sm font-semibold leading-5 tracking-tight">{t('deploy.appPreview.title')}</h2>
            {app && (
              // Cut short in a narrow panel: the tooltip holds the whole line and where the app runs.
              <span
                className="truncate text-xs text-muted-foreground"
                title={`${stack}\n${t('deploy.appPreview.sandbox')}`}
              >
                {stack}
              </span>
            )}
          </div>
          {app && (
            <span className="truncate font-mono text-[11px] leading-4 text-muted-foreground" title={app.url}>
              {app.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
            </span>
          )}
        </div>
        {app && (
          <>
            <IconButton label={t('deploy.appPreview.reload')}>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                onClick={() => setReloads((count) => count + 1)}
                aria-label={t('deploy.appPreview.reload')}
              >
                <RotateCw className="size-4" />
              </Button>
            </IconButton>
            <IconButton label={t('deploy.appPreview.openInNewTab')}>
              <Button asChild variant="ghost" size="icon" className="size-7 text-muted-foreground">
                <a
                  href={app.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('deploy.appPreview.openInNewTab')}
                >
                  <ExternalLink className="size-4" />
                </a>
              </Button>
            </IconButton>
            <IconButton label={t('deploy.appPreview.remove')}>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-destructive"
                onClick={onRemove}
                aria-label={t('deploy.appPreview.remove')}
              >
                <Trash2 className="size-4" />
              </Button>
            </IconButton>
          </>
        )}
        {/* A labelled button: a bare X among the app's icons was not found as the way out. */}
        <Button
          variant="outline"
          size="sm"
          className="ml-1 h-7 shrink-0 gap-1 px-2 text-xs"
          onClick={onClose}
          aria-label={t('deploy.appPreview.close')}
        >
          <X className="size-3.5" aria-hidden="true" />
          {t('common.close')}
        </Button>
      </div>
      {app ? (
        <>
          {notice}
          <div className="relative min-h-0 flex-1" aria-busy={busy}>
            {loadedFrame !== frameKey && <div className="p-4 text-sm">{progress(t('deploy.appPreview.loading'))}</div>}
            {/* User-written code from another origin. allow-same-origin keeps the app's own origin, so it keeps its
                storage and can call its own /api (without it the origin is opaque and the app breaks); that origin
                differs from the editor's, so it gives no access to the editor. allow-modals: generated apps use
                confirm() and alert(). No allow-top-navigation, so the app cannot navigate the editor away. */}
            <iframe
              key={frameKey}
              src={app.url}
              title={t('deploy.appPreview.frameTitle')}
              sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
              referrerPolicy="no-referrer"
              onLoad={() => setLoadedFrame(frameKey)}
              className={`absolute inset-0 size-full border-0 bg-white ${loadedFrame === frameKey ? '' : 'opacity-0'}`}
            />
          </div>
        </>
      ) : (
        <div className="relative min-h-0 flex-1" aria-busy={busy}>
          <div className="flex flex-col gap-3 p-4 text-sm">{body}</div>
        </div>
      )}
    </aside>
  );
};
