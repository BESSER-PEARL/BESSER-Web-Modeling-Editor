import React from 'react';
import { useTranslation } from 'react-i18next';
import { Moon, Star, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GitHubMenu } from '../../../features/github/components/GitHubMenu';
import { HeaderTooltip } from './HeaderTooltip';
import { EXTRA_LABEL } from './headerLabels';

interface TopBarUtilitiesProps {
  outlineButtonClass: string;
  isDarkTheme: boolean;
  isAuthenticated: boolean;
  username?: string;
  githubLoading: boolean;
  hasStarred: boolean;
  starLoading: boolean;
  onToggleTheme: () => void;
  onGitHubLogin: () => void;
  onGitHubLogout: () => void;
  onToggleStar: () => void;
  onRepoOpened?: (summary: string) => void;
}

/** The top bar's utilities, after the menus: theme, star and GitHub. */
export const TopBarUtilities: React.FC<TopBarUtilitiesProps> = ({
  outlineButtonClass,
  isDarkTheme,
  isAuthenticated,
  username,
  githubLoading,
  hasStarred,
  starLoading,
  onToggleTheme,
  onGitHubLogin,
  onGitHubLogout,
  onToggleStar,
  onRepoOpened,
}) => {
  const { t } = useTranslation();
  const themeLabel = isDarkTheme ? t('topbar.switchToLight') : t('topbar.switchToDark');

  return (
    <>
      <HeaderTooltip label={themeLabel}>
        <Button
          variant="ghost"
          size="sm"
          className={`hidden sm:inline-flex ${outlineButtonClass} px-2.5`}
          onClick={onToggleTheme}
          aria-label={themeLabel}
        >
          {isDarkTheme ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
        </Button>
      </HeaderTooltip>

      {isAuthenticated && !hasStarred && (
        <HeaderTooltip label={t('topbar.starBesser')}>
          <Button
            variant="ghost"
            size="sm"
            className={`hidden gap-1.5 sm:inline-flex ${outlineButtonClass}`}
            onClick={onToggleStar}
            disabled={starLoading}
            aria-label={t('topbar.starBesser')}
          >
            <Star className="size-4" aria-hidden="true" />
            <span className={EXTRA_LABEL}>{t('topbar.star')}</span>
          </Button>
        </HeaderTooltip>
      )}

      <GitHubMenu
        outlineButtonClass={outlineButtonClass}
        isAuthenticated={isAuthenticated}
        username={username}
        githubLoading={githubLoading}
        onLogin={onGitHubLogin}
        onLogout={onGitHubLogout}
        onRepoOpened={onRepoOpened}
      />
    </>
  );
};
