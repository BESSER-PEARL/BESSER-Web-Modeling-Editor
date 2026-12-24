import {
  StoredAgentConfiguration,
  StoredAgentProfileConfigurationMapping,
  StoredUserProfile,
} from './local-storage-types';
import {
  localStorageAgentBaseModels,
  localStorageAgentConfigurations,
  localStorageAgentProfileMappings,
  localStorageActiveAgentConfiguration,
  localStorageDeployLinkedRepoPrefix,
  localStorageLegacyAgentConfig,
  localStorageSystemConfig,
  localStorageSystemThemePreference,
  localStorageUserProfiles,
  localStorageUserThemePreference,
} from '../../constants/constant';
import { UMLModel, ACCEPTED_AGENT_LLM_PROVIDERS, isAcceptedAgentLLMProvider } from '@besser/wme';
import { normalizeUmlModelSnapshot } from './migrate-uml-v3-to-v4';
import { uuid } from '../../utils/uuid';
import type { AgentConfigurationPayload, AgentLLMProvider, IntentRecognitionTechnology } from '../../types/agent-config';

export interface AgentRuntimeConfig {
  agentPlatform: string;
  agentPlatformUseStreamlit: boolean;
  intentRecognitionTechnology: IntentRecognitionTechnology;
  agentLlmProvider: AgentLLMProvider;
  agentLlmModel: string;
  agentCustomLlmModel: string;
  /**
   * Name of a registered AgentLLM definition the runtime should use.
   * Empty string means "(use default)" — the agent's default LLM
   * (``default_llm_name``) resolves at codegen time. Mirrored into the
   * diagram config's ``llm: { name }`` block consumed by the BAF
   * generator template.
   */
  agentLlmName: string;
}

export const DEFAULT_AGENT_RUNTIME_CONFIG: AgentRuntimeConfig = {
  agentPlatform: 'websocket',
  agentPlatformUseStreamlit: true,
  intentRecognitionTechnology: 'classical',
  agentLlmProvider: 'openai',
  agentLlmModel: 'gpt-5.5',
  agentCustomLlmModel: '',
  agentLlmName: '',
};

/**
 * Provider spellings accepted when reading a stored config. Re-exported from the
 * canonical editor list (canonical keys + legacy aliases) so this whitelist can
 * never fall behind the dropdown — the drift that previously reset a saved
 * 'huggingfaceapi' selection back to the default.
 */
export const VALID_AGENT_LLM_PROVIDERS: readonly string[] = ACCEPTED_AGENT_LLM_PROVIDERS;

export const normalizeAgentRuntimeConfig = (
  raw: Partial<AgentRuntimeConfig> | null | undefined,
): AgentRuntimeConfig => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AGENT_RUNTIME_CONFIG };
  }
  const provider: AgentLLMProvider =
    isAcceptedAgentLLMProvider(raw.agentLlmProvider)
      ? (raw.agentLlmProvider as AgentLLMProvider)
      : '';
  const intent: IntentRecognitionTechnology =
    raw.intentRecognitionTechnology === 'llm-based' ? 'llm-based' : 'classical';
  // Migrate legacy 'streamlit' value → 'websocket' + use_streamlit=true
  let agentPlatform = typeof raw.agentPlatform === 'string' && raw.agentPlatform ? raw.agentPlatform : 'websocket';
  let agentPlatformUseStreamlit = raw.agentPlatformUseStreamlit ?? false;
  if (agentPlatform === 'streamlit') {
    agentPlatform = 'websocket';
    agentPlatformUseStreamlit = true;
  }
  return {
    agentPlatform,
    agentPlatformUseStreamlit,
    intentRecognitionTechnology: intent,
    agentLlmProvider: provider,
    agentLlmModel: typeof raw.agentLlmModel === 'string' ? raw.agentLlmModel : '',
    agentCustomLlmModel: typeof raw.agentCustomLlmModel === 'string' ? raw.agentCustomLlmModel : '',
    agentLlmName: typeof raw.agentLlmName === 'string' ? raw.agentLlmName : '',
  };
};

type AgentBaseModelMap = Record<string, UMLModel>;

/**
 * Safely write to localStorage, catching QuotaExceededError so callers
 * can degrade gracefully instead of crashing.
 */
const safeSetItem = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      console.error(
        `[LocalStorageRepository] localStorage quota exceeded while writing key "${key}". ` +
        'Consider deleting unused projects or profiles to free space.',
      );
      // Don't rethrow — let caller handle gracefully
    } else {
      throw e;
    }
  }
};

