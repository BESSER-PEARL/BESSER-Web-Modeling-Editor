import React from 'react';
import { useTranslation } from 'react-i18next';
import { LayoutGrid, Menu, Search, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { modKeyLabel } from '../../shared/utils/platform';
import { GUI_PERSONALIZE_EVENT } from '../../shared/constants/gui-personalize-event';
import { LanguageSelector } from './LanguageSelector';
import { DeployMenu } from './menus/DeployMenu';
import { FileMenu } from './menus/FileMenu';
import { GenerateMenu } from './menus/GenerateMenu';
import { GuiVariantSelector } from './menus/GuiVariantSelector';
import { HelpMenu } from './menus/HelpMenu';
import { MoreMenu } from './menus/MoreMenu';
import { TopBarUtilities } from './menus/TopBarUtilities';
import { HeaderTooltip } from './menus/HeaderTooltip';
import type { WorkspaceTopBarProps } from './topbar-types';

const WorkspaceTopBarInner: React.FC<WorkspaceTopBarProps> = ({
  isDarkTheme,
  headerBackgroundClass,
  outlineButtonClass,
  primaryGenerateClass,
  showQualityCheck,
  generatorMode,
  isGenerating,
  isAuthenticated,
  username,
  githubLoading,
  hasProject,
  isDeploymentAvailable,
  deployGoesLive,
  onOpenProjectHub,
  onOpenTemplateDialog,
  onExportProject,
  onImportSingleDiagram,
  onImportBpmnDiagram,
  onOpenAssistantImportImage,
  onOpenAssistantImportKg,
  onImportOwl,
  onGenerate,
  onOpenPersonalizeDialog,
  onOpenPersonalizationOverview,
  onQualityCheck,
  onSemanticCheck,
  qualityCheckState,
  showAgentVariantSelector,
  agentVariantOptions,
  activeAgentVariantId,
  onAgentVariantChange,
  onToggleTheme,
  onGitHubLogin,
  onGitHubLogout,
  onRepoOpened,
  hasStarred,
  starLoading,
  onToggleStar,
  onOpenDeployDialog,
  onOpenTestLink,
  canGetTestLink,
  onToggleAppPreview,
  isAppPreviewOpen,
  onOpenHelpDialog,
  onOpenAboutDialog,
  onOpenFeedback,
  onOpenKeyboardShortcuts,
  onShowWelcomeGuide,
  activeDiagramType,
  onSwitchDiagramType,
  onDeriveComponentDiagram,
  onDeriveDeploymentDiagram,
  onGenerateDockerCompose,
  projectNameDraft,
  onProjectNameDraftChange,
  onProjectRename,
  onOpenCommandPalette,
  isMobileNavOpen,
  onOpenMobileNav,
  mobileNavTriggerRef,
}) => {
  const { t } = useTranslation();

  /** A top-bar button whose label shows from xl; below that the tooltip names it. */
  const personalizeButton = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <HeaderTooltip label={label} hideFrom="xl">
      <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} onClick={onClick} aria-label={label}>
        {icon}
        <span className="hidden xl:inline">{label}</span>
      </Button>
    </HeaderTooltip>
  );

  return (
    <header className={`relative z-20 flex h-11 shrink-0 items-center px-2 sm:px-3 ${headerBackgroundClass}`}>
      <div className="flex w-full items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            ref={mobileNavTriggerRef}
            variant="ghost"
            size="icon-sm"
            className={`shrink-0 md:hidden ${outlineButtonClass}`}
            onClick={onOpenMobileNav}
            aria-label={t('shell.nav.open')}
            aria-haspopup="dialog"
            aria-expanded={isMobileNavOpen}
          >
            <Menu className="size-4" aria-hidden="true" />
          </Button>
          <button
            type="button"
            onClick={() => onOpenProjectHub()}
            aria-label={t('topbar.openProjectHub')}
            className="group flex h-7 min-w-0 shrink-0 items-center rounded-lg px-1.5 text-left transition-colors duration-150 hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <img
              src="/images/logo.png"
              alt="BESSER"
              width={151}
              height={40}
              className={`h-6 w-auto max-w-full object-contain object-left ${isDarkTheme ? 'brightness-0 invert' : 'brightness-0'}`}
            />
          </button>
          {/* Breadcrumb: BESSER / project name (editable in place). */}
          <div className="hidden min-w-0 items-center gap-1 lg:flex">
            <span aria-hidden="true" className="select-none text-sm text-muted-foreground/50">
              /
            </span>
            <Input
              aria-label={t('topbar.projectName')}
              autoComplete="off"
              spellCheck={false}
              value={projectNameDraft}
              onChange={(event) => onProjectNameDraftChange(event.target.value)}
              onBlur={onProjectRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
              }}
              className="h-7 w-44 min-w-0 rounded-lg border-none bg-transparent px-1.5 py-0 text-sm font-medium shadow-none transition-colors duration-150 hover:bg-accent focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-0 dark:bg-transparent"
              placeholder={t('topbar.projectName')}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {onOpenCommandPalette && (
            <HeaderTooltip label={t('shared.commandPalette.open')} shortcut={[modKeyLabel, 'K']}>
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label={t('shared.commandPalette.open')}
                className="mr-1 hidden h-7 items-center gap-2 rounded-lg border border-border bg-muted/40 px-2 text-sm text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70 sm:flex xl:w-48"
              >
                <Search className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden flex-1 truncate text-left xl:inline">{t('shared.commandPalette.trigger')}</span>
                <span className="hidden items-center gap-0.5 xl:flex" aria-hidden="true">
                  <Kbd>{modKeyLabel}</Kbd>
                  <Kbd>K</Kbd>
                </span>
              </button>
            </HeaderTooltip>
          )}
          <FileMenu
            outlineButtonClass={outlineButtonClass}
            hasProject={hasProject}
            activeDiagramType={activeDiagramType}
            onOpenProjectHub={onOpenProjectHub}
            onOpenTemplateDialog={onOpenTemplateDialog}
            onExportProject={onExportProject}
            onImportSingleDiagram={onImportSingleDiagram}
            onImportBpmnDiagram={onImportBpmnDiagram}
            onOpenAssistantImportImage={onOpenAssistantImportImage}
            onOpenAssistantImportKg={onOpenAssistantImportKg}
            onImportOwl={onImportOwl}
          />
          <GenerateMenu
            mode={generatorMode}
            isGenerating={isGenerating}
            primaryGenerateClass={primaryGenerateClass}
            activeDiagramType={activeDiagramType}
            onGenerate={onGenerate}
            onSwitchDiagramType={onSwitchDiagramType}
            onDeriveComponentDiagram={onDeriveComponentDiagram}
            onDeriveDeploymentDiagram={onDeriveDeploymentDiagram}
            onGenerateDockerCompose={onGenerateDockerCompose}
          />
          {activeDiagramType === 'AgentDiagram' &&
            onOpenPersonalizeDialog &&
            personalizeButton(t('personalize.title'), <Users className="size-4" aria-hidden="true" />, () =>
              onOpenPersonalizeDialog(),
            )}
          {activeDiagramType === 'GUINoCodeDiagram' &&
            personalizeButton(t('personalize.title'), <Users className="size-4" aria-hidden="true" />, () =>
              window.dispatchEvent(new CustomEvent(GUI_PERSONALIZE_EVENT)),
            )}
          {activeDiagramType === 'GUINoCodeDiagram' && <GuiVariantSelector />}
          {activeDiagramType === 'UserDiagram' &&
            onOpenPersonalizationOverview &&
            personalizeButton(
              t('personalizationOverview.title'),
              <LayoutGrid className="size-4" aria-hidden="true" />,
              () => onOpenPersonalizationOverview(),
            )}
          {/* Below sm these fold into the More menu */}
          <div className="hidden sm:contents">
            <DeployMenu
              outlineButtonClass={outlineButtonClass}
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
            />
            <HelpMenu
              outlineButtonClass={outlineButtonClass}
              onOpenHelpDialog={onOpenHelpDialog}
              onOpenAboutDialog={onOpenAboutDialog}
              onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
              onShowWelcomeGuide={onShowWelcomeGuide}
              onOpenFeedback={onOpenFeedback}
            />
          </div>
          <span aria-hidden="true" className="mx-1 hidden h-4 w-px bg-border sm:block" />
          <TopBarUtilities
            showQualityCheck={showQualityCheck}
            outlineButtonClass={outlineButtonClass}
            isDarkTheme={isDarkTheme}
            isAuthenticated={isAuthenticated}
            username={username}
            githubLoading={githubLoading}
            hasStarred={hasStarred}
            starLoading={starLoading}
            qualityCheckState={qualityCheckState}
            onQualityCheck={onQualityCheck}
            onSemanticCheck={onSemanticCheck}
            showAgentVariantSelector={showAgentVariantSelector}
            agentVariantOptions={agentVariantOptions}
            activeAgentVariantId={activeAgentVariantId}
            onAgentVariantChange={onAgentVariantChange}
            onToggleTheme={onToggleTheme}
            onGitHubLogin={onGitHubLogin}
            onGitHubLogout={onGitHubLogout}
            onToggleStar={onToggleStar}
            onRepoOpened={onRepoOpened}
            onSwitchDiagramType={onSwitchDiagramType}
          />
          <div className="hidden sm:contents">
            <LanguageSelector outlineButtonClass={outlineButtonClass} />
          </div>
          <MoreMenu
            outlineButtonClass={outlineButtonClass}
            isDarkTheme={isDarkTheme}
            isAuthenticated={isAuthenticated}
            githubLoading={githubLoading}
            isDeploymentAvailable={isDeploymentAvailable || !!deployGoesLive}
            onGitHubLogin={onGitHubLogin}
            onGitHubLogout={onGitHubLogout}
            onOpenDeployDialog={onOpenDeployDialog}
            onOpenTestLink={onOpenTestLink}
            canGetTestLink={canGetTestLink}
            onOpenHelpDialog={onOpenHelpDialog}
            onOpenAboutDialog={onOpenAboutDialog}
            onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
            onOpenFeedback={onOpenFeedback}
            onToggleTheme={onToggleTheme}
          />
        </div>
      </div>
    </header>
  );
};

export const WorkspaceTopBar = React.memo(WorkspaceTopBarInner);
