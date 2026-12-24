import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

import { BesserEditor } from '@besser/wme';
import { getActiveDiagram } from '../shared/types/project';
import { BesserEditorProvider } from '../features/editors/uml/besser-editor-context';
import { EditorView } from '../features/editors/EditorView';
import { ErrorPanel } from './shell/error-handling/error-panel';
import { CookieConsentBanner } from '../shared/components/cookie-consent/CookieConsentBanner';
import { ApplicationStore } from './store/application-store';
import type { ProjectHubOpenStep } from '../features/project/ProjectHubDialog';
import { WorkspaceShell } from './shell/WorkspaceShell';
import { StorageQuotaWarning } from './shell/StorageQuotaWarning';
import { useProjectBootstrap } from './hooks/useProjectBootstrap';
import { useStorageSync } from './hooks/useStorageSync';
import { getWorkspaceContext } from '../shared/utils/workspaceContext';
import { useGeneratorExecution } from '../features/generation/useGeneratorExecution';
import { useKgFlows } from '../features/knowledge-graph';
import { useKgRouting } from './hooks/useKgRouting';
import { LazyOverlay } from '../shared/components/loading/LazyOverlay';
import { SuspenseFallback } from '../shared/components/loading/SuspenseFallback';
import { GlobalConfirmProvider } from '../shared/services/confirm/GlobalConfirmProvider';
import { ErrorBoundary } from '../shared/components/error-handling/AppErrorBoundary';
import { NotFound } from '../shared/components/NotFound';
import { useAppDispatch, useAppSelector } from './store/hooks';
import { loadProjectThunk, selectProject } from './store/workspaceSlice';
import type { RootState } from './store/store';
import { useHasOpened } from './hooks/useHasOpened';
import { trackPageview } from '../shared/services/analytics/events';
import { validateDiagram } from '../shared/services/validation/validateDiagram';

// Lazy-loaded route-level components (only fetched when their route is visited)
const TutorialsPage = React.lazy(() =>
  import('../features/tutorials/TutorialsPage').then((m) => ({ default: m.TutorialsPage })),
);

const AgentConfigurationPanel = React.lazy(() =>
  import('../features/agent-config/AgentConfigurationPanel').then((m) => ({ default: m.AgentConfigurationPanel })),
);

const AgentComponentsPanel = React.lazy(() =>
  import('../features/agent-components/AgentComponentsPanel').then((m) => ({ default: m.AgentComponentsPanel })),
);

const ProjectSettingsPanel = React.lazy(() =>
  import('../features/project/ProjectSettingsPanel').then((m) => ({ default: m.ProjectSettingsPanel })),
);
const KnowledgeGraphSettingsPanel = React.lazy(() =>
  import('../features/kg-settings').then((m) => ({ default: m.KnowledgeGraphSettingsPanel })),
);
// The page itself, not the feature's index: the index holds what eager code imports (links into the page).
const TraceabilityPage = React.lazy(() =>
  import('../features/traceability/TraceabilityPage').then((m) => ({ default: m.TraceabilityPage })),
);

const AgentSimulationPage = React.lazy(() =>
  import('../features/agent-simulation/AgentSimulationPage').then((m) => ({ default: m.AgentSimulationPage })),
);

// Lazy-loaded dialogs (only fetched when opened)
const ProjectHubDialog = React.lazy(() =>
  import('../features/project/ProjectHubDialog').then((m) => ({ default: m.ProjectHubDialog })),
);
// The assistant store stays out of the entry chunk: it is loaded when a repo is opened.
const TemplateLibraryDialog = React.lazy(() =>
  import('../features/project/TemplateLibraryDialog').then((m) => ({ default: m.TemplateLibraryDialog })),
);
const ExportDialog = React.lazy(() =>
  import('../features/export/ExportDialog').then((m) => ({ default: m.ExportDialog })),
);

