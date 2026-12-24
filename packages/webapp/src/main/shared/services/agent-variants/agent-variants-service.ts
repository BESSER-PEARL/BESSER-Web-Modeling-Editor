import { UMLDiagramType, normalizeAgentComponents, type UMLModel } from '@besser/wme';
import type { ProjectDiagram } from '../../types/project';
import { isUMLModel } from '../../types/project';
import { LocalStorageRepository } from '../storage/local-storage-repository';
import { normalizeUmlModelSnapshot } from '../storage/migrate-uml-v3-to-v4';
import { MODEL_GENERATORS, recordDiagramUpdate } from '../../traceability/traceStore';
import { ProjectStorageRepository } from '../storage/ProjectStorageRepository';

/**
 * A snapshot of a personalized agent diagram, produced when a user saves an
 * agent configuration against a specific user profile. Variants are persisted
 * inline on the agent diagram (`diagram.config.personalizedVariants`) — not in
 * a global localStorage key — so they travel with the project.
 */
export interface AgentModelVariantSnapshot {
  id: string;
  profileId: string;
  profileName: string;
  configurationId: string;
  configurationName: string;
  createdAt: string;
  model: UMLModel;
}

const PERSONALIZED_VARIANTS_FIELD = 'personalizedVariants';
const ACTIVE_VARIANT_ID_FIELD = 'activePersonalizedVariantId';

const isAgentVariantSnapshot = (entry: unknown): entry is AgentModelVariantSnapshot => {
  if (!entry || typeof entry !== 'object') return false;
  const candidate = entry as Partial<AgentModelVariantSnapshot>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.profileId === 'string' &&
    typeof candidate.profileName === 'string' &&
    typeof candidate.configurationId === 'string' &&
    typeof candidate.configurationName === 'string' &&
    typeof candidate.createdAt === 'string' &&
    isUMLModel(candidate.model) &&
    candidate.model.type === UMLDiagramType.AgentDiagram
  );
};

/** Read the personalized agent variants stored on a diagram. */
export const readAgentVariants = (
  diagram: ProjectDiagram | null | undefined,
): AgentModelVariantSnapshot[] => {
  const raw = (diagram?.config as Record<string, unknown> | undefined)?.[PERSONALIZED_VARIANTS_FIELD];
  if (!Array.isArray(raw)) return [];
  return raw.filter(isAgentVariantSnapshot);
};

/** Currently selected variant id on the diagram (null when no variant is active). */
export const getActiveAgentVariantId = (
  diagram: ProjectDiagram | null | undefined,
): string | null => {
  const raw = (diagram?.config as Record<string, unknown> | undefined)?.[ACTIVE_VARIANT_ID_FIELD];
  return typeof raw === 'string' && raw ? raw : null;
};

/**
 * Agent components that are not personalized: they are the same in the base agent and in every variant.
 * Intents (and their training sentences) are personalized (e.g. translated), so each model keeps its own.
 */
const SHARED_AGENT_COMPONENT_TYPES = new Set<string>([
  'AgentLLM', 'AgentRagElement', 'AgentTool', 'AgentSkill', 'AgentWorkspace', 'AgentGUI',
]);

/**
 * `target` with the shared agent components (LLMs, RAG databases, tools, skills, workspaces, GUIs) of
 * `source`, keeping `target`'s own intents. A variant is a snapshot taken when it was personalized, so a
 * component added afterwards (e.g. an LLM in the Agent Components page) only exists in the live model.
 */
export const withSharedAgentComponents = (target: UMLModel, source: UMLModel): UMLModel => {
  const normalizedTarget = normalizeAgentComponents(structuredClone(target)) as UMLModel & { components?: Record<string, any> };
  const normalizedSource = normalizeAgentComponents(structuredClone(source)) as UMLModel & { components?: Record<string, any> };
  const isShared = (component: any) => SHARED_AGENT_COMPONENT_TYPES.has(String(component?.type));
  const own = Object.entries(normalizedTarget.components ?? {}).filter(([, component]) => !isShared(component));
  const shared = Object.entries(normalizedSource.components ?? {}).filter(([, component]) => isShared(component));
  return { ...normalizedTarget, components: Object.fromEntries([...own, ...shared]) } as UMLModel;
};

export interface AgentModelsForGeneration {
  /** The un-personalized agent. */
  base: UMLModel;
  /** The personalized agent of each profile that was personalized, by profile name. */
  variantModelByProfileName: Map<string, UMLModel>;
}

