import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { reportError } from '../../shared/services/errors/reportError';
import { Trans, useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Github,
  Layers3,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, dialogDisplayTitleClass } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FormField } from '@/components/ui/form-field';
import { Checkbox } from '@/components/ui/checkbox';
import { RecordImportTraceOption } from '../../shared/components/RecordImportTraceOption';
import { keepGithubSourceImport } from '../github';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setSourceImportThunk } from '../../app/store/workspaceSlice';
import { BesserProject, InterfaceMode, PerspectiveSettings, SourceImportReport, SupportedDiagramType } from '../../shared/types/project';
import { trackInterfaceChoice, trackProjectCreated } from '../../shared/services/analytics/interfaceChoice';
import { track, trackFailure, type ProjectCreationSource } from '../../shared/services/analytics/events';
import { FirstRunLanding } from './FirstRunLanding';
import { reportTemplateError } from './reportTemplateError';
import type { SoftwarePatternType } from './create-diagram-from-template-modal/software-pattern/software-pattern-types';
import { repoSlug, saveProjectOnGithub } from './saveProjectOnGithub';
import { clearHubGithubResume, peekHubGithubResume, stashHubGithubResume } from './hubGithubResume';
import {
  DEFAULT_SDMX_SOURCE,
  SdmxSourceFields,
  isSdmxSourceComplete,
  requestSdmxDiagram,
  useSdmxProviders,
  type SdmxSourceValue,
} from './SdmxSourceFields';
import { PERSPECTIVES, perspectivesFromDiagramList } from '../../shared/perspectives';
import { useProject } from '../../app/hooks/useProject';
import { useAppDispatch } from '../../app/store/hooks';
import { userKeepsRun } from '../spec-driven';
import { LanguageSelector } from '../../app/shell/LanguageSelector';
import { useConfirmDialog } from '../../shared/hooks/useConfirmDialog';
import { useFieldValidation } from '../../shared/hooks/useFieldValidation';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { importProject } from '../../shared/services/project-import/projectImport';
import { normalizeProjectName } from '../../shared/utils/projectName';
import { validateProjectName } from '../../shared/utils/validation';
import { csvToDomainModel } from '../../shared/api/conversion';
import {
  DEFAULT_DATABASE_SOURCE,
  DatabaseDeviations,
  DatabaseSourceFields,
  isDatabaseSourceComplete,
  deviationsOf,
  requestDatabaseDiagram,
  type DatabaseDeviation,
  type DatabaseSourceValue,
} from './DatabaseSourceFields';
import { ApiError } from '../../shared/api/api-client';
import { readPreferredInterface, writePreferredInterface } from '../../shared/services/storage/preferencesStorage';
import { cancelAssistantOpenOnLoad, requestAssistantOpenOnLoad } from '../../shared/services/storage/assistantStorage';
import {
  clearContinueFromGithubIntent,
  readContinueFromGithubIntent,
  writeContinueFromGithubIntent,
} from '../../shared/services/storage/githubStorage';
import { useImportDiagramToProject } from '../import';
import { useGitHubAuth } from '../../shared/hooks/useGitHubAuth';
import { RepoBrowser, type RepoChoice } from '../../shared/components/github/RepoBrowser';
import { continueFromGithubRepo } from '../../shared/services/github/continueFromGithub';

const TemplateLibraryDialog = React.lazy(() =>
  import('./TemplateLibraryDialog').then((m) => ({ default: m.TemplateLibraryDialog })),
);

/** Steps the File menu can open the hub directly at (New / Open / Import Project). */
export type ProjectHubOpenStep = 'create' | 'open' | 'import' | 'spreadsheet' | 'github';

interface ProjectHubDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * When the hub is opened from a specific File-menu action, jump straight to
   * that step instead of the default first-run / start logic. Undefined for the
   * auto-open first-run path (which shows the 'welcome' chooser).
   */
  initialStep?: ProjectHubOpenStep;
}

type ProjectHubStep = 'welcome' | 'start' | 'create' | 'import' | 'spreadsheet' | 'open' | 'github';

/**
 * Per-link interface override read from the URL for this load only (never
 * persisted). `?agentic` / `?agentic=true` / `?mode=agent` open straight into
 * the agentic flow; `?mode=model` forces the modelling flow. Wins over the
 * stored "Remember my choice" default.
 */
const readUrlInterfaceOverride = (): InterfaceMode | null => {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('agentic')) {
      const v = params.get('agentic');
      if (v === null || v === '' || v === 'true' || v === '1') {
        return 'agent';
      }
    }
    const mode = params.get('mode');
    if (mode === 'agent') return 'agent';
    if (mode === 'model') return 'model';
    return null;
  } catch {
    return null;
  }
};

const defaultForm = {
  name: 'New_Project',
  description: '',
  owner: 'BESSER User',
};

// Default to "Show All" so the create-project flow preserves the prior default
// of all-diagrams-visible when the user doesn't pick a perspective explicitly.
const DEFAULT_PERSPECTIVE_KEY = 'all';

// Apply a perspective preset at project-creation time. We can't reuse
// `applyPerspectivePresetThunk` here because the project doesn't exist yet —
// that thunk mutates `currentProject`, but in this flow there is no current
// project to mutate. Instead we compute the preset and pass it through
// `createProjectThunk` so the very first persisted state already has the
// chosen perspective. Keep this in lockstep with `applyPerspectivePresetThunk`
// (workspaceSlice.ts) so the two paths don't drift in how they map a preset
// key to a `PerspectiveSettings` map.
const resolvePerspectives = (key: string): PerspectiveSettings | undefined => {
  const preset = PERSPECTIVES.find((p) => p.key === key);
  return preset ? perspectivesFromDiagramList(preset.diagrams) : undefined;
};

// The diagram a project created with the preset opens on (Multi-Agent → BPMN).
// Without one, createDefaultProject picks the first visible type in sidebar
// order, so the project never opens on a diagram hidden from the sidebar.
const resolveEntryDiagram = (key: string): SupportedDiagramType | undefined =>
  PERSPECTIVES.find((p) => p.key === key)?.entryDiagram;

