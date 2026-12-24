import { aggregateProfilePersonalization, mergeProfileModels, usesProfileAuthoredPersonalization } from '../../shared/utils/personalization-aggregation';
import { splitUserDiagramIntoProfiles, uniquifyNames, mergeSingletonBoxes, reinjectHiddenContainers } from '../../shared/utils/user-profile-graph';
// Stored profiles, bases and variants may predate the v4 migration.
import { normalizeUmlModelSnapshot as asV4 } from '../../shared/services/storage/migrate-uml-v3-to-v4';
/**
 * useGeneratorExecution
 *
 * Encapsulates **all** generator-related state, config-dialog management,
 * execution logic, and the GUI-auto-generation flow that were previously
 * inlined in `AppContentInner`.
 *
 * The hook returns only the slices that `application.tsx` needs to wire up
 * the UI:
 *  - generator execution callbacks for WorkspaceShell & UMLAgentModeling
 *  - config-dialog state + props passthrough for GeneratorConfigDialogs
 *  - quality-check handler
 *  - `isGenerating` flag
 */

import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BesserEditor, UMLDiagramType, UMLModel } from '@besser/wme';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';

import { useAppDispatch } from '../../app/store/hooks';
import { ApiError } from '../../shared/api/api-client';
import { describeRequestFailure, FailureMessage } from '../../shared/services/errors/describeRequestFailure';
import { notifyError, reportError } from '../../shared/services/errors/reportError';
import { resolveAgentModelsForGeneration, withSharedAgentComponents } from '../../shared/services/agent-variants/agent-variants-service';
import { useProject } from '../../app/hooks/useProject';
import { elapsedMs, errorProperties, track, type ModelMetrics } from '../../shared/services/analytics/events';
import { BACKEND_URL, SHOW_FULL_AGENT_CONFIGURATION } from '../../shared/constants/constant';
import {
  useGenerateCode,
  DjangoConfig,
  SQLConfig,
  SupabaseConfig,
  SQLAlchemyConfig,
  JSONSchemaConfig,
  AgentConfig,
  QiskitConfig,
  QiskitProvider,
  ForecasterConfig,
  DEFAULT_FORECASTER_CONFIG,
  SpringConfig,
  DEFAULT_SPRING_BOOT_VERSION,
  DEFAULT_SPRING_JAVA_VERSION,
  DEFAULT_SPRING_PACKAGE_NAME,
  type SpringBootVersion,
  type SpringJavaVersion,
} from './hooks/useGenerateCode';
import type { GenerationResult } from './types';
import type { QualityCheckResult } from '../../shared/types/quality-check';
import { useDeployLocally } from './hooks/useDeployLocally';
import { GrapesJSProjectData, diagramHasContent, isUMLModel, getActiveDiagram, getReferencedDiagram } from '../../shared/types/project';
import type { BesserProject, ProjectDiagram } from '../../shared/types/project';
import {
  LocalStorageRepository,
  DEFAULT_AGENT_RUNTIME_CONFIG,
  normalizeAgentRuntimeConfig,
} from '../../shared/services/storage/local-storage-repository';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import {
  validateJavaClassName,
  validateJavaPackageName,
  validateProjectName,
} from '../../shared/utils/validation';
import { switchDiagramTypeThunk } from '../../app/store/workspaceSlice';
import { confirmValidationWarnings } from '../../shared/services/validation/confirmValidationWarnings';
import { validateDiagram, type ValidateDiagramResult } from '../../shared/services/validation/validateDiagram';
import {
  checkSemanticConsistency,
  isSemanticSearchRunning,
  semanticSearchErrorMessage,
  showSemanticSearchResult,
} from '../../shared/services/validation/semanticCheck';
import {
  ConfigDialog,
  getConfigDialogForGenerator,
} from './generator-dialog-config';
import { getWorkspaceContext } from '../../shared/utils/workspaceContext';
import { checkGuiModel, classesWithoutPage, isPlainOrAbstractClassNode, problemText } from '../editors';
import { readOpenGuiPages } from '../../shared/services/openGuiPages';
import { prepareAgentModelForBackend } from '../../shared/utils/projectExportUtils';
import type { GeneratorType } from '../../shared/types/workspace-types';
import i18n from '../../shared/i18n';
import { countModelElements } from '../../shared/utils/modelElementCount';
import {
  buildAllWebAppVersions,
  collectVariantProfiles,
  type VersionProfile,
  type WebAppVersion,
  type WebAppVersionMode,
} from '../../shared/utils/buildWebAppVersions';

// ─── Pure helpers ──────────────────────────────────────────────────────────────

const toIdentifier = (value: string, fallback: string): string => {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!normalized) return fallback;
  if (/^[0-9]/.test(normalized)) return `p_${normalized}`;
  return normalized;
};

const validateDjangoName = (name: string): boolean =>
  /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name);

/**
 * Turns a free-form title into a PascalCase Java identifier.
 *
 * The Spring generator writes `<AppName>.java`, so the derived default has to
 * be a legal class name rather than the snake_case form Django wants.
 */
const toJavaClassName = (value: string, fallback: string): string => {
  const parts = value
    .trim()
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const pascal = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  if (!pascal) return fallback;
  return /^[0-9]/.test(pascal) ? `App${pascal}` : pascal;
};

/** Lower-cases a title into a single Java package segment. */
const toPackageSegment = (value: string, fallback: string): string => {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!normalized) return fallback;
  return /^[0-9]/.test(normalized) ? `p${normalized}` : normalized;
};

function isUMLModelEmpty(diagram: ProjectDiagram | undefined): boolean {
  if (!diagram || !diagram.model) return true;
  if (!isUMLModel(diagram.model)) return true;
  const model = diagram.model;
  const nodeCount = Array.isArray(model.nodes) ? model.nodes.length : 0;
  const edgeCount = Array.isArray(model.edges) ? model.edges.length : 0;
  return nodeCount === 0 && edgeCount === 0;
}

function isGuiModelEmpty(guiModel: GrapesJSProjectData | undefined): boolean {
  if (!guiModel || !guiModel.pages || guiModel.pages.length === 0) return true;

  return guiModel.pages.every((page: any) => {
    if (Array.isArray(page.frames)) {
      return page.frames.every((frame: any) => {
        const components = frame?.component?.components;
        return !Array.isArray(components) || components.length === 0;
      });
    }
    const components = page?.component?.components;
    return !Array.isArray(components) || components.length === 0;
  });
}

function didValidationPass(result: any): boolean {
  if (!result || !result.isValid) {
    return false;
  }

  const hasErrors = Array.isArray(result.errors) && result.errors.length > 0;
  const hasInvalidConstraints = Array.isArray(result.invalid_constraints) && result.invalid_constraints.length > 0;
  return !hasErrors && !hasInvalidConstraints;
}

// ─── Model metrics for analytics ────────────────────────────────────────────

export function getModelMetrics(project: BesserProject | undefined): ModelMetrics {
  const empty = { elements_count: 0, classes_count: 0, abstract_classes_count: 0, attributes_count: 0, methods_count: 0, enumerations_count: 0, relationships_count: 0, total_size: 0 };
  if (!project) return empty;
  const diagram = getActiveDiagram(project, project.currentDiagramType);
  const model = diagram?.model as any;
  if (!model || !Array.isArray(model.nodes)) return empty;

  // v4 collapsed ClassAttribute / ClassMethod into rows on the parent class's
  // node.data.attributes / node.data.methods. We count those by walking nodes
  // of type 'class' and summing the row arrays.
  const nodes: any[] = Array.isArray(model.nodes) ? model.nodes : [];
  const countByType = (types: string[]) => nodes.filter((n) => types.includes(n.type)).length;

  // v4 'class' nodes carry a `data.stereotype` discriminator: 'Abstract',
  // 'Interface', 'Enumeration' (ClassType casing; older data may be
  // lowercase), or null/undefined for a plain Class.
  const classNodes = nodes.filter((n) => n.type === 'class');
  const stereotypeOf = (n: any): string => String(n?.data?.stereotype ?? '').toLowerCase();
  const classesCount = classNodes.filter((n) => !n?.data?.stereotype).length;
  const abstractClassesCount = classNodes.filter((n) => stereotypeOf(n) === 'abstract').length;
  const enumerationsCount = classNodes.filter((n) => stereotypeOf(n) === 'enumeration').length;
  // Fall back to counting v3-style standalone attribute/method nodes if the migrator
  // ever leaves them around (it shouldn't) — defensive against partial models.
  const attributesCount =
    classNodes.reduce((sum, n) => sum + (Array.isArray(n?.data?.attributes) ? n.data.attributes.length : 0), 0) +
    countByType(['ClassAttribute']);
  const methodsCount =
    classNodes.reduce((sum, n) => sum + (Array.isArray(n?.data?.methods) ? n.data.methods.length : 0), 0) +
    countByType(['ClassMethod']);
  const relationshipsCount = Array.isArray(model.edges) ? model.edges.length : 0;
  const elementsCount = countModelElements(model);

  return {
    elements_count: elementsCount,
    classes_count: classesCount,
    abstract_classes_count: abstractClassesCount,
    attributes_count: attributesCount,
    methods_count: methodsCount,
    enumerations_count: enumerationsCount,
    relationships_count: relationshipsCount,
    total_size: elementsCount + relationshipsCount,
  };
}

interface ExecuteGeneratorOptions {
  autoGenerateGuiIfEmpty?: boolean;
  /** Add a page for each class that has none to a GUI with content. */
  addMissingPages?: boolean;
  agentModelOverride?: UMLModel;
  deferDownload?: boolean;
}

type FailedGeneration = Extract<GenerationResult, { ok: false }>;

/** The toast of a generation the server answered with an explanation: plain words, its own text under "Details". */
export const describeServerError = (status: number, detail: string): ReactNode =>
  describeRequestFailure(new ApiError(status, detail, detail));

/**
 * Checks the model before it is sent; null when it can be generated. The check says itself what is wrong, so nothing
 * is reported here.
 */