const KgRefineModal = React.lazy(() =>
  import('../features/knowledge-graph/refine/KgRefineModal').then((m) => ({ default: m.KgRefineModal })),
);
const KgConsistencyConfirmModal = React.lazy(() =>
  import('../features/knowledge-graph/convert/KgConsistencyConfirmModal').then((m) => ({
    default: m.KgConsistencyConfirmModal,
  })),
);
const GeneratorConfigDialogs = React.lazy(() =>
  import('../features/generation/dialogs/GeneratorConfigDialogs').then((m) => ({ default: m.GeneratorConfigDialogs })),
);
const PersonalizeAgentDialog = React.lazy(() =>
  import('../features/editors/uml/PersonalizeAgentDialog').then((m) => ({ default: m.PersonalizeAgentDialog })),
);
const RecommendPersonalizationDialog = React.lazy(() =>
  import('../features/editors/uml/RecommendPersonalizationDialog').then((m) => ({ default: m.RecommendPersonalizationDialog })),
);
const PersonalizationOverviewDialog = React.lazy(() =>
  import('../features/editors/uml/PersonalizationOverviewDialog').then((m) => ({ default: m.PersonalizationOverviewDialog })),
);
const AssistantWidget = React.lazy(() =>
  import('../features/assistant/components/AssistantWidget').then((m) => ({ default: m.AssistantWidget })),
);
const SpecDrivenKeyDialogHost = React.lazy(() =>
  import('../features/spec-driven/components/SpecDrivenKeyDialogHost').then((m) => ({ default: m.SpecDrivenKeyDialogHost })),
);
const SpecDrivenPushDialogHost = React.lazy(() =>
  import('../features/github/dialogs/SpecDrivenPushDialogHost').then((m) => ({ default: m.SpecDrivenPushDialogHost })),
);

// Primitive selectors: the root must not re-render on every model save.
const selectHasProject = (state: RootState) => Boolean(selectProject(state));
const selectCurrentDiagramType = (state: RootState) => selectProject(state)?.currentDiagramType;
const selectActiveDiagramTitle = (state: RootState) => {
  const project = selectProject(state);
  if (!project) return 'Diagram';
  return getActiveDiagram(project, project.currentDiagramType)?.title || project.name || 'Diagram';
};

