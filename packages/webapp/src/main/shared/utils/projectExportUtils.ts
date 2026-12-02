import { UMLModel, UMLModelComponent, normalizeAgentComponents, normalizeAgentModel } from '@besser/wme';
import { toast } from 'react-toastify';
import i18n from '../i18n';
import {
  BesserProject,
  ProjectDiagram,
  SupportedDiagramType,
  getActiveDiagram,
  diagramHasContent,
  isUMLModel,
  isV3UMLModel,
  publishesAssistantConversation,
  userProjectDescription,
} from '../types/project';
import { LocalStorageRepository } from '../services/storage/local-storage-repository';
import { ProjectStorageRepository } from '../services/storage/ProjectStorageRepository';
import {
  StoredAgentConfiguration,
  StoredAgentProfileConfigurationMapping,
  StoredUserProfile,
} from '../services/storage/local-storage-types';
import { normalizeProjectName } from './projectName';
import { flattenUserDiagramForBackend } from './user-profile-graph';
import { EDITOR_VERSION } from '../constants/constant';
import { getCachedBesserVersion, loadBesserVersion } from '../services/besserVersion';
import { readPushedExportStamp, writePushedExportStamp } from '../services/storage/githubStorage';
import { getProjectTrace, isTraceabilityEnabled, loadProjectTrace } from '../traceability/traceStore';
import { traceOfDiagrams } from '../traceability/traceSubset';
import type { TraceFile } from '../types/traceability';

/**
 * The project's trace for an export of `payload`; the caller loads it first (`loadProjectTrace`). An export of
 * some diagram types carries only the part of the trace about the diagrams it holds (`traceOfDiagrams`).
 */
function loadedTrace(projectId: string, payload: ExportableProjectPayload, selectedDiagramTypes?: SupportedDiagramType[]): TraceFile {
  const trace = getProjectTrace(projectId);
  if (!trace) throw new Error(`The trace of project ${projectId} is not loaded: call loadProjectTrace before exporting it.`);
  if (!selectedDiagramTypes?.length) return trace;
  const exported = new Set(Object.values(payload.diagrams).flatMap((diagrams) => diagrams.map((d) => d.id)));
  return traceOfDiagrams(trace, exported);
}

export const PROJECT_EXPORT_VERSION = '2.0.0';

export type ExportableProjectPayload = Omit<BesserProject, 'diagrams'> & {
  diagrams: Record<string, ProjectDiagram[]>;
};

/** Filter a cloned payload without changing active or legacy referenced models. */
const filterProjectDiagrams = (
  payload: ExportableProjectPayload,
  selectedDiagramTypes?: SupportedDiagramType[],
): ExportableProjectPayload => {
  const originalDiagrams = payload.diagrams;
  const filtered: Record<string, ProjectDiagram[]> = {};
  const indices = { ...payload.currentDiagramIndices };

  for (const [type, diagrams] of Object.entries(originalDiagrams)) {
    const diagramType = type as SupportedDiagramType;
    const arr = Array.isArray(diagrams) ? diagrams : [];
    const active = arr[indices[diagramType] ?? 0] ?? arr[0];
    indices[diagramType] = 0;
    if (selectedDiagramTypes?.length && !selectedDiagramTypes.includes(diagramType)) continue;
    const withContent = arr.filter(diagramHasContent);
    if (!withContent.length) continue;
    filtered[type] = withContent;
    // Filtering [empty, A, B] must not turn active index 1 (A) into B.
    // If the active diagram itself was empty, select the first retained one.
    indices[diagramType] = Math.max(0, withContent.indexOf(active));
  }

  for (const diagrams of Object.values(filtered)) {
    for (const diagram of diagrams) {
      if (!diagram.references) continue;
      // Older imported projects can still contain numeric references despite
      // the current string-ID type. Resolve them against the ORIGINAL arrays.
      for (const [type, reference] of Object.entries(diagram.references)) {
        if (typeof reference !== 'number' || !Number.isInteger(reference) || reference < 0) continue;
        const referenced = originalDiagrams[type]?.[reference];
        if (referenced?.id) diagram.references[type as SupportedDiagramType] = referenced.id;
      }
    }
  }

  payload.diagrams = filtered;
  payload.currentDiagramIndices = indices;
  return payload;
};

