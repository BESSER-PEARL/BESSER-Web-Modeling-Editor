import { UMLDiagramType } from '@besser/wme';
import { getActiveDiagram, type BesserProject } from '../../shared/types/project';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import {
  DEFAULT_AGENT_RUNTIME_CONFIG,
  normalizeAgentRuntimeConfig,
  type AgentRuntimeConfig,
} from '../../shared/services/storage/local-storage-repository';

/**
 * The runtime config the agent simulation starts with, read from the project as
 * it is in storage. `agentConfig` and `agentPlatform` are what the validation
 * analytics report; `config` is what is sent to validate and start the agent.
 */
export const buildFreshSimulationConfig = (currentProject: BesserProject | null | undefined) => {
  // Read diagram config from fresh storage so that fields written directly to
  // localStorage (e.g. default_llm_name via writeConfig) are not missed by the
  // Redux state, which may not yet reflect those writes.
  const freshProject = currentProject?.id
    ? (ProjectStorageRepository.loadProject(currentProject.id) ?? currentProject)
    : currentProject;
  const freshAgentDiagram = freshProject ? getActiveDiagram(freshProject, UMLDiagramType.AgentDiagram) : undefined;
  const freshDiagramConfig = freshAgentDiagram?.config ?? null;
  const asString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
  const freshLlmBlock =
    freshDiagramConfig && typeof freshDiagramConfig.llm === 'object' && freshDiagramConfig.llm !== null
      ? (freshDiagramConfig.llm as Record<string, unknown>)
      : null;
  const freshAgentConfig = freshDiagramConfig
    ? normalizeAgentRuntimeConfig({
        agentPlatform: asString(freshDiagramConfig.agentPlatform),
        agentPlatformUseStreamlit:
          typeof freshDiagramConfig.agentPlatformUseStreamlit === 'boolean'
            ? freshDiagramConfig.agentPlatformUseStreamlit
            : undefined,
        intentRecognitionTechnology: asString(freshDiagramConfig.intentRecognitionTechnology) as
          | AgentRuntimeConfig['intentRecognitionTechnology']
          | undefined,
        agentLlmProvider: asString(freshLlmBlock?.provider) as AgentRuntimeConfig['agentLlmProvider'] | undefined,
        agentLlmModel: asString(freshLlmBlock?.model),
        agentCustomLlmModel: undefined,
        agentLlmName: asString(freshDiagramConfig.agentLlmName) ?? asString(freshLlmBlock?.name),
      })
    : { ...DEFAULT_AGENT_RUNTIME_CONFIG };
  const freshResolvedOpenAiModel =
    freshAgentConfig.agentLlmModel === 'other'
      ? freshAgentConfig.agentCustomLlmModel.trim()
      : freshAgentConfig.agentLlmModel;
  const freshResolvedAgentPlatform =
    freshAgentConfig.agentPlatform === 'websocket' && freshAgentConfig.agentPlatformUseStreamlit
      ? 'streamlit'
      : freshAgentConfig.agentPlatform;
  const freshDefaultLlmName = asString(freshDiagramConfig?.default_llm_name) || undefined;
  const freshConfig: Record<string, unknown> = {
    agentPlatform: freshResolvedAgentPlatform,
    intentRecognitionTechnology: freshAgentConfig.intentRecognitionTechnology,
    ...(freshDefaultLlmName ? { default_llm_name: freshDefaultLlmName } : {}),
    ...(freshAgentConfig.agentLlmName
      ? { llm: { name: freshAgentConfig.agentLlmName } }
      : freshAgentConfig.agentLlmProvider
        ? {
            llm: {
              provider: freshAgentConfig.agentLlmProvider,
              ...(freshResolvedOpenAiModel ? { model: freshResolvedOpenAiModel } : {}),
            },
          }
        : {}),
  };
  return {
    config: freshConfig,
    agentPlatform: freshResolvedAgentPlatform,
    intentRecognitionTechnology: freshAgentConfig.intentRecognitionTechnology,
    agentLlmProvider: freshAgentConfig.agentLlmProvider,
  };
};
