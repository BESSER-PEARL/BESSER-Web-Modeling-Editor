import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UMLDiagramType, UMLModel, diagramBridge } from '@besser/wme';
import { toast } from 'react-toastify';
import { reportError } from '../../shared/services/errors/reportError';
import { elapsedMs, track, trackFailure } from '../../shared/services/analytics/events';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { ApiError } from '../../shared/api/api-client';
import { transformAgentModelJson } from '../../shared/api/conversion';
import { keepRuntimeConfig, normalizeStoredPlatform } from './runtimeConfigKeys';
import { recommendAgentConfigLlm, recommendAgentConfigMapping } from '../../shared/api/generation';
import { useAppDispatch } from '../../app/store/hooks';
import { bumpEditorRevision, refreshProjectStateThunk, updateDiagramModelThunk } from '../../app/store/workspaceSlice';
import {
  LocalStorageRepository,
  AgentRuntimeConfig,
  DEFAULT_AGENT_RUNTIME_CONFIG,
} from '../../shared/services/storage/local-storage-repository';
import type { StoredAgentConfiguration, StoredUserProfile } from '../../shared/services/storage/local-storage-types';
import type {
  AgentConfigurationPayload,
  AgentLLMConfiguration,
  AgentLLMNameConfiguration,
  AgentLLMProvider,
  AgentLanguageComplexity,
  AgentSentenceLength,
  IntentRecognitionTechnology,
  InterfaceStyleSetting,
  VoiceStyleSetting,
} from '../../shared/types/agent-config';
import { isUMLModel, getActiveDiagram } from '../../shared/types/project';
import { useProject } from '../../app/hooks/useProject';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import { useGitHubAuth } from '../../shared/hooks/useGitHubAuth';
import {
  type AgentModelVariantSnapshot,
  readAgentVariants,
  removeConfigurationVariantsFromProject,
  upsertVariantForProfile,
} from '../../shared/services/agent-variants/agent-variants-service';
import { resolveDefaultLlm as resolveDefaultLlmForModel } from './agentLlmUtils';
import { AgentRuntimePanel } from './AgentRuntimePanel';
import { OptionSelect } from './runtime/runtimeFields';
import {
  AgentTransformationConfig,
  MappingMatchedRule,
  MappingRecommendationSignals,
  SHOW_WIP_AGENT_CONFIG_FIELDS,
  baseTextModality,
  speechEnabledModality,
  agentConfigProperties,
  createDefaultConfig,
  normalizeAgentLanguage,
  normalizeModalityList,
  normalizeAgentConfiguration,
  buildSparseGenerationConfig,
  buildStructuredExport,
  flattenStructuredConfig,
  cloneModel,
} from './agentConfigModel';
import { listAgentLLMElements } from './agentLlmModel';
import {
  toMappingMatchedRules,
  toMappingRecommendationSignals,
  buildUserProfilesFromProjectTabs,
  updateActiveAgentDiagramConfig,
  resolveProfileNameFromVariant,
  resolveProfileNameFromMapping,
  loadInitialState,
} from './agentProfileMapping';

import {
  addAgentLLMToModel,
  findAgentLLMEntry,
  removeAgentLLMFromModel,
  updateAgentLLMInModel,
  type AgentLLMElement,
} from './agentLlmModel';
import { UserProfileMappingCard } from './UserProfileMappingCard';
import { PresentationSection } from './PresentationSection';
import { SavedConfigurationCards } from './SavedConfigurationCards';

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