/**
 * A ProjectDiagram saved by an early build of the agent components panel, which kept the
 * components on the diagram itself instead of in `model.components`.
 */
type LegacyAgentProjectDiagram = ProjectDiagram & { agentComponents?: { [id: string]: UMLModelComponent } };

/**
 * The single place where an AgentDiagram model is prepared to leave the editor — code
 * generation, local deploy, validation, project export and simulation all go through it.
 *
 * - When the outgoing model carries no `components` (e.g. a canvas snapshot), the stored
 *   diagram's `model.components` are attached, or its legacy diagram-level `agentComponents`.
 * - {@link normalizeAgentComponents} then folds every legacy location into `model.components`.
 * - {@link normalizeAgentModel} upgrades transitions to the canonical nested shape.
 *
 * @param diagram The stored diagram the model belongs to. Defaults to the active AgentDiagram
 *   of the current project in storage.
 */
export function prepareAgentModelForBackend(model: UMLModel, diagram?: ProjectDiagram | null): UMLModel {
  if (!model || model.type !== 'AgentDiagram') return model;
  return normalizeAgentModel(normalizeAgentComponents(withStoredAgentComponents(model, diagram)));
}

/**
 * Read the agent components of a stored AgentDiagram (normalized, keyed by id). Used by the
 * agent components panel and the diagram bridge so both see exactly what the backend receives.
 */
export function getAgentComponents(diagram: ProjectDiagram | null | undefined): { [id: string]: UMLModelComponent } {
  return normalizeStoredAgentModel(diagram)?.components ?? {};
}

/**
 * The stored model of an AgentDiagram with every legacy component location (canvas elements,
 * `model.agentComponents`, diagram-level `agentComponents`) folded into `model.components`.
 */
export function normalizeStoredAgentModel(diagram: ProjectDiagram | null | undefined): UMLModel | undefined {
  if (!diagram || !isUMLModel(diagram.model)) return undefined;
  return normalizeAgentComponents(withStoredAgentComponents(diagram.model, diagram));
}

function withStoredAgentComponents(model: UMLModel, diagram?: ProjectDiagram | null): UMLModel {
  if (model.components || model.agentComponents) return model;
  const source = diagram === undefined ? getCurrentAgentDiagram() : diagram;
  if (!source) return model;
  if (isUMLModel(source.model) && source.model.components) {
    return { ...model, components: source.model.components };
  }
  const legacy = (source as LegacyAgentProjectDiagram).agentComponents;
  return legacy ? { ...model, agentComponents: legacy } : model;
}

function getCurrentAgentDiagram(): ProjectDiagram | null {
  const project = ProjectStorageRepository.getCurrentProject();
  return project ? getActiveDiagram(project, 'AgentDiagram') ?? null : null;
}

/**
 * @internal
 * Build the inner project payload for the V2 export envelope. Prefer
 * {@link buildProjectExportEnvelope} at call sites — this helper is exported
 * only so the envelope builder and its unit tests can reach it.
 */
export const buildExportableProjectPayload = (
  project: BesserProject,
  selectedDiagramTypes?: SupportedDiagramType[]
): ExportableProjectPayload => {
  const projectClone = structuredClone(project) as ExportableProjectPayload;
  projectClone.name = normalizeProjectName(projectClone.name || 'project');
  projectClone.description = userProjectDescription(projectClone.description);

  return filterProjectDiagrams(projectClone, selectedDiagramTypes);
};

/**
 * The backend reads v4 only: an unmigrated (read-only) v3 diagram stays in the
 * project file export but is left out of backend requests, named in a warning
 * toast. Mutates `payload` (a clone).
 */
export const dropUnmigratedDiagrams = (
  payload: Pick<BesserProject, 'id' | 'currentDiagramIndices'> & { diagrams: Record<string, ProjectDiagram[]> },
): void => {
  const leftOut: string[] = [];
  for (const [type, diagrams] of Object.entries(payload.diagrams)) {
    const kept = diagrams.filter((d) => !isV3UMLModel(d.model));
    if (kept.length === diagrams.length) continue;
    leftOut.push(...diagrams.filter((d) => !kept.includes(d)).map((d) => d.title || type));
    const key = type as SupportedDiagramType;
    const active = diagrams[payload.currentDiagramIndices[key] ?? 0];
    if (kept.length) payload.diagrams[type] = kept;
    else delete payload.diagrams[type];
    payload.currentDiagramIndices[key] = Math.max(0, kept.indexOf(active));
  }
  if (leftOut.length > 0) {
    toast.warning(i18n.t('export.toasts.unmigratedLeftOut', { titles: leftOut.join(', ') }), {
      toastId: `unmigrated-left-out-${payload.id}`,
    });
  }
};

