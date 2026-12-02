import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import i18n from '@/main/shared/i18n';
import { Button } from '@/components/ui/button';
import {
  buildProjectsBackup,
  deleteResetRecoveryCopy,
  forgetLatestProject,
  hasLatestProject,
  hasResetRecoveryCopy,
  resetAppLocalStorage,
  restoreResetRecoveryCopy,
} from '../../services/storage/resetStorage';
import { downloadFile } from '../../utils/download';
import { errorProperties, track } from '../../services/analytics/events';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  backupFailed?: boolean;
  backupDownloaded?: boolean;
  confirmingReset?: boolean;
  /** The reset could not keep a safety copy: the backup download becomes mandatory. */
  noRoomForCopy?: boolean;
  recoveryCopy?: boolean;
  confirmingDiscard?: boolean;
  restoreFailed?: boolean;
}

/**
 * Global error boundary that wraps the entire application.
 *
 * React error boundaries **must** be class components. This component catches
 * unhandled render errors anywhere in the tree and displays a friendly
 * fallback UI with a reload button instead of a blank white screen.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, recoveryCopy: hasResetRecoveryCopy() };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
    track('app_crashed', { boundary: 'app', ...errorProperties(error) });
  }

  private handleResetAndReload = (): void => {
    // Opt-in recovery for genuinely-corrupted storage. Wipes besser_* keys
    // and known legacy keys, then reloads. Reached only through the explicit
    // confirmation below — never automatically or in one click, because it
    // destroys the user's projects. A safety copy is kept unless there is no
    // room for it and the user has downloaded the backup instead.
    const withoutCopy = !!this.state.noRoomForCopy && !!this.state.backupDownloaded;
    if (!resetAppLocalStorage(withoutCopy)) {
      this.setState({ noRoomForCopy: true });
      return;
    }
    window.location.reload();
  };

  private handleRestore = (): void => {
    if (restoreResetRecoveryCopy()) window.location.reload();
    else this.setState({ restoreFailed: true });
  };

  private handleDiscardCopy = (): void => {
    try {
      deleteResetRecoveryCopy();
    } catch (error) {
      console.error('[ErrorBoundary] Could not delete the safety copy:', error);
    }
    this.setState({ recoveryCopy: hasResetRecoveryCopy(), confirmingDiscard: false });
  };

  private handleDownloadBackup = (): void => {
    try {
      const backup = JSON.stringify(buildProjectsBackup(), null, 2);
      const date = new Date().toISOString().slice(0, 10);
      downloadFile(backup, `besser-projects-backup-${date}.json`, 'application/json');
      this.setState({ backupFailed: false, backupDownloaded: true });
    } catch (error) {
      console.error('[ErrorBoundary] Backup failed:', error);
      this.setState({ backupFailed: true });
    }
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  /** For a project whose stored data crashes the editor: the project hub still opens the others. */
  private handleOpenWithoutLastProject = (): void => {
    try {
      forgetLatestProject();
    } catch (error) {
      console.error('[ErrorBoundary] Could not clear the last project:', error);
    }
    window.location.reload();
  };

  /** Shown on every load while the reset's safety copy exists, crashed or not. */
  private renderRecoveryNotice(className: string): ReactNode {
    if (!this.state.recoveryCopy) return null;
    return (
      <div className={`rounded-md border border-border bg-card p-4 text-left text-card-foreground ${className}`}>
        <p className="mb-3 text-sm text-foreground">{i18n.t('shared.appErrorBoundary.recoveryNotice')}</p>
        {this.state.restoreFailed && (
          <p role="alert" className="mb-3 text-xs text-destructive">
            {i18n.t('shared.appErrorBoundary.restoreFailed')}
          </p>
        )}
        {this.state.confirmingDiscard ? (
          <>
            <p className="mb-3 text-sm text-muted-foreground">{i18n.t('shared.appErrorBoundary.discardConfirm')}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="destructive" onClick={this.handleDiscardCopy}>
                {i18n.t('shared.appErrorBoundary.discardConfirmButton')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => this.setState({ confirmingDiscard: false })}>
                {i18n.t('shared.appErrorBoundary.cancel')}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={this.handleRestore}>
              {i18n.t('shared.appErrorBoundary.restore')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => this.setState({ confirmingDiscard: true })}>
              {i18n.t('shared.appErrorBoundary.discard')}
            </Button>
          </div>
        )}
      </div>
    );
  }

  render(): ReactNode {
    if (this.state.hasError) {
      const isDev = import.meta.env.DEV;

      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-background p-8">
          <div className="w-full max-w-md rounded-lg border border-destructive/30 bg-card p-8 text-center text-card-foreground shadow-elevation-3">
            <AlertTriangle className="mx-auto mb-4 size-12 text-destructive" />
            <h1 className="mb-2 text-xl font-semibold text-foreground">
              {i18n.t('shared.appErrorBoundary.title')}
            </h1>
            <p className="mb-6 text-sm text-muted-foreground">
              {i18n.t('shared.appErrorBoundary.description')}
            </p>

            {this.renderRecoveryNotice('mb-6')}

            {isDev && this.state.error && (
              <pre className="mb-6 max-h-40 overflow-auto rounded border border-destructive/30 bg-destructive/10 p-3 text-left font-mono text-xs text-foreground">
                {this.state.error.message}
                {this.state.error.stack && `\n\n${this.state.error.stack}`}
              </pre>
            )}

            <div className="flex flex-col items-center gap-2">
              <Button onClick={this.handleReload}>
                <RefreshCw className="size-4" />
                {i18n.t('shared.appErrorBoundary.reload')}
              </Button>
              {hasLatestProject() && (
                <Button variant="outline" onClick={this.handleOpenWithoutLastProject}>
                  {i18n.t('shared.appErrorBoundary.openWithoutLastProject')}
                </Button>
              )}
              <Button variant="outline" onClick={this.handleDownloadBackup}>
                <Download className="size-4" />
                {i18n.t('shared.appErrorBoundary.downloadBackup')}
              </Button>
              {this.state.backupFailed && (
                <p role="alert" className="text-xs text-destructive">
                  {i18n.t('shared.appErrorBoundary.backupFailed')}
                </p>
              )}
              {!this.state.confirmingReset && (
                <button
                  onClick={() => this.setState({ confirmingReset: true })}
                  className="text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                >
                  {i18n.t('shared.appErrorBoundary.resetLink')}
                </button>
              )}
            </div>

            {this.state.confirmingReset && (
              <div className="mt-6 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-left">
                <h2 className="mb-2 text-sm font-semibold text-foreground">
                  {i18n.t('shared.appErrorBoundary.confirmTitle')}
                </h2>
                <p className="mb-4 text-sm text-muted-foreground">{i18n.t('shared.appErrorBoundary.confirmBody')}</p>
                {this.state.noRoomForCopy && (
                  <p role="alert" className="mb-4 text-sm font-medium text-destructive">
                    {i18n.t('shared.appErrorBoundary.noRoomForCopy')}
                  </p>
                )}
                <div className="flex flex-col gap-2">
                  <Button variant="outline" onClick={this.handleDownloadBackup}>
                    <Download className="size-4" />
                    {i18n.t('shared.appErrorBoundary.downloadBackup')}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={this.state.noRoomForCopy && !this.state.backupDownloaded}
                    onClick={this.handleResetAndReload}
                  >
                    {i18n.t('shared.appErrorBoundary.confirmReset')}
                  </Button>
                  <Button variant="ghost" onClick={() => this.setState({ confirmingReset: false })}>
                    {i18n.t('shared.appErrorBoundary.cancel')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    return (
      <>
        {this.props.children}
        {this.renderRecoveryNotice('fixed bottom-4 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 shadow-elevation-3')}
      </>
    );
  }
}