const knownLLMModels = ['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'mistral-7b', 'falcon-40b', 'llama-3-8b', 'bloom-176b'];

export const AgentConfigurationPanel: React.FC = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const { githubSession } = useGitHubAuth();

  const [initialLoad] = useState(loadInitialState);
  const initialConfig = initialLoad.config;
  const initialSavedConfigs = initialLoad.savedConfigs;
  const initialLLMProvider: AgentLLMProvider = 'provider' in initialConfig.llm ? initialConfig.llm.provider : '';
  const initialLLMModelValue = 'provider' in initialConfig.llm ? initialConfig.llm.model : '';
  const useCustomModelInitially = Boolean(
    initialLLMProvider && initialLLMModelValue && !knownLLMModels.includes(initialLLMModelValue),
  );

  const [savedConfigs, setSavedConfigs] = useState<StoredAgentConfiguration[]>(initialSavedConfigs);
  const [selectedConfigId, setSelectedConfigId] = useState<string>(initialLoad.activeId || '');
  const [activeConfigId, setActiveConfigId] = useState<string | null>(initialLoad.activeId);
  const [activeConfigName, setActiveConfigName] = useState<string>(initialLoad.activeName || '');
  const [configurationName, setConfigurationName] = useState<string>(
    initialLoad.activeName || t('agentConfig.save.defaultName'),
  );

  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState(() => t('agentConfig.loading.preparing'));
  const [mappingMatchedRules, setMappingMatchedRules] = useState<MappingMatchedRule[]>([]);
  const [mappingSignals, setMappingSignals] = useState<MappingRecommendationSignals | null>(null);

  const [userProfiles, setUserProfiles] = useState<StoredUserProfile[]>([]);
  const [selectedUserProfileName, setSelectedUserProfileName] = useState<string>(initialConfig.userProfileName || '');

  const [agentLanguage, setAgentLanguage] = useState(initialConfig.agentLanguage);
  const [inputModalities, setInputModalities] = useState<string[]>([...initialConfig.inputModalities]);
  const [outputModalities, setOutputModalities] = useState<string[]>([...initialConfig.outputModalities]);
  const [agentPlatform, setAgentPlatform] = useState(initialConfig.agentPlatform);
  const [responseTiming, setResponseTiming] = useState(initialConfig.responseTiming);
  const [agentStyle, setAgentStyle] = useState(initialConfig.agentStyle);
  const [llmProvider, setLlmProvider] = useState<AgentLLMProvider>(initialLLMProvider);
  const [llmModel, setLlmModel] = useState(useCustomModelInitially ? 'other' : initialLLMModelValue);
  const [customModel, setCustomModel] = useState(useCustomModelInitially ? initialLLMModelValue : '');
  const [languageComplexity, setLanguageComplexity] = useState<AgentLanguageComplexity>(
    initialConfig.languageComplexity,
  );
  const [sentenceLength, setSentenceLength] = useState<AgentSentenceLength>(initialConfig.sentenceLength);
  const [interfaceStyle, setInterfaceStyle] = useState<InterfaceStyleSetting>({ ...initialConfig.interfaceStyle });
  const [sizeText, setSizeText] = useState<string>(() => String(initialConfig.interfaceStyle.size));
  const [lineSpacingText, setLineSpacingText] = useState<string>(() =>
    String(initialConfig.interfaceStyle.lineSpacing),
  );
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyleSetting>({ ...initialConfig.voiceStyle });
  const [avatarData, setAvatarData] = useState<string | null>(initialConfig.avatar || null);
  const [useAbbreviations, setUseAbbreviations] = useState<boolean>(initialConfig.useAbbreviations);
  const [adaptContentToUserProfile, setAdaptContentToUserProfile] = useState<boolean>(
    initialConfig.adaptContentToUserProfile,
  );
  const [intentRecognitionTechnology, setIntentRecognitionTechnology] = useState<IntentRecognitionTechnology>(
    initialConfig.intentRecognitionTechnology,
  );
  const [activeCustomizationSection, setActiveCustomizationSection] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'runtime' | 'personalization'>('runtime');

  // Keep the size text mirror in sync when interfaceStyle.size is changed by something
  // other than user typing (config load, reset, propose). Only overwrite the user's in-progress
  // text when the canonical numeric value diverges from what they typed — otherwise typing
  // "0" or clearing the field would snap back and prevent further editing.
  useEffect(() => {
    const parsed = Number(sizeText);
    if (sizeText !== '' && !Number.isNaN(parsed) && parsed === interfaceStyle.size) return;
    setSizeText(String(interfaceStyle.size));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interfaceStyle.size]);

  useEffect(() => {
    const parsed = Number(lineSpacingText);
    if (lineSpacingText !== '' && !Number.isNaN(parsed) && parsed === interfaceStyle.lineSpacing) return;
    setLineSpacingText(String(interfaceStyle.lineSpacing));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interfaceStyle.lineSpacing]);

  const selectedConfig = savedConfigs.find((entry) => entry.id === selectedConfigId) || null;

  const currentAgentDiagram = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : undefined;
  const currentUserDiagram = currentProject ? getActiveDiagram(currentProject, 'UserDiagram') : undefined;

  // Agent Runtime config — bound to the active agent diagram's `config` block
  // (`AgentDiagram.config`), NOT to a global localStorage key. Single source of
  // truth: the diagram. We re-derive from the project whenever it changes.
  const runtimeConfigInitial = useMemo<AgentRuntimeConfig>(() => {
    const activeAgent = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : null;
    const cfg = (activeAgent?.config ?? {}) as Partial<AgentRuntimeConfig> & { llm?: { name?: string } };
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
  }, [currentProject]);

  const [agentRuntimeConfig, setAgentRuntimeConfig] = useState<AgentRuntimeConfig>(runtimeConfigInitial);

  // Re-sync local runtime state when the active agent diagram changes.
  useEffect(() => {
    setAgentRuntimeConfig(runtimeConfigInitial);
  }, [runtimeConfigInitial]);

  // Keep the diagramBridge in sync so the editor popups can read the current platform.
  useEffect(() => {
    diagramBridge.setAgentPlatform(agentRuntimeConfig.agentPlatform);
  }, [agentRuntimeConfig.agentPlatform]);

  // Default LLM name — persisted on the active agent diagram's `config` block
  // under the snake_case key `default_llm_name` so the BAF backend can read it
  // directly. Mirrors `agentLlmName` in lifecycle but is a separate field with
  // its own snake_case wire shape.
  const defaultLlmNameInitial = useMemo<string | undefined>(() => {
    const activeAgent = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : null;
    const cfg = (activeAgent?.config ?? {}) as Record<string, unknown>;
    const raw = cfg.default_llm_name;
    return typeof raw === 'string' && raw ? raw : undefined;
  }, [currentProject]);

  const [defaultLlmName, setDefaultLlmName] = useState<string | undefined>(defaultLlmNameInitial);

  useEffect(() => {
    setDefaultLlmName(defaultLlmNameInitial);
  }, [defaultLlmNameInitial]);

  const persistDefaultLlmName = useCallback(
    (next: string | undefined) => {
      if (!currentProject) return;
      const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
      const latestAgentDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
      const latestConfig = (latestAgentDiagram?.config ?? {}) as Record<string, unknown>;
      const merged: Record<string, unknown> = { ...latestConfig };
      if (next) {
        merged.default_llm_name = next;
      } else {
        delete merged.default_llm_name;
      }
      updateActiveAgentDiagramConfig(currentProject, merged);
    },
    [currentProject],
  );

  // Must write BEFORE the model so updateDiagramModelThunk's snapshot picks up the new agentLlmName.
  const persistAgentLlmName = useCallback(
    (next: string) => {
      if (!currentProject) return;
      const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
      const latestAgentDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
      const latestConfig = (latestAgentDiagram?.config ?? {}) as Record<string, unknown>;
      const llmBlock = next ? { name: next } : {};
      updateActiveAgentDiagramConfig(currentProject, {
        ...latestConfig,
        agentLlmName: next,
        llm: llmBlock,
      });
      setAgentRuntimeConfig((prev) => ({ ...prev, agentLlmName: next }));
    },
    [currentProject],
  );

  const updateDefaultLlmName = useCallback(
    (next: string | undefined) => {
      setDefaultLlmName(next);
      persistDefaultLlmName(next);
    },
    [persistDefaultLlmName],
  );

  // Resolve the default LLM that satisfies the invariant
  // "if the list has any LLMs, the default points to one of them; if there
  // is exactly one LLM it must be that one." Pass the model that already
  // reflects the latest CRUD operation.
  const resolveDefaultLlm = useCallback(
    (model: UMLModel, currentDefault: string | undefined): string | undefined =>
      resolveDefaultLlmForModel(model, currentDefault),
    [],
  );

  const [expandedLlmId, setExpandedLlmId] = useState<string | null>(null);

  const handleToggleExpandedLlm = useCallback((id: string) => {
    setExpandedLlmId((prev) => (prev === id ? null : id));
  }, []);

  const updateAgentRuntimeConfig = useCallback(
    (patch: Partial<AgentRuntimeConfig>) => {
      setAgentRuntimeConfig((prev) => {
        const next: AgentRuntimeConfig = { ...prev, ...patch };
        if (currentProject) {
          // Read latest config off the diagram so we don't overwrite
          // personalization fields (personalizedVariants /
          // activePersonalizedVariantId, plus any AgentConfigurationPayload
          // fields the personalization flow writes here). The existing
          // updateActiveAgentDiagramConfig helper only auto-merges the two
          // personalization keys, so we explicitly merge the rest ourselves.
          const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
          const latestAgentDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
          const latestConfig = (latestAgentDiagram?.config ?? {}) as Record<string, unknown>;
          // Mirror the runtime LLM choice into the `llm` block consumed by the
          // BAF generator template (`config['llm']['name']`).
          const llmBlock = next.agentLlmName ? { name: next.agentLlmName } : {};
          updateActiveAgentDiagramConfig(currentProject, {
            ...latestConfig,
            ...next,
            llm: llmBlock,
          });
        }
        return next;
      });
    },
    [currentProject],
  );

  const currentAgentModel = useMemo(() => {
    const model = currentAgentDiagram?.model;
    if (isUMLModel(model) && model.type === UMLDiagramType.AgentDiagram) {
      return model;
    }
    return null;
  }, [currentAgentDiagram?.model]);

  const currentUserModel = useMemo(() => {
    const model = currentUserDiagram?.model;
    if (isUMLModel(model) && model.type === UMLDiagramType.UserDiagram) {
      return model;
    }
    return null;
  }, [currentUserDiagram?.model]);

  // Registered AgentLLM definitions — `AgentLLM` components (v4
  // `model.components`), plus legacy canvas nodes.
  const agentLLMElements = useMemo<AgentLLMElement[]>(
    () => listAgentLLMElements(currentAgentModel),
    [currentAgentModel],
  );

  const persistAgentModel = useCallback(
    async (nextModel: UMLModel) => {
      try {
        await dispatch(updateDiagramModelThunk({ model: nextModel })).unwrap();
        dispatch(bumpEditorRevision());
      } catch (err) {
        console.error('Failed to persist agent diagram update', err);
        reportError(t('agentConfig.toasts.persistFailed'), { error: err });
      }
    },
    [dispatch, t],
  );

  const handleAddAgentLLM = useCallback(() => {
    if (!currentAgentModel) {
      reportError(t('agentConfig.toasts.noActiveDiagram'));
      return;
    }
    const { nextModel, id: newId } = addAgentLLMToModel(currentAgentModel);
    setExpandedLlmId(newId);
    // Write `default_llm_name` to the diagram config BEFORE persisting the
    // model. updateDiagramModelThunk's body snapshots state.project at call
    // time and its fulfilled action replaces the diagram with that snapshot,
    // which would otherwise wipe a default written afterwards. Doing the
    // config write first lets the thunk's snapshot include the new default.
    const resolved = resolveDefaultLlm(nextModel, defaultLlmName);
    if (resolved !== defaultLlmName) {
      updateDefaultLlmName(resolved);
    }
    persistAgentModel(nextModel);
  }, [currentAgentModel, persistAgentModel, defaultLlmName, resolveDefaultLlm, updateDefaultLlmName, t]);

  const handleUpdateAgentLLM = useCallback(
    (id: string, patch: Partial<AgentLLMElement>) => {
      if (!currentAgentModel) return;
      const result = updateAgentLLMInModel(currentAgentModel, id, patch);
      if (!result) return;
      const { nextModel, previousName, newName, isRename } = result;
      const renamedDefault = isRename && defaultLlmName === previousName ? newName || undefined : defaultLlmName;
      const resolved = resolveDefaultLlm(nextModel, renamedDefault);
      if (resolved !== defaultLlmName) {
        updateDefaultLlmName(resolved);
      }
      if (isRename && previousName && agentRuntimeConfig.agentLlmName === previousName) {
        persistAgentLlmName(newName);
      }
      persistAgentModel(nextModel);
    },
    [
      currentAgentModel,
      persistAgentModel,
      defaultLlmName,
      resolveDefaultLlm,
      updateDefaultLlmName,
      agentRuntimeConfig.agentLlmName,
      persistAgentLlmName,
    ],
  );

  const handleRemoveAgentLLM = useCallback(
    (id: string) => {
      if (!currentAgentModel) return;
      const result = removeAgentLLMFromModel(currentAgentModel, id);
      if (!result) return;
      const { nextModel, removedName } = result;
      setExpandedLlmId((prev) => (prev === id ? null : prev));
      const resolved = resolveDefaultLlm(nextModel, defaultLlmName);
      if (resolved !== defaultLlmName) {
        updateDefaultLlmName(resolved);
      }
      if (removedName && agentRuntimeConfig.agentLlmName === removedName) {
        persistAgentLlmName('');
      }
      persistAgentModel(nextModel);
    },
    [
      currentAgentModel,
      persistAgentModel,
      defaultLlmName,
      resolveDefaultLlm,
      updateDefaultLlmName,
      agentRuntimeConfig.agentLlmName,
      persistAgentLlmName,
    ],
  );

  const handleSetDefaultLlm = useCallback(
    (id: string) => {
      if (!currentAgentModel) return;
      const entry = findAgentLLMEntry(currentAgentModel, id);
      if (!entry) return;
      const name = entry.element.name;
      if (!name) {
        reportError(t('agentConfig.toasts.nameBeforeDefault'));
        return;
      }
      updateDefaultLlmName(name);
    },
    [currentAgentModel, updateDefaultLlmName, t],
  );

  const tabUserProfiles = useMemo(() => buildUserProfilesFromProjectTabs(currentProject), [currentProject]);

  const refreshUserProfiles = useCallback(() => {
    setUserProfiles(tabUserProfiles);
    setSelectedUserProfileName((currentName) => {
      if (!currentName) {
        return '';
      }
      return tabUserProfiles.some((profile) => profile.name === currentName) ? currentName : '';
    });
  }, [tabUserProfiles]);

  const refreshSavedConfigurations = useCallback((preferredId?: string) => {
    const configs = LocalStorageRepository.getAgentConfigurations();
    setSavedConfigs(configs);

    if (configs.length === 0) {
      setSelectedConfigId('');
      setActiveConfigId(null);
      setActiveConfigName('');
      return configs;
    }

    const hasPreferred = Boolean(preferredId && configs.some((entry) => entry.id === preferredId));
    const activeId = LocalStorageRepository.getActiveAgentConfigurationId();
    const hasActive = Boolean(activeId && configs.some((entry) => entry.id === activeId));

    if (hasPreferred) {
      const next = configs.find((entry) => entry.id === preferredId) || configs[0];
      setSelectedConfigId(next.id);
      setActiveConfigId(next.id);
      setActiveConfigName(next.name);
      return configs;
    }

    if (hasActive) {
      const next = configs.find((entry) => entry.id === activeId) || configs[0];
      setSelectedConfigId(next.id);
      setActiveConfigId(next.id);
      setActiveConfigName(next.name);
      return configs;
    }

    setSelectedConfigId('');
    setActiveConfigId(null);
    setActiveConfigName('');
    return configs;
  }, []);

  const applyConfiguration = useCallback(
    (
      incomingConfig: AgentConfigurationPayload,
      source?: { id?: string | null; name?: string },
      options?: { preferredUserProfileName?: string },
    ) => {
      const normalized = normalizeAgentConfiguration(incomingConfig);
      setAgentLanguage(normalized.agentLanguage);
      setInputModalities([...normalized.inputModalities]);
      setOutputModalities([...normalized.outputModalities]);
      setAgentPlatform(normalized.agentPlatform);
      setResponseTiming(normalized.responseTiming);
      setAgentStyle(normalized.agentStyle);

      const llmConfig = normalized.llm as Partial<AgentLLMConfiguration & AgentLLMNameConfiguration>;
      const providerValue = (llmConfig.provider ?? '') as AgentLLMProvider;
      const modelValue = llmConfig.model ?? '';

      setLlmProvider(providerValue);
      if (!providerValue || !modelValue) {
        setLlmModel('');
        setCustomModel('');
      } else if (knownLLMModels.includes(modelValue)) {
        setLlmModel(modelValue);
        setCustomModel('');
      } else {
        setLlmModel('other');
        setCustomModel(modelValue);
      }

      setLanguageComplexity(normalized.languageComplexity);
      setSentenceLength(normalized.sentenceLength);
      setInterfaceStyle({ ...normalized.interfaceStyle });
      setVoiceStyle({ ...normalized.voiceStyle });
      setAvatarData(normalized.avatar || null);
      setUseAbbreviations(normalized.useAbbreviations);
      setAdaptContentToUserProfile(normalized.adaptContentToUserProfile);
      setSelectedUserProfileName(normalized.userProfileName || options?.preferredUserProfileName || '');
      setIntentRecognitionTechnology(normalized.intentRecognitionTechnology);

      if (source) {
        const nextId = source.id ?? null;
        const nextName = source.name ?? '';
        setActiveConfigId(nextId);
        setSelectedConfigId(nextId ?? '');
        setActiveConfigName(nextName);
        setConfigurationName(nextName || t('agentConfig.save.defaultName'));
      }
    },
    [t],
  );

  useEffect(() => {
    refreshSavedConfigurations();
    refreshUserProfiles();
  }, [currentProject, refreshSavedConfigurations, refreshUserProfiles]);

  // The hydration effect below reads these via refs: keying it on the project
  // object re-applied the stored config on every project write and wiped
  // unsaved personalization edits.
  const currentProjectRef = useRef(currentProject);
  currentProjectRef.current = currentProject;
  const tabUserProfilesRef = useRef(tabUserProfiles);
  tabUserProfilesRef.current = tabUserProfiles;
  const currentAgentDiagramId = currentAgentDiagram?.id;

  useEffect(() => {
    const currentProject = currentProjectRef.current;
    const tabUserProfiles = tabUserProfilesRef.current;
    if (!currentProject) {
      return;
    }

    const agentDiagram = getActiveDiagram(currentProject, 'AgentDiagram');
    const diagramConfig = agentDiagram?.config as Partial<AgentConfigurationPayload> | undefined;

    if (diagramConfig && Object.keys(diagramConfig).length > 0) {
      // Only auto-populate the form from the diagram's stored config when
      // a saved configuration is currently active. After Save and Apply or
      // Reset the active id is cleared, and the form intentionally starts
      // at defaults — the diagram still holds its applied config (and the
      // personalization variant), but the form is for editing/loading and
      // should stay blank until the user explicitly loads something.
      const activeId = LocalStorageRepository.getActiveAgentConfigurationId();
      if (!activeId) {
        return;
      }

      const preferredProfileName =
        resolveProfileNameFromVariant(agentDiagram, tabUserProfiles) ||
        resolveProfileNameFromMapping(activeId, tabUserProfiles);

      applyConfiguration(normalizeAgentConfiguration(diagramConfig), undefined, {
        preferredUserProfileName: preferredProfileName,
      });
      return;
    }

    try {
      const stored = LocalStorageRepository.getLegacyAgentConfig();
      if (stored) {
        const legacyConfig = normalizeAgentConfiguration(JSON.parse(stored) as Partial<AgentConfigurationPayload>);
        applyConfiguration(legacyConfig);

        if (agentDiagram) {
          ProjectStorageRepository.updateDiagram(currentProject.id, 'AgentDiagram', {
            ...agentDiagram,
            config: legacyConfig as unknown as Record<string, unknown>,
          });
        }

        LocalStorageRepository.clearLegacyAgentConfig();
      }
    } catch (err) {
      // Swallow only legacy-payload parse errors; let real failures
      // (e.g. updateDiagram) propagate.
      if (!(err instanceof SyntaxError)) {
        throw err;
      }
    }
  }, [currentProject?.id, currentAgentDiagramId, applyConfiguration]);

  const getConfigObject = useCallback((): AgentConfigurationPayload => {
    // The runtime tab now drives the LLM choice via `agentLlmName` (a
    // reference to a defined AgentLLM element). The legacy provider/model
    // state from the personalization tab is no longer surfaced in the UI but
    // we keep it around so old loaded configs round-trip until their next
    // save. Prefer the new `{name}` shape.
    const resolvedModel = llmModel === 'other' ? customModel.trim() : llmModel;
    let llm: AgentLLMNameConfiguration | AgentLLMConfiguration | Record<string, never> = {};
    if (agentRuntimeConfig.agentLlmName) {
      llm = { name: agentRuntimeConfig.agentLlmName };
    } else if (llmProvider && resolvedModel) {
      llm = { provider: llmProvider, model: resolvedModel };
    }

    return {
      agentLanguage: normalizeAgentLanguage(agentLanguage),
      inputModalities: normalizeModalityList(inputModalities),
      outputModalities: normalizeModalityList(outputModalities),
      agentPlatform,
      responseTiming,
      agentStyle,
      llm,
      languageComplexity,
      sentenceLength,
      interfaceStyle: { ...interfaceStyle },
      voiceStyle: { ...voiceStyle },
      avatar: avatarData,
      useAbbreviations,
      adaptContentToUserProfile,
      userProfileName: adaptContentToUserProfile ? selectedUserProfileName.trim() || null : null,
      intentRecognitionTechnology,
    };
  }, [
    adaptContentToUserProfile,
    agentLanguage,
    agentPlatform,
    agentRuntimeConfig.agentLlmName,
    agentStyle,
    avatarData,
    customModel,
    inputModalities,
    interfaceStyle,
    intentRecognitionTechnology,
    languageComplexity,
    llmModel,
    llmProvider,
    outputModalities,
    responseTiming,
    selectedUserProfileName,
    sentenceLength,
    useAbbreviations,
    voiceStyle,
  ]);

  const captureBaseAgentModel = useCallback(() => {
    if (!currentAgentModel) {
      return null;
    }
    return cloneModel(currentAgentModel);
  }, [currentAgentModel]);

  const saveConfiguration = useCallback(
    (options?: {
      captureSnapshot?: boolean;
      markActive?: boolean;
      snapshotOverride?: UMLModel | null;
      originalAgentModel?: UMLModel | null;
    }) => {
      const trimmedName = configurationName.trim();
      if (!trimmedName) {
        reportError(t('agentConfig.toasts.nameBeforeSave'));
        return { ok: false, snapshotCaptured: false } as const;
      }

      const config = getConfigObject();

      let snapshot: UMLModel | null = null;
      if (options && 'snapshotOverride' in options && options.snapshotOverride !== undefined) {
        snapshot = options.snapshotOverride ?? null;
      } else if (options?.captureSnapshot) {
        snapshot = captureBaseAgentModel();
      }

      const personalizedClone = snapshot ? cloneModel(snapshot) : null;
      const originalClone = options?.originalAgentModel ? cloneModel(options.originalAgentModel) : null;

      try {
        const savedEntry = LocalStorageRepository.saveAgentConfiguration(trimmedName, config, {
          personalizedAgentModel: personalizedClone,
          originalAgentModel: originalClone,
        });

        if (currentProject) {
          const diagramConfig: Record<string, unknown> = {
            ...(config as unknown as Record<string, unknown>),
          };
          if (defaultLlmName) {
            diagramConfig.default_llm_name = defaultLlmName;
          }
          // The Runtime tab owns the runtime settings; the form only holds a stale copy.
          const latestDiagram = getActiveDiagram(
            ProjectStorageRepository.loadProject(currentProject.id) || currentProject,
            'AgentDiagram',
          );
          updateActiveAgentDiagramConfig(
            currentProject,
            keepRuntimeConfig(diagramConfig, (latestDiagram?.config ?? {}) as Record<string, unknown>),
          );
        }

        if (options?.markActive) {
          LocalStorageRepository.setActiveAgentConfigurationId(savedEntry.id);
        }

        refreshSavedConfigurations(savedEntry.id);
        setActiveConfigId(savedEntry.id);
        setActiveConfigName(savedEntry.name);
        setConfigurationName(savedEntry.name);

        return { ok: true, savedEntry, snapshotCaptured: Boolean(personalizedClone) } as const;
      } catch (error) {
        const message = error instanceof Error ? error.message : t('agentConfig.save.errors.generic');
        reportError(message, { error });
        return { ok: false, snapshotCaptured: Boolean(personalizedClone) } as const;
      }
    },
    [
      captureBaseAgentModel,
      configurationName,
      currentAgentDiagram,
      currentProject,
      defaultLlmName,
      getConfigObject,
      refreshSavedConfigurations,
      t,
    ],
  );

  // Warn before overwriting an existing configuration that shares this name
  // with a *different* entry. Editing the currently active config is allowed
  // silently since the user is updating their own record. Returns false when
  // the user cancels — callers must abort the save in that case.
  const confirmOverwriteIfNameCollides = useCallback(
    async (name: string): Promise<boolean> => {
      const trimmed = name.trim();
      if (!trimmed) return true;
      const lowered = trimmed.toLowerCase();
      const existing = LocalStorageRepository.getAgentConfigurations().find(
        (entry) => entry.name.toLowerCase() === lowered,
      );
      if (!existing || existing.id === activeConfigId) {
        return true;
      }
      return globalConfirm({
        title: t('agentConfig.confirm.overwrite.title'),
        description: t('agentConfig.confirm.overwrite.description', { name: existing.name }),
        confirmLabel: t('agentConfig.confirm.replace'),
        cancelLabel: t('common.cancel'),
        variant: 'danger',
      });
    },
    [activeConfigId, t],
  );

  // Warn before silently replacing an existing user-profile -> agent-config
  // mapping. A user profile may only be mapped to a single agent configuration
  // at a time, so saving a *different*-named config against an already-mapped
  // profile will discard the prior mapping. Returns false when the user
  // cancels — callers must abort the save in that case.
  const confirmOverwriteIfProfileCollides = useCallback(
    async (profile: { id: string; name: string }, newConfigName: string): Promise<boolean> => {
      const trimmed = newConfigName.trim();
      if (!profile.id || !trimmed) return true;
      const existingMapping = LocalStorageRepository.getAgentProfileConfigurationMappings().find(
        (entry) => entry.userProfileId === profile.id,
      );
      if (!existingMapping) {
        return true;
      }
      if (existingMapping.agentConfigurationName.toLowerCase() === trimmed.toLowerCase()) {
        return true;
      }
      return globalConfirm({
        title: t('agentConfig.confirm.profile.title'),
        description: t('agentConfig.confirm.profile.description', {
          profile: profile.name,
          existing: existingMapping.agentConfigurationName,
          next: trimmed,
        }),
        confirmLabel: t('agentConfig.confirm.replace'),
        cancelLabel: t('common.cancel'),
        variant: 'danger',
      });
    },
    [t],
  );

  const handleLoadSavedConfiguration = useCallback(
    (configId?: string) => {
      const targetId = configId ?? selectedConfigId;
      if (!targetId) {
        reportError(t('agentConfig.toasts.selectToLoad'));
        track('agent_config_action_failed', { action: 'load', reason: 'invalid_input' });
        return;
      }

      const stored = LocalStorageRepository.loadAgentConfiguration(targetId);
      if (!stored) {
        reportError(t('agentConfig.toasts.notFound'));
        track('agent_config_action_failed', { action: 'load', reason: 'not_found' });
        refreshSavedConfigurations();
        return;
      }

      const preferredProfileName = resolveProfileNameFromMapping(stored.id, tabUserProfiles);
      applyConfiguration(
        stored.config,
        { id: stored.id, name: stored.name },
        {
          preferredUserProfileName: preferredProfileName,
        },
      );

      if (currentProject) {
        const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
        const latestAgentDiagram = getActiveDiagram(latestProject, 'AgentDiagram');
        const previousConfig = (latestAgentDiagram?.config ?? {}) as Record<string, unknown>;
        const merged: Record<string, unknown> = {
          ...(stored.config as unknown as Record<string, unknown>),
        };
        if (typeof previousConfig.default_llm_name === 'string' && previousConfig.default_llm_name) {
          merged.default_llm_name = previousConfig.default_llm_name;
        }
        updateActiveAgentDiagramConfig(currentProject, merged);
      }

      LocalStorageRepository.setActiveAgentConfigurationId(stored.id);
      toast.success(t('agentConfig.toasts.loaded', { name: stored.name }));
      track('agent_config_action', { action: 'load', ...agentConfigProperties(stored.config) });
    },
    [
      applyConfiguration,
      currentAgentDiagram,
      currentProject,
      refreshSavedConfigurations,
      selectedConfigId,
      tabUserProfiles,
      t,
    ],
  );

  const handleDeleteSavedConfiguration = useCallback(
    async (configId?: string) => {
      const targetId = configId ?? selectedConfigId;
      if (!targetId) {
        reportError(t('agentConfig.toasts.selectToDelete'));
        track('agent_config_action_failed', { action: 'delete', reason: 'invalid_input' });
        return;
      }

      const stored = LocalStorageRepository.loadAgentConfiguration(targetId);
      if (!stored) {
        reportError(t('agentConfig.toasts.notFound'));
        track('agent_config_action_failed', { action: 'delete', reason: 'not_found' });
        refreshSavedConfigurations();
        return;
      }

      const confirmed = window.confirm(t('agentConfig.confirm.deleteConfig', { name: stored.name }));
      if (!confirmed) {
        return;
      }

      LocalStorageRepository.deleteAgentConfiguration(targetId);
      if (activeConfigId === targetId) {
        LocalStorageRepository.clearActiveAgentConfigurationId();
        setActiveConfigId(null);
        setActiveConfigName('');
      }

      const variantsChanged = currentProject
        ? removeConfigurationVariantsFromProject(currentProject.id, targetId)
        : false;

      refreshSavedConfigurations();

      if (variantsChanged) {
        try {
          await dispatch(refreshProjectStateThunk()).unwrap();
          dispatch(bumpEditorRevision());
        } catch (error) {
          console.error('Failed to refresh project after variant cleanup:', error);
        }
      }

      toast.success(t('agentConfig.toasts.deleted'));
      track('agent_config_action', { action: 'delete' });
    },
    [activeConfigId, currentProject, dispatch, refreshSavedConfigurations, selectedConfigId, t],
  );

  const handleInputSpeechToggle = (checked: boolean) => {
    setInputModalities(checked ? [...speechEnabledModality] : [...baseTextModality]);
  };

  const handleOutputSpeechToggle = (checked: boolean) => {
    setOutputModalities(checked ? [...speechEnabledModality] : [...baseTextModality]);
  };

  const handleAvatarUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        setAvatarData(result);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleAvatarRemove = () => setAvatarData(null);

  const updateInterfaceStyle = <K extends keyof InterfaceStyleSetting>(field: K, value: InterfaceStyleSetting[K]) => {
    setInterfaceStyle((previous) => ({ ...previous, [field]: value }));
  };

  const resolveSelectedUserProfile = useCallback((): StoredUserProfile | null => {
    const availableProfiles = userProfiles.length > 0 ? userProfiles : buildUserProfilesFromProjectTabs(currentProject);

    const selectedProfile = availableProfiles.find((profile) => profile.name === selectedUserProfileName);
    if (!selectedProfile || selectedProfile.model.type !== UMLDiagramType.UserDiagram) {
      return null;
    }

    return selectedProfile;
  }, [currentProject, selectedUserProfileName, userProfiles]);

  const handleAutoProposeConfigurationRules = async () => {
    if (!selectedUserProfileName.trim()) {
      reportError(t('agentConfig.toasts.selectProfileFirst'));
      track('agent_config_action_failed', { action: 'recommend_rules', reason: 'invalid_input' });
      return;
    }

    const selectedProfile = resolveSelectedUserProfile();
    if (!selectedProfile) {
      reportError(t('agentConfig.toasts.profileUnavailable'));
      track('agent_config_action_failed', { action: 'recommend_rules', reason: 'invalid_input' });
      return;
    }

    if (!githubSession) {
      reportError(t('agentConfig.toasts.signInGitHub'));
      track('agent_config_action_failed', { action: 'recommend_rules', reason: 'not_signed_in' });
      return;
    }
    const startedAt = performance.now();

    try {
      setLoadingMessage(t('agentConfig.loading.rules'));
      setIsLoading(true);

      const payload = {
        userProfileName: selectedProfile.name,
        userProfileModel: cloneModel(selectedProfile.model),
        currentConfig: buildStructuredExport(getConfigObject()),
      };

      try {
        const recommendation = await recommendAgentConfigMapping(payload, githubSession);

        if (
          !recommendation ||
          typeof recommendation !== 'object' ||
          !('config' in recommendation) ||
          !recommendation.config
        ) {
          reportError(t('agentConfig.toasts.invalidMappingResponse'));
          track('agent_config_action_failed', { action: 'recommend_rules', reason: 'invalid_response' });
          return;
        }

        const prepared = flattenStructuredConfig(recommendation.config);
        const normalized = normalizeAgentConfiguration({
          ...prepared,
          adaptContentToUserProfile: prepared.adaptContentToUserProfile ?? true,
          userProfileName: selectedProfile.name,
        });

        const matchedRules = toMappingMatchedRules((recommendation as Record<string, unknown>).matchedRules);
        const detectedSignals = toMappingRecommendationSignals((recommendation as Record<string, unknown>).signals);

        applyConfiguration(normalized);
        setMappingMatchedRules(matchedRules);
        setMappingSignals(detectedSignals);

        if (matchedRules.length > 0) {
          toast.success(t('agentConfig.toasts.ruleRecApplied', { count: matchedRules.length }));
        } else {
          toast.success(t('agentConfig.toasts.ruleRecAppliedNone'));
        }
        track('agent_config_action', {
          action: 'recommend_rules',
          matched_rules: matchedRules.length,
          duration_ms: elapsedMs(startedAt),
        });
      } catch (err) {
        if (err instanceof ApiError) {
          reportError(t('agentConfig.toasts.mappingRecFailed', { message: err.message }), { error: err });
          trackFailure('agent_config_action_failed', err, { action: 'recommend_rules', reason: 'request' });
          return;
        }
        throw err;
      }
    } catch (error) {
      console.error('Failed to fetch mapping-based recommendation:', error);
      reportError(t('agentConfig.toasts.mappingRecUnexpected'), { error });
      trackFailure('agent_config_action_failed', error, { action: 'recommend_rules', reason: 'exception' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAutoProposeConfigurationRAG = () => {
    if (!selectedUserProfileName.trim()) {
      reportError(t('agentConfig.toasts.selectProfileFirst'));
      return;
    }

    toast.info(t('agentConfig.toasts.ragSoon'));
  };

  const handleAutoProposeConfigurationLLM = async () => {
    if (!selectedUserProfileName.trim()) {
      reportError(t('agentConfig.toasts.selectProfileFirst'));
      track('agent_config_action_failed', { action: 'recommend_llm', reason: 'invalid_input' });
      return;
    }

    const selectedProfile = resolveSelectedUserProfile();
    if (!selectedProfile) {
      reportError(t('agentConfig.toasts.profileUnavailable'));
      track('agent_config_action_failed', { action: 'recommend_llm', reason: 'invalid_input' });
      return;
    }

    if (!githubSession) {
      reportError(t('agentConfig.toasts.signInGitHub'));
      track('agent_config_action_failed', { action: 'recommend_llm', reason: 'not_signed_in' });
      return;
    }
    const startedAt = performance.now();

    try {
      setLoadingMessage(t('agentConfig.loading.llm'));
      setIsLoading(true);

      const payload = {
        userProfileName: selectedProfile.name,
        userProfileModel: cloneModel(selectedProfile.model),
        currentConfig: buildStructuredExport(getConfigObject()),
        model: 'gpt-5',
      };

      try {
        const recommendation = await recommendAgentConfigLlm(payload, githubSession);

        if (!recommendation || typeof recommendation !== 'object' || !recommendation.config) {
          reportError(t('agentConfig.toasts.invalidRecResponse'));
          track('agent_config_action_failed', { action: 'recommend_llm', reason: 'invalid_response' });
          return;
        }

        const prepared = flattenStructuredConfig(recommendation.config);
        const normalized = normalizeAgentConfiguration({
          ...prepared,
          adaptContentToUserProfile: prepared.adaptContentToUserProfile ?? true,
          userProfileName: selectedProfile.name,
        });

        applyConfiguration(normalized);
        setMappingMatchedRules([]);
        setMappingSignals(null);
        toast.success(t('agentConfig.toasts.llmRecApplied'));
        track('agent_config_action', { action: 'recommend_llm', duration_ms: elapsedMs(startedAt) });
      } catch (err) {
        if (err instanceof ApiError) {
          reportError(t('agentConfig.toasts.llmRecFailed', { message: err.message }), { error: err });
          trackFailure('agent_config_action_failed', err, { action: 'recommend_llm', reason: 'request' });
          return;
        }
        throw err;
      }
    } catch (error) {
      console.error('Failed to fetch LLM recommendation:', error);
      reportError(t('agentConfig.toasts.llmRecUnexpected'), { error });
      trackFailure('agent_config_action_failed', error, { action: 'recommend_llm', reason: 'exception' });
    } finally {
      setIsLoading(false);
    }
  };

  const resetFormToDefaults = useCallback(() => {
    applyConfiguration(createDefaultConfig());
    setActiveCustomizationSection(null);
    setConfigurationName(t('agentConfig.save.defaultName'));
    setActiveConfigId(null);
    setActiveConfigName('');
    setSelectedConfigId('');
    LocalStorageRepository.clearActiveAgentConfigurationId();
  }, [applyConfiguration, t]);

  const handleResetToDefaults = async () => {
    const confirmed = await globalConfirm({
      title: t('agentConfig.confirm.reset.title'),
      description: t('agentConfig.confirm.reset.description'),
      confirmLabel: t('agentConfig.save.resetDefaults'),
      cancelLabel: t('common.cancel'),
      variant: 'danger',
    });
    if (!confirmed) return;
    resetFormToDefaults();
    toast.info(t('agentConfig.toasts.resetToDefaults'));
    track('agent_config_action', { action: 'reset' });
  };

  const handleSaveAndApply = async () => {
    const trimmedName = configurationName.trim();
    if (!trimmedName) {
      reportError(t('agentConfig.toasts.nameBeforeSave'));
      track('agent_config_action_failed', { action: 'save', reason: 'invalid_input' });
      return;
    }

    const proceed = await confirmOverwriteIfNameCollides(trimmedName);
    if (!proceed) return;

    const storedBaseModel = currentAgentDiagram?.id
      ? LocalStorageRepository.getAgentBaseModel(currentAgentDiagram.id)
      : null;

    // Re-personalize from the stored un-personalized base when one exists,
    // otherwise the live diagram is itself the base. The stored snapshot is
    // guaranteed to be in the canonical nested transition shape (normalized at
    // the storage boundary), so it round-trips through the backend cleanly.
    const agentModel = storedBaseModel
      ? cloneModel(storedBaseModel)
      : currentAgentModel
        ? cloneModel(currentAgentModel)
        : null;

    if (!agentModel) {
      reportError(t('agentConfig.toasts.openDiagramFirst'));
      track('agent_config_action_failed', { action: 'save', reason: 'no_diagram' });
      return;
    }

    if (!storedBaseModel && currentAgentDiagram?.id) {
      LocalStorageRepository.saveAgentBaseModel(currentAgentDiagram.id, agentModel);
    }

    if (!selectedUserProfileName.trim()) {
      reportError(t('agentConfig.toasts.selectProfileBeforeApply'));
      track('agent_config_action_failed', { action: 'save', reason: 'invalid_input' });
      return;
    }

    const selectedProfile = (
      userProfiles.length > 0 ? userProfiles : buildUserProfilesFromProjectTabs(currentProject)
    ).find((profile) => profile.name === selectedUserProfileName);

    if (!selectedProfile || selectedProfile.model.type !== UMLDiagramType.UserDiagram) {
      reportError(t('agentConfig.toasts.profileUnavailable'));
      track('agent_config_action_failed', { action: 'save', reason: 'invalid_input' });
      return;
    }

    const proceedProfileMapping = await confirmOverwriteIfProfileCollides(
      { id: selectedProfile.id, name: selectedProfile.name },
      trimmedName,
    );
    if (!proceedProfileMapping) return;

    const config = getConfigObject();
    const requestConfig: AgentTransformationConfig = buildSparseGenerationConfig(config);

    if (config.adaptContentToUserProfile && config.userProfileName) {
      requestConfig.userProfileModel = cloneModel(selectedProfile.model);
    }

    const startedAt = performance.now();
    try {
      setLoadingMessage(t('agentConfig.loading.transform'));
      setIsLoading(true);

      const payload = {
        id: currentAgentDiagram?.id,
        title: currentAgentDiagram?.title || trimmedName,
        model: agentModel,
        lastUpdate: currentAgentDiagram?.lastUpdate,
        generator: 'agent',
        config: requestConfig,
      };

      let transformedModel: unknown;
      try {
        transformedModel = await transformAgentModelJson(payload);
      } catch (err) {
        if (err instanceof ApiError) {
          reportError(t('agentConfig.toasts.transformFailed', { message: err.message }), { error: err });
          trackFailure('agent_config_action_failed', err, { action: 'save', reason: 'request' });
          return;
        }
        if (err instanceof DOMException && err.name === 'TimeoutError') {
          reportError(t('agentConfig.toasts.transformTimeout'), { error: err });
          trackFailure('agent_config_action_failed', err, { action: 'save', reason: 'timeout' });
          return;
        }
        throw err;
      }

      const snapshotModel: UMLModel | undefined =
        transformedModel && typeof transformedModel === 'object' && 'model' in transformedModel
          ? (transformedModel as { model: UMLModel }).model
          : (transformedModel as UMLModel | undefined);

      if (snapshotModel) {
        await dispatch(updateDiagramModelThunk({ model: snapshotModel })).unwrap();
        dispatch(bumpEditorRevision());
      }

      const result = saveConfiguration({
        snapshotOverride: snapshotModel,
        markActive: true,
        originalAgentModel: agentModel,
      });

      if (result.ok && result.savedEntry) {
        if (
          currentProject &&
          currentAgentDiagram &&
          snapshotModel &&
          isUMLModel(snapshotModel) &&
          snapshotModel.type === UMLDiagramType.AgentDiagram
        ) {
          const variantId = `${selectedProfile.id}:${result.savedEntry.id}`;
          const nextVariant: AgentModelVariantSnapshot = {
            id: variantId,
            profileId: selectedProfile.id,
            profileName: selectedProfile.name,
            configurationId: result.savedEntry.id,
            configurationName: result.savedEntry.name,
            createdAt: new Date().toISOString(),
            model: cloneModel(snapshotModel),
          };

          const latestProject = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;
          const latestAgentDiagram = getActiveDiagram(latestProject, 'AgentDiagram') || currentAgentDiagram;
          const latestConfigRecord = (latestAgentDiagram.config ?? {}) as Record<string, unknown>;

          updateActiveAgentDiagramConfig(currentProject, {
            ...keepRuntimeConfig(
              { ...latestConfigRecord, ...(config as unknown as Record<string, unknown>) },
              latestConfigRecord,
            ),
            personalizedVariants: upsertVariantForProfile(readAgentVariants(latestAgentDiagram), nextVariant),
            activePersonalizedVariantId: variantId,
          });

          await dispatch(refreshProjectStateThunk()).unwrap();
        }

        LocalStorageRepository.saveAgentProfileConfigurationMapping(selectedProfile, result.savedEntry);
        toast.success(t('agentConfig.toasts.transformApplied'));
        track('agent_config_action', {
          action: 'save',
          ...agentConfigProperties(config),
          duration_ms: elapsedMs(startedAt),
        });
        resetFormToDefaults();
        navigate('/');
      } else {
        reportError(t('agentConfig.toasts.saveLocalFailed'));
        track('agent_config_action_failed', { action: 'save', reason: 'storage' });
      }
    } catch (error) {
      console.error('Error transforming agent model:', error);
      reportError(t('agentConfig.toasts.transformUnexpected'), { error });
      trackFailure('agent_config_action_failed', error, { action: 'save', reason: 'exception' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownload = () => {
    const config = getConfigObject();
    const structuredExport = buildStructuredExport(config);
    const slug = configurationName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-');
    const filename = slug ? `${slug}.json` : 'agent_config.json';
    const blob = new Blob([JSON.stringify(structuredExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    track('agent_config_action', { action: 'download', ...agentConfigProperties(config) });
  };

  const handleUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = async (loadEvent) => {
      let normalized: ReturnType<typeof normalizeAgentConfiguration>;
      try {
        const parsed = JSON.parse(loadEvent.target?.result as string);
        normalized = normalizeAgentConfiguration(flattenStructuredConfig(parsed));
      } catch (error) {
        reportError(t('agentConfig.toasts.invalidFile'));
        trackFailure('agent_config_action_failed', error, { action: 'upload', reason: 'invalid' });
        return;
      }
      const confirmed = await globalConfirm({
        title: t('agentConfig.confirm.upload.title'),
        description: t('agentConfig.confirm.upload.description', { name: file.name }),
        confirmLabel: t('agentConfig.confirm.replace'),
        cancelLabel: t('common.cancel'),
        variant: 'danger',
      });
      if (!confirmed) return;
      applyConfiguration(normalized);
      toast.success(t('agentConfig.toasts.uploadLoaded'));
      track('agent_config_action', { action: 'upload', ...agentConfigProperties(normalized) });
    };

    reader.readAsText(file);
    event.target.value = '';
  };

  const toggleCustomizationSection = (section: string) => {
    setActiveCustomizationSection((previous) => (previous === section ? null : section));
  };

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const configurationNameMissing = !configurationName.trim();

  // When a customization section opens, scroll it into view. Otherwise the
  // previously open (taller) section collapsing above this one can push the
  // newly opened section off the top of the viewport.
  const customizationSectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    if (!activeCustomizationSection) return;
    const el = customizationSectionRefs.current[activeCustomizationSection];
    if (!el) return;
    // Defer one frame so the expanded panel is in the DOM before we scroll.
    const handle = requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(handle);
  }, [activeCustomizationSection]);

  const showVoiceControls = outputModalities.includes('speech');

  // The root clips (overflow-clip) rather than hides: a hidden box can still be scrolled by focus or
  // scrollIntoView, which pushed the header out of view and left a blank gap. The scrollers below are
  // `relative` so the absolutely positioned hidden <select> of every Radix Select stays inside them.
  return (
    <div className="relative flex h-full flex-col overflow-clip">
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 text-center shadow-popover">
            <div className="mx-auto mb-3 size-8 animate-spin rounded-full border-2 border-border border-t-brand" />
            <h3 className="text-lg font-semibold">{t('agentConfig.loadingTitle')}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{loadingMessage}</p>
          </div>
        </div>
      )}

      <div className="shrink-0 border-b border-border px-4 pt-6 pb-4 sm:px-8">
        <div className="mx-auto max-w-6xl space-y-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('agentConfig.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('agentConfig.subtitle')}</p>
          </div>

          <div
            role="tablist"
            aria-label={t('agentConfig.tabsAriaLabel')}
            className="inline-flex w-fit gap-0.5 rounded-lg border border-border bg-muted p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'runtime'}
              onClick={() => setActiveTab('runtime')}
              className={`inline-flex h-7 items-center rounded-md px-3 text-sm font-medium transition-colors ${
                activeTab === 'runtime'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('agentConfig.tab.runtime')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'personalization'}
              onClick={() => setActiveTab('personalization')}
              className={`inline-flex h-7 items-center rounded-md px-3 text-sm font-medium transition-colors ${
                activeTab === 'personalization'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('agentConfig.tab.personalization')}
            </button>
          </div>

          {activeTab === 'personalization' && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/20 p-2">
              <span className="px-1 text-xs font-medium text-muted-foreground">{t('agentConfig.loadSavedLabel')}</span>
              {activeConfigId && (
                <Badge variant="secondary" title={activeConfigName || t('agentConfig.activeBadgeTitleFallback')}>
                  <span className="block max-w-[180px] truncate">
                    {t('agentConfig.activeLabel', { name: activeConfigName || t('agentConfig.unnamedShort') })}
                  </span>
                </Badge>
              )}
              <OptionSelect
                aria-label={t('agentConfig.selectAriaLabel')}
                className="h-9 w-auto min-w-48 gap-2 px-2 py-1 transition-colors hover:border-brand/30"
                value={selectedConfigId}
                onValueChange={setSelectedConfigId}
                disabled={savedConfigs.length === 0}
                options={[
                  {
                    value: '',
                    label: savedConfigs.length === 0 ? t('agentConfig.noSavedYet') : t('agentConfig.selectSaved'),
                  },
                  ...savedConfigs.map((entry) => ({ value: entry.id, label: entry.name })),
                ]}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleLoadSavedConfiguration()}
                disabled={!selectedConfigId}
              >
                {t('agentConfig.load')}
              </Button>
            </div>
          )}
        </div>
      </div>

      {activeTab === 'runtime' && !currentAgentModel && (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          {t('agentConfig.noActiveDiagram')}
        </div>
      )}
      {activeTab === 'runtime' && currentAgentModel && (
        <AgentRuntimePanel
          currentProject={currentProject}
          agentRuntimeConfig={agentRuntimeConfig}
          updateAgentRuntimeConfig={updateAgentRuntimeConfig}
          agentLLMElements={agentLLMElements}
        />
      )}
      <div
        className={activeTab === 'personalization' ? 'relative flex-1 overflow-auto px-4 pb-6 pt-6 sm:px-8' : 'hidden'}
      >
        <div className="mx-auto max-w-6xl">
          <form onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-6">
            {activeTab === 'personalization' && (
              <UserProfileMappingCard
                isLoading={isLoading}
                mappingMatchedRules={mappingMatchedRules}
                mappingSignals={mappingSignals}
                userProfiles={userProfiles}
                selectedUserProfileName={selectedUserProfileName}
                setSelectedUserProfileName={setSelectedUserProfileName}
                currentUserModel={currentUserModel}
                handleAutoProposeConfigurationRules={handleAutoProposeConfigurationRules}
                handleAutoProposeConfigurationRAG={handleAutoProposeConfigurationRAG}
                handleAutoProposeConfigurationLLM={handleAutoProposeConfigurationLLM}
              />
            )}

            {activeTab === 'personalization' && (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>{t('agentConfig.overview.title')}</CardTitle>
                    <CardDescription>{t('agentConfig.overview.description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <PresentationSection
                      agentLanguage={agentLanguage}
                      setAgentLanguage={setAgentLanguage}
                      activeCustomizationSection={activeCustomizationSection}
                      toggleCustomizationSection={toggleCustomizationSection}
                      customizationSectionRefs={customizationSectionRefs}
                      agentStyle={agentStyle}
                      setAgentStyle={setAgentStyle}
                      languageComplexity={languageComplexity}
                      setLanguageComplexity={setLanguageComplexity}
                      sentenceLength={sentenceLength}
                      setSentenceLength={setSentenceLength}
                      interfaceStyle={interfaceStyle}
                      updateInterfaceStyle={updateInterfaceStyle}
                      sizeText={sizeText}
                      setSizeText={setSizeText}
                      lineSpacingText={lineSpacingText}
                      setLineSpacingText={setLineSpacingText}
                      voiceStyle={voiceStyle}
                      setVoiceStyle={setVoiceStyle}
                      showVoiceControls={showVoiceControls}
                      avatarData={avatarData}
                      handleAvatarUpload={handleAvatarUpload}
                      handleAvatarRemove={handleAvatarRemove}
                      useAbbreviations={useAbbreviations}
                      setUseAbbreviations={setUseAbbreviations}
                    />

                    <div
                      ref={(el) => {
                        customizationSectionRefs.current.modality = el;
                      }}
                      className="overflow-hidden rounded-lg border border-border"
                    >
                      <button
                        type="button"
                        className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                        onClick={() => toggleCustomizationSection('modality')}
                        aria-expanded={activeCustomizationSection === 'modality'}
                      >
                        <div>
                          <p className="font-medium">{t('agentConfig.modality.title')}</p>
                          <p className="text-xs text-muted-foreground">{t('agentConfig.modality.subtitle')}</p>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {activeCustomizationSection === 'modality'
                            ? t('agentConfig.section.hide')
                            : t('agentConfig.section.show')}
                        </span>
                      </button>
                      {activeCustomizationSection === 'modality' && (
                        <div className="grid gap-4 border-t border-border px-4 py-4 md:grid-cols-2">
                          <div className="space-y-2">
                            <p className="text-sm font-medium">{t('agentConfig.modality.input')}</p>
                            <p className="text-xs text-muted-foreground">{t('agentConfig.modality.inputAlways')}</p>
                            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                              <Checkbox
                                checked={inputModalities.includes('speech')}
                                onCheckedChange={handleInputSpeechToggle}
                              />
                              {t('agentConfig.modality.enableSpeechInput')}
                            </label>
                          </div>
                          <div className="space-y-2">
                            <p className="text-sm font-medium">{t('agentConfig.modality.output')}</p>
                            <p className="text-xs text-muted-foreground">{t('agentConfig.modality.outputAlways')}</p>
                            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                              <Checkbox
                                checked={outputModalities.includes('speech')}
                                onCheckedChange={handleOutputSpeechToggle}
                              />
                              {t('agentConfig.modality.enableSpeechOutput')}
                            </label>
                          </div>
                        </div>
                      )}
                    </div>

                    <div
                      ref={(el) => {
                        customizationSectionRefs.current.content = el;
                      }}
                      className="overflow-hidden rounded-lg border border-border"
                    >
                      <button
                        type="button"
                        className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                        onClick={() => toggleCustomizationSection('content')}
                        aria-expanded={activeCustomizationSection === 'content'}
                      >
                        <div>
                          <p className="font-medium">{t('agentConfig.content.title')}</p>
                          <p className="text-xs text-muted-foreground">{t('agentConfig.content.subtitle')}</p>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {activeCustomizationSection === 'content'
                            ? t('agentConfig.section.hide')
                            : t('agentConfig.section.show')}
                        </span>
                      </button>
                      {activeCustomizationSection === 'content' && (
                        <div className="space-y-3 border-t border-border px-4 py-4">
                          <label className="inline-flex items-center gap-2 text-sm">
                            <Checkbox
                              checked={adaptContentToUserProfile}
                              onCheckedChange={setAdaptContentToUserProfile}
                            />
                            {t('agentConfig.content.adapt')}
                          </label>
                          <p className="text-xs text-muted-foreground">{t('agentConfig.content.profileNote')}</p>
                          <p className="text-xs text-muted-foreground">{t('agentConfig.content.enableNote')}</p>
                        </div>
                      )}
                    </div>

                    {SHOW_WIP_AGENT_CONFIG_FIELDS && (
                      <div
                        ref={(el) => {
                          customizationSectionRefs.current.behavior = el;
                        }}
                        className="overflow-hidden rounded-lg border border-border"
                      >
                        <button
                          type="button"
                          className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                          onClick={() => toggleCustomizationSection('behavior')}
                          aria-expanded={activeCustomizationSection === 'behavior'}
                        >
                          <div>
                            <p className="font-medium">{t('agentConfig.behavior.title')}</p>
                            <p className="text-xs text-muted-foreground">{t('agentConfig.behavior.subtitle')}</p>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {activeCustomizationSection === 'behavior'
                              ? t('agentConfig.section.hide')
                              : t('agentConfig.section.show')}
                          </span>
                        </button>
                        {activeCustomizationSection === 'behavior' && (
                          <div className="space-y-1.5 border-t border-border px-4 py-4 md:max-w-sm">
                            <Label htmlFor="response-timing">{t('agentConfig.behavior.responseTiming')}</Label>
                            <OptionSelect
                              id="response-timing"
                              value={responseTiming}
                              onValueChange={setResponseTiming}
                              options={[
                                { value: 'instant', label: t('agentConfig.timing.instant') },
                                { value: 'delayed', label: t('agentConfig.timing.delayed') },
                              ]}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <SavedConfigurationCards
                  savedConfigs={savedConfigs}
                  selectedConfigId={selectedConfigId}
                  setSelectedConfigId={setSelectedConfigId}
                  activeConfigId={activeConfigId}
                  activeConfigName={activeConfigName}
                  configurationName={configurationName}
                  setConfigurationName={setConfigurationName}
                  configurationNameMissing={configurationNameMissing}
                  isLoading={isLoading}
                  selectedConfig={selectedConfig}
                  handleLoadSavedConfiguration={handleLoadSavedConfiguration}
                  handleDeleteSavedConfiguration={handleDeleteSavedConfiguration}
                  handleResetToDefaults={handleResetToDefaults}
                  handleSaveAndApply={handleSaveAndApply}
                  handleDownload={handleDownload}
                  handleUpload={handleUpload}
                  uploadInputRef={uploadInputRef}
                />
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
