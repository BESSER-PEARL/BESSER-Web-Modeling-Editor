/* Agent configuration: defaults, normalisation, comparison and the export shapes. */
import { UMLModel, AGENT_LLM_PROVIDERS } from '@besser/wme';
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

export type AgentTransformationConfig = Partial<AgentConfigurationPayload> & { userProfileModel?: UMLModel };

export type MappingMatchedRule = {
  id?: string;
  label?: string;
  summary?: string;
  priority?: number;
  evidence?: string[];
};

export type MappingRecommendationSignals = {
  age: number | null;
  detectedLanguages: string[];
  isMultilingual: boolean;
};

// Feature flag — hides agent configuration fields whose runtime support
// isn't fully wired up yet (voice gender/speed, avatar upload, response
// timing). Flip to ``true`` to re-expose them in the UI; the underlying
// state + serialization are intentionally kept so turning this back on is
// a one-line change.
export const SHOW_WIP_AGENT_CONFIG_FIELDS = false;

export const baseTextModality = ['text'];
export const speechEnabledModality = ['text', 'speech'];

// The "default" interface colour is stored as a theme-token reference.
// Configs written before the React Flow migration (and the backend's
// recommendation allowlist) still carry the old Apollon token, so map it to
// the current one whenever a config is read.
export const DEFAULT_INTERFACE_COLOR = 'var(--besser-primary-contrast)';
export const LEGACY_DEFAULT_INTERFACE_COLOR = 'var(--apollon-primary-contrast)';

export const defaultInterfaceStyle: InterfaceStyleSetting = {
  size: 16,
  font: 'sans',
  lineSpacing: 1.5,
  alignment: 'left',
  color: DEFAULT_INTERFACE_COLOR,
  contrast: 'medium',
};

export const defaultVoiceStyle: VoiceStyleSetting = {
  gender: 'male',
  speed: 1,
};

export const INTERFACE_SIZE_MIN = 10;
export const INTERFACE_SIZE_MAX = 32;
export const INTERFACE_LINE_SPACING_MIN = 1;
export const INTERFACE_LINE_SPACING_MAX = 3;

export type InterfaceColorOption = {
  value: string;
  key: string;
  swatch: string;
};

export const interfaceColorOptions: InterfaceColorOption[] = [
  {
    value: DEFAULT_INTERFACE_COLOR,
    key: 'default',
    swatch: 'var(--besser-primary-contrast)',
  },
  {
    value: '#000000',
    key: 'black',
    swatch: '#000000',
  },
  {
    value: '#1f2937',
    key: 'darkSlate',
    swatch: '#1f2937',
  },
  {
    value: '#475569',
    key: 'slate',
    swatch: '#475569',
  },
  {
    value: '#1d4ed8',
    key: 'blue',
    swatch: '#1d4ed8',
  },
  {
    value: '#0f766e',
    key: 'teal',
    swatch: '#0f766e',
  },
  {
    value: '#ffffff',
    key: 'white',
    swatch: '#ffffff',
  },
];

/**
 * The configuration's enum choices for analytics; never its names, profile or model. A loaded
 * or uploaded config holds whatever its file says, so only known option values are sent.
 */
export const AGENT_PLATFORMS = new Set(['streamlit', 'websocket', 'telegram']);
export const INTENT_TECHNOLOGIES = new Set<string>(['classical', 'llm-based']);
export const LANGUAGE_NAME = /^[a-z]{2,20}$/;
export const AGENT_PROVIDERS = new Set<string>(AGENT_LLM_PROVIDERS);
export const knownOnly = (value: unknown, allowed: ReadonlySet<string> | RegExp): string | undefined =>
  typeof value === 'string' && (allowed instanceof RegExp ? allowed.test(value) : allowed.has(value))
    ? value
    : undefined;

export const agentConfigProperties = (config: {
  agentPlatform?: string;
  agentLanguage?: string;
  intentRecognitionTechnology?: string;
  llm?: object;
}) => ({
  agent_platform: knownOnly(config.agentPlatform, AGENT_PLATFORMS),
  agent_language: knownOnly(config.agentLanguage, LANGUAGE_NAME),
  intent_recognition: knownOnly(config.intentRecognitionTechnology, INTENT_TECHNOLOGIES),
  llm_provider: knownOnly(config.llm && 'provider' in config.llm ? config.llm.provider : undefined, AGENT_PROVIDERS),
});