/**
 * Read-side tolerance for personalization snapshots. Stores written by an
 * older build (or never visited by the one-shot storage migration) can still
 * hold develop-era v3 models; every reader gets the canonical v4 shape so a
 * stale snapshot is never shown or posted to the backend as-is. A snapshot
 * that fails to lift is returned unchanged (never throws on read).
 */
const liftSnapshotOnRead = <T>(model: T): T => {
  if (!model || typeof model !== 'object') return model;
  try {
    return normalizeUmlModelSnapshot(model);
  } catch (error) {
    console.warn('[LocalStorageRepository] Failed to lift a stored model snapshot to v4:', error);
    return model;
  }
};

const liftConfigurationSnapshots = (config: StoredAgentConfiguration): StoredAgentConfiguration => ({
  ...config,
  baseAgentModel: liftSnapshotOnRead(config.baseAgentModel),
  originalAgentModel: liftSnapshotOnRead(config.originalAgentModel),
  personalizedAgentModel: liftSnapshotOnRead(config.personalizedAgentModel),
});

const getStoredUserProfiles = (): StoredUserProfile[] => {
  const json = localStorage.getItem(localStorageUserProfiles);
  if (!json) {
    return [];
  }

  try {
    const parsed: StoredUserProfile[] = (JSON.parse(json) as StoredUserProfile[]).map((profile) =>
      profile && typeof profile === 'object' ? { ...profile, model: liftSnapshotOnRead(profile.model) } : profile,
    );
    return parsed.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch (error) {
    console.warn('Failed to parse stored user profiles:', error);
    return [];
  }
};

const persistUserProfiles = (profiles: StoredUserProfile[]) => {
  safeSetItem(localStorageUserProfiles, JSON.stringify(profiles));
};

const getStoredAgentConfigurations = (): StoredAgentConfiguration[] => {
  const json = localStorage.getItem(localStorageAgentConfigurations);
  if (!json) {
    return [];
  }

  try {
    const parsed: StoredAgentConfiguration[] = (JSON.parse(json) as StoredAgentConfiguration[]).map((config) =>
      config && typeof config === 'object' ? liftConfigurationSnapshots(config) : config,
    );
    return parsed.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch (error) {
    console.warn('Failed to parse stored agent configurations:', error);
    return [];
  }
};

const persistAgentConfigurations = (configs: StoredAgentConfiguration[]) => {
  safeSetItem(localStorageAgentConfigurations, JSON.stringify(configs));
};

const getStoredAgentProfileMappings = (): StoredAgentProfileConfigurationMapping[] => {
  const json = localStorage.getItem(localStorageAgentProfileMappings);
  if (!json) {
    return [];
  }

  try {
    const parsed: StoredAgentProfileConfigurationMapping[] = JSON.parse(json);
    return parsed.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch (error) {
    console.warn('Failed to parse stored agent profile mappings:', error);
    return [];
  }
};

const persistAgentProfileMappings = (entries: StoredAgentProfileConfigurationMapping[]) => {
  safeSetItem(localStorageAgentProfileMappings, JSON.stringify(entries));
};

const getStoredAgentBaseModels = (): AgentBaseModelMap => {
  const json = localStorage.getItem(localStorageAgentBaseModels);
  if (!json) {
    return {};
  }

  try {
    const parsed = JSON.parse(json) as AgentBaseModelMap;
    const lifted: AgentBaseModelMap = {};
    for (const [diagramId, model] of Object.entries(parsed ?? {})) {
      lifted[diagramId] = liftSnapshotOnRead(model);
    }
    return lifted;
  } catch (error) {
    console.warn('Failed to parse stored agent base models:', error);
    return {};
  }
};

/**
 * Single chokepoint for writing ``besser_agentBaseModels``. Every entry is
 * normalized to the canonical v4 shape (nodes/edges arrays, nested agent
 * transitions) before it lands in localStorage, so a legacy v3 snapshot can
 * never be persisted — whether the model came from the live editor, an
 * imported project envelope, or the V4 migration.
 * ``normalizeUmlModelSnapshot`` is idempotent, so canonical v4 models are
 * untouched.
 */
const persistAgentBaseModels = (entries: AgentBaseModelMap) => {
  const normalized: AgentBaseModelMap = {};
  for (const [diagramId, model] of Object.entries(entries)) {
    normalized[diagramId] = model ? normalizeUmlModelSnapshot(model) : model;
  }
  safeSetItem(localStorageAgentBaseModels, JSON.stringify(normalized));
};

export interface DeployLinkedRepo {
  owner: string;
  repo: string;
  /**
   * Target branch for the linked repo. Optional so older links (written
   * before this field existed) round-trip; ``parseDeployLinkedRepo`` backfills
   * ``'main'`` when it is missing. Used by the Spec-Driven Agent ``'github'`` push
   * target so re-pushes go to the same branch.
   */
  branch?: string;
  /**
   * The last deploy's own commit: the code as BESSER generated it. The next deploy
   * sends it, so edits made to the generated files since are kept.
   */
  deployCommitSha?: string;
  /** A later deploy left on its own branch; the base of the next one once its pull request is merged. */
  pendingDeployCommitSha?: string;
}

/** Default branch assumed when a stored link predates the ``branch`` field. */
const DEFAULT_LINKED_BRANCH = 'main';

/**
 * Deploy-linked-repo storage uses a per-(project, target) key:
 *   ``besser_deploy_linked_<projectId>_<target>`` -> ``{ owner, repo, branch? }`` JSON.
 *
 * Targets in use: ``'webapp'`` / ``'agent'`` (Render deploys) and ``'github'``
 * (the Spec-Driven Agent "Push to GitHub" flow — a distinct token so push
 * links never collide with Render deploy links).
 *
 * The two legacy fallback keys (``..._chatbot`` and the bare
 * ``besser_deploy_linked_<projectId>``) predate the explicit ``target``
 * suffix and are read transparently for backward compatibility.
 */
const deployLinkedRepoKey = (projectId: string, target: string): string =>
  `${localStorageDeployLinkedRepoPrefix}${projectId}_${target}`;

const legacyDeployLinkedRepoKey = (projectId: string, target: string): string | null => {
  if (target === 'agent') return `${localStorageDeployLinkedRepoPrefix}${projectId}_chatbot`;
  if (target === 'webapp') return `${localStorageDeployLinkedRepoPrefix}${projectId}`;
  return null;
};

const parseDeployLinkedRepo = (raw: string | null): DeployLinkedRepo | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.owner === 'string' && typeof parsed.repo === 'string') {
      return {
        owner: parsed.owner,
        repo: parsed.repo,
        // Back-compat: links written before the ``branch`` field default to 'main'.
        branch:
          typeof parsed.branch === 'string' && parsed.branch
            ? parsed.branch
            : DEFAULT_LINKED_BRANCH,
        ...(typeof parsed.deployCommitSha === 'string' ? { deployCommitSha: parsed.deployCommitSha } : {}),
        ...(typeof parsed.pendingDeployCommitSha === 'string'
          ? { pendingDeployCommitSha: parsed.pendingDeployCommitSha }
          : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
};

/**
 * v2 -> v3: delete the deprecated ``besser_systemConfig`` top-level key.
 *
 * Agent runtime config (platform, intent-recognition technology, LLM
 * provider/model) now lives ON the agent diagram itself
 * (``AgentDiagram.config``) with hardcoded defaults supplied at agent-creation
 * time. The single source of truth is the diagram. Idempotent — if the key is
 * already absent, this is a no-op.
 */
const migrateToV3 = (): void => {
  if (localStorage.getItem(localStorageSystemConfig) !== null) {
    localStorage.removeItem(localStorageSystemConfig);
  }
};

/**
 * Lift every persisted personalization snapshot to the canonical v4 model
 * shape (run by the global storage migration as step 5; see
 * ``shared/utils/storage-migration.ts`` for why it is not step 4).
 *
 * Migration-branch users may carry develop-era v3 snapshots in three keys:
 *  - ``besser_agentBaseModels`` — re-persisted through the normalizing
 *    ``persistAgentBaseModels`` chokepoint;
 *  - ``besser_userProfiles`` — each profile's ``model`` lifted in place;
 *  - ``besser_agentConfigs`` — each configuration's three snapshots
 *    (``baseAgentModel`` / ``originalAgentModel`` / ``personalizedAgentModel``)
 *    lifted in place.
 *
 * Idempotent — canonical v4 snapshots round-trip unchanged and empty stores
 * are a no-op.
 */
const migrateToV4 = (): void => {
  const storedBaseModels = getStoredAgentBaseModels();
  if (Object.keys(storedBaseModels).length > 0) {
    persistAgentBaseModels(storedBaseModels);
  }

  const profiles = getStoredUserProfiles();
  if (profiles.length > 0) {
    persistUserProfiles(
      profiles.map((profile) => ({
        ...profile,
        model: profile.model ? normalizeUmlModelSnapshot(profile.model) : profile.model,
      })),
    );
  }

  const configs = getStoredAgentConfigurations();
  if (configs.length > 0) {
    persistAgentConfigurations(
      configs.map((config) => ({
        ...config,
        baseAgentModel: config.baseAgentModel ? normalizeUmlModelSnapshot(config.baseAgentModel) : config.baseAgentModel,
        originalAgentModel: config.originalAgentModel
          ? normalizeUmlModelSnapshot(config.originalAgentModel)
          : config.originalAgentModel,
        personalizedAgentModel: config.personalizedAgentModel
          ? normalizeUmlModelSnapshot(config.personalizedAgentModel)
          : config.personalizedAgentModel,
      })),
    );
  }
};

export const LocalStorageRepository = {
  setSystemThemePreference: (value: string) => {
    safeSetItem(localStorageSystemThemePreference, value);
  },

  setUserThemePreference: (value: string) => {
    safeSetItem(localStorageUserThemePreference, value);
  },

  getSystemThemePreference: () => {
    return window.localStorage.getItem(localStorageSystemThemePreference);
  },

  getUserThemePreference: () => {
    return window.localStorage.getItem(localStorageUserThemePreference);
  },

  saveAgentBaseModel: (diagramId: string, model: UMLModel) => {
    if (!diagramId) {
      return;
    }

    const baseModels = getStoredAgentBaseModels();
    baseModels[diagramId] = JSON.parse(JSON.stringify(model));
    persistAgentBaseModels(baseModels);
  },

  getAgentBaseModel: (diagramId: string): UMLModel | null => {
    if (!diagramId) {
      return null;
    }

    const baseModels = getStoredAgentBaseModels();
    const stored = baseModels[diagramId];
    return stored ? (JSON.parse(JSON.stringify(stored)) as UMLModel) : null;
  },

  getAllAgentBaseModels: (): Record<string, UMLModel> => {
    return JSON.parse(JSON.stringify(getStoredAgentBaseModels())) as Record<string, UMLModel>;
  },

  saveUserProfile: (name: string, model: UMLModel) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Profile name must not be empty');
    }

    const clone = JSON.parse(JSON.stringify(model));
    const savedAt = new Date().toISOString();
    const profiles = getStoredUserProfiles();

    const existingIndex = profiles.findIndex((profile) => profile.name.toLowerCase() === trimmedName.toLowerCase());
    const profile: StoredUserProfile = {
      id: existingIndex >= 0 ? profiles[existingIndex].id : uuid(),
      name: trimmedName,
      savedAt,
      model: clone,
    };

    if (existingIndex >= 0) {
      profiles[existingIndex] = profile;
    } else {
      profiles.push(profile);
    }

    persistUserProfiles(profiles);
    return profile;
  },

  getUserProfiles: (): StoredUserProfile[] => {
    return getStoredUserProfiles();
  },

  loadUserProfile: (id: string): StoredUserProfile | null => {
    const profiles = getStoredUserProfiles();
    const profile = profiles.find((entry) => entry.id === id);
    return profile || null;
  },

  saveAgentConfiguration: (
    name: string,
    config: AgentConfigurationPayload,
    options?: { personalizedAgentModel?: UMLModel | null; originalAgentModel?: UMLModel | null },
  ) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Configuration name must not be empty');
    }

    const clone = JSON.parse(JSON.stringify(config)) as AgentConfigurationPayload;
    const personalizedSnapshot = options?.personalizedAgentModel
      ? (JSON.parse(JSON.stringify(options.personalizedAgentModel)) as UMLModel)
      : null;
    const originalSnapshot = options?.originalAgentModel
      ? (JSON.parse(JSON.stringify(options.originalAgentModel)) as UMLModel)
      : null;
    const savedAt = new Date().toISOString();
    const configs = getStoredAgentConfigurations();

    const existingIndex = configs.findIndex((entry) => entry.name.toLowerCase() === trimmedName.toLowerCase());
    const storedEntry: StoredAgentConfiguration = {
      id: existingIndex >= 0 ? configs[existingIndex].id : uuid(),
      name: trimmedName,
      savedAt,
      config: clone,
      baseAgentModel: originalSnapshot,
      personalizedAgentModel: personalizedSnapshot,
      originalAgentModel: originalSnapshot,
    };

    if (existingIndex >= 0) {
      configs[existingIndex] = storedEntry;
    } else {
      configs.push(storedEntry);
    }

    persistAgentConfigurations(configs);
    return storedEntry;
  },

  getAgentConfigurations: (): StoredAgentConfiguration[] => {
    return getStoredAgentConfigurations();
  },

  /**
   * Legacy pre-projects-era key (``'agentConfig'``, without the ``besser_``
   * prefix) — still read at startup so existing users' settings don't silently
   * disappear. Paired with ``clearLegacyAgentConfig`` which is called once the
   * value has been migrated into the new per-project storage.
   */
  getLegacyAgentConfig: (): string | null => {
    return localStorage.getItem(localStorageLegacyAgentConfig);
  },

  clearLegacyAgentConfig: () => {
    localStorage.removeItem(localStorageLegacyAgentConfig);
  },

  loadAgentConfiguration: (id: string): StoredAgentConfiguration | null => {
    const configs = getStoredAgentConfigurations();
    return configs.find((entry) => entry.id === id) || null;
  },

  deleteAgentConfiguration: (id: string) => {
    const configs = getStoredAgentConfigurations().filter((entry) => entry.id !== id);
    persistAgentConfigurations(configs);
  },

  setActiveAgentConfigurationId: (id: string) => {
    safeSetItem(localStorageActiveAgentConfiguration, id);
  },

  getActiveAgentConfigurationId: (): string | null => {
    return localStorage.getItem(localStorageActiveAgentConfiguration);
  },

  clearActiveAgentConfigurationId: () => {
    localStorage.removeItem(localStorageActiveAgentConfiguration);
  },

  saveAgentProfileConfigurationMapping: (profile: StoredUserProfile, config: StoredAgentConfiguration) => {
    const mappings = getStoredAgentProfileMappings();
    const savedAt = new Date().toISOString();
    const existingIndex = mappings.findIndex((entry) => entry.userProfileId === profile.id);

    const mapping: StoredAgentProfileConfigurationMapping = {
      id: existingIndex >= 0 ? mappings[existingIndex].id : uuid(),
      userProfileId: profile.id,
      userProfileName: profile.name,
      agentConfigurationId: config.id,
      agentConfigurationName: config.name,
      savedAt,
    };

    if (existingIndex >= 0) {
      mappings[existingIndex] = mapping;
    } else {
      mappings.push(mapping);
    }

    persistAgentProfileMappings(mappings);
    return mapping;
  },

  getAgentProfileConfigurationMappings: (): StoredAgentProfileConfigurationMapping[] => {
    return getStoredAgentProfileMappings();
  },

  deleteAgentProfileConfigurationMapping: (id: string) => {
    const mappings = getStoredAgentProfileMappings().filter((entry) => entry.id !== id);
    persistAgentProfileMappings(mappings);
  },

  /**
   * Deploy-linked-repo lookup with two layers of legacy fallbacks:
   *   1. ``besser_deploy_linked_<projectId>_<target>`` (current shape)
   *   2. ``besser_deploy_linked_<projectId>_chatbot`` for ``target === 'agent'``
   *      (the agent target was renamed from "chatbot")
   *   3. ``besser_deploy_linked_<projectId>`` (no suffix) for
   *      ``target === 'webapp'`` (the suffix was added later)
   */
  getDeployLinkedRepo: (projectId: string, target: string): DeployLinkedRepo | null => {
    const direct = parseDeployLinkedRepo(localStorage.getItem(deployLinkedRepoKey(projectId, target)));
    if (direct) return direct;
    const legacyKey = legacyDeployLinkedRepoKey(projectId, target);
    if (legacyKey) {
      return parseDeployLinkedRepo(localStorage.getItem(legacyKey));
    }
    return null;
  },

  setDeployLinkedRepo: (projectId: string, target: string, value: DeployLinkedRepo): void => {
    safeSetItem(deployLinkedRepoKey(projectId, target), JSON.stringify(value));
  },

  clearDeployLinkedRepo: (projectId: string, target: string): void => {
    localStorage.removeItem(deployLinkedRepoKey(projectId, target));
    const legacyKey = legacyDeployLinkedRepoKey(projectId, target);
    if (legacyKey) {
      localStorage.removeItem(legacyKey);
    }
  },

  /**
   * Merge personalization data carried in a project-export envelope into
   * existing localStorage state. Existing entries win on id collisions —
   * the user's already-saved configurations / profiles / mappings are never
   * overwritten by an import. Items with new ids are appended.
   *
   * Every imported model snapshot is lifted to the canonical v4 shape at
   * this boundary (develop-era envelopes carry v3 models), so localStorage
   * only ever holds v4 snapshots. ``agentBaseModels`` get the lift for free
   * via the normalizing ``persistAgentBaseModels`` chokepoint.
   *
   * ``activeAgentConfigurationId`` is applied only when the user has no
   * active configuration set yet, so importing a project doesn't yank the
   * active config out from under an in-progress session.
   */
  mergeImportedPersonalization: (data: {
    agentConfigurations?: StoredAgentConfiguration[];
    userProfiles?: StoredUserProfile[];
    agentProfileMappings?: StoredAgentProfileConfigurationMapping[];
    activeAgentConfigurationId?: string | null;
    agentBaseModels?: Record<string, UMLModel>;
  }): void => {
    if (Array.isArray(data.userProfiles) && data.userProfiles.length > 0) {
      const existing = getStoredUserProfiles();
      const existingIds = new Set(existing.map((p) => p.id));
      const merged = [...existing];
      for (const incoming of data.userProfiles) {
        if (!existingIds.has(incoming.id)) {
          const clone = JSON.parse(JSON.stringify(incoming)) as StoredUserProfile;
          clone.model = clone.model ? normalizeUmlModelSnapshot(clone.model) : clone.model;
          merged.push(clone);
        }
      }
      persistUserProfiles(merged);
    }

    if (Array.isArray(data.agentConfigurations) && data.agentConfigurations.length > 0) {
      const existing = getStoredAgentConfigurations();
      const existingIds = new Set(existing.map((c) => c.id));
      const merged = [...existing];
      for (const incoming of data.agentConfigurations) {
        if (!existingIds.has(incoming.id)) {
          const clone = JSON.parse(JSON.stringify(incoming)) as StoredAgentConfiguration;
          clone.baseAgentModel = clone.baseAgentModel ? normalizeUmlModelSnapshot(clone.baseAgentModel) : clone.baseAgentModel;
          clone.originalAgentModel = clone.originalAgentModel
            ? normalizeUmlModelSnapshot(clone.originalAgentModel)
            : clone.originalAgentModel;
          clone.personalizedAgentModel = clone.personalizedAgentModel
            ? normalizeUmlModelSnapshot(clone.personalizedAgentModel)
            : clone.personalizedAgentModel;
          merged.push(clone);
        }
      }
      persistAgentConfigurations(merged);
    }

    if (Array.isArray(data.agentProfileMappings) && data.agentProfileMappings.length > 0) {
      const existing = getStoredAgentProfileMappings();
      const existingIds = new Set(existing.map((m) => m.id));
      const merged = [...existing];
      for (const incoming of data.agentProfileMappings) {
        if (!existingIds.has(incoming.id)) {
          merged.push(JSON.parse(JSON.stringify(incoming)));
        }
      }
      persistAgentProfileMappings(merged);
    }

    if (data.agentBaseModels && typeof data.agentBaseModels === 'object') {
      const existing = getStoredAgentBaseModels();
      const merged: AgentBaseModelMap = { ...existing };
      for (const [diagramId, model] of Object.entries(data.agentBaseModels)) {
        if (!(diagramId in merged) && model) {
          merged[diagramId] = JSON.parse(JSON.stringify(model)) as UMLModel;
        }
      }
      persistAgentBaseModels(merged);
    }

    if (
      typeof data.activeAgentConfigurationId === 'string' &&
      data.activeAgentConfigurationId &&
      !localStorage.getItem(localStorageActiveAgentConfiguration)
    ) {
      const allConfigs = getStoredAgentConfigurations();
      if (allConfigs.some((c) => c.id === data.activeAgentConfigurationId)) {
        safeSetItem(localStorageActiveAgentConfiguration, data.activeAgentConfigurationId);
      }
    }
  },

  /**
   * One-shot v2 -> v3 migration hook. Call once at startup from the global
   * storage-migration runner (see ``shared/services/storage/storage-migration.ts``).
   * Idempotent — safe to invoke on every boot.
   */
  migrateToV3,

  /**
   * Lift stored personalization snapshots (agent base models, user
   * profiles, configuration snapshots) to the canonical v4 shape. Invoked by
   * the storage-migration runner (step 4 and, for installs that already
   * recorded a production step 4, step 5). Idempotent — safe to invoke on
   * every boot.
   */
  migrateToV4,
  /** Alias of ``migrateToV4`` under the name of the storage step that runs it. */
  migrateSnapshotsToV4Shape: migrateToV4,
};