const readableFileSize = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const ProjectHubDialog: React.FC<ProjectHubDialogProps> = ({ open, onOpenChange, initialStep }) => {
  const { t } = useTranslation();
  const [projects, setProjects] = useState<BesserProject[]>([]);
  const [step, setStep] = useState<ProjectHubStep>('start');
  // Interface the user picked on the 'welcome' landing (null when the hub was
  // opened for an existing project or via the manual "start" path). Stored on
  // the project at creation time.
  const [pendingPreferredInterface, setPendingPreferredInterface] = useState<InterfaceMode | null>(null);
  // The step the hub was opened at (from the File menu, first run, or the start
  // hub). Drives where "Back" goes: a directly-opened step closes on Back; a
  // step navigated into from a hub returns to that hub. See handleBack.
  const [entryStep, setEntryStep] = useState<ProjectHubStep>('start');
  const [form, setForm] = useState(defaultForm);
  const [createPerspectiveKey, setCreatePerspectiveKey] = useState<string>(DEFAULT_PERSPECTIVE_KEY);
  // "Save it on GitHub" on the create form; takes effect only while signed in.
  const [saveOnGithub, setSaveOnGithub] = useState(true);
  const [spreadsheetForm, setSpreadsheetForm] = useState(defaultForm);
  const [spreadsheetPerspectiveKey, setSpreadsheetPerspectiveKey] = useState<string>(DEFAULT_PERSPECTIVE_KEY);
  const [spreadsheetFiles, setSpreadsheetFiles] = useState<File[]>([]);
  // The "From data" step reads files (CSV/XLSX) or the structure of an SDMX dataflow.
  const [dataSource, setDataSource] = useState<'files' | 'sdmx' | 'database'>('files');
  const [dbSource, setDbSource] = useState<DatabaseSourceValue>(DEFAULT_DATABASE_SOURCE);
  // The schema as read, shown with its deviations before the project is created.
  const [recordImportTrace, setRecordImportTrace] = useState(false);
  const [drawComponents, setDrawComponents] = useState(true);
  const [dbRead, setDbRead] = useState<{
    diagram: unknown;
    trace: unknown;
    components?: Record<string, unknown>;
    pipeline?: Record<string, unknown>;
    deviations: DatabaseDeviation[];
  } | null>(null);
  const [sdmxSource, setSdmxSource] = useState<SdmxSourceValue>(DEFAULT_SDMX_SOURCE);
  const sdmxProviders = useSdmxProviders(step === 'spreadsheet' && dataSource === 'sdmx');
  const [isBusy, setIsBusy] = useState(false);
  const [openingExample, setOpeningExample] = useState<SoftwarePatternType | null>(null);
  const [showAllExamples, setShowAllExamples] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const spreadsheetFileInputRef = useRef<HTMLInputElement | null>(null);

  // ── "Continue from GitHub" picker state ──────────────────────────────
  const [githubError, setGithubError] = useState<string | null>(null);

  const {
    isAuthenticated: isGithubAuthenticated,
    isChecking: isGithubChecking,
    username: githubUsername,
    githubSession,
    login: githubLogin,
  } = useGitHubAuth();

  const { currentProject, createProject, loadProject, deleteProject } = useProject();
  const importDiagramToProject = useImportDiagramToProject();
  const dispatch = useAppDispatch();
  const { confirm, dialogState, handleConfirm, handleCancel } = useConfirmDialog();
  const canClose = Boolean(currentProject);

  // ── Inline validation for the "Create" form ──────────────────────────
  const createValidators = useMemo(() => ({
    name: () => validateProjectName(form.name),
  }), [form.name]);
  const createValidation = useFieldValidation(createValidators);

  // ── Inline validation for the "Spreadsheet" form ─────────────────────
  const spreadsheetValidators = useMemo(() => ({
    name: () => validateProjectName(spreadsheetForm.name),
  }), [spreadsheetForm.name]);
  const spreadsheetValidation = useFieldValidation(spreadsheetValidators);

  const refreshProjects = useCallback(() => {
    const all = ProjectStorageRepository.getAllProjects();
    setProjects(all as BesserProject[]);
  }, []);

  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [projects],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    refreshProjects();
    // A File-menu action opens the hub directly at a specific step (New →
    // create, Open → open, Import → import), overriding the first-run logic.
    // Otherwise: first run (no project yet) opens the mode chooser — unless a
    // `?agentic`/`?mode=` URL override or a saved "Remember my choice" default
    // skips straight to that workspace's flow (URL wins over the stored
    // default). Opening the hub for an existing project keeps the start screen,
    // and so does a returning user whose saved projects exist but none is open.
    if (initialStep) {
      // New project: pick low-code or agentic first, then the settings form.
      const first = initialStep === 'create' ? 'welcome' : initialStep;
      setPendingPreferredInterface(null);
      setStep(first);
      setEntryStep(first);
    } else if (!currentProject && ProjectStorageRepository.getAllProjects().length === 0) {
      const chosen = readUrlInterfaceOverride() ?? readPreferredInterface();
      if (chosen === 'model' || chosen === 'agent') {
        // Both interfaces go through the same project-creation form; the mode is
        // recorded on the project and, for 'agent', the assistant drawer is
        // opened once the editor loads (see handleCreateProject).
        setPendingPreferredInterface(chosen);
        setStep('create');
        setEntryStep('welcome');
      } else {
        setPendingPreferredInterface(null);
        setStep('welcome');
        setEntryStep('welcome');
      }
    } else {
      setPendingPreferredInterface(null);
      setStep('start');
      setEntryStep('start');
    }
    setForm(defaultForm);
    setCreatePerspectiveKey(DEFAULT_PERSPECTIVE_KEY);
    setSaveOnGithub(true);
    setSpreadsheetForm(defaultForm);
    setSpreadsheetPerspectiveKey(DEFAULT_PERSPECTIVE_KEY);
    setSpreadsheetFiles([]);
    setDataSource('files');
    setSdmxSource(DEFAULT_SDMX_SOURCE);
    setDbSource(DEFAULT_DATABASE_SOURCE);
    setDbRead(null);
    setGithubError(null);
    createValidation.resetTouched();
    spreadsheetValidation.resetTouched();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refreshProjects]);

  // Back from a GitHub sign-in started on the landing or the create form:
  // reopen that step with what the user had entered. Declared after the reset
  // above so its writes win; the repo-picker intent is left to the next effect.
  useEffect(() => {
    if (!open) {
      return;
    }
    const resume = peekHubGithubResume();
    if (resume?.step === 'github') {
      return;
    }
    clearHubGithubResume();
    if (resume?.step === 'welcome') {
      setStep('welcome');
      setEntryStep('welcome');
    } else if (resume?.step === 'create') {
      setForm(resume.form);
      setPendingPreferredInterface(resume.mode);
      setCreatePerspectiveKey(resume.perspectiveKey);
      setSaveOnGithub(true);
      setStep('create');
      setEntryStep(resume.entryStep);
    }
  }, [open]);

  // Resume "Continue from GitHub" after the OAuth redirect: once the hub is
  // open AND we're authenticated, consume-and-clear the stashed intent and jump
  // straight to the repo picker. Declared AFTER the open-reset effect above so
  // it wins the ``step`` write when both fire on the same ``open`` transition;
  // when auth resolves asynchronously it re-runs on ``isGithubAuthenticated``.
  useEffect(() => {
    if (!open || !isGithubAuthenticated) {
      return;
    }
    if (readContinueFromGithubIntent() === null) {
      return;
    }
    clearContinueFromGithubIntent();
    setStep('github');
  }, [open, isGithubAuthenticated]);

  // The two-step "Step n of 2" framing belongs to the first-run / new-project
  // flow (entered through the welcome chooser). A hub opened at the start screen
  // or straight at a File-menu step is a returning visit: neutral copy, no badge.
  const isFirstRun = entryStep === 'welcome';

  const currentStepInfo = useMemo((): { title: string; description: string; badge: string | null } => {
    if (step === 'create') {
      return {
        title: t('project.hub.create.title'),
        description: t('project.hub.create.description'),
        badge: isFirstRun ? t('project.hub.stepBadge', { current: 2, total: 2 }) : null,
      };
    }
    if (step === 'import') {
      return {
        title: t('project.hub.import.title'),
        description: t('project.hub.import.description'),
        badge: isFirstRun ? t('project.hub.stepBadge', { current: 2, total: 2 }) : null,
      };
    }
    if (step === 'spreadsheet') {
      return {
        title: t('project.hub.spreadsheet.title'),
        description: t('project.hub.spreadsheet.description'),
        badge: isFirstRun ? t('project.hub.stepBadge', { current: 2, total: 2 }) : null,
      };
    }
    if (step === 'open') {
      return {
        title: t('project.hub.open.title'),
        description: t('project.hub.open.description'),
        badge: isFirstRun ? t('project.hub.stepBadge', { current: 2, total: 2 }) : null,
      };
    }
    if (step === 'github') {
      return {
        title: t('project.hub.github.title', { defaultValue: 'Continue From GitHub' }),
        description: t('project.hub.github.description', {
          defaultValue: 'Pick a repository to import. A BESSER one opens with its model; for any other, BESSER reads the code and proposes a model. The project stays linked to the repository. If BESSER cannot read its data classes directly, it asks you before sending a short excerpt of the code, with secret files and keys removed, to an AI model to propose one.',
        }),
        badge: isFirstRun ? t('project.hub.stepBadge', { current: 2, total: 2 }) : null,
      };
    }
    if (!isFirstRun) {
      return {
        title: t('project.hub.returning.title', { defaultValue: 'Projects' }),
        description: t('project.hub.returning.description', {
          defaultValue: 'Open a recent project or start a new one.',
        }),
        badge: null,
      };
    }
    return {
      title: t('project.hub.start.title'),
      description: t('project.hub.start.description'),
      badge: t('project.hub.stepBadge', { current: 1, total: 2 }),
    };
  }, [step, t, isFirstRun]);

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !canClose) {
      return;
    }
    onOpenChange(nextOpen);
  };

  // Close once a project is open. Not via handleDialogOpenChange: its canClose is
  // stale (no project yet) in these async handlers, and after a GitHub sign-in the
  // bootstrap no longer closes the hub when a project appears.
  const closeWithProject = () => onOpenChange(false);

  // First-run landing: a portal was chosen. Persist the per-user default when
  // "Remember my choice" is ticked, then advance into the shared project-
  // creation form. BOTH modes create a project the same way; the only
  // difference is post-create — 'agent' opens the assistant drawer once the
  // editor loads (handleCreateProject sets the flag), 'model' stays on canvas.
  const handleChooseInterface = (mode: InterfaceMode, remember: boolean) => {
    writePreferredInterface(remember ? mode : null);
    setPendingPreferredInterface(mode);
    const firstRun = ProjectStorageRepository.getAllProjects().length === 0;
    trackInterfaceChoice(mode, firstRun ? 'first_run' : 'new_project', { remembered: remember });
    setStep('create');
  };

  // One click on an example: it opens as a new project, with nothing to fill in.
  const handleOpenExample = async (type: SoftwarePatternType) => {
    if (await dispatch(userKeepsRun())) return;
    setOpeningExample(type);
    try {
      const { openTemplateAsProject } = await import('./openTemplateAsProject');
      await openTemplateAsProject(type, loadProject);
      closeWithProject();
    } catch (error) {
      reportTemplateError(error);
    } finally {
      setOpeningExample(null);
    }
  };

  // "Back" on a hub sub-step. A step opened directly (from the File menu via
  // initialStep, so entryStep === step) has no parent to return to — Back closes
  // the dialog. A step navigated into from the welcome/start hub returns there,
  // rather than surfacing the start hub when the user never came from it.
  const handleBack = () => {
    if (step === entryStep) {
      handleDialogOpenChange(false);
      return;
    }
    setStep(entryStep === 'welcome' ? 'welcome' : 'start');
  };

  // GitHub sign-in from the landing or the create form: the hub reopens on the
  // same step after the OAuth redirect (see the resume effect above).
  const handleConnectGithubFromLanding = () => {
    stashHubGithubResume({ step: 'welcome' });
    githubLogin('project_hub');
  };

  const handleConnectGithubFromCreate = () => {
    stashHubGithubResume({
      step: 'create',
      entryStep: entryStep === 'start' ? 'start' : 'welcome',
      form,
      mode: pendingPreferredInterface,
      perspectiveKey: createPerspectiveKey,
    });
    githubLogin('project_hub');
  };

  // Runs after the hub has closed: a failure leaves the project created and unlinked.
  const saveCreatedProjectOnGithub = async (session: string, created: BesserProject) => {
    const project = ProjectStorageRepository.loadProject(created.id) ?? created;
    const toastId = toast.loading(t('project.hub.create.github.toasts.saving', {
      defaultValue: 'Saving {{name}} on GitHub…',
      name: project.name,
    }));
    try {
      const link = await saveProjectOnGithub(session, project);
      if (!link) {
        // The user linked the project to an existing repository meanwhile.
        toast.update(toastId, {
          render: t('project.hub.create.github.toasts.linkedElsewhere', {
            defaultValue: '{{name}} is linked to the repository you chose, so it was not saved to a new one.',
            name: project.name,
          }),
          type: 'info',
          isLoading: false,
          autoClose: 5000,
        });
        return;
      }
      toast.update(toastId, {
        render: t('project.hub.create.github.toasts.saved', {
          defaultValue: 'Saved on GitHub as {{repo}}.',
          repo: `${link.owner}/${link.repo}`,
        }),
        type: 'success',
        isLoading: false,
        autoClose: 5000,
      });
      track('project_saved_on_github', {});
    } catch (error) {
      trackFailure('project_save_on_github_failed', error, {});
      reportError(
        t('project.hub.create.github.toasts.failed', {
          defaultValue: 'Your project was created, but saving it on GitHub failed: {{error}}',
          error: error instanceof Error ? error.message : t('project.hub.unknownError'),
        }),
        { updateToast: toastId, isLoading: false, autoClose: 8000, error },
      );
    }
  };

  const handleCreateProject = async () => {
    const errors = createValidation.touchAll();
    if (Object.keys(errors).length > 0) {
      track('project_creation_failed', { via: 'form', reason: 'invalid_input' });
      return;
    }

    const name = normalizeProjectName(form.name);
    const description = form.description.trim();
    const owner = form.owner.trim();
    const githubTarget = saveOnGithub && isGithubAuthenticated ? githubSession : null;

    if (await dispatch(userKeepsRun())) return;
    try {
      setIsBusy(true);
      // Arm the drawer-open flag BEFORE creating the project. createProject
      // updates currentProject, which fires WorkspaceShell's consume-and-open
      // effect — if we set the flag AFTER the await, that effect has already run
      // and missed it (the race that left the agentic drawer closed on create).
      if (pendingPreferredInterface === 'agent') {
        requestAssistantOpenOnLoad();
      }
      const created = await createProject(
        name,
        description,
        owner || defaultForm.owner,
        resolvePerspectives(createPerspectiveKey),
        pendingPreferredInterface ?? undefined,
        resolveEntryDiagram(createPerspectiveKey),
      );
      trackProjectCreated(pendingPreferredInterface ?? 'model', 'form');
      refreshProjects();
      closeWithProject();
      toast.success(t('project.hub.toasts.created', { name }), {
        autoClose: 2500,
        // On a phone the top is where the first shapes of the palette are.
        ...(window.matchMedia?.('(max-width: 480px)').matches && { position: 'bottom-center' as const }),
      });
      if (githubTarget && created) {
        void saveCreatedProjectOnGithub(githubTarget, created);
      }
    } catch (error) {
      // Creation failed — disarm the flag so it can't spuriously open the drawer
      // on some later, unrelated project load.
      cancelAssistantOpenOnLoad();
      trackFailure('project_creation_failed', error, { via: 'form', reason: 'exception' });
      reportError(t('project.hub.toasts.createFailed', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenProject = async (projectId: string) => {
    if (await dispatch(userKeepsRun({ projectId }))) return;
    try {
      setIsBusy(true);
      await loadProject(projectId);
      track('project_opened', { source: 'hub' });
      closeWithProject();
      toast.success(t('project.hub.toasts.loaded'));
    } catch (error) {
      trackFailure('project_open_failed', error, { source: 'hub' });
      reportError(t('project.hub.toasts.loadFailed', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteProject = async (projectId: string, projectName: string) => {
    const confirmed = await confirm({
      title: t('project.hub.deleteConfirm.title'),
      description: t('project.hub.deleteConfirm.description', { name: projectName }),
      confirmLabel: t('common.delete'),
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }
    if (projectId === currentProject?.id && (await dispatch(userKeepsRun({ deleting: true })))) return;

    try {
      setIsBusy(true);
      await deleteProject(projectId);
      track('project_deleted', { remaining_projects: ProjectStorageRepository.getAllProjects().length });
      refreshProjects();
      toast.success(t('project.hub.toasts.deleted', { name: projectName }));
    } catch (error) {
      trackFailure('project_delete_failed', error, {});
      reportError(t('project.hub.toasts.deleteFailed', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setIsBusy(false);
    }
  };

  const handleImportProjectFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    if (await dispatch(userKeepsRun())) {
      input.value = '';
      return;
    }

    try {
      setIsBusy(true);
      const importedProject = await importProject(file);
      await loadProject(importedProject.id);
      trackProjectCreated(importedProject.settings?.preferredInterface ?? 'model', 'file_import');
      refreshProjects();
      closeWithProject();
      toast.success(t('project.hub.toasts.imported', { name: importedProject.name }));
    } catch (error) {
      trackFailure('project_creation_failed', error, { via: 'file_import', reason: 'exception' });
      reportError(t('project.hub.toasts.importFailed', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setIsBusy(false);
      input.value = '';
    }
  };

  const handleImportDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) {
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'json' && ext !== 'py') {
      track('project_creation_failed', { via: 'file_import', reason: 'invalid_input' });
      reportError(t('project.hub.toasts.unsupportedFileType'));
      return;
    }
    if (await dispatch(userKeepsRun())) return;
    try {
      setIsBusy(true);
      const importedProject = await importProject(file);
      await loadProject(importedProject.id);
      trackProjectCreated(importedProject.settings?.preferredInterface ?? 'model', 'file_import');
      refreshProjects();
      closeWithProject();
      toast.success(t('project.hub.toasts.imported', { name: importedProject.name }));
    } catch (error) {
      trackFailure('project_creation_failed', error, { via: 'file_import', reason: 'exception' });
      reportError(t('project.hub.toasts.importFailed', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSpreadsheetFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    setSpreadsheetFiles(files);
  };

  /**
   * Shared by both sources of the "From Data" step: ask the backend for a class diagram (CSV/XLSX upload or
   * SDMX dataflow) first, then create the project and import the diagram into it. A failed request (a typo in a
   * dataflow id, a provider that is down) leaves no empty project behind.
   */
  const createProjectFromGeneratedDiagram = async (
    via: Extract<ProjectCreationSource, 'spreadsheet' | 'sdmx' | 'database'>,
    requestDiagram: () => Promise<unknown>,
    messages: { importFailed: string },
    afterImport?: () => Promise<unknown>,
  ) => {
    const name = normalizeProjectName(spreadsheetForm.name);
    const description = spreadsheetForm.description.trim();
    const owner = spreadsheetForm.owner.trim();
    // Which half failed: the backend request, or creating the project from its diagram.
    let stage: 'request' | 'import' = 'request';

    if (await dispatch(userKeepsRun())) return;
    try {
      setIsBusy(true);
      const diagramJson = await requestDiagram();
      stage = 'import';

      await createProject(
        name,
        description,
        owner || defaultForm.owner,
        resolvePerspectives(spreadsheetPerspectiveKey),
      );
      const generatedDiagramFile = new File([JSON.stringify(diagramJson)], `${name}_class_diagram.json`, {
        type: 'application/json',
      });

      await importDiagramToProject(generatedDiagramFile);
      await afterImport?.();
      trackProjectCreated('model', via);
      refreshProjects();
      closeWithProject();
      toast.success(t('project.hub.toasts.spreadsheetCreated', { name }));
    } catch (error) {
      trackFailure('project_creation_failed', error, { via, reason: stage });
      reportError(
        t(messages.importFailed, { error: error instanceof Error ? error.message : t('project.hub.unknownError') }), { error },
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleStartFromSpreadsheet = async () => {
    const errors = spreadsheetValidation.touchAll();
    if (Object.keys(errors).length > 0) {
      track('project_creation_failed', { via: 'spreadsheet', reason: 'invalid_input' });
      return;
    }

    if (spreadsheetFiles.length === 0) {
      track('project_creation_failed', { via: 'spreadsheet', reason: 'invalid_input' });
      reportError(t('project.hub.toasts.noSpreadsheetFile'));
      return;
    }

    await createProjectFromGeneratedDiagram(
      'spreadsheet',
      async () => {
        try {
          return await csvToDomainModel(spreadsheetFiles);
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          throw new Error(error.detail ?? t('project.hub.toasts.spreadsheetGenerateFailed'));
        }
      },
      { importFailed: 'project.hub.toasts.spreadsheetImportFailed' },
    );
  };

  const handleStartFromSdmx = async () => {
    const errors = spreadsheetValidation.touchAll();
    if (Object.keys(errors).length > 0) {
      track('project_creation_failed', { via: 'sdmx', reason: 'invalid_input' });
      return;
    }

    if (!isSdmxSourceComplete(sdmxSource)) {
      track('project_creation_failed', { via: 'sdmx', reason: 'invalid_input' });
      reportError(t('project.hub.toasts.noSdmxDataflow'));
      return;
    }

    await createProjectFromGeneratedDiagram(
      'sdmx',
      () => requestSdmxDiagram(sdmxSource, t('project.hub.toasts.sdmxGenerateFailed')),
      { importFailed: 'project.hub.toasts.sdmxImportFailed' },
    );
  };

  /** Read the schema and show what the model cannot hold; the project is created by the next click. */
  const handleReadDatabase = async () => {
    try {
      setIsBusy(true);
      const response = await requestDatabaseDiagram(dbSource, t('project.hub.toasts.dbReadFailed'));
      // The trace is kept apart from the diagram, which is imported as a diagram file.
      const { trace, componentDiagram, pipelineDiagram, ...diagram } = response;
      setDbRead({ diagram, trace, components: componentDiagram ?? undefined, pipeline: pipelineDiagram ?? undefined, deviations: deviationsOf(response) });
    } catch (error) {
      trackFailure('project_creation_failed', error, { via: 'database', reason: 'request' });
      reportError(
        t('project.hub.toasts.dbImportFailed', { error: error instanceof Error ? error.message : t('project.hub.unknownError') }),
        { error },
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleStartFromDatabase = async () => {
    const errors = spreadsheetValidation.touchAll();
    if (Object.keys(errors).length > 0 || !dbRead) {
      track('project_creation_failed', { via: 'database', reason: 'invalid_input' });
      return;
    }
    const report: SourceImportReport = {
      source: 'database',
      kind: dbSource.kind,
      dialect: dbSource.dialect,
      name: dbSource.kind === 'ddl' ? dbSource.fileName ?? 'dump.sql' : undefined,
      importedAt: new Date().toISOString(),
      deviations: dbRead.deviations,
      baseDiagram: (dbRead.diagram as { model?: Record<string, unknown> }).model,
    };
    await createProjectFromGeneratedDiagram(
      'database',
      async () => dbRead.diagram,
      { importFailed: 'project.hub.toasts.dbImportFailed' },
      () => dispatch(setSourceImportThunk({
        report,
        trace: recordImportTrace ? dbRead.trace : undefined,
        components: drawComponents ? dbRead.components : undefined,
        pipeline: drawComponents ? dbRead.pipeline : undefined,
      })).unwrap(),
    );
  };

  // Enter the "Continue from GitHub" step, connecting first when needed. Mirrors
  // the connect-first pattern in useSpecDrivenGithubPush: stash the intent, kick
  // off OAuth, and let the hub reopen on the repo picker once we're back.
  const handleOpenGithubStep = () => {
    setGithubError(null);
    // While a stored session is being verified, the step waits for it rather than signing in again.
    if (!isGithubAuthenticated && !isGithubChecking) {
      writeContinueFromGithubIntent();
      toast.info(t('project.hub.github.toasts.connectToContinue', {
        defaultValue: 'Connect GitHub to continue from one of your repositories.',
      }));
      githubLogin('project_hub');
      return;
    }
    setStep('github');
  };

  // Import a repo's model into a project linked to the repo; a repo a local
  // project already links to is pulled into that project. Nothing else starts:
  // the Spec-Driven Agent reads the linked repo when a run is first asked for
  // (`resolveLinkedRepoBase`), so the import neither primes it nor posts to the chat.
  const handleContinueGithubRepo = async ({ owner, repo, branch }: RepoChoice) => {
    setGithubError(null);
    if (!githubSession) {
      track('project_creation_failed', { via: 'github', reason: 'invalid_input' });
      setGithubError(t('project.hub.github.errors.noSession', { defaultValue: 'GitHub session not found. Please reconnect.' }));
      return;
    }
    if (await dispatch(userKeepsRun({ repo: { owner, repo } }))) return;
    try {
      setIsBusy(true);
      const result = await continueFromGithubRepo({
        owner, repo, branch, githubSession, source: 'hub', primeNextRun: false, recordTrace: recordImportTrace,
      });
      if (!result.ok || !result.projectId) {
        track('project_creation_failed', { via: 'github', reason: 'request' });
        setGithubError(result.error ?? t('project.hub.github.errors.generic', { defaultValue: 'Could not continue from this repository.' }));
        return;
      }
      await loadProject(result.projectId);
      // A model read from the repo's .sql file keeps its deviations and trace, as an import from data does.
      await keepGithubSourceImport(dispatch, result, recordImportTrace);
      // A repo a local project already links to is pulled into it: no new project.
      if (!result.reused) {
        const opened = ProjectStorageRepository.loadProject(result.projectId);
        trackProjectCreated(opened?.settings?.preferredInterface ?? 'model', 'github');
      }

      refreshProjects();
      closeWithProject();
      toast.success(t('project.hub.github.toasts.continuing', {
        defaultValue: 'Continuing from {{repo}}.',
        repo: `${owner}/${repo}`,
      }));
      if (result.reused && recordImportTrace && !result.resyncPending) toast.info(t(result.loadedRepoModel ? 'github.importTrace.repoHasModel' : 'github.importTrace.alreadyOpen'));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t('project.hub.github.errors.generic', { defaultValue: 'Could not continue from this repository.' });
      trackFailure('project_creation_failed', error, { via: 'github', reason: 'exception' });
      setGithubError(message);
      reportError(t('project.hub.github.toasts.failed', { defaultValue: 'Continue from GitHub failed: {{message}}', message }), { error });
    } finally {
      setIsBusy(false);
    }
  };

  // Low-code vs agentic picker shown inside the create form. Seeded from the
  // landing choice (pendingPreferredInterface) so clicking "Describe it" on the
  // landing preselects Agentic here, and vice versa; the user can still flip it.
  // When Agentic is chosen the modelling-perspective picker is hidden (below),
  // since the agentic path drops the user straight into the assistant drawer.
  const renderInterfaceModePicker = () => {
    const mode: InterfaceMode = pendingPreferredInterface ?? 'model';
    const options: { key: InterfaceMode; label: string; description: string }[] = [
      {
        key: 'model',
        label: t('project.hub.interface.model.label', { defaultValue: 'Low-code' }),
        description: t('project.hub.interface.model.description', {
          defaultValue: 'Build visually with UML diagrams on the modelling canvas.',
        }),
      },
      {
        key: 'agent',
        label: t('project.hub.interface.agent.label', { defaultValue: 'Agentic' }),
        description: t('project.hub.interface.agent.description', {
          defaultValue: 'Describe your app in natural language; the assistant builds it.',
        }),
      },
    ];
    const label = t('project.hub.interface.label', { defaultValue: 'View' });
    return (
      <FormField
        label={label}
        htmlFor="create-interface-mode"
        helperText={t('project.hub.interface.helper', {
          defaultValue: "Choose how you'll build. You can switch anytime from the assistant drawer.",
        })}
      >
        <div id="create-interface-mode" role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
          {options.map((opt) => {
            const active = opt.key === mode;
            return (
              <Button
                key={opt.key}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                role="radio"
                aria-checked={active}
                title={opt.description}
                onClick={() => setPendingPreferredInterface(opt.key)}
                data-testid={`create-interface-${opt.key}`}
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      </FormField>
    );
  };

  const renderPerspectivePicker = (
    selected: string,
    onSelect: (key: string) => void,
    idPrefix: string,
  ) => (
    <FormField
      label={t('project.hub.perspective.label')}
      htmlFor={`${idPrefix}-perspective`}
      helperText={t('project.hub.perspective.helper')}
    >
      <div
        id={`${idPrefix}-perspective`}
        role="radiogroup"
        aria-label={t('project.hub.perspective.label')}
        className="flex flex-wrap gap-2"
      >
        {PERSPECTIVES.map((preset) => {
          const active = preset.key === selected;
          return (
            <Button
              key={preset.key}
              type="button"
              variant={active ? 'default' : 'outline'}
              size="sm"
              role="radio"
              aria-checked={active}
              title={preset.description}
              onClick={() => onSelect(preset.key)}
              data-testid={`${idPrefix}-perspective-${preset.key}`}
            >
              {preset.label}
            </Button>
          );
        })}
      </div>
    </FormField>
  );

  // "Save it on GitHub": a checkbox (on by default) when signed in, a connect link otherwise.
  const renderSaveOnGithub = () => {
    const title = (
      <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
        <Github aria-hidden className="size-3.5" />
        {t('project.hub.create.github.label', { defaultValue: 'Save it on GitHub' })}
      </span>
    );
    if (!isGithubAuthenticated) {
      return (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border/70 px-3 py-2.5">
          <span className="min-w-0">
            {title}
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t('project.hub.create.github.connectHint', {
                defaultValue: 'Connect GitHub to keep this project in a private repository of your own.',
              })}
            </span>
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="shrink-0 px-0"
            onClick={handleConnectGithubFromCreate}
            data-testid="create-github-connect"
          >
            {t('project.hub.create.github.connect', { defaultValue: 'Connect GitHub' })}
          </Button>
        </div>
      );
    }
    return (
      <label
        htmlFor="create-save-github"
        className="flex cursor-pointer items-start gap-3 rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5 transition-colors hover:border-brand/30"
      >
        <Checkbox
          id="create-save-github"
          className="mt-0.5"
          checked={saveOnGithub}
          onCheckedChange={setSaveOnGithub}
          data-testid="create-save-github"
        />
        <span className="min-w-0">
          {title}
          <span className="mt-0.5 block text-xs text-muted-foreground">
            <Trans
              i18nKey="project.hub.create.github.privateRepo"
              defaults="A private repository named <repo>{{repo}}</repo> keeps your model and code."
              values={{ repo: repoSlug(normalizeProjectName(form.name)) }}
              components={{ repo: <code className="break-all font-mono text-[11px] text-foreground" /> }}
            />
          </span>
        </span>
      </label>
    );
  };

  // Project cards: the whole card opens the project (the primary action);
  // delete is a hover/focus-revealed corner control so it can't be hit by
  // accident but is always one hover away (dimmed but visible on touch).
  const renderProjectList = () => (
    <div className="grid gap-2.5 md:grid-cols-2">
      {sortedProjects.length === 0 && (
        <div className="rounded-xl border border-dashed border-border/60 bg-muted/15 px-4 py-10 text-center text-sm text-muted-foreground md:col-span-2">
          {t('project.hub.list.emptyHint')}
        </div>
      )}

      {sortedProjects.map((project) => {
        const isCurrent = currentProject?.id === project.id;
        return (
          <div
            key={project.id}
            className={cn(
              'group relative flex cursor-pointer flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4 text-left transition-[transform,border-color,box-shadow,background-color] duration-200 ease-out hover:shadow-elevation-1 has-[.project-card-open:active]:scale-[0.98] has-[.project-card-open:focus-visible]:ring-2 has-[.project-card-open:focus-visible]:ring-brand/40 [@media(hover:hover)]:hover:-translate-y-0.5',
              isCurrent
                ? 'border-brand/40 bg-brand/[0.04] hover:border-brand/50'
                : 'border-border/60 hover:border-brand/30',
              isBusy && 'pointer-events-none opacity-60',
            )}
          >
            <div className="flex items-start gap-3 pr-7">
              <div
                className={cn(
                  'mt-0.5 inline-flex shrink-0 rounded-lg p-2 ring-1 transition-colors',
                  isCurrent
                    ? 'bg-brand/10 text-brand ring-brand/15'
                    : 'bg-brand/[0.06] text-brand/70 ring-brand/10 group-hover:bg-brand/10 group-hover:text-brand',
                )}
              >
                <FolderOpen className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {/* Stretched over the whole card via ::after; delete stays a sibling. */}
                  <button
                    type="button"
                    className="project-card-open truncate text-left text-sm font-semibold tracking-tight after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none"
                    onClick={() => void handleOpenProject(project.id)}
                    disabled={isBusy}
                  >
                    {project.name}
                  </button>
                  {isCurrent && (
                    <Badge className="shrink-0 rounded-full border-brand/20 bg-brand/10 px-2 py-0 text-[10px] font-medium text-brand">
                      {t('project.hub.list.active')}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {project.description || t('project.hub.list.noDescription')}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-mono text-[10px] tracking-wide text-muted-foreground">
                <CalendarDays className="size-3" />
                {new Date(project.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-has-[.project-card-open:focus-visible]:opacity-100">
                {t('project.hub.list.open')}
                <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-0.5" />
              </span>
            </div>

            <Button
              size="icon"
              variant="ghost"
              className="absolute right-2 top-2 size-7 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60"
              onClick={() => void handleDeleteProject(project.id, project.name)}
              disabled={isBusy}
              aria-label={t('project.hub.list.deleteAria', { name: project.name })}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        );
      })}
    </div>
  );

  // Manual start paths on the hub; "New Project" opens the low-code/agentic chooser.
  const startCards: { key: string; icon: typeof Plus; title: string; description: string; onClick: () => void }[] = [
    {
      key: 'new',
      icon: Plus,
      title: t('project.hub.start.cardNew.title', { defaultValue: 'New Project' }),
      description: t('project.hub.start.cardNew.description', {
        defaultValue: 'Choose low-code or agentic, then start modelling.',
      }),
      onClick: () => setStep('welcome'),
    },
    {
      key: 'spreadsheet',
      icon: FileSpreadsheet,
      title: t('project.hub.start.cardSpreadsheet.title'),
      description: t('project.hub.start.cardSpreadsheet.description'),
      onClick: () => setStep('spreadsheet'),
    },
    {
      key: 'import',
      icon: Upload,
      title: t('project.hub.start.cardImport.title'),
      description: t('project.hub.start.cardImport.description'),
      onClick: () => setStep('import'),
    },
    {
      key: 'github',
      icon: Github,
      title: t('project.hub.start.cardGithub.title', { defaultValue: 'Continue From GitHub' }),
      description: t('project.hub.start.cardGithub.description', {
        defaultValue: 'Open any repo, BESSER-made or not, and keep building.',
      }),
      onClick: handleOpenGithubStep,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        className={cn(
          'max-h-[92vh] overflow-hidden p-0',
          step === 'welcome' && 'sm:max-w-4xl',
          // The form scrolls between the title and the button that creates the project.
          step === 'create' && 'flex max-h-[92dvh] flex-col gap-0',
          !canClose && '[&>button]:hidden',
        )}
        // Radix would focus the first tabbable control, the header's Language
        // button, whose tooltip opens on focus and swallows the first Escape.
        // Start on the dialog itself; Tab reaches every control as before.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus?.();
        }}
      >
        {step === 'welcome' && (
          <FirstRunLanding
            onChoose={handleChooseInterface}
            onMoreOptions={() => setStep('start')}
            defaultRemember={readPreferredInterface() !== null}
            examples={{
              opening: openingExample,
              onOpen: (type) => void handleOpenExample(type),
              onSeeAll: () => setShowAllExamples(true),
            }}
            github={{
              connected: isGithubAuthenticated,
              username: githubUsername ?? null,
              onConnect: handleConnectGithubFromLanding,
              onOpenRepository: handleOpenGithubStep,
            }}
          />
        )}
        {step !== 'welcome' && (
        <>
        <DialogHeader className={cn('border-b border-border/60 pt-5 pb-4 pl-6', canClose ? 'pr-14' : 'pr-6')}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3.5">
              {step === 'start' ? (
                <img src="/images/logo.png" alt="BESSER" width={105} height={28} className="mt-1 h-7 w-auto shrink-0 brightness-0 opacity-80 dark:invert" />
              ) : (
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label={t('project.hub.back')}
                  className="mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:border-brand/30 hover:bg-brand/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                >
                  <ArrowLeft className="size-4" />
                </button>
              )}
              <div className="min-w-0">
                {/* The step reads as a kicker above the title, which keeps the right-hand cluster to the language picker. */}
                {currentStepInfo.badge && <p className="ui-kicker mb-1.5">{currentStepInfo.badge}</p>}
                <DialogTitle className={dialogDisplayTitleClass}>
                  {currentStepInfo.title}
                </DialogTitle>
                <DialogDescription className="mt-1">{currentStepInfo.description}</DialogDescription>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {/* The hub renders outside WorkspaceShell, so it supplies the provider LanguageSelector's tooltip needs. */}
              {step === 'start' && (
                <TooltipProvider delayDuration={400}>
                  <LanguageSelector outlineButtonClass="h-9" />
                </TooltipProvider>
              )}
            </div>
          </div>
        </DialogHeader>
        </>
        )}

        <input
          ref={importFileInputRef}
          type="file"
          accept=".json,.py"
          className="hidden"
          onChange={handleImportProjectFile}
        />
        <input
          ref={spreadsheetFileInputRef}
          type="file"
          accept=".csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          multiple
          className="hidden"
          onChange={handleSpreadsheetFileSelect}
        />

        {step !== 'welcome' && (
        <div className={cn('overflow-y-auto px-6 py-4', step === 'create' ? 'min-h-0' : 'max-h-[75vh]')}>
          {step === 'start' && (
            <div className="flex flex-col gap-5">
              {/* Manual start paths; agentic entry is the landing chooser / assistant. */}
              <div className="flex flex-col gap-2.5">
                <div className="grid gap-2.5 md:grid-cols-2">
                  {startCards.map(({ key, icon: Icon, title, description, onClick }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={onClick}
                      data-testid={`hub-start-${key}`}
                      className="group relative overflow-hidden rounded-xl border border-border/60 bg-card p-4 text-left shadow-none transition-[transform,border-color,box-shadow,background-color] duration-200 ease-out hover:border-brand/30 hover:shadow-elevation-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 active:scale-[0.98] [@media(hover:hover)]:hover:-translate-y-0.5"
                    >
                      <div className="mb-2.5 inline-flex rounded-lg bg-brand/[0.08] p-2 text-brand ring-1 ring-brand/10">
                        <Icon className="size-4" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-semibold tracking-tight">{title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Existing projects */}
              <div className="rounded-xl border border-border/50 bg-muted/15 p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <p className="text-sm font-semibold tracking-tight">{t('project.hub.start.existingProjects')}</p>
                  <Badge variant="secondary" className="rounded-full border-brand/15 bg-brand/[0.06] font-mono text-[10px] text-brand">{sortedProjects.length}</Badge>
                </div>
                {sortedProjects.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {sortedProjects.slice(0, 3).map((project) => (
                      <div
                        key={project.id}
                        className="group flex items-center gap-2 rounded-lg border border-border/50 bg-background/80 px-3 py-2 transition-[border-color,box-shadow,background-color] duration-200 ease-out hover:border-brand/20 hover:bg-brand/[0.04] hover:shadow-elevation-1"
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          onClick={() => void handleOpenProject(project.id)}
                          disabled={isBusy}
                        >
                          <FolderOpen className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-brand" />
                          <span className="truncate text-sm font-medium">{project.name}</span>
                        </button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60"
                          onClick={() => void handleDeleteProject(project.id, project.name)}
                          disabled={isBusy}
                          aria-label={t('project.hub.list.deleteAria', { name: project.name })}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-1.5 h-8 px-2 text-xs font-medium text-brand hover:bg-brand/[0.04] hover:text-brand"
                      onClick={() => setStep('open')}
                    >
                      {t('project.hub.start.viewAll')}
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('project.hub.start.noProjects')}</p>
                )}
              </div>

              {!canClose && (
                <div className="rounded-xl border border-amber-300/50 bg-gradient-to-r from-amber-50 to-orange-50/50 px-4 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-800/50 dark:from-amber-950/30 dark:to-orange-950/20 dark:text-amber-200">
                  {t('project.hub.start.warningBanner')}
                </div>
              )}
            </div>
          )}

          {step === 'create' && (
            <div className="flex flex-col gap-2.5">
              <Card className="border-border/50 shadow-elevation-1">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base tracking-tight">{t('project.hub.create.detailsTitle')}</CardTitle>
                  <CardDescription className="text-xs">{t('project.hub.create.detailsDescription')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    id="create-project-form"
                    className="flex flex-col gap-2.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!isBusy && createValidation.isValid) {
                        void handleCreateProject();
                      }
                    }}
                  >
                    <FormField label={t('project.field.name')} htmlFor="project-name" required error={createValidation.getError('name')}>
                      <Input
                        id="project-name"
                        name="project-name"
                        autoComplete="off"
                        spellCheck={false}
                        value={form.name}
                        onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))}
                        onBlur={() => createValidation.markTouched('name')}
                        placeholder="My_Modeling_Project…"
                        className={createValidation.getError('name') ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20' : ''}
                      />
                    </FormField>
                    <FormField label={t('project.field.owner')} htmlFor="project-owner">
                      <Input
                        id="project-owner"
                        name="project-owner"
                        autoComplete="name"
                        value={form.owner}
                        onChange={(event) => setForm((previous) => ({ ...previous, owner: event.target.value }))}
                        placeholder="BESSER User…"
                      />
                    </FormField>
                    <FormField label={t('project.field.description')} htmlFor="project-description">
                      <Textarea
                        id="project-description"
                        value={form.description}
                        onChange={(event) => setForm((previous) => ({ ...previous, description: event.target.value }))}
                        placeholder={t('project.field.descriptionPlaceholder')}
                        className="min-h-16"
                      />
                    </FormField>
                    {renderInterfaceModePicker()}
                    {(pendingPreferredInterface ?? 'model') === 'model' &&
                      renderPerspectivePicker(createPerspectiveKey, setCreatePerspectiveKey, 'create')}
                    {renderSaveOnGithub()}
                  </form>
                </CardContent>
              </Card>

              {/* The tip points at the perspective picker, shown only on the modeling path. */}
              {(pendingPreferredInterface ?? 'model') === 'model' && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Layers3 className="size-3" />
                  {t('project.hub.create.tip')}
                </p>
              )}
            </div>
          )}

          {step === 'import' && (
            <div
              role="button"
              tabIndex={isBusy ? -1 : 0}
              aria-disabled={isBusy}
              aria-label={t('project.hub.import.dropAria')}
              className={cn(
                'relative overflow-hidden rounded-xl border-2 border-dashed bg-brand/[0.03] p-8 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
                isBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-brand/40 hover:bg-brand/[0.04]',
                isDragging ? 'border-brand/50 bg-brand/[0.06]' : 'border-brand/20',
              )}
              onClick={() => { if (!isBusy) importFileInputRef.current?.click(); }}
              onKeyDown={(e) => {
                if (isBusy) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  importFileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragging(true); }}
              onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragging(true); }}
              onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragging(false); }}
              onDrop={(e) => void handleImportDrop(e)}
            >
              <Upload className={cn('mx-auto mb-3 size-8', isDragging ? 'text-brand/60' : 'text-brand/30')} />
              <p className="text-sm font-medium text-muted-foreground">{t('project.hub.import.dropPrompt')}</p>
              <p className="mt-1 text-xs text-muted-foreground/60">{t('project.hub.import.dropHint')}</p>
            </div>
          )}

          {step === 'spreadsheet' && (
            <div className="flex flex-col gap-5">
              <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
                <Card className="border-border/50 shadow-elevation-1">
                  <CardHeader>
                    <CardTitle className="text-lg tracking-tight">{t('project.hub.spreadsheet.cardTitle')}</CardTitle>
                    <CardDescription>{t('project.hub.spreadsheet.cardDescription')}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <FormField label={t('project.field.name')} htmlFor="spreadsheet-project-name" required error={spreadsheetValidation.getError('name')}>
                      <Input
                        id="spreadsheet-project-name"
                        name="spreadsheet-project-name"
                        autoComplete="off"
                        spellCheck={false}
                        value={spreadsheetForm.name}
                        onChange={(event) =>
                          setSpreadsheetForm((previous) => ({ ...previous, name: event.target.value }))
                        }
                        onBlur={() => spreadsheetValidation.markTouched('name')}
                        placeholder="My_Spreadsheet_Project…"
                        className={spreadsheetValidation.getError('name') ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20' : ''}
                      />
                    </FormField>
                    <FormField label={t('project.field.owner')} htmlFor="spreadsheet-project-owner">
                      <Input
                        id="spreadsheet-project-owner"
                        name="spreadsheet-project-owner"
                        autoComplete="name"
                        value={spreadsheetForm.owner}
                        onChange={(event) =>
                          setSpreadsheetForm((previous) => ({ ...previous, owner: event.target.value }))
                        }
                        placeholder="BESSER User…"
                      />
                    </FormField>
                    <FormField label={t('project.field.description')} htmlFor="spreadsheet-project-description">
                      <Textarea
                        id="spreadsheet-project-description"
                        value={spreadsheetForm.description}
                        onChange={(event) =>
                          setSpreadsheetForm((previous) => ({ ...previous, description: event.target.value }))
                        }
                        placeholder={t('project.field.descriptionPlaceholder')}
                        className="min-h-24"
                      />
                    </FormField>
                    {renderPerspectivePicker(spreadsheetPerspectiveKey, setSpreadsheetPerspectiveKey, 'spreadsheet')}

                    <FormField label={t('project.hub.spreadsheet.sourceLabel')} htmlFor="data-source">
                      <div
                        id="data-source"
                        role="radiogroup"
                        aria-label={t('project.hub.spreadsheet.sourceLabel')}
                        className="grid grid-cols-2 gap-2"
                      >
                        {([
                          { key: 'files' as const, icon: FileSpreadsheet, label: t('project.hub.spreadsheet.sourceTabFiles') },
                          { key: 'sdmx' as const, icon: Database, label: t('project.hub.spreadsheet.sourceTabSdmx') },
                          { key: 'database' as const, icon: Database, label: t('project.hub.spreadsheet.sourceTabDatabase') },
                        ]).map(({ key, icon: Icon, label }) => {
                          const active = dataSource === key;
                          return (
                            <Button
                              key={key}
                              type="button"
                              variant={active ? 'default' : 'outline'}
                              size="sm"
                              role="radio"
                              aria-checked={active}
                              onClick={() => {
                                setDataSource(key);
                                setDbRead(null);
                              }}
                              disabled={isBusy}
                              className={`gap-2 ${key === 'database' ? 'col-span-2' : ''}`}
                              data-testid={`data-source-${key}`}
                            >
                              <Icon className="size-4" />
                              {label}
                            </Button>
                          );
                        })}
                      </div>
                    </FormField>

                    {dataSource === 'files' ? (
                      <>
                        <div className="rounded-xl border-2 border-dashed border-border/50 bg-muted/10 p-4">
                          <div className="mb-3 flex items-center justify-between">
                            <p className="text-sm font-semibold tracking-tight">{t('project.hub.spreadsheet.sourceFiles')}</p>
                            <Badge variant="secondary" className="rounded-full font-mono text-[10px]">{spreadsheetFiles.length}</Badge>
                          </div>
                          <Button
                            variant="outline"
                            className="w-full gap-2 border-brand/20 text-brand shadow-elevation-1 hover:border-brand/30 hover:bg-brand/[0.04]"
                            onClick={() => spreadsheetFileInputRef.current?.click()}
                            disabled={isBusy}
                          >
                            <FileSpreadsheet className="size-4" />
                            {t('project.hub.spreadsheet.selectFiles')}
                          </Button>
                          {spreadsheetFiles.length > 0 && (
                            <div className="mt-3 flex flex-col gap-1.5">
                              {spreadsheetFiles.map((file) => (
                                <div
                                  key={`${file.name}-${file.size}`}
                                  className="flex items-center justify-between rounded-lg border border-border/40 bg-background/80 px-3 py-2 text-xs"
                                >
                                  <span className="truncate font-medium">{file.name}</span>
                                  <span className="font-mono text-[10px] text-muted-foreground">{readableFileSize(file.size)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <Button onClick={() => void handleStartFromSpreadsheet()} disabled={isBusy || !spreadsheetValidation.isValid || spreadsheetFiles.length === 0} className="w-full gap-2">
                          {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                          {t('project.hub.spreadsheet.submit')}
                        </Button>
                      </>
                    ) : dataSource === 'database' ? (
                      <>
                        <div className="rounded-xl border-2 border-dashed border-border/50 bg-muted/10 p-4">
                          <DatabaseSourceFields
                            value={dbSource}
                            onChange={(next) => {
                              setDbSource(next);
                              setDbRead(null);
                            }}
                            disabled={isBusy}
                          />
                        </div>
                        {dbRead ? (
                          <>
                            <DatabaseDeviations deviations={dbRead.deviations} mentionSettings />
                            <RecordImportTraceOption
                              id="db-record-trace"
                              checked={recordImportTrace}
                              onCheckedChange={setRecordImportTrace}
                              label={t('project.hub.spreadsheet.dbRecordTrace')}
                              hint={t('project.hub.spreadsheet.dbRecordTraceHint')}
                            />
                            <RecordImportTraceOption
                              id="db-draw-components"
                              checked={drawComponents}
                              onCheckedChange={setDrawComponents}
                              label={t('project.hub.spreadsheet.dbDrawComponents')}
                              hint={t('project.hub.spreadsheet.dbDrawComponentsHint')}
                            />
                            <Button
                              onClick={() => void handleStartFromDatabase()}
                              disabled={isBusy || !spreadsheetValidation.isValid}
                              className="w-full gap-2"
                            >
                              {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                              {t('project.hub.spreadsheet.dbSubmit')}
                            </Button>
                          </>
                        ) : (
                          <Button
                            onClick={() => void handleReadDatabase()}
                            disabled={isBusy || !isDatabaseSourceComplete(dbSource)}
                            className="w-full gap-2"
                          >
                            {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Database className="size-4" />}
                            {t('project.hub.spreadsheet.dbRead')}
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="rounded-xl border-2 border-dashed border-border/50 bg-muted/10 p-4">
                          <SdmxSourceFields
                            value={sdmxSource}
                            onChange={setSdmxSource}
                            providers={sdmxProviders.providers}
                            customUrlAllowed={sdmxProviders.customUrlAllowed}
                            loading={sdmxProviders.loading}
                            failed={sdmxProviders.failed}
                            disabled={isBusy}
                          />
                        </div>
                        <Button
                          onClick={() => void handleStartFromSdmx()}
                          disabled={isBusy || !spreadsheetValidation.isValid || !isSdmxSourceComplete(sdmxSource)}
                          className="w-full gap-2"
                        >
                          {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                          {t('project.hub.spreadsheet.sdmxSubmit')}
                        </Button>
                        {/* Always rendered: screen readers announce a live region's changes, not its arrival. */}
                        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                          {isBusy ? t('project.hub.spreadsheet.sdmxWait') : ''}
                        </p>
                      </>
                    )}
                  </CardContent>
                </Card>

                <Card className="border-border/50 shadow-elevation-1">
                  <CardHeader>
                    <CardTitle className="text-base tracking-tight">{t('project.hub.spreadsheet.howTitle')}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3 text-xs text-muted-foreground">
                    <div className="flex items-start gap-2.5">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[10px] font-bold text-brand">1</span>
                      <p>{t('project.hub.spreadsheet.step1')}</p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[10px] font-bold text-brand">2</span>
                      <p>{t(dataSource === 'sdmx' ? 'project.hub.spreadsheet.sdmxStep2' : 'project.hub.spreadsheet.step2')}</p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[10px] font-bold text-brand">3</span>
                      <p>{t('project.hub.spreadsheet.step3')}</p>
                    </div>
                    <p className="mt-1 rounded-lg bg-muted/30 px-3 py-2 font-mono text-[10px] tracking-wide">
                      {t(dataSource === 'sdmx' ? 'project.hub.spreadsheet.sdmxAccepted' : 'project.hub.spreadsheet.accepted')}
                    </p>
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {step === 'open' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold tracking-tight">{t('project.hub.open.allProjects')}</p>
                <Badge variant="secondary" className="rounded-full border-brand/15 bg-brand/[0.06] font-mono text-[10px] text-brand">
                  {sortedProjects.length}
                </Badge>
              </div>
              {renderProjectList()}
            </div>
          )}

          {step === 'github' && isGithubChecking && (
            <div role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t('github.connect.checking', { defaultValue: 'Checking your GitHub connection…' })}
            </div>
          )}

          {step === 'github' && !isGithubAuthenticated && !isGithubChecking && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {t('project.hub.github.connectHint', {
                  defaultValue: "Connect your GitHub account to pick one of your repositories. You'll come back here once you've signed in.",
                })}
              </p>
              <Button type="button" onClick={handleOpenGithubStep} className="w-full gap-2">
                <Github className="size-4" />
                {t('github.connect.button')}
              </Button>
            </div>
          )}

          {step === 'github' && isGithubAuthenticated && githubSession && (
            <>
            <RecordImportTraceOption
              id="github-record-trace"
              checked={recordImportTrace}
              onCheckedChange={setRecordImportTrace}
              label={t('github.importTrace.label')}
              hint={t('github.importTrace.hint')}
              disabled={isBusy}
            />
            <RepoBrowser
              githubSession={githubSession}
              actionLabel={t('project.hub.github.continue', { defaultValue: 'Continue' })}
              onAction={handleContinueGithubRepo}
              busy={isBusy}
              error={githubError}
              allowWithoutModel
              noModelHint={t('github.repoBrowser.readsCode', {
                defaultValue: 'No BESSER model yet. BESSER reads its code and proposes one for you to accept.',
              })}
            />
            </>
          )}
        </div>
        )}
        {step === 'create' && (
          <div className="shrink-0 border-t border-border/60 px-6 py-3">
            <Button type="submit" form="create-project-form" disabled={isBusy || !createValidation.isValid} className="w-full gap-2">
              <Sparkles className="size-4" />
              {t('project.hub.create.submit')}
            </Button>
          </div>
        )}
      </DialogContent>

      <ConfirmDialog
        open={dialogState.open}
        title={dialogState.title}
        description={dialogState.description}
        confirmLabel={dialogState.confirmLabel}
        cancelLabel={dialogState.cancelLabel}
        variant={dialogState.variant}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />

      {showAllExamples && (
        <Suspense fallback={null}>
          <TemplateLibraryDialog open onOpenChange={setShowAllExamples} onProjectOpened={closeWithProject} />
        </Suspense>
      )}
    </Dialog>
  );
};
