import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderKanban, Menu, Users, LayoutGrid } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { GUI_PERSONALIZE_EVENT } from '../../shared/constants/gui-personalize-event';
import { LanguageSelector } from './LanguageSelector';
import { DeployMenu } from './menus/DeployMenu';
import { FileMenu } from './menus/FileMenu';
import { GenerateMenu } from './menus/GenerateMenu';
import { GuiVariantSelector } from './menus/GuiVariantSelector';
import { HelpMenu } from './menus/HelpMenu';
import { MoreMenu } from './menus/MoreMenu';
import { AgentVariantSelect } from './menus/AgentVariantSelect';
import { QualityCheckMenu } from './menus/QualityCheckMenu';
import { TopBarUtilities } from './menus/TopBarUtilities';
import { HEADER_BUTTON, HEADER_GROUP, HEADER_LABEL_LEVELS, SECONDARY_LABEL } from './menus/headerLabels';
import type { WorkspaceTopBarProps } from './topbar-types';

const WorkspaceTopBarInner: React.FC<WorkspaceTopBarProps> = ({
  isDarkTheme,
  headerBackgroundClass,
  outlineButtonClass: shellButtonClass,
  primaryGenerateClass: shellGenerateClass,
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
  onOpenRecommendPersonalizationDialog,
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
  isMobileNavOpen,
  onOpenMobileNav,
  mobileNavTriggerRef,
}) => {
  const { t } = useTranslation();
  // The last resort of the fit below narrows every button.
  const outlineButtonClass = `${shellButtonClass} ${HEADER_BUTTON}`;
  const primaryGenerateClass = `${shellGenerateClass} ${HEADER_BUTTON}`;

  // Labels give way to icons before the identity is squeezed: on every change of the header's width
  // or content, show the fullest label level (headerLabels.ts) at which the row does not overflow.
  // Written to the DOM, not to state, so a resize re-renders nothing; attributes are not observed,
  // so setting the level does not trigger another fit.
  const headerRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current;
    const row = rowRef.current;
    if (!header || !row) return;
    // The identity group can shrink below its content (Chrome adds the name's 6rem floor to neither
    // group's minimum), so an overflowing group counts as well as an overflowing row.
    const overflows = (el: Element) => el.scrollWidth > el.clientWidth;
    const fit = () => {
      for (const level of HEADER_LABEL_LEVELS) {
        header.dataset.labels = level;
        if (!overflows(row) && !Array.from(row.children).some(overflows)) return;
      }
    };
    fit();
    const resizeObserver = new ResizeObserver(fit);
    resizeObserver.observe(header);
    const mutationObserver = new MutationObserver(fit);
    mutationObserver.observe(row, { childList: true, subtree: true, characterData: true });
    void document.fonts?.ready.then(fit);
    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, []);

  return (
    <header ref={headerRef} className={`${HEADER_GROUP} relative z-20 px-3 py-2 sm:px-6 ${headerBackgroundClass}`}>
      <div ref={rowRef} className="flex items-center justify-between gap-2 sm:gap-3">
        {/* The identity never shrinks below the logo and a readable project name: when the row is
            too narrow, the labels on the right collapse first. */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button
            ref={mobileNavTriggerRef}
            variant="ghost"
            size="sm"
            className={`shrink-0 px-2 md:hidden ${outlineButtonClass}`}
            onClick={onOpenMobileNav}
            aria-label={t('shell.nav.open')}
            aria-haspopup="dialog"
            aria-expanded={isMobileNavOpen}
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>
          <button
            type="button"
            onClick={() => onOpenProjectHub()}
            aria-label={t('topbar.openProjectHub')}
            className="group flex shrink-0 items-center rounded-md p-0 text-left transition-opacity duration-150 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-2"
          >
            <img
              src="/images/logo.png"
              alt="BESSER"
              width={151}
              height={40}
              className={`h-8 w-auto object-contain object-left sm:h-10 ${isDarkTheme ? 'brightness-0 invert' : 'brightness-0'}`}
            />
          </button>
          <div className="hidden shrink basis-[11.5rem] items-center gap-1.5 lg:flex">
            <FolderKanban className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label={t('topbar.projectName')}
              autoComplete="off"
              spellCheck={false}
              value={projectNameDraft}
              title={projectNameDraft}
              onChange={(event) => onProjectNameDraftChange(event.target.value)}
              onBlur={onProjectRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
              }}
              className="h-7 w-full min-w-24 truncate rounded-md border-none bg-transparent px-1.5 py-0 text-sm font-medium shadow-none transition-colors duration-150 hover:bg-foreground/[0.05] focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-0"
              placeholder={t('topbar.projectName')}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 xl:gap-1.5">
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
          {activeDiagramType === 'GUINoCodeDiagram' && (
            <Button
              variant="outline"
              className={outlineButtonClass}
              onClick={() => {
                window.dispatchEvent(new CustomEvent(GUI_PERSONALIZE_EVENT));
              }}
              title={t('personalize.title')}
            >
              <Users className="size-4" />
              <span className={SECONDARY_LABEL}>{t('personalize.title')}</span>
            </Button>
          )}
          {activeDiagramType === 'GUINoCodeDiagram' && <GuiVariantSelector />}
          {activeDiagramType === 'UserDiagram' && onOpenPersonalizationOverview && (
            <Button
              variant="outline"
              className={outlineButtonClass}
              onClick={() => {
                onOpenPersonalizationOverview();
              }}
              title={t('personalizationOverview.title')}
            >
              <LayoutGrid className="size-4" />
              <span className={SECONDARY_LABEL}>{t('personalizationOverview.title')}</span>
            </Button>
          )}
          {/* Below sm Deploy and Help fold into the More menu. Functions first (Quality check
              before Help), then the utilities after the divider. */}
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
          </div>
          {showAgentVariantSelector && (
            <AgentVariantSelect
              agentVariantOptions={agentVariantOptions}
              activeAgentVariantId={activeAgentVariantId}
              onAgentVariantChange={onAgentVariantChange}
            />
          )}
          {showQualityCheck && (
            <QualityCheckMenu
              outlineButtonClass={outlineButtonClass}
              qualityCheckState={qualityCheckState}
                onQualityCheck={onQualityCheck}
              onSemanticCheck={onSemanticCheck}
            />
          )}
          <div className="hidden sm:contents">
            <HelpMenu
              outlineButtonClass={outlineButtonClass}
              onOpenHelpDialog={onOpenHelpDialog}
              onOpenAboutDialog={onOpenAboutDialog}
              onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
              onShowWelcomeGuide={onShowWelcomeGuide}
              onOpenFeedback={onOpenFeedback}
            />
          </div>
          <span aria-hidden="true" className="mx-0.5 hidden h-6 w-px bg-border/60 sm:block" />
          <TopBarUtilities
            outlineButtonClass={outlineButtonClass}
            isDarkTheme={isDarkTheme}
            isAuthenticated={isAuthenticated}
            username={username}
            githubLoading={githubLoading}
            hasStarred={hasStarred}
            starLoading={starLoading}
            onToggleTheme={onToggleTheme}
            onGitHubLogin={onGitHubLogin}
            onGitHubLogout={onGitHubLogout}
            onToggleStar={onToggleStar}
            onRepoOpened={onRepoOpened}
          />
          <div className="hidden sm:contents">
            <LanguageSelector outlineButtonClass={outlineButtonClass} />
          </div>
          <MoreMenu
            outlineButtonClass={outlineButtonClass}
            isDarkTheme={isDarkTheme}
            isAuthenticated={isAuthenticated}
            githubLoading={githubLoading}
            isDeploymentAvailable={isDeploymentAvailable}
            deployGoesLive={deployGoesLive}
            onGitHubLogin={onGitHubLogin}
            onGitHubLogout={onGitHubLogout}
            onOpenDeployDialog={onOpenDeployDialog}
            onOpenTestLink={onOpenTestLink}
            canGetTestLink={canGetTestLink}
            onToggleAppPreview={onToggleAppPreview}
            isAppPreviewOpen={isAppPreviewOpen}
            onOpenHelpDialog={onOpenHelpDialog}
            onOpenAboutDialog={onOpenAboutDialog}
            onOpenKeyboardShortcuts={onOpenKeyboardShortcuts}
            onShowWelcomeGuide={onShowWelcomeGuide}
            onOpenFeedback={onOpenFeedback}
            onToggleTheme={onToggleTheme}
          />
        </div>
      </div>
    </header>
  );
};

export const WorkspaceTopBar = React.memo(WorkspaceTopBarInner);