/**
 * The agent models to generate or personalize from, as they are now in the editor.
 *
 * The diagram's live model is the open version: the base, or the active variant. Edits made there reach
 * the stored base or variant snapshot only when the user switches versions, so the open version is read
 * from the live model, the others from their snapshots. Every model gets the live shared components.
 */
export const resolveAgentModelsForGeneration = (
  diagram: ProjectDiagram | null | undefined,
): AgentModelsForGeneration | null => {
  if (!diagram || !isUMLModel(diagram.model) || diagram.model.type !== UMLDiagramType.AgentDiagram) return null;
  const live = diagram.model as UMLModel;
  const activeVariantId = getActiveAgentVariantId(diagram);
  // A base the old editor stored is v3 (project load lifts variants, not this key): lift it.
  const stored = normalizeUmlModelSnapshot(LocalStorageRepository.getAgentBaseModel(diagram.id));
  const storedBase = stored && isUMLModel(stored) && stored.type === UMLDiagramType.AgentDiagram ? (stored as UMLModel) : null;
  const base = withSharedAgentComponents(activeVariantId ? storedBase ?? live : live, live);
  const variantModelByProfileName = new Map<string, UMLModel>();
  for (const variant of readAgentVariants(diagram)) {
    variantModelByProfileName.set(
      variant.profileName,
      variant.id === activeVariantId ? structuredClone(live) : withSharedAgentComponents(variant.model, live),
    );
  }
  return { base, variantModelByProfileName };
};

/**
 * Replace any existing variant for the same user profile with the new one.
 * A user profile maps to exactly one agent variant — re-saving for the same
 * profile (even under a different configuration) supersedes the previous one.
 */
export const upsertVariantForProfile = (
  variants: AgentModelVariantSnapshot[],
  nextVariant: AgentModelVariantSnapshot,
): AgentModelVariantSnapshot[] => [
  ...variants.filter((variant) => variant.profileId !== nextVariant.profileId),
  nextVariant,
];

/** Pure transform: drop every variant tied to the given configuration id. */
export const pruneVariantsForConfiguration = (
  variants: AgentModelVariantSnapshot[],
  configurationId: string,
): AgentModelVariantSnapshot[] =>
  variants.filter((variant) => variant.configurationId !== configurationId);

/**
 * Strip every variant tied to a deleted configuration across all agent
 * diagrams in a project, persisting via {@link ProjectStorageRepository}.
 *
 * When the deleted configuration was the active variant on a diagram, the
 * active pointer is cleared and the diagram's base model is restored so the
 * editor doesn't keep rendering an orphaned personalized state.
 *
 * Returns true when at least one diagram was modified — callers typically
 * follow up with a Redux refresh + editor revision bump.
 */
export const removeConfigurationVariantsFromProject = (
  projectId: string,
  configurationId: string,
): boolean => {
  const project = ProjectStorageRepository.loadProject(projectId);
  if (!project) return false;

  const agentDiagrams = project.diagrams.AgentDiagram ?? [];
  let didTouchDiagram = false;

  agentDiagrams.forEach((agentDiagram, index) => {
    const variants = readAgentVariants(agentDiagram);
    const remainingVariants = pruneVariantsForConfiguration(variants, configurationId);
    if (remainingVariants.length === variants.length) return;

    const configRecord = (agentDiagram.config ?? {}) as Record<string, unknown>;
    const activeVariantId = getActiveAgentVariantId(agentDiagram);
    const activeVariantRemoved =
      !!activeVariantId && !remainingVariants.some((variant) => variant.id === activeVariantId);

    const nextConfig: Record<string, unknown> = {
      ...configRecord,
      [PERSONALIZED_VARIANTS_FIELD]: remainingVariants,
    };
    if (activeVariantRemoved) {
      nextConfig[ACTIVE_VARIANT_ID_FIELD] = null;
    }

    const baseModel = activeVariantRemoved
      ? LocalStorageRepository.getAgentBaseModel(agentDiagram.id)
      : null;

    const restored = {
      ...agentDiagram,
      ...(baseModel ? { model: structuredClone(baseModel) } : {}),
      config: nextConfig,
    };
    const success = ProjectStorageRepository.updateDiagram(project.id, 'AgentDiagram', restored, index);
    if (success) didTouchDiagram = true;
    // Restoring the base model is the personalization's doing, not an edit of the user's.
    if (success && baseModel) {
      recordDiagramUpdate(project, 'AgentDiagram', restored, agentDiagram.model, restored.model, {
        generator: MODEL_GENERATORS.agentVariant,
      });
    }
  });

  return didTouchDiagram;
};