async function checkModel(editor: BesserEditor, title: string, override?: UMLModel): Promise<FailedGeneration | null> {
  const check = await validateDiagram(override ? null : editor, title, override, { onlyProblems: true });
  if (!check.isValid) {
    return {
      ok: false,
      error: check.message || 'Validation failed',
      // `failure` is set when the check could not run: that is a failed request, not an invalid model.
      ...(check.failure === undefined ? { reason: 'validation' as const } : { cause: check.failure }),
    };
  }
  if (!(await confirmValidationWarnings(check.warnings))) {
    return { ok: false, error: 'Generation cancelled to fix the validation warnings', reason: 'warnings_declined' };
  }
  return null;
}

/** The generator's config dialog rejected the input, so it never ran. */
const trackInvalidGeneratorInput = (generatorType: string): void =>
  track('generator_failed', { generator_type: generatorType, source: 'menu', reason: 'invalid_input' });

/**
 * Sends generator_used or generator_failed for one run; an unmounted surface is not a failure,
 * and a run the user declined over validation warnings is generator_blocked.
 */
export function trackGeneration(
  generatorType: string,
  result: GenerationResult,
  context: { project: BesserProject | null | undefined; source: 'menu' | 'assistant'; durationMs: number },
): void {
  const base = {
    generator_type: generatorType,
    diagram_type: context.project?.currentDiagramType,
    source: context.source,
    duration_ms: context.durationMs,
  };
  if (result.ok) {
    track('generator_used', {
      ...base,
      ...(result.fromStoredModel ? { diagram_type: 'ClassDiagram', from_stored_model: true } : {}),
      ...getModelMetrics(context.project ?? undefined),
    });
    return;
  }
  if (result.reason === 'unmounted') return;
  if (result.reason === 'warnings_declined') {
    const { duration_ms: _durationMs, ...blocked } = base;
    track('generator_blocked', { ...blocked, reason: 'warnings_declined' });
    return;
  }
  track('generator_failed', {
    ...base,
    reason: result.reason ?? 'request',
    ...(result.cause !== undefined ? errorProperties(result.cause) : {}),
  });
}

// ─── Web App checklist builder ──────────────────────────────────────────────

function buildWebAppChecklist(project: BesserProject | undefined): WebAppChecklistInfo | null {
  if (!project) return null;

  // Resolve the active GUI diagram
  const guiDiagram = getActiveDiagram(project, 'GUINoCodeDiagram');

  // Resolve the ClassDiagram that the GUI diagram references
  const classDiagram = getReferencedDiagram(project, guiDiagram, 'ClassDiagram');

  const classDiagramExists = Boolean(classDiagram);
  const classDiagramHasContent = classDiagramExists && !isUMLModelEmpty(classDiagram);

  const guiDiagramExists = Boolean(guiDiagram);
  const guiModel = guiDiagram?.model as GrapesJSProjectData | undefined;
  const guiDiagramHasContent = guiDiagramExists && !isGuiModelEmpty(guiModel);

  // Agent diagrams are referenced per-component inside the GUI editor (drag & drop).
  // Count the ones with content for informational display: every project has an empty default one.
  const agentDiagramCount = (project.diagrams?.AgentDiagram ?? []).filter((diagram) => !isUMLModelEmpty(diagram)).length;

  // Distinct user profiles that have at least one page variant. Drives the
  // "which version(s) to generate" choice in the dialog. Empty ⇒ no variants
  // anywhere ⇒ unchanged single-app generation.
  const variantProfiles = collectVariantProfiles(guiModel);

  // Screens are generated from classes (not from enumerations or interfaces) and replace every page,
  // so pages that still hold personalized variants are left alone.
  const classModel = classDiagram?.model;
  const hasClasses = isUMLModel(classModel) && (classModel.nodes ?? []).some(isPlainOrAbstractClassNode);
  const createsScreens = guiDiagramExists && !guiDiagramHasContent && hasClasses && variantProfiles.length === 0;
  const needsClasses = !guiDiagramHasContent && !hasClasses;
  const classesWithoutPages = guiDiagramHasContent ? classesWithoutPage(guiModel).map(({ label }) => label) : [];
  // No class has one in a GUI that is not about records, such as a presentation page: pages are then not expected.
  const expectsPages = classesWithoutPages.length < classesWithoutPage(undefined).length;

  // Truncate long titles for display
  const truncate = (title: string | undefined, max: number = 40): string | null => {
    if (!title) return null;
    return title.length > max ? `${title.slice(0, max)}...` : title;
  };

  const classDiagramInfo: WebAppChecklistDiagramInfo = {
    label: i18n.t('generation.webApp.classDiagramLabel'),
    title: truncate(classDiagram?.title),
    exists: classDiagramExists,
    hasContent: classDiagramHasContent,
    required: true,
    emptyHint: needsClasses
      ? i18n.t('generation.webApp.noClassesHint', 'Add at least one class: the screens and the data of the app come from your classes.')
      : i18n.t('generation.webApp.diagramEmpty'),
  };

  const guiDiagramInfo: WebAppChecklistDiagramInfo = {
    label: i18n.t('generation.webApp.guiDiagramLabel'),
    title: truncate(guiDiagram?.title),
    exists: guiDiagramExists,
    hasContent: guiDiagramHasContent,
    required: true,
    isCreated: createsScreens,
    emptyHint: createsScreens
      ? i18n.t('generation.webApp.createsScreensHint', 'No screens yet. An overview and pages for your classes will be created from your class diagram.')
      : i18n.t('generation.webApp.noScreensHint', 'No screens yet. The web app needs at least one page with content.'),
    referencedFrom: classDiagramExists
      ? truncate(classDiagram?.title)
      : null,
    // The open page editor follows a renamed attribute at once and stores it later: check what it holds
    problems: guiDiagramHasContent ? checkGuiModel(readOpenGuiPages(guiDiagram?.id) ?? guiModel).map(problemText) : [],
  };

  // Agent info is now informational -- agents are configured per-component in the GUI
  const agentDiagramInfo: WebAppChecklistDiagramInfo = {
    label: i18n.t('generation.webApp.agentDiagramsLabel'),
    title: agentDiagramCount > 0
      ? i18n.t('generation.webApp.agentDiagramsAvailable', { count: agentDiagramCount })
      : i18n.t('generation.webApp.noneAvailable'),
    exists: agentDiagramCount > 0,
    hasContent: agentDiagramCount > 0,
    required: false,
  };

  // canGenerate does NOT depend on agent diagrams -- they are optional and per-component.
  // Screens without data are generated from an empty class diagram too.
  const canGenerate = classDiagramExists && (guiDiagramHasContent || createsScreens);

  return {
    classDiagram: classDiagramInfo,
    guiDiagram: guiDiagramInfo,
    agentDiagram: agentDiagramInfo,
    canGenerate,
    createsScreens,
    needsClasses,
    hasOtherDiagrams: [project.diagrams?.ClassDiagram, project.diagrams?.GUINoCodeDiagram].some((diagrams) => (diagrams?.length ?? 0) > 1),
    classesWithoutPages,
    expectsPages,
    variantProfiles,
    hasAnyVariant: variantProfiles.length > 0,
  };
}

// ─── GUI auto-generation event helpers ─────────────────────────────────────────

/** Resolves to whether the GUI editor opened, and at once to false when `left` says that the user opened another one. */
function waitForGuiEditorReady(timeoutMs: number, left: () => boolean): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as any).__WME_GUI_EDITOR_READY__) return Promise.resolve(true);

  return new Promise((resolve) => {
    let done = false;
    const finish = (value: boolean) => {
      if (done) return;
      done = true;
      window.removeEventListener('wme:gui-editor-ready', onReady as EventListener);
      clearTimeout(timeoutId);
      clearInterval(leftId);
      resolve(value);
    };
    const onReady = () => finish(true);
    const timeoutId = window.setTimeout(() => finish(false), timeoutMs);
    const leftId = window.setInterval(() => { if (left()) finish(false); }, 250);
    window.addEventListener('wme:gui-editor-ready', onReady as EventListener);
  });
}

/**
 * How long the GUI editor may take to create the screens. It has the class diagram checked first and always answers,
 * also when it fails or is closed, so this only ends the wait for an editor that is gone.
 */
const CREATE_SCREENS_TIMEOUT_MS = 300_000;

function triggerAssistantGuiAutoGenerate(onlyMissing: boolean, timeoutMs = CREATE_SCREENS_TIMEOUT_MS): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === 'undefined') {
    return Promise.resolve({ ok: false, error: 'Window is not available.' });
  }

  return new Promise((resolve) => {
    let done = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (done) return;
      done = true;
      window.removeEventListener('wme:assistant-auto-generate-gui-done', onDone as EventListener);
      clearTimeout(timeoutId);
      resolve(result);
    };

    const onDone = (event: Event) => {
      const detail = (event as CustomEvent<{ ok?: boolean; error?: string }>).detail || {};
      finish({
        ok: Boolean(detail.ok),
        error: detail.ok ? undefined : (detail.error || 'Auto-generation failed.'),
      });
    };

    const timeoutId = window.setTimeout(
      () => finish({ ok: false, error: 'Timed out while auto-generating GUI.' }),
      timeoutMs,
    );
    window.addEventListener('wme:assistant-auto-generate-gui-done', onDone as EventListener);
    window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui', { detail: { onlyMissing } }));
  });
}

/**
 * Ask the live GUI editor to save the full model (incl. variant fields) to storage, then resolve.
 * Best-effort: if the editor never answers within the timeout, we resolve ok
 * anyway and proceed with whatever is already stored.
 */
function flushGuiForGeneration(timeoutMs = 8000): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === 'undefined') return Promise.resolve({ ok: false });

  return new Promise((resolve) => {
    let done = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (done) return;
      done = true;
      window.removeEventListener('wme:flush-gui-for-generation-done', onDone as EventListener);
      clearTimeout(timeoutId);
      resolve(result);
    };

    const onDone = (event: Event) => {
      const detail = (event as CustomEvent<{ ok?: boolean; error?: string }>).detail || {};
      finish({ ok: Boolean(detail.ok), error: detail.ok ? undefined : detail.error });
    };

    const timeoutId = window.setTimeout(
      () => {
        console.warn('[GUI flush] timed out before generation; proceeding with the last-saved GUI model');
        finish({ ok: true, error: 'flush timed out' });
      },
      timeoutMs,
    );
    window.addEventListener('wme:flush-gui-for-generation-done', onDone as EventListener);
    window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation'));
  });
}