/**
 * Build a project payload for backend API endpoints.
 * Sends full diagram arrays (not flattened) so the backend has all diagrams.
 * The backend uses currentDiagramIndices to pick the active diagram per type.
 *
 * A diagram that is left out because it could not be migrated is named in a
 * warning toast, so the user knows the result does not cover it.
 *
 * @param selectedDiagramTypes  Optional filter – only include these diagram types.
 */
export const buildProjectPayloadForBackend = (
  project: BesserProject,
  selectedDiagramTypes?: SupportedDiagramType[],
  options: { includeTrace?: boolean } = {},
): Record<string, unknown> => {
  const payload: ExportableProjectPayload & { trace?: TraceFile } = buildExportableProjectPayload(
    project,
    selectedDiagramTypes,
  );
  if (options.includeTrace) payload.trace = loadedTrace(project.id, payload, selectedDiagramTypes);

  const userDiagrams = payload.diagrams.UserDiagram;
  if (Array.isArray(userDiagrams)) {
    payload.diagrams.UserDiagram = userDiagrams.map((diagram) =>
      isUMLModel(diagram.model) ? { ...diagram, model: flattenUserDiagramForBackend(diagram.model) } : diagram,
    );
  }

  dropUnmigratedDiagrams(payload);

  const agentDiagrams = payload.diagrams.AgentDiagram;
  if (Array.isArray(agentDiagrams)) {
    payload.diagrams.AgentDiagram = agentDiagrams.map((diagram) =>
      isUMLModel(diagram.model) ? { ...diagram, model: prepareAgentModelForBackend(diagram.model, diagram) } : diagram,
    );
  }

  // Strip the WME lineage (`derivedFrom` per diagram, `elementLineage` per
  // project): it has no B-UML counterpart. The project-file export
  // (buildExportableProjectPayload) keeps it; only the backend request drops it.
  for (const diagrams of Object.values(payload.diagrams)) {
    for (const diagram of diagrams) {
      delete diagram.derivedFrom;
    }
  }
  delete payload.elementLineage;
  // The assistant conversation is kept for people (it goes to the repo with
  // the project file); generation does not read it.
  delete payload.assistantConversation;

  return payload;
};

/**
 * Canonical V2 project-export envelope. The shape is shared by:
 *   - "Export Project" JSON download (useExportProjectJSON)
 *   - Assistant-driven exports (WorkspaceShell)
 *   - GitHub deploy payload (useGitHubRepo) — backend writes it as diagrams.json
 *
 * Anything that needs the V2 envelope MUST go through buildProjectExportEnvelope
 * so the three sites stay in sync.
 */
export interface ProjectExportEnvelope {
  project: ExportableProjectPayload;
  exportedAt: string;
  /** Envelope format version ({@link PROJECT_EXPORT_VERSION}); not the project's `schemaVersion`. */
  version: string;
  /** BESSER version the backend reported; absent when it could not be reached. */
  besserVersion?: string;
  /** Webapp version that wrote the file. */
  editorVersion?: string;
  /**
   * Optional bundled personalization state. Lives in localStorage at runtime
   * (besser_agentConfigs, besser_userProfiles, besser_agentProfileMappings,
   * besser_agentBaseModels, besser_agentActiveConfig) — bundled here so an
   * imported project can restore the user's saved configurations and profile
   * mappings rather than landing with an empty Personalization tab.
   */
  agentConfigurations?: StoredAgentConfiguration[];
  userProfiles?: StoredUserProfile[];
  agentProfileMappings?: StoredAgentProfileConfigurationMapping[];
  activeAgentConfigurationId?: string | null;
  agentBaseModels?: Record<string, UMLModel>;
  /** The project trace, when the user exports the project with it. Kept apart from `project`. */
  trace?: TraceFile;
}

