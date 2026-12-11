import React from 'react';
import { useTranslation } from 'react-i18next';
import { Languages, LogOut, Moon, MoreHorizontal, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LanguageRadioItems } from '../LanguageSelector';
import { DeployMenuItems } from './DeployMenu';
import { HeaderTooltip } from './HeaderTooltip';
import { HelpMenuItems } from './HelpMenu';
import { SUBMENU_OFFSETS } from './FileMenu';

interface MoreMenuProps {
  outlineButtonClass: string;
  isDarkTheme: boolean;
  isAuthenticated: boolean;
  githubLoading: boolean;
  isDeploymentAvailable: boolean;
  /** The project is linked to a repo: deploy puts that repo online (Go live). */
  deployGoesLive?: boolean;
  onGitHubLogin: () => void;
  onGitHubLogout: () => void;
  onOpenDeployDialog: () => void;
  /** Set when the server offers test links. */
  onOpenTestLink?: () => void;
  canGetTestLink?: boolean;
  /** Shows or hides the test app beside the canvas; undefined where there is no room for it. */
  onToggleAppPreview?: () => void;
  isAppPreviewOpen?: boolean;
  onOpenHelpDialog: () => void;
  onOpenAboutDialog: () => void;
  onOpenKeyboardShortcuts: () => void;
  onShowWelcomeGuide?: () => void;
  onOpenFeedback: () => void;
  onToggleTheme: () => void;
}

/**
 * Below `sm`, Deploy, Help, Language, Theme and sign-out fold into this one menu, in the top
 * bar's order. Deploy and Help render the desktop menus' own items, so the labels match.
 */
export const MoreMenu: React.FC<MoreMenuProps> = ({
  outlineButtonClass,
  isDarkTheme,
  isAuthenticated,
  githubLoading,
  isDeploymentAvailable,
  deployGoesLive,
  onGitHubLogin,
  onGitHubLogout,
  onOpenDeployDialog,
  onOpenTestLink,
  canGetTestLink,
  onToggleAppPreview,
  isAppPreviewOpen,
  onOpenHelpDialog,
  onOpenAboutDialog,
  onOpenKeyboardShortcuts,
  onShowWelcomeGuide,
  onOpenFeedback,
  onToggleTheme,
}) => {
  const { t } = useTranslation();
  const label = t('topbar.more', { defaultValue: 'More' });

  return (
    <DropdownMenu>
      <HeaderTooltip label={label}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`sm:hidden ${outlineButtonClass}`} aria-label={label}>
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-64 overflow-y-auto" align="end">
        <DeployMenuItems
          isAuthenticated={isAuthenticated}
          githubLoading={githubLoading}
          isDeploymentAvailable={isDeploymentAvailable}
          deployGoesLive={deployGoesLive}
          onGitHubLogin={onGitHubLogin}
          onOpenDeployDialog={onOpenDeployDialog}
          onOpenTestLink={onOpenTestLink}
          canGetTestLink={canGetTestLink}
          onToggleAppPreview={onToggleAppPreview}
          isAppPreviewOpen={isAppPreviewOpen}
          hintId="more-publish-hint"
          testLinkHintId="more-test-link-hint"
        />
        <DropdownMenuSeparator />
        <HelpMenuItems
          onOpenHelpDialog={onOpenHelpDialog}
          onOpenAboutDialog={onOpenAboutDialog}
          onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
          onShowWelcomeGuide={onShowWelcomeGuide}
          onOpenFeedback={onOpenFeedback}
        />
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Languages className="mr-2 size-4" />
            {t('topbar.language')}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-[180px]" {...SUBMENU_OFFSETS}>
            <LanguageRadioItems />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onClick={onToggleTheme}>
          {isDarkTheme ? <Sun className="mr-2 size-4" /> : <Moon className="mr-2 size-4" />}
          {isDarkTheme ? t('topbar.switchToLight') : t('topbar.switchToDark')}
        </DropdownMenuItem>
        {isAuthenticated && (
          <DropdownMenuItem onSelect={() => onGitHubLogout()}>
            <LogOut className="mr-2 size-4" />
            {t('topbar.signOut')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