// ─── Hook ──────────────────────────────────────────────────────────────────────

/**
 * Props bag passed from useGeneratorExecution → <GeneratorConfigDialogs />.
 *
 * Grouped by generator:
 *  - Dialog control          – which modal is open
 *  - Django                  – project/app names, Docker flag
 *  - Spring                  – project/app/package names, Boot & Java versions
 *  - SQL / SQLAlchemy        – dialect / DBMS selection
 *  - JSON Schema             – regular vs smart-data mode
 *  - Agent                   – spoken languages, advanced config & personalization
 *  - Qiskit                  – backend type and shot count
 *  - Forecaster              – window, horizon, season and transforms
 *  - Execution callbacks     – one per generator to trigger code generation
 */
/** Describes one diagram row in the Web App pre-generation checklist. */
export interface WebAppChecklistDiagramInfo {
  /** Human-readable label such as "Class Diagram" or "Agent Diagram". */
  label: string;
  /** Title of the resolved diagram, if it exists. */
  title: string | null;
  /** Whether the diagram exists in the project at all. */
  exists: boolean;
  /** Whether the diagram model has meaningful content. */
  hasContent: boolean;
  /** Whether this diagram is required for generation. */
  required: boolean;
  /** What an empty required diagram means for the generation. */
  emptyHint?: string;
  /** Empty, and filled while generating: nothing the user has to see to. */
  isCreated?: boolean;
  /** Name of the referenced parent diagram, if any (e.g. ClassDiagram referenced by a GUI diagram). */
  referencedFrom?: string | null;
  /** What the screens show of classes and fields that do not exist any more. */
  problems?: string[];
}

/** Complete checklist information for the Web App generator dialog. */
export interface WebAppChecklistInfo {
  classDiagram: WebAppChecklistDiagramInfo;
  guiDiagram: WebAppChecklistDiagramInfo;
  agentDiagram: WebAppChecklistDiagramInfo;
  /** True when the app has screens, or they can be created from the classes. */
  canGenerate: boolean;
  /** The GUI is empty: generating creates its screens from the classes first. */
  createsScreens: boolean;
  /** Neither screens nor classes: the user has to add classes first. */
  needsClasses: boolean;
  /** The project has several class or GUI diagrams, so these may not be the ones the user means. */
  hasOtherDiagrams: boolean;
  /** Names of the classes whose records no page shows, when the GUI has pages. */
  classesWithoutPages: string[];
  /** Whether another class has a page, so that adding the missing ones is the default. */
  expectsPages: boolean;
  /** Distinct profiles that have at least one page variant (empty ⇒ none). */
  variantProfiles: VersionProfile[];
  /** Convenience flag: variantProfiles.length > 0. */
  hasAnyVariant: boolean;
}

interface AgentModelVariantSnapshot {
  id: string;
  profileName: string;
  configurationId: string;
  configurationName: string;
  createdAt: string;
  model: unknown;
}

export interface AgentGenerationVariantOption {
  id: string;
  label: string;
  description: string;
  configurationId: string;
  model: Record<string, any>;
}

export type AgentGenerationMode = 'none' | 'personalization';

const readAgentGenerationVariants = (diagram: ProjectDiagram | undefined): AgentGenerationVariantOption[] => {
  const raw = (diagram?.config as Record<string, unknown> | undefined)?.personalizedVariants;
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .filter((entry): entry is AgentModelVariantSnapshot => {
      if (!entry || typeof entry !== 'object') {
        return false;
      }
      const variant = entry as Partial<AgentModelVariantSnapshot>;
      return (
        typeof variant.id === 'string' &&
        typeof variant.profileName === 'string' &&
        typeof variant.configurationId === 'string' &&
        typeof variant.configurationName === 'string' &&
        typeof variant.createdAt === 'string' &&
        isUMLModel(variant.model) &&
        variant.model.type === UMLDiagramType.AgentDiagram
      );
    })
    .map((variant) => ({
      id: variant.id,
      label: `${variant.profileName} (${variant.configurationName})`,
      description: `Created ${new Date(variant.createdAt).toLocaleString()}`,
      configurationId: variant.configurationId,
      model: variant.model as Record<string, any>,
    }));
};

export interface GeneratorConfigState {
  // ── Dialog control ───────────────────────────────────────────────────────
  /** Which config dialog is currently visible ('none' when closed). */
  configDialog: ConfigDialog;
  /** Open or close a config dialog by key. */
  setConfigDialog: (d: ConfigDialog) => void;

  // ── Django ───────────────────────────────────────────────────────────────
  djangoProjectName: string;
  djangoAppName: string;
  useDocker: boolean;
  /** The app is being deployed on this computer. */
  isDeploying: boolean;

  // ── Spring ───────────────────────────────────────────────────────────────
  springProjectName: string;
  springAppName: string;
  springPackageName: string;
  springBootVersion: SpringBootVersion;
  springJavaVersion: SpringJavaVersion;

  // ── SQL ──────────────────────────────────────────────────────────────────
  sqlDialect: SQLConfig['dialect'];

  // ── Supabase ─────────────────────────────────────────────────────────────
  /** Class name that maps to auth.users (default: "User"). Empty = no auth. */
  supabaseUserRoot: string;

  // ── SQLAlchemy ───────────────────────────────────────────────────────────
  sqlAlchemyDbms: SQLAlchemyConfig['dbms'];

  // ── JSON Schema ──────────────────────────────────────────────────────────
  jsonSchemaMode: JSONSchemaConfig['mode'];

  // ── Agent ────────────────────────────────────────────────────────────────
  /** Advanced mode selector (visible only when SHOW_FULL_AGENT_CONFIGURATION). */
  agentMode: 'original' | 'configuration' | 'personalization';
  /** Stored agent configuration presets. */
  storedAgentConfigurations: any[];
  /** Profile → configuration mappings for personalization mode. */
  storedAgentMappings: any[];
  /** IDs of the currently selected stored configurations / mappings. */
  selectedStoredAgentConfigIds: string[];
  /** Personalized variants available in the active Agent tab. */
  agentVariantOptions: AgentGenerationVariantOption[];
  /** Selected personalized variant to generate. Empty means base/original model. */
  selectedAgentVariantId: string;
  /** Generation strategy for agent variants. */
  agentGenerationMode: AgentGenerationMode;

  // ── Qiskit ───────────────────────────────────────────────────────────────
  qiskitProvider: QiskitProvider;
  qiskitBackend: QiskitConfig['backend'];
  qiskitShots: number;

  // ── Forecaster ───────────────────────────────────────────────────────────
  forecasterConfig: ForecasterConfig;

  // ── Field change handlers ────────────────────────────────────────────────
  onDjangoProjectNameChange: (v: string) => void;
  onDjangoAppNameChange: (v: string) => void;
  onUseDockerChange: (v: boolean) => void;
  onSpringProjectNameChange: (v: string) => void;
  onSpringAppNameChange: (v: string) => void;
  onSpringPackageNameChange: (v: string) => void;
  onSpringBootVersionChange: (v: SpringBootVersion) => void;
  onSpringJavaVersionChange: (v: SpringJavaVersion) => void;
  onSqlDialectChange: (v: SQLConfig['dialect']) => void;
  onSupabaseUserRootChange: (v: string) => void;
  onSqlAlchemyDbmsChange: (v: SQLAlchemyConfig['dbms']) => void;
  onJsonSchemaModeChange: (v: JSONSchemaConfig['mode']) => void;
  onQiskitProviderChange: (v: QiskitProvider) => void;
  onQiskitBackendChange: (v: QiskitConfig['backend']) => void;
  onQiskitShotsChange: (v: number) => void;
  /** Merge a partial update into the forecaster settings. */
  onForecasterConfigChange: (v: Partial<ForecasterConfig>) => void;
  onAgentModeChange: (v: 'original' | 'configuration' | 'personalization') => void;
  onStoredAgentConfigToggle: (id: string) => void;
  onSelectedAgentVariantIdChange: (v: string) => void;
  onAgentGenerationModeChange: (v: AgentGenerationMode) => void;

  // ── Web App checklist ──────────────────────────────────────────────────
  /** Pre-generation checklist info for the web_app generator. */
  webAppChecklist: WebAppChecklistInfo | null;
  /** Which version(s) to generate when the GUI has page variants. */
  webAppVersionMode: WebAppVersionMode;
  /** Selected profile id when webAppVersionMode === 'profile'. */
  webAppSelectedProfileId: string;
  onWebAppVersionModeChange: (v: WebAppVersionMode) => void;
  onWebAppSelectedProfileIdChange: (v: string) => void;
  /** Whether to add a page for each of the checklist's `classesWithoutPages` before generating. */
  webAppAddPages: boolean;
  onWebAppAddPagesChange: (v: boolean) => void;

  // ── Execution callbacks (one per generator) ──────────────────────────────
  /** Validate inputs, call the backend, and close the dialog on success. */
  onDjangoGenerate: () => void;
  onDjangoDeploy: () => void;
  onSpringGenerate: () => void;
  onSqlGenerate: () => void;
  onSupabaseGenerate: () => void;
  onSqlAlchemyGenerate: () => void;
  onJsonSchemaGenerate: () => void;
  onAgentGenerate: () => void;
  onQiskitGenerate: () => void;
  onForecasterGenerate: () => void;
  onWebAppGenerate: () => void;
  /** Close the checklist and open the class diagram editor. */
  onWebAppOpenClassEditor: () => void;
}

