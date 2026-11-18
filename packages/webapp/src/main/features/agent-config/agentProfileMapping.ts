/* User-profile mapping: recommendation payloads, profiles from the project, initial panel state. */
import { UMLDiagramType, UMLModel } from '@besser/wme';
import { LocalStorageRepository } from '../../shared/services/storage/local-storage-repository';
import type { StoredUserProfile } from '../../shared/services/storage/local-storage-types';
import type { AgentConfigurationPayload } from '../../shared/types/agent-config';
import { isUMLModel, getActiveDiagram } from '../../shared/types/project';
import type { ProjectDiagram } from '../../shared/types/project';
import { useProject } from '../../app/hooks/useProject';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import {
  getActiveAgentVariantId,
  readAgentVariants,
} from '../../shared/services/agent-variants/agent-variants-service';
import {
  MappingMatchedRule,
  MappingRecommendationSignals,
  createDefaultConfig,
  normalizeAgentConfiguration,
  cloneModel,
} from './agentConfigModel';

export const toMappingMatchedRules = (raw: unknown): MappingMatchedRule[] => {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      id: typeof entry.id === 'string' ? entry.id : undefined,
      label: typeof entry.label === 'string' ? entry.label : undefined,
      summary: typeof entry.summary === 'string' ? entry.summary : undefined,
      priority: typeof entry.priority === 'number' ? entry.priority : undefined,
      evidence: Array.isArray(entry.evidence)
        ? entry.evidence.filter((value): value is string => typeof value === 'string')
        : undefined,
    }));
};

export const toMappingRecommendationSignals = (raw: unknown): MappingRecommendationSignals | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const value = raw as Record<string, unknown>;

  return {
    age: typeof value.age === 'number' ? value.age : null,
    detectedLanguages: Array.isArray(value.detectedLanguages)
      ? value.detectedLanguages.filter((language): language is string => typeof language === 'string')
      : [],
    isMultilingual: Boolean(value.isMultilingual),
  };
};

export const buildUserProfilesFromProjectTabs = (
  project: ReturnType<typeof useProject>['currentProject'],
): StoredUserProfile[] => {
  if (!project) {
    return [];
  }

  return project.diagrams.UserDiagram.filter(
    (diagram) => isUMLModel(diagram.model) && diagram.model.type === UMLDiagramType.UserDiagram,
  ).map((diagram) => ({
    id: diagram.id,
    name: diagram.title,
    savedAt: diagram.lastUpdate,
    model: cloneModel(diagram.model as UMLModel),
  }));
};

export const updateActiveAgentDiagramConfig = (
  project: NonNullable<ReturnType<typeof useProject>['currentProject']>,
  nextConfig: Record<string, unknown>,
): void => {
  const latestProject = ProjectStorageRepository.loadProject(project.id) || project;
  const latestAgentDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
  if (!latestAgentDiagram) {
    return;
  }

  const previousConfig = (latestAgentDiagram.config ?? {}) as Record<string, unknown>;
  const mergedConfig: Record<string, unknown> = { ...nextConfig };
  if (!('personalizedVariants' in nextConfig) && 'personalizedVariants' in previousConfig) {
    mergedConfig.personalizedVariants = previousConfig.personalizedVariants;
  }
  if (!('activePersonalizedVariantId' in nextConfig) && 'activePersonalizedVariantId' in previousConfig) {
    mergedConfig.activePersonalizedVariantId = previousConfig.activePersonalizedVariantId;
  }

  ProjectStorageRepository.updateDiagram(project.id, 'AgentDiagram', {
    ...latestAgentDiagram,
    config: mergedConfig,
  });
};

export const resolveProfileNameFromVariant = (
  agentDiagram: ProjectDiagram | null | undefined,
  availableProfiles: StoredUserProfile[],
): string => {
  const activeVariantId = getActiveAgentVariantId(agentDiagram);
  if (!activeVariantId) {
    return '';
  }

  const activeVariant = readAgentVariants(agentDiagram).find((entry) => entry.id === activeVariantId);
  if (!activeVariant) {
    return '';
  }

  return availableProfiles.some((profile) => profile.name === activeVariant.profileName)
    ? activeVariant.profileName
    : '';
};

export const resolveProfileNameFromMapping = (
  configurationId: string,
  availableProfiles: StoredUserProfile[],
): string => {
  if (!configurationId) {
    return '';
  }

  const mapping = LocalStorageRepository.getAgentProfileConfigurationMappings().find(
    (entry) => entry.agentConfigurationId === configurationId,
  );

  if (!mapping) {
    return '';
  }

  return availableProfiles.some((profile) => profile.name === mapping.userProfileName) ? mapping.userProfileName : '';
};

export const loadInitialState = () => {
  const savedConfigurations = LocalStorageRepository.getAgentConfigurations();

  if (savedConfigurations.length > 0) {
    const activeId = LocalStorageRepository.getActiveAgentConfigurationId();
    const active = activeId ? savedConfigurations.find((entry) => entry.id === activeId) : null;

    if (active) {
      return {
        config: normalizeAgentConfiguration(active.config),
        activeId: active.id,
        activeName: active.name,
        savedConfigs: savedConfigurations,
      };
    }

    return {
      config: createDefaultConfig(),
      activeId: null,
      activeName: '',
      savedConfigs: savedConfigurations,
    };
  }

  try {
    const stored = LocalStorageRepository.getLegacyAgentConfig();
    if (stored) {
      const legacyConfig = JSON.parse(stored) as Partial<AgentConfigurationPayload>;
      return {
        config: normalizeAgentConfiguration(legacyConfig),
        activeId: null,
        activeName: '',
        savedConfigs: [],
      };
    }
  } catch {
    // Ignore corrupted legacy data
  }

  return {
    config: createDefaultConfig(),
    activeId: null,
    activeName: '',
    savedConfigs: [],
  };
};