export const createDefaultConfig = (): AgentConfigurationPayload => ({
  agentLanguage: 'original',
  inputModalities: [...baseTextModality],
  outputModalities: [...baseTextModality],
  agentPlatform: 'streamlit',
  responseTiming: 'instant',
  agentStyle: 'original',
  llm: { provider: 'openai', model: 'gpt-5' },
  languageComplexity: 'original',
  sentenceLength: 'original',
  interfaceStyle: { ...defaultInterfaceStyle },
  voiceStyle: { ...defaultVoiceStyle },
  avatar: null,
  useAbbreviations: false,
  adaptContentToUserProfile: false,
  userProfileName: null,
  intentRecognitionTechnology: 'llm-based',
});

export const normalizeAgentLanguage = (value?: string): string => {
  if (!value || value === 'none') {
    return 'original';
  }
  return value;
};

export const normalizeModalityList = (value?: string[]): string[] =>
  Array.isArray(value) && value.includes('speech') ? [...speechEnabledModality] : [...baseTextModality];

export const normalizeInterfaceStyle = (value?: InterfaceStyleSetting): InterfaceStyleSetting => {
  const style = { ...defaultInterfaceStyle, ...(value || {}) };
  if (typeof style.color === 'string' && style.color.replace(/\s+/g, '') === LEGACY_DEFAULT_INTERFACE_COLOR) {
    style.color = DEFAULT_INTERFACE_COLOR;
  }
  return style;
};

export const normalizeVoiceStyle = (value?: VoiceStyleSetting): VoiceStyleSetting => ({
  ...defaultVoiceStyle,
  ...(value || {}),
});

export const normalizeAgentConfiguration = (
  raw?: Partial<AgentConfigurationPayload> & Record<string, any>,
): AgentConfigurationPayload => {
  if (!raw) {
    return createDefaultConfig();
  }

  let llm: AgentLLMNameConfiguration | AgentLLMConfiguration | Record<string, never> = {};
  if (raw.llm && typeof raw.llm === 'object') {
    const llmRaw = raw.llm as Partial<AgentLLMNameConfiguration & AgentLLMConfiguration>;
    const name = typeof llmRaw.name === 'string' ? llmRaw.name : '';
    if (name) {
      llm = { name };
    } else {
      const provider = (llmRaw.provider ?? '') as AgentLLMProvider;
      const model = (llmRaw.model ?? '') as string;
      if (provider) {
        llm = { provider, model };
      }
    }
  }

  const intentRecognitionTechnology: IntentRecognitionTechnology =
    raw.intentRecognitionTechnology === 'llm-based' ? 'llm-based' : 'classical';

  const normalizedProfileName = typeof raw.userProfileName === 'string' ? raw.userProfileName.trim() : '';

  return {
    agentLanguage: normalizeAgentLanguage(raw.agentLanguage),
    inputModalities: normalizeModalityList(raw.inputModalities),
    outputModalities: normalizeModalityList(raw.outputModalities),
    agentPlatform: raw.agentPlatform || 'streamlit',
    responseTiming: raw.responseTiming || 'instant',
    agentStyle: raw.agentStyle || 'original',
    llm,
    languageComplexity: (raw.languageComplexity as AgentLanguageComplexity) || 'original',
    sentenceLength: (raw.sentenceLength as AgentSentenceLength) || 'original',
    interfaceStyle: normalizeInterfaceStyle(raw.interfaceStyle),
    voiceStyle: normalizeVoiceStyle(raw.voiceStyle),
    avatar: raw.avatar || null,
    useAbbreviations: raw.useAbbreviations ?? false,
    adaptContentToUserProfile: Boolean(raw.adaptContentToUserProfile),
    userProfileName: normalizedProfileName || null,
    intentRecognitionTechnology,
  };
};

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const areArraysEqual = (left: unknown[], right: unknown[]): boolean => {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => deepEqual(value, right[index]));
};

