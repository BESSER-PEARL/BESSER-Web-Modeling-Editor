import React from 'react';
import { useTranslation } from 'react-i18next';
import { Rocket, Github, Link2, PanelRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getDesktopApi } from '../../../shared/types/desktop';
import { HeaderTooltip } from './HeaderTooltip';

interface DeployMenuProps {
  outlineButtonClass: string;
  isAuthenticated: boolean;
  githubLoading: boolean;
  isDeploymentAvailable: boolean;
  /** The project is linked to a repo: deploy puts that repo online (Go live). */
  deployGoesLive?: boolean;
  onGitHubLogin: () => void;
  onOpenDeployDialog: () => void;
  /** Set when the server offers test links; the item is hidden otherwise (disabled, with the reason, on the desktop's own backend). */
  onOpenTestLink?: () => void;
  /** The project has a web app (a class diagram and a GUI) to put on a test link. */
  canGetTestLink?: boolean;
  /** Shows or hides the test app beside the canvas; the item is hidden when undefined. */
  onToggleAppPreview?: () => void;
  isAppPreviewOpen?: boolean;
}

/**
 * The desktop app's own backend has no app host (BESSER's test links run on a separate server), so its
 * capabilities never offer test links: the item stays, disabled, and says why instead of disappearing.
 */
export const testLinkMissingOnLocalBackend = (): boolean => getDesktopApi()?.runtime.activeBackend === 'local';

/**
 * "Get a test link": no GitHub sign-in, only a web app in the project. Also in the More menu. Without
 * `onOpen` (the server offers no test links) it is shown disabled with the reason.
 */
export const TestLinkMenuItem: React.FC<{ enabled: boolean; hintId: string; onOpen?: () => void }> = ({
  enabled,
  hintId,
  onOpen,
}) => {
  const { t } = useTranslation();
  const usable = enabled && onOpen !== undefined;
  return (
    <>
      <DropdownMenuItem
        onClick={usable ? onOpen : undefined}
        disabled={!usable}
        aria-describedby={usable ? undefined : hintId}
      >
        <Link2 className="mr-2 size-4" />
        {t('menu.deploy.testLink')}
      </DropdownMenuItem>
      {!usable && (
        <p id={hintId} className="-mt-1 pb-1.5 pl-8 pr-2 text-xs text-muted-foreground">
          {onOpen ? t('menu.deploy.testLinkNeedsWebApp') : t('menu.deploy.testLinkNeedsAppHost')}
        </p>
      )}
    </>
  );
};

export const DeployMenu: React.FC<DeployMenuProps> = ({
  outlineButtonClass,
  isAuthenticated,
  githubLoading,
  isDeploymentAvailable,
  deployGoesLive = false,
  onGitHubLogin,
  onOpenDeployDialog,
  onOpenTestLink,
  canGetTestLink = false,
  onToggleAppPreview,
  isAppPreviewOpen = false,
}) => {
  const { t } = useTranslation();
  // Publishing needs a GitHub session; disable it (with a reason) instead of a click that only toasts.
  const publishEnabled = (isDeploymentAvailable || deployGoesLive) && isAuthenticated;
  const publishHint = !isAuthenticated
    ? t('menu.deploy.connectGitHubFirstHint', { defaultValue: 'Connect GitHub first' })
    : !isDeploymentAvailable && !deployGoesLive
      ? t('deploy.toasts.availableFor')
      : null;
  const title = t('menu.deploy.title');
  return (
    <DropdownMenu>
      <HeaderTooltip label={title} hideFrom="lg">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={title}>
            <Rocket className="size-4 lg:hidden" aria-hidden="true" />
            <span className="hidden lg:inline">{title}</span>
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent className="w-72" align="end">
        {!isAuthenticated && (
          <DropdownMenuItem onClick={onGitHubLogin} disabled={githubLoading}>
            <Github className="mr-2 size-4" />
            {githubLoading ? t('common.connecting') : t('menu.deploy.connectGitHub')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={publishEnabled ? onOpenDeployDialog : undefined}
          disabled={!publishEnabled}
          aria-describedby={publishHint ? 'deploy-publish-hint' : undefined}
        >
          <Rocket className="mr-2 size-4" />
          {deployGoesLive
            ? t('menu.deploy.goLive', { defaultValue: 'Go live from GitHub' })
            : t('menu.deploy.publishToRender')}
        </DropdownMenuItem>
        {publishHint && (
          <p id="deploy-publish-hint" className="-mt-1 pb-1.5 pl-8 pr-2 text-xs text-muted-foreground">
            {publishHint}
          </p>
        )}
        {(onOpenTestLink || testLinkMissingOnLocalBackend()) && (
          <TestLinkMenuItem enabled={canGetTestLink} hintId="deploy-test-link-hint" onOpen={onOpenTestLink} />
        )}
        {onToggleAppPreview && (
          <DropdownMenuItem onClick={onToggleAppPreview}>
            <PanelRight className="mr-2 size-4" />
            {isAppPreviewOpen ? t('menu.deploy.hideTestApp') : t('menu.deploy.showTestApp')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