export interface BuildProjectExportEnvelopeOptions {
  /**
   * Bundle saved configurations / user profiles / mappings / base agent
   * models into the envelope. Default: ``true``. Set to ``false`` for paths
   * that publish the envelope to a third party (e.g. GitHub deploy) so user
   * profiles don't end up in a public repo.
   */
  includePersonalization?: boolean;
  /** Bundle the project trace (kept in IndexedDB, see `traceStore.ts`). Default: ``false``; the user opts in per
   *  export. An export of some diagram types bundles only the part of the trace about them. */
  includeTrace?: boolean;
}

/**
 * `besserVersion` / `editorVersion` for an exported JSON file, each omitted when unknown.
 * Call `loadBesserVersion()` first where the backend version should be included.
 */
export function versionMetadata(): { besserVersion?: string; editorVersion?: string } {
  const besserVersion = getCachedBesserVersion();
  return {
    ...(besserVersion ? { besserVersion } : {}),
    ...(EDITOR_VERSION ? { editorVersion: EDITOR_VERSION } : {}),
  };
}

/** Build a V2 project-export envelope (project + exportedAt + version). */
export function buildProjectExportEnvelope(
  project: BesserProject,
  diagramTypes?: SupportedDiagramType[],
  options: BuildProjectExportEnvelopeOptions = {},
): ProjectExportEnvelope {
  const includePersonalization = options.includePersonalization !== false;

  const envelope: ProjectExportEnvelope = {
    project: buildExportableProjectPayload(project, diagramTypes),
    exportedAt: new Date().toISOString(),
    version: PROJECT_EXPORT_VERSION,
    ...versionMetadata(),
  };

  if (options.includeTrace) envelope.trace = loadedTrace(project.id, envelope.project, diagramTypes);

  if (includePersonalization) {
    const agentConfigurations = LocalStorageRepository.getAgentConfigurations();
    const userProfiles = LocalStorageRepository.getUserProfiles();
    const agentProfileMappings = LocalStorageRepository.getAgentProfileConfigurationMappings();
    const activeAgentConfigurationId = LocalStorageRepository.getActiveAgentConfigurationId();
    const agentBaseModels = LocalStorageRepository.getAllAgentBaseModels();

    if (agentConfigurations.length > 0) envelope.agentConfigurations = agentConfigurations;
    if (userProfiles.length > 0) envelope.userProfiles = userProfiles;
    if (agentProfileMappings.length > 0) envelope.agentProfileMappings = agentProfileMappings;
    if (activeAgentConfigurationId) envelope.activeAgentConfigurationId = activeAgentConfigurationId;
    if (Object.keys(agentBaseModels).length > 0) envelope.agentBaseModels = agentBaseModels;
  }

  return envelope;
}

const fingerprint = (text: string): string => {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return `${text.length}:${(hash >>> 0).toString(16)}`;
};

/**
 * The envelope a GitHub push writes as `buml/diagrams.json`: no personalization, the BESSER version, and the
 * trace when the project records one and the user said yes to publishing the chat in the push dialog (the trace
 * holds every request, discarded chats' too; the other push paths show no choice). Without the assistant
 * conversation when the user left it out. While nothing else changed since the last push, `exportedAt` stays
 * the same, so a re-push changes no file.
 */
export async function buildGitHubExportEnvelope(project: BesserProject): Promise<ProjectExportEnvelope> {
  await loadBesserVersion();
  const publishChat = publishesAssistantConversation(project);
  const includeTrace =
    project.settings?.publishAssistantConversation === true
    && isTraceabilityEnabled(project)
    && (await loadProjectTrace(project.id)).operations.length > 0;
  const envelope = buildProjectExportEnvelope(project, undefined, { includePersonalization: false, includeTrace });
  if (!publishChat) delete envelope.project.assistantConversation;

  const content = fingerprint(JSON.stringify({ ...envelope, exportedAt: '' }));
  const last = readPushedExportStamp(project.id);
  if (last?.fingerprint === content) return { ...envelope, exportedAt: last.exportedAt };
  writePushedExportStamp(project.id, { fingerprint: content, exportedAt: envelope.exportedAt });
  return envelope;
}