export const deepEqual = (left: unknown, right: unknown): boolean => {
  if (left === right) {
    return true;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    return areArraysEqual(left, right);
  }

  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);

    if (leftKeys.length !== rightKeys.length) {
      return false;
    }

    return leftKeys.every((key) => deepEqual(left[key], right[key]));
  }

  return false;
};

export const hasLLMConfiguration = (
  value: AgentConfigurationPayload['llm'],
): value is AgentLLMNameConfiguration | AgentLLMConfiguration =>
  ('name' in value && Boolean((value as AgentLLMNameConfiguration).name)) ||
  ('provider' in value && Boolean((value as AgentLLMConfiguration).provider));

export const buildSparseGenerationConfig = (config: AgentConfigurationPayload): Partial<AgentConfigurationPayload> => {
  const defaults = createDefaultConfig();
  const normalizedConfig: AgentConfigurationPayload = {
    ...config,
    agentLanguage: normalizeAgentLanguage(config.agentLanguage),
    inputModalities: normalizeModalityList(config.inputModalities),
    outputModalities: normalizeModalityList(config.outputModalities),
    llm: hasLLMConfiguration(config.llm) ? config.llm : {},
  };

  const sparseConfig: Partial<AgentConfigurationPayload> = {};
  const configKeys = Object.keys(normalizedConfig) as Array<keyof AgentConfigurationPayload>;

  configKeys.forEach(<K extends keyof AgentConfigurationPayload>(key: K) => {
    if (!deepEqual(normalizedConfig[key], defaults[key])) {
      sparseConfig[key] = normalizedConfig[key];
    }
  });

  return sparseConfig;
};

export const buildStructuredExport = (config: AgentConfigurationPayload) => ({
  presentation: {
    agentLanguage: config.agentLanguage,
    agentStyle: config.agentStyle,
    languageComplexity: config.languageComplexity,
    sentenceLength: config.sentenceLength,
    interfaceStyle: config.interfaceStyle,
    voiceStyle: config.voiceStyle,
    avatar: config.avatar,
    useAbbreviations: config.useAbbreviations,
  },
  modality: {
    inputModalities: config.inputModalities,
    outputModalities: config.outputModalities,
  },
  behavior: {
    responseTiming: config.responseTiming,
  },
  content: {
    adaptContentToUserProfile: config.adaptContentToUserProfile,
    userProfileName: config.userProfileName,
  },
  system: {
    agentPlatform: config.agentPlatform,
    intentRecognitionTechnology: config.intentRecognitionTechnology,
    llm: config.llm,
  },
});

export const flattenStructuredConfig = (raw: any): Partial<AgentConfigurationPayload> => {
  if (!raw || typeof raw !== 'object') {
    return raw || {};
  }

  const structuredKeys = ['presentation', 'modality', 'behavior', 'content', 'system'];
  const isStructured = structuredKeys.some((key) => key in raw);
  if (!isStructured) {
    return raw;
  }

  const presentation = raw.presentation || {};
  const modality = raw.modality || {};
  const behavior = raw.behavior || {};
  const content = raw.content || {};
  const system = raw.system || {};

  return {
    agentLanguage: presentation.agentLanguage,
    agentStyle: presentation.agentStyle,
    languageComplexity: presentation.languageComplexity,
    sentenceLength: presentation.sentenceLength,
    interfaceStyle: presentation.interfaceStyle,
    voiceStyle: presentation.voiceStyle,
    avatar: presentation.avatar,
    useAbbreviations: presentation.useAbbreviations,
    inputModalities: modality.inputModalities,
    outputModalities: modality.outputModalities,
    responseTiming: behavior.responseTiming,
    adaptContentToUserProfile: content.adaptContentToUserProfile,
    userProfileName: content.userProfileName,
    agentPlatform: system.agentPlatform,
    intentRecognitionTechnology: system.intentRecognitionTechnology,
    llm: system.llm,
  };
};

export const cloneModel = (model: UMLModel): UMLModel => JSON.parse(JSON.stringify(model)) as UMLModel;
