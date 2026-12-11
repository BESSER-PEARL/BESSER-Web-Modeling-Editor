import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  Bug,
  ChevronDown,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  HelpCircle,
  Info,
  Keyboard,
  MessageSquare,
  PlayCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { bugReportURL } from '../../../shared/constants/constant';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HeaderTooltip } from './HeaderTooltip';
import { track } from '../../../shared/services/analytics/events';
import { menuGroupLabelClass } from './FileMenu';

const COMMUNITY_URLS = {
  contribute: 'https://github.com/BESSER-PEARL/BESSER/blob/master/CONTRIBUTING.md',
  repository: 'https://github.com/BESSER-PEARL/BESSER',
};

/** `link` names the destination for analytics; the URL itself is never sent. */
const ExternalLinkItem: React.FC<{ href: string; link: string; icon: React.ReactNode; children: React.ReactNode }> = ({
  href,
  link,
  icon,
  children,
}) => (
  <DropdownMenuItem asChild>
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => track('ui_action', { action: 'link_opened', link })}>
      {icon}
      {children}
      <ExternalLink className="ml-auto size-3.5 opacity-60" aria-hidden="true" />
    </a>
  </DropdownMenuItem>
);

interface HelpMenuProps {
  outlineButtonClass: string;
  showXlLabels?: boolean;
  onOpenHelpDialog: () => void;
  onOpenAboutDialog: () => void;
  onOpenKeyboardShortcuts: () => void;
  onShowWelcomeGuide?: () => void;
  onOpenFeedback: () => void;
}

type HelpMenuItemsProps = Omit<HelpMenuProps, 'outlineButtonClass' | 'showXlLabels'>;

/** Help's items, shared by the desktop Help menu and the phone More menu so the two cannot drift. */
export const HelpMenuItems: React.FC<HelpMenuItemsProps> = ({
  onOpenHelpDialog,
  onOpenAboutDialog,
  onOpenKeyboardShortcuts,
  onShowWelcomeGuide,
  onOpenFeedback,
}) => {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuItem onClick={onOpenHelpDialog}>
        <BookOpen className="mr-2 size-4" />
        {t('menu.help.howItWorks')}
      </DropdownMenuItem>
      {onShowWelcomeGuide && (
        <DropdownMenuItem onClick={onShowWelcomeGuide}>
          <PlayCircle className="mr-2 size-4" />
          {t('menu.help.startTutorial')}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={onOpenKeyboardShortcuts}>
        <Keyboard className="mr-2 size-4" />
        {t('menu.help.keyboardShortcuts')}
        <DropdownMenuShortcut>?</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onOpenAboutDialog}>
        <Info className="mr-2 size-4" />
        {t('menu.help.aboutBesser')}
      </DropdownMenuItem>

      <DropdownMenuSeparator />
      <DropdownMenuLabel className={menuGroupLabelClass}>{t('menu.community.title')}</DropdownMenuLabel>
      <ExternalLinkItem href={COMMUNITY_URLS.contribute} link="contribute" icon={<GitPullRequest className="mr-2 size-4" />}>
        {t('menu.community.contribute')}
      </ExternalLinkItem>
      <ExternalLinkItem href={COMMUNITY_URLS.repository} link="repository" icon={<FolderGit2 className="mr-2 size-4" />}>
        {t('menu.community.githubRepository')}
      </ExternalLinkItem>
      <DropdownMenuItem onClick={onOpenFeedback}>
        <MessageSquare className="mr-2 size-4" />
        {t('menu.community.sendFeedback')}
      </DropdownMenuItem>
      <ExternalLinkItem href={bugReportURL} link="report_problem" icon={<Bug className="mr-2 size-4" />}>
        {t('menu.community.reportProblem')}
      </ExternalLinkItem>
    </>
  );
};

/**
 * "Help" menu — also hosts the (lower-frequency) Community links as a labeled
 * section, so the top bar carries one fewer standalone dropdown.
 */
export const HelpMenu: React.FC<HelpMenuProps> = ({
  outlineButtonClass,
  showXlLabels,
  onOpenHelpDialog,
  onOpenAboutDialog,
  onOpenKeyboardShortcuts,
  onShowWelcomeGuide,
  onOpenFeedback,
}) => {
  const { t } = useTranslation();
  const title = t('menu.help.title');

  return (
    <DropdownMenu>
      <HeaderTooltip label={title} hideFrom="lg">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={title}>
            <HelpCircle className="size-4" aria-hidden="true" />
            <span className="hidden lg:inline">{title}</span>
            <ChevronDown className="hidden size-3 opacity-50 md:block" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent className="w-64" align="end">
        <HelpMenuItems
          onOpenHelpDialog={onOpenHelpDialog}
          onOpenAboutDialog={onOpenAboutDialog}
          onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
          onShowWelcomeGuide={onShowWelcomeGuide}
          onOpenFeedback={onOpenFeedback}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