export interface UseGeneratorExecutionReturn {
  isGenerating: boolean;
  /** Passed to WorkspaceShell → onGenerate */
  handleGenerateRequest: (type: GeneratorType, config?: Record<string, any>) => Promise<void>;
  /** Passed to WorkspaceShell → onAssistantGenerate  and UMLAgentModeling */
  handleAssistantGenerate: (type: GeneratorType, config?: unknown) => Promise<GenerationResult>;
  /** Passed to WorkspaceShell → onQualityCheck */
  handleQualityCheck: () => Promise<QualityCheckResult>;
  /** Passed to WorkspaceShell → onSemanticCheck */
  handleSemanticCheck: () => Promise<void>;
  /** Props bag to spread onto <GeneratorConfigDialogs /> */
  configState: GeneratorConfigState;
  /** Whether the app is running against localhost */
  isLocalEnvironment: boolean;
}

/** Counts the runs of one kind that are in progress. */
function useRuns() {
  const [isRunning, setIsRunning] = useState(false);
  /** A ref, because a second click can come before React has disabled the button. */
  const activeRuns = useRef(0);
  const during = useCallback(async <T,>(run: () => Promise<T>): Promise<T> => {
    activeRuns.current += 1;
    setIsRunning(true);
    try {
      return await run();
    } finally {
      activeRuns.current -= 1;
      setIsRunning(activeRuns.current > 0);
    }
  }, []);
  return { isRunning, activeRuns, during };
}

