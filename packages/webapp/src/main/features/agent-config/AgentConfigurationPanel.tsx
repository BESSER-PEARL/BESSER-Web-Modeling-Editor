import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UMLDiagramType, diagramBridge } from '@besser/wme';
import {
  AgentRuntimeConfig,
  DEFAULT_AGENT_RUNTIME_CONFIG,
} from '../../shared/services/storage/local-storage-repository';
import { getActiveDiagram, isUMLModel } from '../../shared/types/project';
import { useProject } from '../../app/hooks/useProject';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { normalizeStoredPlatform } from './runtimeConfigKeys';
import { listAgentLLMElements } from './agentLlmModel';
import type { AgentLLMElement } from './agentLlmModel';
import { AgentRuntimePanel } from './AgentRuntimePanel';

// Re-exported: tests and other modules import the LLM helpers from the panel.
export {
  AGENT_LLM_PROVIDER_OPTIONS,
  addAgentLLMToModel,
  findAgentLLMEntry,
  normalizeAgentLLMElement,
  removeAgentLLMFromModel,
  updateAgentLLMInModel,
} from './agentLlmModel';
export type { AgentLLMElement, AgentLLMElementProvider } from './agentLlmModel';

/**
 * The Agent configuration page: the runtime settings of the active agent diagram.
 *
 * Personalization is no longer configured here: it is authored on the user profile
 * (UserDiagram) elements and aggregated at generation time.
 */
export const AgentConfigurationPanel: React.FC = () => {
  const { t } = useTranslation();
  const { currentProject } = useProject();
  const currentAgentDiagram = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : undefined;

  const currentAgentModel = useMemo(() => {
    const model = currentAgentDiagram?.model;
    return isUMLModel(model) && model.type === UMLDiagramType.AgentDiagram ? model : null;
  }, [currentAgentDiagram?.model]);

  // Bound to the active agent diagram's `config` block (`AgentDiagram.config`), the single
  // source of truth; re-derived whenever the project changes.
  const runtimeConfigInitial = useMemo<AgentRuntimeConfig>(() => {
    const cfg = (currentAgentDiagram?.config ?? {}) as Partial<AgentRuntimeConfig> & { llm?: { name?: string } };
    const llmName =
      typeof cfg.agentLlmName === 'string'
        ? cfg.agentLlmName
        : cfg.llm && typeof cfg.llm === 'object' && typeof cfg.llm.name === 'string'
          ? cfg.llm.name
          : '';
    return {
      ...normalizeStoredPlatform(cfg.agentPlatform, cfg.agentPlatformUseStreamlit, DEFAULT_AGENT_RUNTIME_CONFIG),
      intentRecognitionTechnology:
        cfg.intentRecognitionTechnology || DEFAULT_AGENT_RUNTIME_CONFIG.intentRecognitionTechnology,
      agentLlmProvider: cfg.agentLlmProvider ?? DEFAULT_AGENT_RUNTIME_CONFIG.agentLlmProvider,
      agentLlmModel: cfg.agentLlmModel ?? DEFAULT_AGENT_RUNTIME_CONFIG.agentLlmModel,
      agentCustomLlmModel: cfg.agentCustomLlmModel ?? DEFAULT_AGENT_RUNTIME_CONFIG.agentCustomLlmModel,
      agentLlmName: llmName,
    };
  }, [currentAgentDiagram]);

  const [agentRuntimeConfig, setAgentRuntimeConfig] = useState<AgentRuntimeConfig>(runtimeConfigInitial);
  useEffect(() => setAgentRuntimeConfig(runtimeConfigInitial), [runtimeConfigInitial]);

  // Keep the diagramBridge in sync so the editor popups can read the current platform.
  useEffect(() => {
    diagramBridge.setAgentPlatform(agentRuntimeConfig.agentPlatform);
  }, [agentRuntimeConfig.agentPlatform]);

  const updateAgentRuntimeConfig = useCallback(
    (patch: Partial<AgentRuntimeConfig>) => {
      setAgentRuntimeConfig((prev) => {
        const next: AgentRuntimeConfig = { ...prev, ...patch };
        if (currentProject) {
          // Read the latest config off the diagram so the other keys it holds (personalized
          // variants, the YAML form) are kept.
          const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
          const latestDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
          if (latestDiagram) {
            const agentIndex = latestProject.currentDiagramIndices?.AgentDiagram ?? 0;
            // Mirror the runtime LLM choice into the `llm` block the BAF generator template reads.
            ProjectStorageRepository.updateDiagram(
              currentProject.id,
              'AgentDiagram',
              {
                ...latestDiagram,
                config: {
                  ...((latestDiagram.config ?? {}) as Record<string, unknown>),
                  ...next,
                  llm: next.agentLlmName ? { name: next.agentLlmName } : {},
                },
              },
              agentIndex,
            );
          }
        }
        return next;
      });
    },
    [currentProject],
  );

  // Registered AgentLLM definitions: `AgentLLM` components (v4 `model.components`), plus legacy canvas nodes.
  const agentLLMElements = useMemo<AgentLLMElement[]>(
    () => listAgentLLMElements(currentAgentModel),
    [currentAgentModel],
  );

  return (
    <div className="relative flex h-full flex-col overflow-clip">
      <div className="shrink-0 border-b border-border px-4 pt-6 pb-4 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('agentConfig.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('agentConfig.subtitle')}</p>
        </div>
      </div>
      {!currentAgentModel ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          {t('agentConfig.noActiveDiagram')}
        </div>
      ) : (
        <AgentRuntimePanel
          currentProject={currentProject}
          agentRuntimeConfig={agentRuntimeConfig}
          updateAgentRuntimeConfig={updateAgentRuntimeConfig}
          agentLLMElements={agentLLMElements}
        />
      )}
    </div>
  );
};
