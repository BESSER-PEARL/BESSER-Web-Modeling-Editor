import React from 'react';
import { useTranslation } from 'react-i18next';
import { Rocket, ChevronDown, Github, Link2, PanelRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HeaderTooltip } from './HeaderTooltip';
import { MENU_LABEL } from './headerLabels';

interface DeployMenuProps {
  outlineButtonClass: string;
  isAuthenticated: boolean;
  githubLoading: boolean;
  isDeploymentAvailable: boolean;
  /** The project is linked to a repo: deploy puts that repo online (Go live). */
  deployGoesLive?: boolean;
  onGitHubLogin: () => void;
  onOpenDeployDialog: () => void;
  /** Set when the server offers test links; the item is hidden otherwise. */
  onOpenTestLink?: () => void;
  /** The project has a web app (a class diagram and a GUI) to put on a test link. */
  canGetTestLink?: boolean;
  /** Shows or hides the test app beside the canvas; the item is hidden when undefined. */
  onToggleAppPreview?: () => void;
  isAppPreviewOpen?: boolean;
}

type DeployMenuItemsProps = Omit<DeployMenuProps, 'outlineButtonClass'> & {
  /** Id of the line that says why publishing is disabled. */
  hintId: string;
  /** Id of the line that says why "Get a test link" is disabled. */
  testLinkHintId: string;
};

/** "Get a test link": no GitHub sign-in, only a web app in the project. */
const TestLinkMenuItem: React.FC<{ enabled: boolean; hintId: string; onOpen: () => void }> = ({
  enabled,
  hintId,
  onOpen,
}) => {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuItem
        onClick={enabled ? onOpen : undefined}
        disabled={!enabled}
        aria-describedby={enabled ? undefined : hintId}
      >
        <Link2 className="mr-2 size-4" />
        {t('menu.deploy.testLink')}
      </DropdownMenuItem>
      {!enabled && (
        <p id={hintId} className="-mt-1 pb-1.5 pl-8 pr-2 text-xs text-muted-foreground">
          {t('menu.deploy.testLinkNeedsWebApp')}
        </p>
      )}
    </>
  );
};

/** Deploy's items, shared by the desktop Deploy menu and the phone More menu so the two cannot drift. */
export const DeployMenuItems: React.FC<DeployMenuItemsProps> = ({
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
  hintId,
  testLinkHintId,
}) => {
  const { t } = useTranslation();
  // Publishing needs a GitHub session; disable it (with a reason) instead of a click that only toasts.
  const publishEnabled = (isDeploymentAvailable || deployGoesLive) && isAuthenticated;
  const publishHint = !isAuthenticated
    ? t('menu.deploy.connectGitHubFirstHint', { defaultValue: 'Connect GitHub first' })
    : !isDeploymentAvailable && !deployGoesLive
      ? t('deploy.toasts.availableFor')
      : null;
  return (
    <>
      {!isAuthenticated && (
        <DropdownMenuItem onClick={onGitHubLogin} disabled={githubLoading}>
          <Github className="mr-2 size-4" />
          {githubLoading ? t('common.connecting') : t('menu.deploy.connectGitHub')}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        onClick={publishEnabled ? onOpenDeployDialog : undefined}
        disabled={!publishEnabled}
        aria-describedby={publishHint ? hintId : undefined}
      >
        <Rocket className="mr-2 size-4" />
        {deployGoesLive
          ? t('menu.deploy.goLive', { defaultValue: 'Go live from GitHub' })
          : t('menu.deploy.publishToRender')}
      </DropdownMenuItem>
      {publishHint && (
        <p id={hintId} className="-mt-1 pb-1.5 pl-8 pr-2 text-xs text-muted-foreground">
          {publishHint}
        </p>
      )}
      {onOpenTestLink && <TestLinkMenuItem enabled={canGetTestLink} hintId={testLinkHintId} onOpen={onOpenTestLink} />}
      {onToggleAppPreview && (
        <DropdownMenuItem onClick={onToggleAppPreview}>
          <PanelRight className="mr-2 size-4" />
          {isAppPreviewOpen ? t('menu.deploy.hideTestApp') : t('menu.deploy.showTestApp')}
        </DropdownMenuItem>
      )}
    </>
  );
};

export const DeployMenu: React.FC<DeployMenuProps> = ({ outlineButtonClass, ...items }) => {
  const { t } = useTranslation();
  const title = t('menu.deploy.title');
  return (
    <DropdownMenu>
      <HeaderTooltip label={title}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={title}>
            <Rocket className="size-4" aria-hidden="true" />
            <span className={MENU_LABEL}>{title}</span>
            <ChevronDown className="hidden size-3 opacity-50 md:block" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent className="w-72" align="end">
        <DeployMenuItems {...items} hintId="deploy-publish-hint" testLinkHintId="deploy-test-link-hint" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
