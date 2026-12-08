import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AGENT_LLM_PROVIDERS, UMLDiagramType, canonicalizeAgentLLMProvider, diagramBridge } from '@besser/wme';
import type { AgentLLMProviderType } from '@besser/wme';
import { useProject } from '../../app/hooks/useProject';
import { getActiveDiagram, isUMLModel } from '../../shared/types/project';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import {
  DEFAULT_AGENT_RUNTIME_CONFIG,
  type AgentRuntimeConfig,
} from '../../shared/services/storage/local-storage-repository';
import { normalizeStoredPlatform } from './runtimeConfigKeys';
import { listAgentLLMElements } from './agentLlmUtils';
import { normalizeStoredAgentModel } from '../../shared/utils/projectExportUtils';
import { AgentRuntimePanel } from './AgentRuntimePanel';

/** Provider on an AgentLLM definition. Canonical keys only — see canonicalizeAgentLLMProvider. */
export type AgentLLMElementProvider = AgentLLMProviderType;

/**
 * Flat UI view of an `AgentLLM` definition. Definitions live as off-canvas
 * `AgentLLM` components in the v4 `model.components` map (edited on the agent
 * Components page); legacy data-only `AgentLLM` canvas nodes are still listed.
 */
export type AgentLLMElement = {
  id: string;
  type: 'AgentLLM';
  name: string;
  provider: AgentLLMElementProvider;
  parameters: Record<string, unknown>;
  num_previous_messages: number;
  global_context: string | null;
};

// Display order is deliberately different from AGENT_LLM_PROVIDERS (hosted families
// first, local/self-hosted last). The Record type below is the completeness guard:
// adding a provider to the canonical list without a label here fails the build.
const AGENT_LLM_PROVIDER_LABELS: Record<AgentLLMProviderType, string> = {
  openai: 'OpenAI',
  mistral: 'Mistral AI',
  deepseek: 'DeepSeek',
  google: 'Google (Gemini)',
  meta: 'Meta (Llama)',
  anthropic: 'Anthropic (Claude)',
  qwen: 'Alibaba Qwen',
  xai: 'xAI (Grok)',
  groq: 'Groq',
  together: 'Together AI',
  openrouter: 'OpenRouter',
  huggingface: 'Hugging Face (local)',
  huggingface_api: 'Hugging Face API',
  replicate: 'Replicate',
  ollama: 'Ollama (local)',
};

const AGENT_LLM_PROVIDER_DISPLAY_ORDER: readonly AgentLLMProviderType[] = [
  'openai',
  'mistral',
  'deepseek',
  'google',
  'meta',
  'anthropic',
  'qwen',
  'xai',
  'groq',
  'together',
  'openrouter',
  'huggingface',
  'huggingface_api',
  'replicate',
  'ollama',
];

// Any canonical provider missing from the display order is appended so the
// dropdown can never silently drop a provider the library accepts.
export const AGENT_LLM_PROVIDER_OPTIONS: Array<{ value: AgentLLMElementProvider; label: string }> = [
  ...AGENT_LLM_PROVIDER_DISPLAY_ORDER,
  ...AGENT_LLM_PROVIDERS.filter((value) => !AGENT_LLM_PROVIDER_DISPLAY_ORDER.includes(value)),
].map((value) => ({ value, label: AGENT_LLM_PROVIDER_LABELS[value] }));

/**
 * Normalize an `AgentLLM` definition into the flat UI view, applying the
 * deserialize defaults (provider 'openai', parameters {}, 1 previous
 * message, empty global context). Accepts a v4 node (`{ id, type, data }`)
 * or a flat record carrying the properties inline (a component, a legacy v3
 * element or a node's `data` block).
 */
export const normalizeAgentLLMElement = (raw: any, fallbackId: string): AgentLLMElement => {
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : (raw ?? {});
  // Accepts legacy spellings and maps them onto the canonical key, so a config
  // saved before 'huggingface_api' existed is migrated rather than reset.
  const provider = canonicalizeAgentLLMProvider(typeof data.provider === 'string' ? data.provider : '');
  const parameters =
    data.parameters && typeof data.parameters === 'object' && !Array.isArray(data.parameters)
      ? (data.parameters as Record<string, unknown>)
      : {};
  const numPrev = typeof data.num_previous_messages === 'number' ? data.num_previous_messages : 1;
  const globalContext =
    data.global_context == null
      ? ''
      : typeof data.global_context === 'string'
        ? data.global_context
        : String(data.global_context);
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : fallbackId,
    type: 'AgentLLM',
    name: typeof data.name === 'string' ? data.name : '',
    provider,
    parameters,
    num_previous_messages: numPrev,
    global_context: globalContext,
  };
};

export const AgentConfigurationPanel: React.FC = () => {
  const { t } = useTranslation();
  const { currentProject } = useProject();
  const currentAgentDiagram = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : undefined;
  const currentAgentModel =
    isUMLModel(currentAgentDiagram?.model) && currentAgentDiagram.model.type === UMLDiagramType.AgentDiagram
      ? currentAgentDiagram.model
      : null;

  const runtimeConfigInitial = useMemo<AgentRuntimeConfig>(() => {
    const cfg = (currentAgentDiagram?.config ?? {}) as Partial<AgentRuntimeConfig> & { llm?: { name?: string } };
    const llmName =
      typeof cfg.agentLlmName === 'string'
        ? cfg.agentLlmName
        : cfg.llm && typeof cfg.llm.name === 'string'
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
  const [agentRuntimeConfig, setAgentRuntimeConfig] = useState(runtimeConfigInitial);
  useEffect(() => setAgentRuntimeConfig(runtimeConfigInitial), [runtimeConfigInitial]);
  useEffect(() => {
    diagramBridge.setAgentPlatform(agentRuntimeConfig.agentPlatform);
  }, [agentRuntimeConfig.agentPlatform]);

  // The runtime panel only reads the LLMs' ids and names; legacy component locations are folded in first.
  const agentLLMElements = useMemo(
    () => (currentAgentModel ? listAgentLLMElements(normalizeStoredAgentModel(currentAgentDiagram)) : []),
    [currentAgentModel, currentAgentDiagram],
  );

  const updateAgentRuntimeConfig = useCallback(
    (patch: Partial<AgentRuntimeConfig>) => {
      setAgentRuntimeConfig((previous) => {
        const next = { ...previous, ...patch };
        if (currentProject) {
          const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
          const latestDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
          if (latestDiagram) {
            const agentIndex = latestProject.currentDiagramIndices?.AgentDiagram ?? 0;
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
