import { UMLDiagramType, isV3Format } from '@besser/wme';
import type { UMLModel } from '@besser/wme';
import type { BesserProject } from '../../../shared/types/project';
import { getActiveDiagram, isUMLModel } from '../../../shared/types/project';
import { LocalStorageRepository } from '../../../shared/services/storage/local-storage-repository';
import { normalizeUmlModelSnapshot } from '../../../shared/services/storage/migrate-uml-v3-to-v4';
import { resolveAgentModelsForGeneration } from '../../../shared/services/agent-variants/agent-variants-service';
import { aggregateProfilePersonalization } from '../../../shared/utils/personalization-aggregation';
import {
  splitUserDiagramIntoProfiles,
  uniquifyNames,
  mergeSingletonBoxes,
  reinjectHiddenContainers,
} from '../../../shared/utils/user-profile-graph';

export interface PersonalizationMappingEntry {
  name: string;
  configuration: Record<string, unknown>;
  user_profile: Record<string, unknown>;
  agent_model: Record<string, unknown>;
}

/**
 * A stored snapshot (variant, base model, saved profile) may predate the v4
 * migration: lift it rather than drop it or post v3 to the v4 backend.
 */
const asV4 = (model: unknown): unknown => {
  if (!model || !isV3Format(model, { projectModel: true })) return model;
  try {
    return normalizeUmlModelSnapshot(model);
  } catch {
    return model;
  }
};

/** True when a project profile contains an authored personalization spec. */
export const hasPersonalizationVariants = (project: BesserProject | null | undefined): boolean => {
  if (!project) return false;
  return (project.diagrams?.UserDiagram ?? []).some(
    (diagram) =>
      isUMLModel(diagram.model) &&
      diagram.model.type === UMLDiagramType.UserDiagram &&
      splitUserDiagramIntoProfiles(diagram.model).some(
        (profile) => aggregateProfilePersonalization(profile.model).specs.length > 0,
      ),
  );
};

/**
 * Build the personalizationMapping payload the backend's agent generator and
 * deployment flow consume. Mirrors the builder in the generation menu
 * (`useGeneratorExecution`): personalization lives on each UserDiagram profile,
 * `aggregateProfilePersonalization` collapses its per-element specs into the
 * flat `configuration`, and every profile layers onto the same base agent model.
 */
export const buildPersonalizationMapping = (
  project: BesserProject | null | undefined,
): PersonalizationMappingEntry[] => {
  if (!project) return [];

  const agentDiagram = getActiveDiagram(project, 'AgentDiagram');
  // The base and each profile's stored personalized variant (the Personalize button saves them in
  // diagram.config.personalizedVariants), as they are now: the open version comes from the live model,
  // and every model gets the live agent components. Mirrors useGeneratorExecution.
  const resolvedModels = resolveAgentModelsForGeneration(agentDiagram);
  if (!resolvedModels) return [];
  const baseAgentModel = resolvedModels.base;
  const variantModelByProfileName = resolvedModels.variantModelByProfileName;

  // Collect every UserDiagram model (stored profile snapshots + project tabs),
  // then split each into its constituent profiles (a UserDiagram tab may now
  // hold several `User` elements). Each profile becomes one mapping entry.
  const localProfiles = LocalStorageRepository.getUserProfiles();
  const userModels: UMLModel[] = [];
  for (const profile of localProfiles) {
    const model = asV4(profile.model);
    if (model && isUMLModel(model) && model.type === UMLDiagramType.UserDiagram) {
      userModels.push(model as UMLModel);
    }
  }
  for (const diagram of project.diagrams?.UserDiagram ?? []) {
    if (isUMLModel(diagram.model) && diagram.model.type === UMLDiagramType.UserDiagram) {
      userModels.push(diagram.model as UMLModel);
    }
  }

  const entries = userModels.flatMap((model) =>
    splitUserDiagramIntoProfiles(model).map((profile) => {
      // Fuse the `single`-cardinality granular chips (age+nationality → one
      // Personal_Information) so the shipped user_profile matches the metamodel.
      // Then re-insert hidden grouping containers (Competence, Accessibility) so
      // the backend receives the expected nesting depth.
      const merged = reinjectHiddenContainers(mergeSingletonBoxes(profile.model));
      // Use the stored personalized variant if the Personalize button was run for
      // this profile; fall back to the base model. Mirrors useGeneratorExecution.
      const variantModel = variantModelByProfileName.get(profile.name) ?? baseAgentModel;
      return {
        name: profile.name,
        configuration: aggregateProfilePersonalization(merged).configuration as Record<string, unknown>,
        user_profile: structuredClone(merged) as unknown as Record<string, unknown>,
        agent_model: structuredClone(variantModel) as unknown as Record<string, unknown>,
      };
    }),
  );

  return uniquifyNames(entries);
};