function AppContentInner() {
  const [editor, setEditor] = useState<BesserEditor>();
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showPersonalizeDialog, setShowPersonalizeDialog] = useState(false);
  const [showRecommendPersonalizationDialog, setShowRecommendPersonalizationDialog] = useState(false);
  const [showPersonalizationOverview, setShowPersonalizationOverview] = useState(false);

  const location = useLocation();
  useEffect(() => {
    trackPageview();
  }, [location.pathname]);

  // Keep Redux in sync with direct localStorage writes from editors
  useStorageSync();

  const dispatch = useAppDispatch();
  const hasProject = useAppSelector(selectHasProject);
  const currentDiagramType = useAppSelector(selectCurrentDiagramType);
  const activeDiagramTitle = useAppSelector(selectActiveDiagramTitle);
  const loadProjectForBootstrap = useCallback(
    async (projectId: string): Promise<void> => {
      const result = await dispatch(loadProjectThunk(projectId));
      if (!loadProjectThunk.fulfilled.match(result)) {
        throw new Error(result.error?.message || 'Failed to load project');
      }
    },
    [dispatch],
  );
  const { showProjectHub, setShowProjectHub } = useProjectBootstrap({
    hasProject,
    loadProject: loadProjectForBootstrap,
    pathname: location.pathname,
  });
  // Which step the Project Hub opens at. Undefined for the forced first-run
  // open (which shows the 'welcome' chooser); a File-menu action requests a
  // specific step (New → create, Open → open, Import → import).
  const [hubInitialStep, setHubInitialStep] = useState<ProjectHubOpenStep | undefined>(undefined);
  const openProjectHub = useCallback((step?: ProjectHubOpenStep) => {
    setHubInitialStep(step);
    setShowProjectHub(true);
  }, [setShowProjectHub]);
  const handleProjectHubOpenChange = useCallback((next: boolean) => {
    setShowProjectHub(next);
    if (!next) {
      setHubInitialStep(undefined);
    }
  }, [setShowProjectHub]);
  const { generatorMenuMode, isKgContext } = getWorkspaceContext(currentDiagramType);

  // All generator config state, execution handlers, and quality-check logic
  const {
    isGenerating,
    handleGenerateRequest,
    handleAssistantGenerate,
    handleQualityCheck,
    handleSemanticCheck,
    configState,
    isLocalEnvironment,
  } = useGeneratorExecution(editor);

  // Knowledge Graph flows that open their own dialogs: converting to a class
  // diagram, and refining. They are not code generation, so they stay out of
  // useGeneratorExecution; the Generate menu and the Quality Check button
  // reach them from here. The hook owns the open/close state of its dialogs.
  const kgFlows = useKgFlows();
  const { onGenerate, onQualityCheck } = useKgRouting({
    isKgContext,
    kg: kgFlows,
    handleGenerateRequest,
    handleQualityCheck,
  });

  const handleExport = () => {
    setShowExportDialog(true);
  };

  const handleOpenRecommendPersonalizationDialog = useCallback(async () => {
    const result = await validateDiagram(editor ?? null, activeDiagramTitle);
    if (result.isValid) {
      setShowRecommendPersonalizationDialog(true);
    }
  }, [editor, activeDiagramTitle]);
  // Lazy dialogs mount on first open so their chunks are not fetched at startup.
  const projectHubMounted = useHasOpened(showProjectHub);
  const templateDialogMounted = useHasOpened(showTemplateDialog);
  const exportDialogMounted = useHasOpened(showExportDialog);
  const generatorDialogsMounted = useHasOpened(configState.configDialog !== 'none');
  const personalizeDialogMounted = useHasOpened(showPersonalizeDialog);
  const personalizationOverviewMounted = useHasOpened(showPersonalizationOverview);
  const recommendDialogMounted = useHasOpened(showRecommendPersonalizationDialog);
  const kgRefineMounted = useHasOpened(kgFlows.refineModalProps.open);
  const kgConfirmMounted = useHasOpened(kgFlows.consistencyConfirmModalProps.open);

  // Onboarding system — disabled for now
  // const onboarding = useOnboarding();
  const onboarding = null as any;

  return (
    <BesserEditorProvider value={{ editor, setEditor }}>
      <WorkspaceShell
        onOpenProjectHub={openProjectHub}
        onOpenTemplateDialog={() => setShowTemplateDialog(true)}
        onExportProject={handleExport}
        onGenerate={onGenerate}
        onQualityCheck={onQualityCheck}
        onSemanticCheck={handleSemanticCheck}
        onOpenPersonalizeDialog={() => setShowPersonalizeDialog(true)}
        onOpenRecommendPersonalizationDialog={() => { void handleOpenRecommendPersonalizationDialog(); }}
        onOpenPersonalizationOverview={() => setShowPersonalizationOverview(true)}
        showQualityCheck={true}
        generatorMode={generatorMenuMode}
        isGenerating={isGenerating || kgFlows.isConverting}
        onAssistantGenerate={handleAssistantGenerate}
        onboarding={onboarding}
      >
        <Suspense fallback={<SuspenseFallback showSkeleton />}>
          <Routes>
            <Route path="/" element={<EditorView />} />
            <Route path="/agent-config" element={<AgentConfigurationPanel />} />
            <Route path="/agent-components" element={<AgentComponentsPanel />} />
            <Route path="/project-settings" element={<ProjectSettingsPanel />} />
            <Route path="/kg-settings" element={<KnowledgeGraphSettingsPanel />} />
            <Route path="/traceability" element={<TraceabilityPage />} />
            <Route path="/agent-simulation" element={<AgentSimulationPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </WorkspaceShell>

      {projectHubMounted && (
        <LazyOverlay>
          <ProjectHubDialog
            open={showProjectHub}
            onOpenChange={handleProjectHubOpenChange}
            initialStep={hubInitialStep}
          />
        </LazyOverlay>
      )}
      <StorageQuotaWarning />
      {templateDialogMounted && (
        <LazyOverlay>
          <TemplateLibraryDialog open={showTemplateDialog} onOpenChange={setShowTemplateDialog} />
        </LazyOverlay>
      )}
      {exportDialogMounted && (
        <LazyOverlay>
          <ExportDialog
            open={showExportDialog}
            onOpenChange={setShowExportDialog}
            editor={editor}
            currentDiagramTitle={activeDiagramTitle}
          />
        </LazyOverlay>
      )}

      {personalizeDialogMounted && (
        <LazyOverlay>
          <PersonalizeAgentDialog
            open={showPersonalizeDialog}
            onOpenChange={setShowPersonalizeDialog}
          />
        </LazyOverlay>
      )}

      {personalizationOverviewMounted && (
        <LazyOverlay>
          <PersonalizationOverviewDialog
            open={showPersonalizationOverview}
            onOpenChange={setShowPersonalizationOverview}
            onRecommend={() => { void handleOpenRecommendPersonalizationDialog(); }}
          />
        </LazyOverlay>
      )}

      {recommendDialogMounted && (
        <LazyOverlay>
          <RecommendPersonalizationDialog
            open={showRecommendPersonalizationDialog}
            onOpenChange={setShowRecommendPersonalizationDialog}
          />
        </LazyOverlay>
      )}

      {/*
       * Generator configuration dialogs (Django, Spring, SQL, SQLAlchemy,
       * JSON Schema, Agent, Qiskit, Forecaster). All state lives in the useGeneratorExecution hook;
       * configState is the props bag that wires every field, change handler,
       * and execution callback into the presentational dialog component.
       */}
      {generatorDialogsMounted && (
      <LazyOverlay>
      <GeneratorConfigDialogs
        // ── Dialog control ───────────────────────────────────────────
        configDialog={configState.configDialog}
        setConfigDialog={configState.setConfigDialog}
        isLocalEnvironment={isLocalEnvironment}
        isGenerating={isGenerating}
        // ── Django config ────────────────────────────────────────────
        djangoProjectName={configState.djangoProjectName}
        djangoAppName={configState.djangoAppName}
        useDocker={configState.useDocker}
        isDeploying={configState.isDeploying}
        // ── Spring config ────────────────────────────────────────────
        springProjectName={configState.springProjectName}
        springAppName={configState.springAppName}
        springPackageName={configState.springPackageName}
        springBootVersion={configState.springBootVersion}
        springJavaVersion={configState.springJavaVersion}
        // ── SQL / SQLAlchemy / JSON Schema config ────────────────────
        sqlDialect={configState.sqlDialect}
        sqlAlchemyDbms={configState.sqlAlchemyDbms}
        jsonSchemaMode={configState.jsonSchemaMode}
        supabaseUserRoot={configState.supabaseUserRoot}
        // ── Agent configuration and personalization ──────
        agentMode={configState.agentMode}
        storedAgentConfigurations={configState.storedAgentConfigurations}
        storedAgentMappings={configState.storedAgentMappings}
        selectedStoredAgentConfigIds={configState.selectedStoredAgentConfigIds}
        agentVariantOptions={configState.agentVariantOptions}
        selectedAgentVariantId={configState.selectedAgentVariantId}
        agentGenerationMode={configState.agentGenerationMode}
        // ── Qiskit config ────────────────────────────────────────────
        qiskitProvider={configState.qiskitProvider}
        qiskitBackend={configState.qiskitBackend}
        qiskitShots={configState.qiskitShots}
        // ── Forecaster config ────────────────────────────────────────
        forecasterConfig={configState.forecasterConfig}
        // ── Web App checklist ────────────────────────────────────────
        webAppChecklist={configState.webAppChecklist}
        webAppVersionMode={configState.webAppVersionMode}
        webAppSelectedProfileId={configState.webAppSelectedProfileId}
        webAppAddPages={configState.webAppAddPages}
        onWebAppAddPagesChange={configState.onWebAppAddPagesChange}
        onWebAppVersionModeChange={configState.onWebAppVersionModeChange}
        onWebAppSelectedProfileIdChange={configState.onWebAppSelectedProfileIdChange}
        // ── Field change handlers ────────────────────────────────────
        onDjangoProjectNameChange={configState.onDjangoProjectNameChange}
        onDjangoAppNameChange={configState.onDjangoAppNameChange}
        onUseDockerChange={configState.onUseDockerChange}
        onSpringProjectNameChange={configState.onSpringProjectNameChange}
        onSpringAppNameChange={configState.onSpringAppNameChange}
        onSpringPackageNameChange={configState.onSpringPackageNameChange}
        onSpringBootVersionChange={configState.onSpringBootVersionChange}
        onSpringJavaVersionChange={configState.onSpringJavaVersionChange}
        onSqlDialectChange={configState.onSqlDialectChange}
        onSqlAlchemyDbmsChange={configState.onSqlAlchemyDbmsChange}
        onJsonSchemaModeChange={configState.onJsonSchemaModeChange}
        onSupabaseUserRootChange={configState.onSupabaseUserRootChange}
        onQiskitProviderChange={configState.onQiskitProviderChange}
        onQiskitBackendChange={configState.onQiskitBackendChange}
        onQiskitShotsChange={configState.onQiskitShotsChange}
        onForecasterConfigChange={configState.onForecasterConfigChange}
        onAgentModeChange={configState.onAgentModeChange}
        onStoredAgentConfigToggle={configState.onStoredAgentConfigToggle}
        onSelectedAgentVariantIdChange={configState.onSelectedAgentVariantIdChange}
        onAgentGenerationModeChange={configState.onAgentGenerationModeChange}
        // ── Execution callbacks (validate → generate → close dialog) ─
        onDjangoGenerate={configState.onDjangoGenerate}
        onDjangoDeploy={configState.onDjangoDeploy}
        onSpringGenerate={configState.onSpringGenerate}
        onSqlGenerate={configState.onSqlGenerate}
        onSqlAlchemyGenerate={configState.onSqlAlchemyGenerate}
        onJsonSchemaGenerate={configState.onJsonSchemaGenerate}
        onSupabaseGenerate={configState.onSupabaseGenerate}
        onAgentGenerate={configState.onAgentGenerate}
        onQiskitGenerate={configState.onQiskitGenerate}
        onForecasterGenerate={configState.onForecasterGenerate}
        onWebAppGenerate={configState.onWebAppGenerate}
        onWebAppOpenClassEditor={configState.onWebAppOpenClassEditor}
      />
      </LazyOverlay>
      )}

      {/* Refine KG modal: opened from the Quality Check button (refine-only)
          when a Knowledge Graph diagram is active, or from Generate →
          Convert to B-UML → Class Diagram (convert mode, when the preflight
          finds issues). Hosts the Automatic / Consistency / AI tabs and
          surfaces a Convert button when the KG is clean. */}
      {kgRefineMounted && (
        <LazyOverlay>
          <KgRefineModal {...kgFlows.refineModalProps} />
        </LazyOverlay>
      )}

      {/* Pre-conversion consistency-gate modal: shown when the OWL/SHACL
          consistency check (via /kg/consistency) finds issues just
          before a KG → ClassDiagram / ObjectDiagram conversion runs. Users
          can fix, proceed, or cancel. */}
      {kgConfirmMounted && (
        <LazyOverlay>
          <KgConsistencyConfirmModal {...kgFlows.consistencyConfirmModalProps} />
        </LazyOverlay>
      )}

      {/* Onboarding tutorial — disabled for now
      <Suspense fallback={null}>
        <InteractiveTutorial
          visible={onboarding.isTutorialActive}
          currentStep={onboarding.tutorialStep}
          onNext={onboarding.advanceTutorial}
          onBack={onboarding.goBackTutorial}
          onSkip={onboarding.skipTutorial}
          onFinish={onboarding.finishTutorial}
        />
      </Suspense>
      */}

      <ErrorPanel />
      <LazyOverlay>
        <AssistantWidget onAssistantGenerate={handleAssistantGenerate} />
      </LazyOverlay>
      <LazyOverlay>
        <SpecDrivenKeyDialogHost />
      </LazyOverlay>
      <LazyOverlay>
        <SpecDrivenPushDialogHost />
      </LazyOverlay>
      <ToastContainer />
      <GlobalConfirmProvider />
    </BesserEditorProvider>
  );
}

function AppContent() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/tutorials"
          element={
            <Suspense fallback={<SuspenseFallback />}>
              <TutorialsPage />
            </Suspense>
          }
        />
        <Route path="*" element={<AppContentInner />} />
      </Routes>
    </BrowserRouter>
  );
}

export function RoutedApplication() {
  return (
    <ErrorBoundary>
      <ApplicationStore>
        <AppContent />
        <CookieConsentBanner />
      </ApplicationStore>
    </ErrorBoundary>
  );
}