export function useGeneratorExecution(editor: BesserEditor | undefined): UseGeneratorExecutionReturn {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  const { currentProject } = useProject();
  const generateCode = useGenerateCode();
  const deployLocally = useDeployLocally();

  const { isQuantumContext, isGuiContext, isObjectContext, isUserContext, isNNContext, isBpmnContext } = getWorkspaceContext(
    currentProject?.currentDiagramType,
  );

  const isLocalEnvironment =
    !BACKEND_URL || BACKEND_URL.includes('localhost') || BACKEND_URL.includes('127.0.0.1');

  // Track whether the component is still mounted to avoid state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  const activeDiagram = currentProject
    ? getActiveDiagram(currentProject, currentProject.currentDiagramType)
    : undefined;
  const activeDiagramTitle = activeDiagram?.title || currentProject?.name || t('generation.defaultDiagramTitle');

  // ── Generator config state ─────────────────────────────────────────────────

  const generations = useRuns();
  const { isRunning: isGenerating, activeRuns, during: whileGenerating } = generations;
  /** Counted apart: a deployment takes minutes, generates nothing the user gets, and code can be generated meanwhile. */
  const deployments = useRuns();
  const [configDialog, setConfigDialog] = useState<ConfigDialog>('none');

  const [djangoProjectName, setDjangoProjectName] = useState('');
  const [djangoAppName, setDjangoAppName] = useState('');
  const [useDocker, setUseDocker] = useState(false);
  const [springProjectName, setSpringProjectName] = useState('');
  const [springAppName, setSpringAppName] = useState('');
  const [springPackageName, setSpringPackageName] = useState(DEFAULT_SPRING_PACKAGE_NAME);
  const [springBootVersion, setSpringBootVersion] = useState<SpringBootVersion>(DEFAULT_SPRING_BOOT_VERSION);
  const [springJavaVersion, setSpringJavaVersion] = useState<SpringJavaVersion>(DEFAULT_SPRING_JAVA_VERSION);
  const [sqlDialect, setSqlDialect] = useState<SQLConfig['dialect']>('sqlite');
  const [supabaseUserRoot, setSupabaseUserRoot] = useState<string>('User');
  const [sqlAlchemyDbms, setSqlAlchemyDbms] = useState<SQLAlchemyConfig['dbms']>('sqlite');
  const [jsonSchemaMode, setJsonSchemaMode] = useState<JSONSchemaConfig['mode']>('regular');
  const [qiskitProvider, setQiskitProvider] = useState<QiskitProvider>('ibm');
  const [qiskitBackend, setQiskitBackend] = useState<QiskitConfig['backend']>('aer_simulator');
  const [qiskitShots, setQiskitShots] = useState<number>(1024);
  const [forecasterConfig, setForecasterConfig] = useState<ForecasterConfig>(DEFAULT_FORECASTER_CONFIG);
  const [agentMode, setAgentMode] = useState<'original' | 'configuration' | 'personalization'>('original');
  const [storedAgentConfigurations, setStoredAgentConfigurations] = useState<any[]>([]);
  const [storedAgentMappings, setStoredAgentMappings] = useState<any[]>([]);
  const [selectedStoredAgentConfigIds, setSelectedStoredAgentConfigIds] = useState<string[]>([]);
  const [agentVariantOptions, setAgentVariantOptions] = useState<AgentGenerationVariantOption[]>([]);
  const [selectedAgentVariantId, setSelectedAgentVariantId] = useState('');
  const [agentGenerationMode, setAgentGenerationMode] = useState<AgentGenerationMode>('none');
  // Web App version selection (only meaningful when the GUI has page variants).
  const [webAppVersionMode, setWebAppVersionMode] = useState<WebAppVersionMode>('all');
  const [webAppSelectedProfileId, setWebAppSelectedProfileId] = useState('');
  /** The user's answer to adding pages for the classes without one; null until they give it in this project. */
  const [webAppAddPagesAnswer, setWebAppAddPages] = useState<boolean | null>(null);
  useEffect(() => setWebAppAddPages(null), [currentProject?.id]);

  // ── Web App checklist (computed from current project) ─────────────────────
  const webAppChecklist = useMemo(
    () => buildWebAppChecklist(currentProject ?? undefined),
    // Also when the dialog opens: the pages of the open page editor are no state
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentProject, configDialog],
  );
  const webAppAddPages = Boolean(webAppChecklist?.classesWithoutPages.length) && (webAppAddPagesAnswer ?? webAppChecklist?.expectsPages ?? false);

  // Keep the selected profile valid: default to the first variant profile
  // whenever the current selection isn't among the available profiles.
  useEffect(() => {
    const profiles = webAppChecklist?.variantProfiles ?? [];
    if (profiles.length > 0 && !profiles.some((p) => p.profileId === webAppSelectedProfileId)) {
      setWebAppSelectedProfileId(profiles[0].profileId);
    }
  }, [webAppChecklist, webAppSelectedProfileId]);

  // Auto-derive Django project/app names from current project
  useEffect(() => {
    if (!currentProject) return;
    const projectName = toIdentifier(currentProject.name || 'besser_project', 'besser_project');
    const appName = toIdentifier(activeDiagram?.title || 'core_app', 'core_app');
    setDjangoProjectName(projectName);
    setDjangoAppName(appName === projectName ? `${appName}_app` : appName);
  }, [currentProject?.id, currentProject?.name, activeDiagram?.title]);

  // Auto-derive Spring project/app/package names from current project.
  // Kept separate from the Django derivation because Spring needs Java-shaped
  // defaults: a PascalCase class name and a dotted package.
  useEffect(() => {
    if (!currentProject) return;
    const projectName = toIdentifier(currentProject.name || 'besser_project', 'besser_project');
    setSpringProjectName(projectName);
    setSpringAppName(toJavaClassName(activeDiagram?.title || currentProject.name || 'Application', 'Application'));
    // A project named e.g. "package" would derive a reserved-word segment and
    // leave the dialog permanently invalid, so fall back to the plain default.
    const derivedPackage = `${DEFAULT_SPRING_PACKAGE_NAME}.${toPackageSegment(currentProject.name || 'app', 'app')}`;
    setSpringPackageName(
      validateJavaPackageName(derivedPackage) ? DEFAULT_SPRING_PACKAGE_NAME : derivedPackage,
    );
  }, [currentProject?.id, currentProject?.name, activeDiagram?.title]);

  // Load agent configurations when dialog opens
  useEffect(() => {
    if (configDialog !== 'agent') return;

    try {
      const allSavedConfigurations = LocalStorageRepository.getAgentConfigurations();

      if (SHOW_FULL_AGENT_CONFIGURATION) {
        const usableConfigs = allSavedConfigurations.filter((entry) =>
          Boolean(entry.personalizedAgentModel || entry.baseAgentModel)
        );
        setStoredAgentConfigurations(usableConfigs);

        const profiles = LocalStorageRepository.getUserProfiles();
        const profileNameById = profiles.reduce<Record<string, string>>((acc, profile) => {
          acc[profile.id] = profile.name;
          return acc;
        }, {});

        const mappings = LocalStorageRepository.getAgentProfileConfigurationMappings();
        const enrichedMappings = mappings
          .filter((mapping) => usableConfigs.some((cfg) => cfg.id === mapping.agentConfigurationId))
          .map((mapping) => {
            const config = usableConfigs.find((cfg) => cfg.id === mapping.agentConfigurationId);
            return {
              ...mapping,
              userProfileLabel: profileNameById[mapping.userProfileId] || mapping.userProfileName || 'Unknown profile',
              agentConfigurationLabel: config?.name || mapping.agentConfigurationName || 'Unknown configuration',
            };
          });

        setStoredAgentMappings(enrichedMappings);

        // Auto-select first config or mapping
        if (usableConfigs.length > 0) {
          setSelectedStoredAgentConfigIds([usableConfigs[0].id]);
        }
      }

      const activeAgentDiagram = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : undefined;
      const variants = readAgentGenerationVariants(activeAgentDiagram);
      setAgentVariantOptions(variants);

      const activeVariantId = (activeAgentDiagram?.config as Record<string, unknown> | undefined)?.activePersonalizedVariantId;
      if (typeof activeVariantId === 'string' && variants.some((variant) => variant.id === activeVariantId)) {
        setSelectedAgentVariantId(activeVariantId);
      } else {
        setSelectedAgentVariantId('');
      }
      setAgentGenerationMode('none');
    } catch (error) {
      console.error('Failed to load agent configurations:', error);
      setStoredAgentConfigurations([]);
      setStoredAgentMappings([]);
      setSelectedStoredAgentConfigIds([]);
      setAgentVariantOptions([]);
      setSelectedAgentVariantId('');
      setAgentGenerationMode('none');
    }
  }, [configDialog, currentProject]);

  // ── Core execution ─────────────────────────────────────────────────────────

  const ensureGuiForAssistantWebAppGeneration = useCallback(
    async (onlyMissing: boolean): Promise<FailedGeneration | null> => {
      if (!currentProject) {
        return { ok: false, error: t('generation.toasts.createOrLoadProject') };
      }

      try {
        await dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
      } catch {
        return { ok: false, error: t('generation.toasts.couldNotSwitchToGui') };
      }

      if (location.pathname !== '/') {
        navigate('/');
      }

      const left = () => {
        const open = ProjectStorageRepository.getCurrentProject();
        return open?.id !== currentProject.id || open.currentDiagramType !== 'GUINoCodeDiagram';
      };
      const ready = await waitForGuiEditorReady(12000, left);
      if (!ready) {
        return { ok: false, error: t(left() ? 'editors.gui.closedBeforeScreens' : 'generation.toasts.guiEditorNotReady') };
      }

      const autoGenerateResult = await triggerAssistantGuiAutoGenerate(onlyMissing);
      if (!autoGenerateResult.ok) {
        return { ok: false, error: autoGenerateResult.error || t('generation.toasts.couldNotAutoGenerateGui') };
      }

      await new Promise((resolve) => setTimeout(resolve, 150));
      return null;
    },
    [currentProject, dispatch, location.pathname, navigate, t],
  );

  const executeGeneratorUntracked = useCallback(
    async (
      generatorType: GeneratorType,
      config?: unknown,
      options?: ExecuteGeneratorOptions,
    ): Promise<GenerationResult> => {
      // The assistant flow defers the browser download so the result renders as
      // a card with a manual Download button; the menu path auto-downloads.
      // The model is checked here and sent without the editor: with one, `generateCode` checks it too and adds a
      // second message to the one the check has shown.
      const runGen: typeof generateCode = async (editorArg, typeArg, titleArg, cfgArg, refArg, overrideArg, optsArg) => {
        const model = overrideArg ?? editorArg?.model;
        const refused = editorArg && model ? await checkModel(editorArg, titleArg, overrideArg) : null;
        return refused ?? generateCode(null, typeArg, titleArg, cfgArg, refArg, model, {
          ...optsArg,
          describeError: describeServerError,
          autoDownload: !options?.deferDownload,
        });
      };
      if (!currentProject) {
        reportError(t('generation.toasts.createOrLoadProject'));
        return { ok: false, error: 'Create or load a project before generating code.', reason: 'no_project' };
      }

      try {
        if (generatorType === 'web_app') {
          // Read from storage: the canvas was flushed there just before, and `currentProject` is still the
          // project of the last render. Creating screens on a stale "empty" would replace new content.
          const storedProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
          let guiModel = getActiveDiagram(storedProject, 'GUINoCodeDiagram')?.model as GrapesJSProjectData | undefined;

          const guiIsEmpty = isGuiModelEmpty(guiModel);
          if (guiIsEmpty ? options?.autoGenerateGuiIfEmpty : options?.addMissingPages) {
            const autoGenerateError = await ensureGuiForAssistantWebAppGeneration(!guiIsEmpty);
            if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };
            if (autoGenerateError) {
              const { error } = autoGenerateError;
              // The page editor lists the errors of an invalid class diagram in a dialog of its own.
              if (error !== t('editors.gui.qualityCheckFailed')) {
                const saysItAll = error === t('errors.network.unreachable') || error === t('editors.gui.closedBeforeScreens');
                reportError(saysItAll
                  ? error
                  : createElement(FailureMessage, { message: t('generation.toasts.couldNotAutoGenerateGui'), details: error }));
              }
              return { ...autoGenerateError, reason: 'auto_gui' };
            }
            // After auto-generation, read from storage as a safety net
            // (the async Redux sync may not have propagated yet)
            const refreshedProject =
              ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
            guiModel = getActiveDiagram(refreshedProject, 'GUINoCodeDiagram')?.model as GrapesJSProjectData | undefined;
          }

          if (isGuiModelEmpty(guiModel)) {
            reportError(t('generation.toasts.guiDiagramEmpty'));
            return { ok: false, error: 'Cannot generate web application: GUI diagram is empty.', reason: 'gui_empty' };
          }

          // The versions to generate hold whole GUIs, so they are made of the one that has its new pages.
          const webAppConfig = typeof config === 'function' ? config(guiModel) : config;
          let webAppResult = await runGen(null, 'web_app', activeDiagramTitle, webAppConfig as any);
          if (!webAppResult.ok && webAppResult.reason === 'read_aloud_audio_unavailable') {
            // The audio of the read-aloud texts is made while generating and could not be
            // (no text-to-speech key, or too much text on a page): let the user decide.
            const withoutAudio = await globalConfirm({
              title: t('generation.readAloudAudio.title'),
              description: t('generation.readAloudAudio.description', { reason: webAppResult.error }),
              confirmLabel: t('generation.readAloudAudio.confirm'),
            });
            if (!withoutAudio) {
              return { ok: false, error: webAppResult.error, reason: 'read_aloud_audio_declined', cause: webAppResult.cause };
            }
            webAppResult = await runGen(null, 'web_app', activeDiagramTitle, { ...(webAppConfig as object | undefined), readAloudAudio: false } as any);
          }
          if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };
          return webAppResult;
        }

        if (generatorType === 'qiskit') {
          if (!isQuantumContext) {
            reportError(t('generation.toasts.openQuantumEditor'));
            return { ok: false, error: 'Open the Quantum editor before generating Qiskit code.', reason: 'wrong_context' };
          }

          // An empty diagram is not sent, so the backend would only say that the diagram is missing.
          const circuit = getActiveDiagram(
            ProjectStorageRepository.loadProject(currentProject.id) || currentProject,
            'QuantumCircuitDiagram',
          );
          if (!circuit || !diagramHasContent(circuit)) {
            reportError(t('generation.toasts.circuitEmpty'));
            return { ok: false, error: 'The circuit is empty. Add a gate, then generate again.', reason: 'circuit_empty' };
          }

          const qiskitResult = await runGen(
            null,
            'qiskit',
            activeDiagramTitle,
            (config as QiskitConfig) ?? { backend: 'aer_simulator', shots: 1024 },
          );
          if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };
          return qiskitResult;
        }

        if (generatorType === 'pytorch' || generatorType === 'tensorflow' || generatorType === 'forecaster') {
          if (!isNNContext) {
            reportError(t('generation.toasts.openNnEditor'));
            return {
              ok: false,
              error: 'Open the NN Diagram editor before generating neural network code.',
              reason: 'wrong_context',
            };
          }
          const nnResult = await runGen(null, generatorType, activeDiagramTitle, config as any);
          if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };
          return nnResult;
        }

        if (generatorType === 'bpmn') {
          if (!isBpmnContext) {
            reportError(t('generation.toasts.openBpmnEditor'));
            return { ok: false, error: 'Open a BPMN diagram before exporting BPMN 2.0 XML.', reason: 'wrong_context' };
          }
          // Generated by the backend BPMNGenerator, like every other generator.
          const bpmnResult = await runGen(editor ?? null, 'bpmn', activeDiagramTitle, config as any);
          if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };
          return bpmnResult;
        }

        // Agentic flow: a class-diagram generator was requested while a
        // non-UML tab is active (or no UML editor is mounted). The visible tab
        // is irrelevant to the request — the assistant knows the project has a
        // class diagram — so generate from the STORED class diagram instead of
        // bouncing the user with "Switch to a UML diagram".
        // The class-diagram generators of the Generate menu (`CLASS_GENERATORS` in generator-menu-config.ts),
        // but the web app, which reads the whole project, plus `rest_api` and `rdf`, which are not in the menu
        // but which the modeling agent requests (`GENERATOR_PREREQUISITES` in its generation_signals.py).
        const CLASS_MODEL_GENERATORS = [
          'django', 'spring', 'backend', 'sql', 'supabase', 'sqlalchemy', 'python', 'java',
          'test_case', 'pydantic', 'jsonschema', 'smartdata', 'rest_api', 'rdf', 'alloy',
        ];
        if ((isQuantumContext || isGuiContext || !editor)
            && CLASS_MODEL_GENERATORS.includes(generatorType)) {
          const storedClassDiagram = getActiveDiagram(currentProject, 'ClassDiagram');
          const storedModel = storedClassDiagram?.model as UMLModel | undefined;
          const hasElements = !!storedModel && Array.isArray((storedModel as any).nodes) && (storedModel as any).nodes.length > 0;
          if (hasElements) {
            // Smart Data Models is the jsonschema generator in smart_data mode
            // (the backend has no 'smartdata' generator), as in the switch below.
            const isSmartData = generatorType === 'smartdata';
            const overrideResult = await runGen(
              null,
              isSmartData ? 'jsonschema' : generatorType,
              storedClassDiagram?.title || activeDiagramTitle,
              isSmartData ? { mode: 'smart_data' } : (config as any),
              undefined,
              storedModel,
              // The trace names the stored diagram the model was read from, not the open tab's.
              { traceDiagramId: storedClassDiagram?.id },
            );
            if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };
            return overrideResult.ok ? { ...overrideResult, fromStoredModel: true } : overrideResult;
          }
        }

        if (isQuantumContext || isGuiContext) {
          reportError(t('generation.toasts.switchToUmlDiagram'));
          return { ok: false, error: 'Switch to a UML diagram to use this generator.', reason: 'wrong_context' };
        }

        if (!editor) {
          reportError(t('generation.toasts.noUmlEditor'));
          return { ok: false, error: 'No UML editor instance available. Open a UML diagram first.', reason: 'no_editor' };
        }

        let result: GenerationResult = { ok: false, error: 'Generation was not executed.' };
        switch (generatorType) {
          case 'smartdata':
            result = await runGen(editor, 'jsonschema', activeDiagramTitle, { mode: 'smart_data' });
            break;
          case 'django':
            result = await runGen(editor, 'django', activeDiagramTitle, config as DjangoConfig);
            break;
          case 'spring':
            result = await runGen(editor, 'spring', activeDiagramTitle, config as SpringConfig);
            break;
          case 'sql':
            result = await runGen(editor, 'sql', activeDiagramTitle, config as SQLConfig);
            break;
          case 'supabase':
            result = await runGen(editor, 'supabase', activeDiagramTitle, config as SupabaseConfig);
            break;
          case 'sqlalchemy':
            result = await runGen(editor, 'sqlalchemy', activeDiagramTitle, config as SQLAlchemyConfig);
            break;
          case 'jsonschema':
            result = await runGen(editor, 'jsonschema', activeDiagramTitle, config as JSONSchemaConfig);
            break;
          case 'agent':
            result = await runGen(
              editor,
              'agent',
              activeDiagramTitle,
              config as AgentConfig,
              undefined,
              options?.agentModelOverride,
            );
            break;
          case 'test_case':
            result = await runGen(editor, 'test_case', activeDiagramTitle);
            break;
          case 'jsonobject': {
            if (!isObjectContext && !isUserContext) {
              reportError(t('generation.toasts.switchToObjectOrUserDiagram'));
              return {
                ok: false,
                error: 'Switch to an Object Diagram or User Diagram to use the JSON Object generator.',
                reason: 'wrong_context',
              };
            }
            // Object diagrams need their referenced ClassDiagram so the backend can build
            // the domain model. User diagrams use a preset reference domain server-side
            // (`user_reference_domain_model`) and don't need one passed from the client.
            let referenceDiagramData: Record<string, any> | undefined;
            if (isObjectContext && currentProject && activeDiagram) {
              const classDiagram = getReferencedDiagram(currentProject, activeDiagram, 'ClassDiagram');
              if (classDiagram?.model && isUMLModel(classDiagram.model)) {
                referenceDiagramData = classDiagram.model;
              }
            }
            result = await runGen(editor, 'jsonobject', activeDiagramTitle, undefined, referenceDiagramData);
            break;
          }
          default:
            result = await runGen(editor, generatorType, activeDiagramTitle, config as any);
        }

        if (!mountedRef.current) return { ok: false, error: 'Component unmounted', reason: 'unmounted' };

        return result;
      } catch (error) {
        const details = error instanceof Error ? error.message : String(error);
        reportError(createElement(FailureMessage, { message: t('generation.toasts.generationFailed'), details }), { error });
        return { ok: false, error: details, reason: 'exception', cause: error };
      }
    },
    [
      currentProject, editor, generateCode, activeDiagram, activeDiagramTitle,
      isQuantumContext, isGuiContext, isObjectContext, isUserContext, isNNContext, isBpmnContext, ensureGuiForAssistantWebAppGeneration, t,
    ],
  );

  /** Runs a generator and reports its outcome once: generator_used or generator_failed. */
  const executeGenerator = useCallback(
    async (generatorType: GeneratorType, config?: unknown, options?: ExecuteGeneratorOptions): Promise<GenerationResult> => {
      const startedAt = performance.now();
      const result = await whileGenerating(() => executeGeneratorUntracked(generatorType, config, options));
      trackGeneration(generatorType, result, {
        project: currentProject,
        source: options?.deferDownload ? 'assistant' : 'menu',
        durationMs: elapsedMs(startedAt),
      });
      return result;
    },
    [currentProject, executeGeneratorUntracked, whileGenerating],
  );

  // ── Public handlers ────────────────────────────────────────────────────────

  const handleGenerateRequest = useCallback(
    async (generatorType: GeneratorType, menuConfig?: Record<string, any>) => {
      if (!currentProject) {
        reportError(t('generation.toasts.createOrLoadProject'));
        track('generator_failed', { generator_type: generatorType, source: 'menu', reason: 'no_project' });
        return;
      }
      const requiredDialog = getConfigDialogForGenerator(generatorType);
      if (requiredDialog !== 'none') {
        setConfigDialog(requiredDialog);
        return;
      }
      if (activeRuns.current > 0) return;
      await executeGenerator(generatorType, menuConfig);
    },
    [currentProject, executeGenerator, t],
  );

  const handleAssistantGenerate = useCallback(
    async (generatorType: GeneratorType, config?: unknown): Promise<GenerationResult> =>
      executeGenerator(generatorType, config, {
        autoGenerateGuiIfEmpty: generatorType === 'web_app',
        // Defer the download so the assistant renders a result card with a
        // manual Download button instead of auto-saving.
        deferDownload: true,
      }),
    [executeGenerator],
  );

  const handleQualityCheck = useCallback(async (): Promise<QualityCheckResult> => {
    const diagramType = currentProject?.currentDiagramType;
    if (!currentProject) {
      reportError(t('generation.toasts.createOrLoadProjectValidate'));
      track('quality_check_failed', { reason: 'no_project' });
      return { executed: false, passed: false };
    }

    if (isQuantumContext || isGuiContext || currentProject.currentDiagramType === 'QuantumCircuitDiagram') {
      toast.info(t('generation.toasts.qualityCheckUnavailable', 'Quality check is not available for this editor yet.'));
      track('quality_check_failed', { diagram_type: diagramType, reason: 'not_supported' });
      return { executed: false, passed: false };
    }

    /** Reports a finished check: a request that failed, or a result with its counts. */
    const checked = (result: ValidateDiagramResult): QualityCheckResult => {
      const passed = didValidationPass(result);
      if (result.failure !== undefined) {
        track('quality_check_failed', { diagram_type: diagramType, reason: 'exception', ...errorProperties(result.failure) });
      } else if (result.empty) {
        track('quality_check_failed', { diagram_type: diagramType, reason: 'empty_diagram' });
      } else {
        track('quality_check_run', {
          diagram_type: diagramType,
          passed,
          error_count: (result.errors?.length ?? 0) + (result.invalid_constraints?.length ?? 0),
          warning_count: result.warnings?.length ?? 0,
        });
      }
      return { executed: true, passed };
    };

    try {
      if (activeDiagram?.model && !isUMLModel(activeDiagram.model)) {
        return checked(await validateDiagram(null, activeDiagramTitle, activeDiagram.model));
      }

      if (editor) {
        return checked(await validateDiagram(editor, activeDiagramTitle));
      }

      reportError(t('generation.toasts.noDiagramToValidate'));
      track('quality_check_failed', { diagram_type: diagramType, reason: 'no_diagram' });
      return { executed: false, passed: false };
    } catch (error) {
      reportError(t('generation.toasts.qualityCheckFailed', {
        error: error instanceof Error ? error.message : t('generation.toasts.unknownError'),
      }), { error });
      track('quality_check_failed', { diagram_type: diagramType, reason: 'exception', ...errorProperties(error) });
      return { executed: true, passed: false };
    }
  }, [currentProject, editor, isQuantumContext, isGuiContext, activeDiagram, activeDiagramTitle, t]);

  const handleSemanticCheck = useCallback(async (): Promise<void> => {
    if (isSemanticSearchRunning()) {
      toast.info(t('validation.semantic.alreadyRunning'));
      return;
    }
    if (!currentProject) {
      reportError(t('generation.toasts.createOrLoadProjectValidate'));
      return;
    }
    const model = editor?.model ?? activeDiagram?.model;
    if (currentProject.currentDiagramType !== 'ClassDiagram' || !isUMLModel(model)) {
      reportError(t('generation.toasts.noDiagramToValidate'));
      return;
    }

    const toastId = toast.loading(t('validation.semantic.searching'));
    try {
      const result = await checkSemanticConsistency(activeDiagramTitle, model, (event) => {
        toast.update(toastId, { render: event.message });
      });
      toast.dismiss(toastId);
      showSemanticSearchResult(result);
    } catch (error) {
      reportError(semanticSearchErrorMessage(error), { error, updateToast: toastId, isLoading: false, autoClose: 5000 });
    }
  }, [currentProject, editor, activeDiagram, activeDiagramTitle, t]);

  // ── Config-dialog handlers ─────────────────────────────────────────────────

  const handleDjangoGenerate = useCallback(async () => {
    if (!djangoProjectName || !djangoAppName) {
      reportError(t('generation.toasts.namesRequired'));
      trackInvalidGeneratorInput('django');
      return;
    }
    if (djangoProjectName === djangoAppName) {
      reportError(t('generation.toasts.namesMustDiffer'));
      trackInvalidGeneratorInput('django');
      return;
    }
    if (!validateDjangoName(djangoProjectName) || !validateDjangoName(djangoAppName)) {
      reportError(t('generation.toasts.namesInvalid'));
      trackInvalidGeneratorInput('django');
      return;
    }
    await executeGenerator('django', {
      project_name: djangoProjectName,
      app_name: djangoAppName,
      containerization: useDocker,
    } as DjangoConfig);
    setConfigDialog('none');
  }, [djangoProjectName, djangoAppName, useDocker, executeGenerator, t]);

  const handleDjangoDeploy = useCallback(async () => {
    if (!editor || !currentProject) {
      reportError(t('generation.toasts.openUmlBeforeDeploy'));
      track('local_deploy_blocked', { generator_type: 'django', reason: 'no_diagram' });
      return;
    }
    if (!djangoProjectName || !djangoAppName) {
      reportError(t('generation.toasts.namesRequired'));
      track('local_deploy_blocked', { generator_type: 'django', reason: 'invalid_input' });
      return;
    }
    if (djangoProjectName === djangoAppName) {
      reportError(t('generation.toasts.namesMustDiffer'));
      track('local_deploy_blocked', { generator_type: 'django', reason: 'invalid_input' });
      return;
    }
    if (!validateDjangoName(djangoProjectName) || !validateDjangoName(djangoAppName)) {
      reportError(t('generation.toasts.namesInvalid'));
      track('local_deploy_blocked', { generator_type: 'django', reason: 'invalid_input' });
      return;
    }
    await deployLocally(editor, 'django', activeDiagramTitle, {
      project_name: djangoProjectName,
      app_name: djangoAppName,
      containerization: useDocker,
    } as DjangoConfig);
  }, [editor, currentProject, djangoProjectName, djangoAppName, useDocker, deployLocally, activeDiagramTitle, t]);

  const handleSpringGenerate = useCallback(async () => {
    // `app_name` becomes the generated Java class and `package_name` becomes a
    // source directory path, so invalid identifiers here produce a project that
    // does not compile. Guard with the same validators the dialog shows inline.
    if (!springProjectName || !springAppName || !springPackageName) {
      reportError(t('generation.toasts.springFieldsRequired'));
      trackInvalidGeneratorInput('spring');
      return;
    }
    if (validateProjectName(springProjectName)) {
      reportError(t('generation.toasts.namesInvalid'));
      trackInvalidGeneratorInput('spring');
      return;
    }
    if (validateJavaClassName(springAppName)) {
      reportError(t('generation.toasts.springAppNameInvalid'));
      trackInvalidGeneratorInput('spring');
      return;
    }
    if (validateJavaPackageName(springPackageName)) {
      reportError(t('generation.toasts.springPackageNameInvalid'));
      trackInvalidGeneratorInput('spring');
      return;
    }
    await executeGenerator('spring', {
      project_name: springProjectName.trim(),
      app_name: springAppName.trim(),
      spring_boot_version: springBootVersion,
      java_version: springJavaVersion,
      package_name: springPackageName.trim(),
    } as SpringConfig);
    setConfigDialog('none');
  }, [
    springProjectName,
    springAppName,
    springPackageName,
    springBootVersion,
    springJavaVersion,
    executeGenerator,
    t,
  ]);

  const handleSqlGenerate = useCallback(async () => {
    await executeGenerator('sql', { dialect: sqlDialect } as SQLConfig);
    setConfigDialog('none');
  }, [sqlDialect, executeGenerator]);

  const handleSupabaseGenerate = useCallback(async () => {
    await executeGenerator('supabase', { user_root: supabaseUserRoot.trim() } as SupabaseConfig);
    setConfigDialog('none');
  }, [supabaseUserRoot, executeGenerator]);

  const handleSqlAlchemyGenerate = useCallback(async () => {
    await executeGenerator('sqlalchemy', { dbms: sqlAlchemyDbms } as SQLAlchemyConfig);
    setConfigDialog('none');
  }, [sqlAlchemyDbms, executeGenerator]);

  const handleJsonSchemaGenerate = useCallback(async () => {
    await executeGenerator('jsonschema', { mode: jsonSchemaMode } as JSONSchemaConfig);
    setConfigDialog('none');
  }, [jsonSchemaMode, executeGenerator]);

  const handleAgentGenerate = useCallback(async () => {
    // Read agent runtime config from the active AgentDiagram's `config` block —
    // single source of truth. Falls back to hardcoded defaults when no agent
    // diagram exists in the project (edge case: generator triggered without an
    // agent diagram present).
    // Read the diagram config from fresh storage so that fields written directly
    // to localStorage (e.g. default_llm_name via writeConfig in AgentComponentsPanel)
    // are not missed by the Redux state which may not yet reflect those writes.
    const freshProject = currentProject?.id
      ? (ProjectStorageRepository.loadProject(currentProject.id) ?? currentProject)
      : currentProject;
    const activeAgentDiagram = freshProject ? getActiveDiagram(freshProject, 'AgentDiagram') : undefined;
    const diagramConfig = (activeAgentDiagram?.config ?? null) as Record<string, any> | null;
    const llmBlock = diagramConfig && typeof diagramConfig.llm === 'object' && diagramConfig.llm !== null
      ? (diagramConfig.llm as Record<string, any>)
      : null;
    const agentConfig = diagramConfig
      ? normalizeAgentRuntimeConfig({
        agentPlatform: typeof diagramConfig.agentPlatform === 'string' ? diagramConfig.agentPlatform : undefined,
        agentPlatformUseStreamlit: typeof diagramConfig.agentPlatformUseStreamlit === 'boolean' ? diagramConfig.agentPlatformUseStreamlit : undefined,
        intentRecognitionTechnology: diagramConfig.intentRecognitionTechnology,
        agentLlmProvider: llmBlock?.provider,
        agentLlmModel: typeof llmBlock?.model === 'string' ? llmBlock.model : undefined,
        agentCustomLlmModel: undefined,
        agentLlmName:
          typeof diagramConfig.agentLlmName === 'string'
            ? diagramConfig.agentLlmName
            : (typeof llmBlock?.name === 'string' ? llmBlock.name : undefined),
      })
      : { ...DEFAULT_AGENT_RUNTIME_CONFIG };
    const resolvedOpenAiModel =
      agentConfig.agentLlmModel === 'other' ? agentConfig.agentCustomLlmModel.trim() : agentConfig.agentLlmModel;
    const defaultLlmNameFromDiagram =
      diagramConfig && typeof diagramConfig.default_llm_name === 'string' && diagramConfig.default_llm_name.trim()
        ? diagramConfig.default_llm_name.trim()
        : undefined;
    // The Runtime tab can drive the LLM either via a named definition
    // (`llm: { name }` + top-level `default_llm_name`, the multi-LLM path) or
    // the legacy inline `llm: { provider, model }`. Resolve the named shape —
    // falling back to `default_llm_name` when only that is set — and forward
    // it verbatim so standalone agent generation emits the same wire-shape the
    // BAF backend reads (parity with the personalization path).
    const namedLlm = agentConfig.agentLlmName.trim() || defaultLlmNameFromDiagram || '';
    const resolvedAgentPlatform =
      agentConfig.agentPlatform === 'websocket' && agentConfig.agentPlatformUseStreamlit
        ? 'streamlit'
        : agentConfig.agentPlatform;
    const systemConfig: AgentConfig = {
      agentPlatform: resolvedAgentPlatform,
      intentRecognitionTechnology: agentConfig.intentRecognitionTechnology,
      ...(defaultLlmNameFromDiagram ? { default_llm_name: defaultLlmNameFromDiagram } : {}),
      ...(namedLlm
        ? { llm: { name: namedLlm }, default_llm_name: defaultLlmNameFromDiagram ?? namedLlm }
        : agentConfig.agentLlmProvider
          ? {
              llm: {
                provider: agentConfig.agentLlmProvider,
                ...(resolvedOpenAiModel ? { model: resolvedOpenAiModel } : {}),
              },
            }
          : {}),
    };

    let baseConfig: AgentConfig = {
      ...systemConfig,
    };


    let finalConfig: AgentConfig = baseConfig;
    let agentModelOverride: UMLModel | undefined;

    const profileModels = mergeProfileModels(
      LocalStorageRepository.getUserProfiles()
        .map((profile) => ({ ...profile, model: asV4(profile.model) }))
        .filter((profile) => isUMLModel(profile.model) && profile.model.type === UMLDiagramType.UserDiagram)
        .map((profile) => ({ id: profile.id, model: profile.model as UMLModel })),
      (currentProject?.diagrams?.UserDiagram ?? [])
        .filter((diagram) => isUMLModel(diagram.model) && diagram.model.type === UMLDiagramType.UserDiagram)
        .map((diagram) => ({ id: diagram.id, model: diagram.model as UMLModel })),
    );
    const useProfileRules = usesProfileAuthoredPersonalization(profileModels);

    if (agentGenerationMode === 'personalization' && !useProfileRules && LocalStorageRepository.getAgentProfileConfigurationMappings().length > 0) {
      const localProfiles = LocalStorageRepository.getUserProfiles();
      const projectProfiles = (currentProject?.diagrams?.UserDiagram ?? [])
        .filter((diagram) => isUMLModel(diagram.model) && diagram.model.type === UMLDiagramType.UserDiagram)
        .map((diagram) => ({ id: diagram.id, name: diagram.title, model: diagram.model as Record<string, any> }));

      const profileByName = new Map<string, { id: string; name: string; model: Record<string, any> }>();
      for (const profile of localProfiles) {
        const model = asV4(profile.model);
        if (model && isUMLModel(model) && model.type === UMLDiagramType.UserDiagram) {
          profileByName.set(profile.name, { id: profile.id, name: profile.name, model });
        }
      }
      for (const profile of projectProfiles) {
        profileByName.set(profile.name, profile);
      }

      const configs = LocalStorageRepository.getAgentConfigurations();
      const configById = new Map(configs.map((entry) => [entry.id, entry]));
      const variantByConfigurationId = new Map(agentVariantOptions.map((variant) => [variant.configurationId, variant]));

      const mappings = LocalStorageRepository.getAgentProfileConfigurationMappings();
      const personalizationMapping = mappings
        .map((entry) => {
          const profile = profileByName.get(entry.userProfileName) || null;
          const config = configById.get(entry.agentConfigurationId) || null;
          const variantModel = variantByConfigurationId.get(entry.agentConfigurationId)?.model;
          const fallbackAgentModel = config?.personalizedAgentModel || config?.baseAgentModel || null;
          const storedAgentModel = asV4(variantModel || fallbackAgentModel);
          const liveAgentModel = activeAgentDiagram && isUMLModel(activeAgentDiagram.model)
            ? (activeAgentDiagram.model as UMLModel) : null;
          const agentModel = storedAgentModel && liveAgentModel
            ? withSharedAgentComponents(storedAgentModel as UMLModel, liveAgentModel)
            : storedAgentModel;

          if (!profile || !agentModel || !config) {
            return null;
          }

          return {
            name: profile.name,
            configuration: structuredClone(config.config),
            user_profile: structuredClone(profile.model),
            // Normalize to the canonical nested transition shape before sending.
            // Variant/config snapshots can bypass the editor (e.g. imported
            // projects) and still carry the legacy flat shape, which the backend
            // collapses to when_no_intent_matched. The shared helper is pure and
            // idempotent, and also attaches the diagram's off-canvas components.
            agent_model: prepareAgentModelForBackend(agentModel as UMLModel, activeAgentDiagram ?? null) as Record<string, any>,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

      if (personalizationMapping.length === 0) {
        reportError(t('generation.toasts.noValidPersonalizationMappings'));
        trackInvalidGeneratorInput('agent');
        return;
      }

      finalConfig = {
        ...baseConfig,
        personalizationMapping,
      };

      // Personalization codegen rebuilds every variant on top of the model the backend
      // receives: send the un-personalized base, so whichever variant is open in the editor
      // does not silently become the base. It carries the live agent components.
      const resolvedModels = resolveAgentModelsForGeneration(activeAgentDiagram ?? null);
      if (resolvedModels) agentModelOverride = resolvedModels.base;
    }
    else if (agentGenerationMode === 'personalization') {
      // Personalization is now authored directly on each UserDiagram profile:
      // the per-element specs (profile-level + attribute-level) live on the
      // model, and `aggregateProfilePersonalization` collapses them into the
      // flat `configuration` the backend expects. There is no longer a separate
      // stored agent-config, profile→config mapping, or per-config variant — a
      // profile IS its configuration.
      // A UserDiagram tab may hold several `User` elements; each is its own
      // profile (a User plus its reachable subgraph — "Users are walls"). Gather
      // every UserDiagram model and split it into per-profile sub-models.
      const userModels = profileModels;

      // The un-personalized base is the same for every profile; the backend layers each
      // profile's configuration on top of it. Each personalized profile ships its stored
      // variant (the output of the Personalize button). The version open in the editor is
      // read from the live model, and every model gets the live agent components (an LLM
      // added after personalizing would otherwise be missing from the variants).
      const resolvedModels = resolveAgentModelsForGeneration(activeAgentDiagram ?? null);
      if (!resolvedModels) {
        reportError(t('generation.toasts.noValidPersonalizationMappings'));
        trackInvalidGeneratorInput('agent');
        return;
      }
      const resolvedBase = resolvedModels.base;
      agentModelOverride = resolvedBase;
      const variantModelByProfileName = resolvedModels.variantModelByProfileName;

      const personalizationMapping = uniquifyNames(
        userModels.flatMap((model) =>
          splitUserDiagramIntoProfiles(model).map((profile) => {
            // Fuse the `single`-cardinality granular chips (age+nationality →
            // one Personal_Information) so the shipped user_profile matches the
            // metamodel. Then re-insert hidden grouping containers (Competence,
            // Accessibility) so the backend receives the expected nesting depth
            // (User→Competence→Language rather than the flat User→Language).
            const merged = reinjectHiddenContainers(mergeSingletonBoxes(profile.model));
            // Use the stored personalized model for this profile (output of
            // the Personalize button). Fall back to the base when not yet personalized.
            const storedVariantModel = variantModelByProfileName.get(profile.name);
            return {
              name: profile.name,
              configuration: aggregateProfilePersonalization(merged)
                .configuration as Record<string, any>,
              user_profile: structuredClone(merged) as Record<string, any>,
              agent_model: prepareAgentModelForBackend(storedVariantModel ?? resolvedBase, activeAgentDiagram ?? null) as Record<string, any>,
            };
          }),
        ),
      );

      if (personalizationMapping.length === 0) {
        reportError(t('generation.toasts.noValidPersonalizationMappings'));
        trackInvalidGeneratorInput('agent');
        return;
      }

      finalConfig = {
        ...baseConfig,
        personalizationMapping,
      };
    }

    const shouldSendConfig = Object.keys(finalConfig).length > 0;
    await executeGenerator(
      'agent',
      shouldSendConfig ? finalConfig : undefined,
      agentModelOverride ? { agentModelOverride } : undefined,
    );
    setConfigDialog('none');
  }, [
    currentProject,
    executeGenerator,
    agentGenerationMode,
    agentVariantOptions,
    t,
  ]);

  const handleQiskitGenerate = useCallback(async () => {
    const result = await executeGenerator('qiskit', {
      provider: qiskitProvider,
      backend: qiskitBackend,
      shots: Math.max(1, qiskitShots || 1024),
    } as QiskitConfig);
    // A failed generation keeps the dialog open, so the settings can be corrected after the error toast.
    if (result.ok) setConfigDialog('none');
  }, [qiskitProvider, qiskitBackend, qiskitShots, executeGenerator]);

  const handleForecasterGenerate = useCallback(async () => {
    // The backend checks the horizon against the network's last layer: on a 400 the dialog stays open.
    const result = await executeGenerator('forecaster', forecasterConfig);
    if (result.ok) setConfigDialog('none');
  }, [forecasterConfig, executeGenerator]);

  const handleForecasterConfigChange = useCallback((update: Partial<ForecasterConfig>) => {
    setForecasterConfig((prev) => ({ ...prev, ...update }));
  }, []);

  const handleWebAppGenerate = useCallback(async () => {
    // Flush the live GUI canvas (active page) into its snapshot and persist to
    // storage first, so the version builder below reads the freshest content.
    if (typeof window !== 'undefined' && (window as any).__WME_GUI_EDITOR_READY__) {
      await flushGuiForGeneration();
    }

    // When the GUI has no page variants there are no versions: the single app (config undefined).
    const versionsOf = (guiModel: GrapesJSProjectData): { webAppVersions: WebAppVersion[] } | undefined => {
      const versions = buildAllWebAppVersions(guiModel, webAppVersionMode, webAppSelectedProfileId || null);
      return versions.length > 0 ? { webAppVersions: versions } : undefined;
    };

    // Creating the screens opens the GUI editor behind the dialog, which stays: it shows that the run goes on and
    // keeps further clicks off the editor.
    await executeGenerator('web_app', versionsOf, {
      autoGenerateGuiIfEmpty: webAppChecklist?.createsScreens ?? false,
      addMissingPages: webAppAddPages,
    });
    setConfigDialog('none');
  }, [executeGenerator, webAppChecklist, webAppVersionMode, webAppSelectedProfileId, webAppAddPages]);

  const handleOpenClassEditor = useCallback(async () => {
    setConfigDialog('none');
    await dispatch(switchDiagramTypeThunk({ diagramType: 'ClassDiagram' })).unwrap();
    if (location.pathname !== '/') navigate('/');
  }, [dispatch, location.pathname, navigate]);

  /** Starts the run a dialog's button asks for. While one is going, another click does nothing. */
  const startRun = (context: string, run: () => Promise<void>, runs = generations): void => {
    if (runs.activeRuns.current > 0) return;
    runs.during(run).catch(notifyError(context));
  };

  // ── Return ─────────────────────────────────────────────────────────────────

  const handleStoredAgentConfigToggle = useCallback((id: string) => {
    setSelectedStoredAgentConfigIds((prev) =>
      prev.includes(id) ? prev.filter((entryId) => entryId !== id) : [...prev, id]
    );
  }, []);

  const configState: GeneratorConfigState = {
    configDialog,
    setConfigDialog,
    djangoProjectName,
    djangoAppName,
    useDocker,
    isDeploying: deployments.isRunning,
    springProjectName,
    springAppName,
    springPackageName,
    springBootVersion,
    springJavaVersion,
    sqlDialect,
    supabaseUserRoot,
    sqlAlchemyDbms,
    jsonSchemaMode,
    qiskitProvider,
    qiskitBackend,
    qiskitShots,
    forecasterConfig,
    agentMode,
    storedAgentConfigurations,
    storedAgentMappings,
    selectedStoredAgentConfigIds,
    agentVariantOptions,
    selectedAgentVariantId,
    agentGenerationMode,
    webAppChecklist,
    webAppVersionMode,
    webAppSelectedProfileId,
    webAppAddPages,
    onWebAppAddPagesChange: setWebAppAddPages,
    onWebAppVersionModeChange: setWebAppVersionMode,
    onWebAppSelectedProfileIdChange: setWebAppSelectedProfileId,
    onDjangoProjectNameChange: setDjangoProjectName,
    onDjangoAppNameChange: setDjangoAppName,
    onUseDockerChange: setUseDocker,
    onSpringProjectNameChange: setSpringProjectName,
    onSpringAppNameChange: setSpringAppName,
    onSpringPackageNameChange: setSpringPackageName,
    onSpringBootVersionChange: setSpringBootVersion,
    onSpringJavaVersionChange: setSpringJavaVersion,
    onSqlDialectChange: setSqlDialect,
    onSupabaseUserRootChange: setSupabaseUserRoot,
    onSqlAlchemyDbmsChange: setSqlAlchemyDbms,
    onJsonSchemaModeChange: setJsonSchemaMode,
    onQiskitProviderChange: setQiskitProvider,
    onQiskitBackendChange: setQiskitBackend,
    onQiskitShotsChange: setQiskitShots,
    onForecasterConfigChange: handleForecasterConfigChange,
    onAgentModeChange: setAgentMode,
    onStoredAgentConfigToggle: handleStoredAgentConfigToggle,
    onSelectedAgentVariantIdChange: setSelectedAgentVariantId,
    onAgentGenerationModeChange: setAgentGenerationMode,
    onDjangoGenerate: () => startRun(t('generation.context.djangoGeneration'), handleDjangoGenerate),
    onDjangoDeploy: () => startRun(t('generation.context.djangoDeployment'), handleDjangoDeploy, deployments),
    onSpringGenerate: () => startRun(t('generation.context.springGeneration'), handleSpringGenerate),
    onSqlGenerate: () => startRun(t('generation.context.sqlGeneration'), handleSqlGenerate),
    onSupabaseGenerate: () => startRun(t('generation.context.supabaseGeneration'), handleSupabaseGenerate),
    onSqlAlchemyGenerate: () => startRun(t('generation.context.sqlAlchemyGeneration'), handleSqlAlchemyGenerate),
    onJsonSchemaGenerate: () => startRun(t('generation.context.jsonSchemaGeneration'), handleJsonSchemaGenerate),
    onAgentGenerate: () => startRun(t('generation.context.agentGeneration'), handleAgentGenerate),
    onQiskitGenerate: () => startRun(t('generation.context.qiskitGeneration'), handleQiskitGenerate),
    onForecasterGenerate: () => startRun(t('generation.context.forecasterGeneration'), handleForecasterGenerate),
    onWebAppGenerate: () => startRun(t('generation.context.webAppGeneration'), handleWebAppGenerate),
    onWebAppOpenClassEditor: () => { handleOpenClassEditor().catch(notifyError(t('generation.webApp.openClassEditor', 'Open the class editor'))); },
  };

  return {
    isGenerating,
    handleGenerateRequest,
    handleAssistantGenerate,
    handleQualityCheck,
    handleSemanticCheck,
    configState,
    isLocalEnvironment,
  };
}
