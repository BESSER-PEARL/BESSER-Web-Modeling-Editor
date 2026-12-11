import React from 'react';
import { useTranslation } from 'react-i18next';
import { Rocket, ChevronDown, Github } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HeaderTooltip } from './HeaderTooltip';

interface DeployMenuProps {
  outlineButtonClass: string;
  showXlLabels?: boolean;
  isAuthenticated: boolean;
  githubLoading: boolean;
  isDeploymentAvailable: boolean;
  /** The project is linked to a repo: deploy puts that repo online (Go live). */
  deployGoesLive?: boolean;
  onGitHubLogin: () => void;
  onOpenDeployDialog: () => void;
}

type DeployMenuItemsProps = Omit<DeployMenuProps, 'outlineButtonClass' | 'showXlLabels'> & {
  /** Id of the line that says why publishing is disabled. */
  hintId: string;
};

/** Deploy's items, shared by the desktop Deploy menu and the phone More menu so the two cannot drift. */
export const DeployMenuItems: React.FC<DeployMenuItemsProps> = ({
  isAuthenticated,
  githubLoading,
  isDeploymentAvailable,
  deployGoesLive = false,
  onGitHubLogin,
  onOpenDeployDialog,
  hintId,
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
    </>
  );
};

export const DeployMenu: React.FC<DeployMenuProps> = ({
  outlineButtonClass,
  showXlLabels,
  isAuthenticated,
  githubLoading,
  isDeploymentAvailable,
  deployGoesLive = false,
  onGitHubLogin,
  onOpenDeployDialog,
}) => {
  const { t } = useTranslation();
  const title = t('menu.deploy.title');
  return (
    <DropdownMenu>
      <HeaderTooltip label={title} hideFrom="lg">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={title}>
            <Rocket className="size-4" aria-hidden="true" />
            <span className="hidden lg:inline">{title}</span>
            <ChevronDown className="hidden size-3 opacity-50 md:block" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent className="w-72" align="end">
        <DeployMenuItems
          isAuthenticated={isAuthenticated}
          githubLoading={githubLoading}
          isDeploymentAvailable={isDeploymentAvailable}
          deployGoesLive={deployGoesLive}
          onGitHubLogin={onGitHubLogin}
          onOpenDeployDialog={onOpenDeployDialog}
          hintId="deploy-publish-hint"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
