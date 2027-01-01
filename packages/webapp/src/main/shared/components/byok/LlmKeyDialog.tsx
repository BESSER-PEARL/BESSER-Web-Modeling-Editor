/**
 * LlmKeyDialog — the ONE shared bring-your-own-key (BYOK) dialog for the app.
 *
 * Reachable from every surface that needs the user's LLM key (the assistant
 * popup, the assistant drawer, and the Settings page), all backed by a single
 * unified sessionStorage key (`shared/services/llmKeyStorage`). Enter the key
 * once → it powers BOTH the modeling assistant AND the Spec-Driven generator.
 *
 * Presentational + storage only: on save it writes the unified key, optionally
 * arms a live agent socket (via the minimal `client` prop), and calls
 * `onSaved` so each caller can run its own follow-up (e.g. flip a Redux
 * "key present" flag). The raw key NEVER enters Redux and is NEVER logged.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { ChevronDown, KeyRound, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SecretInput } from '@/components/ui/secret-input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  clearLlmKey,
  isAssistantKeyProvider,
  isKeyProvider,
  KEY_PROVIDERS,
  readFreeTierModel,
  readFreeTierSelected,
  readLlmBudget,
  readLlmKey,
  readSimpleLlmKey,
  requestAssistantKeyArm,
  writeFreeTierModel,
  writeFreeTierSelected,
  writeLlmBudget,
  writeLlmKey,
  writeSimpleLlmKey,
  type KeyProvider,
  type LlmKey,
  type LlmProvider,
} from '../../services/llmKeyStorage';
import { getDemoToken } from '../../services/demoMode';
import { isPilotSession } from '@/main/shared/services/telemetry/pilotTelemetry';
import { track, type AnalyticsEvents } from '@/main/shared/services/analytics/events';
import {
  defaultFreeModelId,
  preferredFreeModelId,
  FALLBACK_SMART_GEN_CONFIG,
  freeModelLabel,
  getSpecDrivenConfig,
  peekSpecDrivenConfig,
  type SpecDrivenCatalogProvider,
  type SpecDrivenFreeTier,
} from '../../services/specDrivenConfig';

const DEFAULT_LOCAL_BASE_URL = 'http://localhost:11434/v1';

// Last-resort bounds for the Spec-Driven run budget, used ONLY until the
// server's real caps arrive from GET /spec-driven/config (and if that call
// fails). Not the source of truth: a stale hardcoded mirror silently becomes
// the binding limit and kills runs the backend would allow.
const RUN_BUDGET_FALLBACK = {
  defaultCostUsd: 5,
  maxCostUsd: 5,
  defaultRuntimeMin: 20,
  maxRuntimeMin: 40,
} as const;

/** Minimal shape of an agent client we can arm — avoids importing a feature. */
export interface LlmKeyArmableClient {
  /** 'error' when the connection is down: the key then reaches it on reconnect. */
  setUserApiKey: (key: {
    apiKey: string;
    provider?: string;
    model?: string;
    baseUrl?: string;
  }) => 'sent' | 'queued' | 'error' | void;
}

export interface LlmKeySavedDetail {
  provider: LlmProvider;
  apiKey: string;
  /** Effective model override, or empty string for "use backend default". */
  model: string;
  /** The user's OpenAI-compatible base URL for 'local', or undefined. */
  baseUrl?: string;
}

export interface LlmKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional live agent client — armed immediately on save when provided. */
  client?: LlmKeyArmableClient;
  /** Fired after a successful save (write + optional arm). */
  onSaved?: (detail: LlmKeySavedDetail) => void;
  /** Fired after the key is removed. */
  onRemoved?: () => void;
  title?: string;
  description?: React.ReactNode;
  /** Label for the primary button. Defaults to "Save". */
  saveLabel?: string;
  /** Show the collapsible "Spec-Driven Agent settings" (run budget). Default true. */
  showRunBudget?: boolean;
  /**
   * Open with the key-entry flow even when the free tier is the user's
   * current selection. For surfaces whose affordance is explicitly about
   * entering a key (the chat's "use your own API key" link, the assistant's
   * add-key buttons) — the Free option stays available in the dropdown, it
   * just is not preselected. Default false (neutral settings surfaces
   * reflect the current selection).
   */
  preferKeyEntry?: boolean;
  /**
   * Provider preselected on open, ahead of the stored key's provider. For
   * surfaces that cannot use the saved one (e.g. Knowledge Graph refinement
   * accepts Anthropic, OpenAI, Mistral or Nebius keys, not PIA or local, so it
   * passes `anthropic` when the saved key is unusable there): the user lands on
   * a provider that works instead of whatever was saved last. The saved model
   * is only carried over when it belongs to the preselected provider. The user
   * can still pick another; saving replaces the single shared key either way.
   */
  preferProvider?: LlmProvider;
  /** Which surface opened the dialog, for analytics. */
  surface?: LlmKeyDialogSurface;
}

interface ProviderOption {
  value: LlmProvider;
  label: string;
  placeholder: string;
  /** Set when the placeholder is wording, not a key pattern. */
  placeholderKey?: string;
  hint: string;
  expectedPrefix: string;
}

type ProviderCopy = Omit<ProviderOption, 'value'>;

const PROVIDER_COPY: Record<KeyProvider, ProviderCopy> = {
  anthropic: {
    label: 'Anthropic (Claude)',
    placeholder: 'sk-ant-...',
    hint: 'Keys typically start with sk-ant-',
    expectedPrefix: 'sk-ant-',
  },
  openai: {
    label: 'OpenAI (GPT)',
    placeholder: 'sk-...',
    hint: 'Keys typically start with sk-',
    expectedPrefix: 'sk-',
  },
  mistral: {
    label: 'Mistral',
    placeholder: 'Your Mistral API key',
    placeholderKey: 'shared.byok.placeholder.mistral',
    hint: 'Paste your Mistral API key (no fixed prefix)',
    expectedPrefix: '',
  },
  nebius: {
    label: 'Nebius Token Factory',
    placeholder: 'Your Nebius Token Factory API key',
    placeholderKey: 'shared.byok.placeholder.nebius',
    hint:
      'Open-weight models on Nebius. Powers the Spec-Driven generator; the ' +
      'modeling assistant keeps using its default model. No fixed key prefix.',
    expectedPrefix: '',
  },
  // Gateways whose endpoint, models and wording come from the server's model
  // catalog; offered only where the server lists them.
  pia: {
    label: 'PIA (LIST)',
    placeholder: 'sk-...',
    hint: 'Your personal gateway key.',
    expectedPrefix: '',
  },
  gateway: {
    label: 'Gateway',
    placeholder: 'Your API key',
    placeholderKey: 'shared.byok.placeholder.gateway',
    hint: 'Your personal gateway key.',
    expectedPrefix: '',
  },
  local: {
    label: 'Local (self-hosted)',
    placeholder: 'ollama (any value)',
    placeholderKey: 'shared.byok.placeholder.local',
    hint: 'A local OpenAI-compatible server (Ollama, llama.cpp, vLLM, LM Studio…). Most need no key — leave it as "ollama".',
    expectedPrefix: '',
  },
};

/** The key providers, in LLM_PROVIDERS order; 'free' has its own option below. */
export const PROVIDER_OPTIONS: readonly ProviderOption[] = KEY_PROVIDERS.map((value) => ({
  value,
  ...PROVIDER_COPY[value],
}));

/** The built-in options with their wording in the user's language; labels are provider names. */
const _builtInOptions = (t: TFunction): ProviderOption[] =>
  PROVIDER_OPTIONS.map((option) => ({
    ...option,
    placeholder: option.placeholderKey ? t(option.placeholderKey, option.placeholder) : option.placeholder,
    hint: t(`shared.byok.hint.${option.value}`, option.hint),
  }));

/** A provider's display name: the server catalog's, else the built-in one. */
export function llmProviderLabel(provider: string): string {
  const entry = peekSpecDrivenConfig()?.providers.find((p) => p.id === provider);
  if (entry) return entry.label;
  return isKeyProvider(provider) ? PROVIDER_COPY[provider].label : provider;
}

/**
 * The keyless free tier. Offered in the dropdown only when the backend
 * advertises it (GET /spec-driven/config → free_tier.available), so a deploy
 * without the hosted endpoint never shows an option that cannot run. Selecting
 * it hides the API-key input; the model comes from the server's free-model
 * list. Applies to the Spec-Driven generator — the assistant keeps using the
 * stored BYOK key (or its server default) unchanged.
 */
const _freeProviderOption = (t: TFunction): ProviderOption => ({
  value: 'free',
  label: t('shared.byok.freeLabel', 'Free — included, no key required'),
  placeholder: '',
  hint: '',
  expectedPrefix: '',
});

/**
 * pia/gateway/local are OpenAI-compatible endpoints with no server-side default
 * model and keys of any shape. A gateway's endpoint is resolved by the server
 * from its model catalog; local's is the user's.
 */
function _isCustomEndpoint(provider: LlmProvider): boolean {
  return provider === 'pia' || provider === 'gateway' || provider === 'local';
}

/**
 * 'local' only works when the WME BACKEND runs locally (it opens the URL, not
 * the browser), so it is offered only on a localhost deployment.
 */
function _isLocalDeployment(): boolean {
  try {
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  } catch {
    return false;
  }
}

interface ModelPreset {
  value: string;
  label: string;
}

export const CUSTOM_MODEL_VALUE = '__custom__';

// Sentinel for "no explicit model" — the backend then picks its default for the
// provider. This is the DEFAULT selection so nothing specific is pre-chosen.
export const DEFAULT_MODEL_VALUE = '';

// The model lists come from the server's model catalog (GET /spec-driven/config
// → providers). These are the last resort when it cannot be read: vendors keep
// "Recommended default" and Custom, local keeps one real model to preselect.
// 'free' renders its own block from free_tier.models; its entry only keeps the
// record total over LlmProvider.
const FALLBACK_MODEL_PRESETS: Record<LlmProvider, readonly ModelPreset[]> = {
  anthropic: [],
  openai: [],
  mistral: [],
  nebius: [],
  pia: [],
  gateway: [],
  local: [{ value: 'qwen2.5-coder:7b', label: 'qwen2.5-coder:7b' }],
  free: [{ value: DEFAULT_MODEL_VALUE, label: 'Server default (no key required)' }],
};

type ModelPresets = Record<LlmProvider, readonly ModelPreset[]>;

/** Each provider's model choices: the catalog's when it lists the provider. */
function _modelPresets(catalog: readonly SpecDrivenCatalogProvider[], t: TFunction): ModelPresets {
  const custom: ModelPreset = { value: CUSTOM_MODEL_VALUE, label: t('shared.byok.modelCustom', 'Custom model ID…') };
  const presets: ModelPresets = { ...FALLBACK_MODEL_PRESETS };
  for (const entry of catalog) {
    if (entry.id in presets && entry.id !== 'free') {
      // The default-flagged model first, so pia/local preselect it.
      const models = [...entry.models].sort((a, b) => Number(b.default) - Number(a.default));
      presets[entry.id as LlmProvider] = models.map((m) => ({ value: m.id, label: m.label }));
    }
  }
  for (const provider of Object.keys(presets) as LlmProvider[]) {
    if (provider !== 'free') presets[provider] = [...presets[provider], custom];
  }
  return presets;
}

/**
 * The providers to offer: the catalog's, in its order and with its wording;
 * the built-in vendors when there is no catalog. 'local' needs a local backend.
 */
function _providerOptions(catalog: readonly SpecDrivenCatalogProvider[], t: TFunction): ProviderOption[] {
  const builtInOptions = _builtInOptions(t);
  const builtIn = new Map(builtInOptions.map((p) => [p.value, p]));
  const options: ProviderOption[] = catalog.length
    ? catalog.flatMap((entry) => {
        const known = builtIn.get(entry.id as LlmProvider);
        if (!known) return [];
        return [{
          ...known,
          label: entry.label,
          hint: entry.hint ?? known.hint,
          expectedPrefix: entry.key_prefix ?? known.expectedPrefix,
        }];
      })
    : builtInOptions.filter((p) => p.value !== 'pia' && p.value !== 'gateway');
  return _isLocalDeployment() ? options : options.filter((p) => p.value !== 'local');
}

/** Example id shown in the custom model field. */
const CUSTOM_MODEL_EXAMPLE: Record<LlmProvider, string> = {
  anthropic: 'claude-opus-4-8',
  openai: 'gpt-4.1',
  mistral: 'mistral-medium-latest',
  nebius: 'Qwen/Qwen3-235B-A22B-Instruct-2507',
  pia: 'claude-opus-4-8',
  gateway: 'vendor/model-name',
  local: 'qwen2.5-coder:14b',
  free: '',
} as const;

// Stored ids that were presets before and now have a preset under another
// name. The dated Haiku snapshot still works, but the alias is the preset.
const LEGACY_MODEL_ALIASES: Partial<Record<LlmProvider, Record<string, string>>> = {
  anthropic: { 'claude-haiku-4-5-20251001': 'claude-haiku-4-5' },
};

function _classifyStoredModel(
  provider: LlmProvider,
  storedRaw: string | undefined,
  presets: ModelPresets,
): { choice: string; custom: string } {
  const stored = (storedRaw && LEGACY_MODEL_ALIASES[provider]?.[storedRaw]) || storedRaw;
  if (!stored) {
    // pia/local have no server-side "default" that maps to a real model, so
    // pre-select their first preset. anthropic/openai/mistral use the "Recommended default"
    // sentinel (the backend picks a sensible default for those).
    if (_isCustomEndpoint(provider)) {
      return { choice: presets[provider][0].value, custom: '' };
    }
    // No stored model → the "Recommended default" option (backend picks the default).
    return { choice: DEFAULT_MODEL_VALUE, custom: '' };
  }
  const matchesPreset = presets[provider].some(
    (p) => p.value !== CUSTOM_MODEL_VALUE && p.value === stored,
  );
  if (matchesPreset) {
    return { choice: stored, custom: '' };
  }
  return { choice: CUSTOM_MODEL_VALUE, custom: stored };
}

/** Infer the provider from the key prefix; null when ambiguous. */
function _inferProviderFromKey(trimmedKey: string): LlmProvider | null {
  if (!trimmedKey) return null;
  if (trimmedKey.startsWith('sk-ant-')) return 'anthropic';
  if (trimmedKey.startsWith('sk-')) return 'openai';
  return null;
}

function _providerLabel(
  provider: LlmProvider | null,
  options: readonly ProviderOption[],
  t: TFunction,
): string {
  const found = options.find((p) => p.value === provider);
  return found ? found.label : t('shared.byok.otherProvider', 'the other provider');
}

type LlmKeySaveProblem = AnalyticsEvents['llm_key_save_failed']['reason'];

/** What the user has entered for one model, before it is checked and saved. */
interface ModelDraft {
  provider: LlmProvider;
  /** The typed key, trimmed. */
  apiKey: string;
  modelChoice: string;
  customModel: string;
  baseUrl: string;
}

/** The second model's draft; it is never the keyless tier. */
type SimpleDraft = ModelDraft & { provider: KeyProvider };

/** The model id a draft stands for, or '' for the backend's default. */
const _effectiveModel = (draft: Pick<ModelDraft, 'modelChoice' | 'customModel'>): string =>
  draft.modelChoice === CUSTOM_MODEL_VALUE ? draft.customModel.trim() : draft.modelChoice;

/** A provider's models, with a field for an id that is not among them. */
const ModelPicker: React.FC<{
  id: string;
  provider: LlmProvider;
  presets: ModelPresets;
  choice: string;
  custom: string;
  onChoice: (choice: string) => void;
  onCustom: (custom: string) => void;
}> = ({ id, provider, presets, choice, custom, onChoice, onCustom }) => {
  const { t } = useTranslation();
  return (
    <>
      <Label htmlFor={id}>{t('shared.byok.model', 'Model (optional)')}</Label>
      <select
        id={id}
        value={choice}
        onChange={(e) => onChoice(e.target.value)}
        className="block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
      >
        <option value={DEFAULT_MODEL_VALUE}>{t('shared.byok.modelRecommended', 'Recommended default')}</option>
        {presets[provider].map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      {choice === CUSTOM_MODEL_VALUE && (
        <Input
          id={`${id}-custom`}
          type="text"
          value={custom}
          onChange={(e) => onCustom(e.target.value)}
          placeholder={t('shared.byok.modelExample', 'e.g. {{example}}', { example: CUSTOM_MODEL_EXAMPLE[provider] })}
          autoComplete="off"
          spellCheck={false}
        />
      )}
    </>
  );
};

/** The places that open the key dialog. */
export type LlmKeyDialogSurface = 'assistant' | 'spec_driven' | 'kg_refine' | 'project_settings';

export const LlmKeyDialog: React.FC<LlmKeyDialogProps> = ({
  open,
  onOpenChange,
  client,
  onSaved,
  onRemoved,
  title,
  description,
  saveLabel,
  showRunBudget = true,
  preferKeyEntry = false,
  preferProvider,
  surface,
}) => {
  const { t } = useTranslation();
  const [provider, setProvider] = useState<LlmProvider>('anthropic');
  const [apiKey, setApiKey] = useState<string>('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [keyPresent, setKeyPresent] = useState<boolean>(false);
  // "Remove key" is staged and only committed on Save, so Cancel keeps the key.
  const [removePending, setRemovePending] = useState<boolean>(false);
  const [providerLockedByUser, setProviderLockedByUser] = useState<boolean>(false);
  const [modelChoice, setModelChoice] = useState<string>(DEFAULT_MODEL_VALUE);
  const [customModel, setCustomModel] = useState<string>('');
  const [baseUrl, setBaseUrl] = useState<string>('');
  // The optional second model, for a run's simple tasks; null until the user adds one.
  const [simple, setSimple] = useState<SimpleDraft | null>(null);
  const [simpleError, setSimpleError] = useState<string | null>(null);
  const [budgetOpen, setBudgetOpen] = useState<boolean>(false);
  const [maxCostInput, setMaxCostInput] = useState<string>(
    String(RUN_BUDGET_FALLBACK.defaultCostUsd),
  );
  const [maxRuntimeMinInput, setMaxRuntimeMinInput] = useState<string>(
    String(RUN_BUDGET_FALLBACK.defaultRuntimeMin),
  );
  // Server-published run-budget caps. The config service already validates
  // that all four values are finite numbers, so they are safe to use directly.
  const [caps, setCaps] = useState(FALLBACK_SMART_GEN_CONFIG.caps);
  const budgetBounds = useMemo(
    () => ({
      defaultCostUsd: caps.default_max_cost_usd,
      maxCostUsd: caps.max_cost_usd_hard_cap,
      defaultRuntimeMin: Math.max(1, Math.round(caps.default_max_runtime_seconds / 60)),
      maxRuntimeMin: Math.max(1, Math.round(caps.max_runtime_seconds_hard_cap / 60)),
    }),
    [caps],
  );
  // Free-tier advertisement from GET /spec-driven/config (cached module-level).
  // Starts at the fallback (unavailable) so an old backend never shows a Free
  // option that cannot run.
  const [freeTier, setFreeTier] = useState<SpecDrivenFreeTier>(
    FALLBACK_SMART_GEN_CONFIG.free_tier,
  );
  const [freeModelChoice, setFreeModelChoice] = useState<string>('');
  // Ref mirror of providerLockedByUser for the async config callback below —
  // a manual provider pick made while the config is still loading must not be
  // overridden by the free-tier preselect.
  const providerLockedRef = useRef(false);
  // The same for a model pick: the catalog arriving late must not undo it.
  const modelTouchedRef = useRef(false);
  // The server's model catalog. Starts from the last loaded config, so a
  // dialog opened after the first load renders the server's lists at once.
  const [catalog, setCatalog] = useState<readonly SpecDrivenCatalogProvider[]>(
    () => peekSpecDrivenConfig()?.providers ?? [],
  );
  const modelPresets = useMemo(() => _modelPresets(catalog, t), [catalog, t]);
  const providerOptions = useMemo(() => _providerOptions(catalog, t), [catalog, t]);

  // The keyless Free tier is offered first whenever the backend advertises it.
  const visibleProviderOptions = useMemo(
    () => (freeTier.available ? [_freeProviderOption(t), ...providerOptions] : providerOptions),
    [freeTier.available, providerOptions, t],
  );

  // Provider, model and base URL from the stored key, for the providers this
  // catalog offers.
  const applyStoredSelection = (providers: readonly SpecDrivenCatalogProvider[]) => {
    const offered = _providerOptions(providers, t);
    const presets = _modelPresets(providers, t);
    const stored = readLlmKey();
    let nextProvider = preferProvider ?? stored?.provider ?? 'anthropic';
    // A stored provider this server does not offer (a pia key on a server
    // without the gateway, a local key on the hosted editor) would otherwise
    // render a provider that isn't in the list.
    if (nextProvider !== 'free' && !offered.some((p) => p.value === nextProvider)) {
      nextProvider = 'anthropic';
    }
    setProvider(nextProvider);
    // A saved model belongs to the saved provider: when another provider is
    // preselected (preferProvider, or an unoffered one), its id would land in
    // the custom-model box of the wrong provider.
    const classified = _classifyStoredModel(
      nextProvider,
      stored?.provider === nextProvider ? stored?.model : undefined,
      presets,
    );
    setModelChoice(classified.choice);
    setCustomModel(classified.custom);
    // Only 'local' has a base URL field (default Ollama); pia's endpoint is the
    // server's.
    const storedBase = stored?.provider === 'local' ? stored.baseUrl ?? '' : '';
    setBaseUrl(nextProvider === 'local' ? storedBase || DEFAULT_LOCAL_BASE_URL : '');
    const second = readSimpleLlmKey();
    setSimple(
      second && offered.some((p) => p.value === second.provider)
        ? newSimpleDraft(second.provider, presets, second)
        : null,
    );
  };

  /** A second model on `provider`, with what is stored for it, else that provider's first choice. */
  const newSimpleDraft = (next: KeyProvider, presets: ModelPresets, stored?: LlmKey): SimpleDraft => {
    const { choice, custom } = _classifyStoredModel(next, stored?.model, presets);
    return {
      provider: next,
      apiKey: '',
      modelChoice: choice,
      customModel: custom,
      baseUrl: next === 'local' ? stored?.baseUrl || DEFAULT_LOCAL_BASE_URL : '',
    };
  };

  const changeSimple = (next: SimpleDraft | null) => {
    modelTouchedRef.current = true;
    setSimple(next);
    setSimpleError(null);
  };

  // Fetch the free-tier advertisement when the dialog opens; hydrate the
  // free-model choice (stored id wins only while the server still advertises
  // it) and preselect the Free provider when the free tier is the user's
  // latest recorded choice and no manual pick has happened meanwhile.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const openedWithCatalog = peekSpecDrivenConfig() !== null;
    void getSpecDrivenConfig().then((cfg) => {
      if (cancelled) return;
      setFreeTier(cfg.free_tier);
      setCaps(cfg.caps);
      setCatalog(cfg.providers);
      // Opened before any config had loaded: the form was filled from the
      // fallback lists. Fill it again from the catalog unless the user has
      // already picked something.
      if (!openedWithCatalog && !providerLockedRef.current && !modelTouchedRef.current) {
        applyStoredSelection(cfg.providers);
      }
      const storedFreeModel = readFreeTierModel();
      const freeModels = cfg.free_tier.models;
      // An explicit stored choice always wins. Otherwise a telemetry session
      // gets the server's pilot_model and everyone else the ordinary default.
      setFreeModelChoice(
        storedFreeModel && freeModels.some((m) => m.id === storedFreeModel)
          ? storedFreeModel
          : preferredFreeModelId(cfg.free_tier, isPilotSession()),
      );
      // Preselect Free only when it is unambiguously the user's current
      // setup: opted in AND no BYOK key stored. A user who has a stored key
      // usually opens this dialog to manage that key — keep their provider
      // selected so the key flow is immediately usable (Free stays one pick
      // away in the dropdown). Surfaces whose affordance is explicitly
      // key entry opt out entirely via `preferKeyEntry`.
      if (
        cfg.free_tier.available &&
        !preferKeyEntry &&
        readFreeTierSelected() &&
        readLlmKey() === null &&
        !providerLockedRef.current
      ) {
        setProvider('free');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, preferKeyEntry]);

  useEffect(() => {
    if (!open) return;
    setApiKey('');
    setSaveError(null);
    setSimpleError(null);
    setRemovePending(false);
    setProviderLockedByUser(false);
    providerLockedRef.current = false;
    modelTouchedRef.current = false;
    // A second model's key can be left alone, and can be removed then, too.
    setKeyPresent((readLlmKey() ?? readSimpleLlmKey()) !== null);
    applyStoredSelection(catalog);
    const budget = readLlmBudget();
    setMaxCostInput(String(budget?.maxCostUsd ?? budgetBounds.defaultCostUsd));
    setMaxRuntimeMinInput(
      String(
        Math.round((budget?.maxRuntimeSeconds ?? budgetBounds.defaultRuntimeMin * 60) / 60),
      ),
    );
    setBudgetOpen(false);
  }, [open, preferProvider]);

  useEffect(() => {
    const presetValues = new Set(modelPresets[provider].map((p) => p.value));
    if (
      modelChoice !== DEFAULT_MODEL_VALUE &&
      modelChoice !== CUSTOM_MODEL_VALUE &&
      !presetValues.has(modelChoice)
    ) {
      setModelChoice(DEFAULT_MODEL_VALUE); // fall back to the default when switching providers
      setCustomModel('');
    }
  }, [provider, modelChoice, modelPresets]);

  const isFreeProvider = provider === 'free';
  // The server's free-model allowlist. A choice is offered only when it holds
  // more than one entry (primary + configured fallback).
  const freeModels = freeTier.models;

  const typedKey = apiKey.trim();
  // The stored key is never put back in the field, so an empty field on the
  // provider it belongs to means "keep it": changing only the model is saved
  // with the stored key. A staged removal or another provider needs a new key.
  // Read on every render, not memoised: the dialog stays mounted between
  // openings, and another save can replace the stored key meanwhile.
  const storedKeyForProvider = (() => {
    if (!keyPresent || removePending) return '';
    const stored = readLlmKey();
    return stored?.provider === provider ? stored.apiKey : '';
  })();
  const keepsStoredKey = typedKey.length === 0 && storedKeyForProvider.length > 0;
  const trimmedKey = keepsStoredKey ? storedKeyForProvider : typedKey;
  // The free tier needs no key, so it is always saveable when selected.
  const canSave = isFreeProvider || trimmedKey.length > 0 || removePending;

  // Only a generation on the user's own key uses a second model, so it is not
  // offered on the server-paid tiers, nor where the run settings are hidden.
  const simpleOffered = showRunBudget && !isFreeProvider && getDemoToken() === null;
  const simpleSharesKey = simple?.provider === provider;
  // Like the first key: an empty field keeps the key stored for that provider.
  const simpleStoredKey =
    simple && !removePending
      ? [readSimpleLlmKey(), readLlmKey()].find((k) => k?.provider === simple.provider)?.apiKey ?? ''
      : '';
  const simpleOption = providerOptions.find((p) => p.value === simple?.provider);

  const selectedProvider = useMemo(
    () =>
      providerOptions.find((p) => p.value === provider) ??
      _builtInOptions(t).find((p) => p.value === provider) ??
      PROVIDER_OPTIONS[0],
    [provider, providerOptions, t],
  );

  const formatLooksWrong =
    typedKey.length > 0 && !typedKey.startsWith(selectedProvider.expectedPrefix);

  const inferredProvider = _inferProviderFromKey(typedKey);
  // Don't second-guess pia/local: a PIA key legitimately starts with sk- (which
  // would otherwise infer 'openai'), and 'local' keys are arbitrary. 'free'
  // has no key at all, so there is nothing to infer against.
  const providerMismatch =
    !isFreeProvider &&
    !_isCustomEndpoint(provider) &&
    inferredProvider !== null &&
    inferredProvider !== provider;

  useEffect(() => {
    if (providerLockedByUser) return;
    if (isFreeProvider) return; // never auto-switch away from the free tier
    if (_isCustomEndpoint(provider)) return; // never auto-switch away from pia/local
    if (inferredProvider === null) return;
    if (inferredProvider === provider) return;
    setProvider(inferredProvider);
  }, [inferredProvider, provider, providerLockedByUser, isFreeProvider]);

  const handleProviderChange = (next: LlmProvider) => {
    setProvider(next);
    setProviderLockedByUser(true);
    providerLockedRef.current = true;
    if (next === 'local' && baseUrl.trim() === '') {
      setBaseUrl(DEFAULT_LOCAL_BASE_URL);
    }
    // pia/local have no server-side default model (see _classifyStoredModel),
    // so preselect their first preset instead of "Recommended default".
    if (
      _isCustomEndpoint(next) &&
      modelChoice !== CUSTOM_MODEL_VALUE &&
      !modelPresets[next].some((p) => p.value === modelChoice)
    ) {
      setModelChoice(modelPresets[next][0].value);
    }
  };

  const effectiveModel = _effectiveModel({ modelChoice, customModel });

  /** Why a model cannot be saved as entered, or null. Both models follow the same rules. */
  const draftProblem = (draft: ModelDraft): { reason: LlmKeySaveProblem; message: string } | null => {
    const detected = _inferProviderFromKey(draft.apiKey);
    if (!_isCustomEndpoint(draft.provider) && detected !== null && detected !== draft.provider) {
      return {
        reason: 'provider_mismatch',
        message: t(
          'shared.byok.error.mismatch',
          'This key looks like {{detected}} but the Provider is set to {{selected}}. Change one so they match, or paste a different key.',
          {
            detected: _providerLabel(detected, providerOptions, t),
            selected: _providerLabel(draft.provider, providerOptions, t),
          },
        ),
      };
    }
    if (draft.modelChoice === CUSTOM_MODEL_VALUE) {
      const model = _effectiveModel(draft);
      if (!model) {
        return {
          reason: 'custom_model_empty',
          message: t('shared.byok.error.customEmpty', 'Custom model ID is empty — pick a preset or type a model name.'),
        };
      }
      if (!/^[A-Za-z0-9_.\-/]+$/.test(model)) {
        return {
          reason: 'custom_model_invalid',
          message: t('shared.byok.error.customInvalid', 'Model ID may only contain letters, digits, dashes, dots, underscores, or slashes.'),
        };
      }
    }
    // Only 'local' carries a base URL (the user's server); the server resolves
    // pia's from its model catalog. Validate the local URL shape.
    if (draft.provider === 'local') {
      const url = draft.baseUrl.trim();
      if (!url) {
        return {
          reason: 'local_url_invalid',
          message: t('shared.byok.error.localUrlMissing', 'Enter your local server URL, e.g. {{url}}', { url: DEFAULT_LOCAL_BASE_URL }),
        };
      }
      if (!/^https?:\/\//i.test(url)) {
        return {
          reason: 'local_url_invalid',
          message: t('shared.byok.error.localUrlScheme', 'Local server URL must start with http:// or https://'),
        };
      }
    }
    return null;
  };

  /** The second model as it will be stored, or why it cannot be. */
  const resolveSimple = (draft: SimpleDraft): LlmKey | { reason: LlmKeySaveProblem; message: string } => {
    const shared = draft.provider === provider;
    const model = _effectiveModel(draft);
    const problem = draftProblem(shared ? { ...draft, apiKey: '', baseUrl } : { ...draft, apiKey: draft.apiKey.trim() });
    if (problem) return problem;
    const key = shared ? trimmedKey : draft.apiKey.trim() || simpleStoredKey;
    if (!key) {
      return {
        reason: 'key_missing',
        message: t('shared.byok.simple.keyMissing', 'Enter an API key for this model, or remove it.'),
      };
    }
    // "Recommended default" is the model the catalog marks as the provider's default.
    const defaultModel = catalog.find((p) => p.id === provider)?.models.find((m) => m.default)?.id;
    if (shared && (model || defaultModel) === (effectiveModel || defaultModel)) {
      return {
        reason: 'same_model',
        message: t('shared.byok.simple.sameModel', 'Both models are the same. Choose another one here, or remove it.'),
      };
    }
    return {
      provider: draft.provider,
      apiKey: key,
      model: model || undefined,
      baseUrl: draft.provider === 'local' ? (shared ? baseUrl : draft.baseUrl).trim() : undefined,
    };
  };

  // Persist the Spec-Driven run budget (clamped; the server enforces the real
  // hard caps regardless). Shared by the BYOK and free-tier save paths.
  const persistRunBudget = () => {
    if (!showRunBudget) return;
    const clampNum = (raw: string, def: number, max: number): number => {
      const n = Number.parseFloat(raw);
      if (!Number.isFinite(n) || n <= 0) return def;
      return Math.min(n, max);
    };
    writeLlmBudget({
      maxCostUsd: clampNum(
        maxCostInput, budgetBounds.defaultCostUsd, budgetBounds.maxCostUsd,
      ),
      maxRuntimeSeconds:
        clampNum(
          maxRuntimeMinInput, budgetBounds.defaultRuntimeMin, budgetBounds.maxRuntimeMin,
        ) * 60,
    });
  };

  const commitRemoval = () => {
    track('llm_key_removed', { provider: readLlmKey()?.provider });
    clearLlmKey();
    if (client) {
      client.setUserApiKey({ apiKey: '' });
    } else {
      requestAssistantKeyArm();
    }
    setKeyPresent(false);
    setRemovePending(false);
    onRemoved?.();
  };

  const handleSave = () => {
    if (!canSave) return;
    if (removePending && !isFreeProvider && trimmedKey.length === 0) {
      commitRemoval();
      setSaveError(null);
      toast.success(t('shared.byok.toast.keyRemoved'));
      onOpenChange(false);
      return;
    }
    // Free tier: no key to store and no agent socket to arm — record the
    // opt-in on its dedicated flag plus the (non-default) model choice. The
    // stored BYOK key, if any, is left untouched so the assistant keeps
    // working with it; the spec-driven trigger prefers the free flag
    // ("last action wins" — saving a key later clears the flag again in
    // writeLlmKey).
    if (isFreeProvider) {
      if (removePending) commitRemoval();
      writeFreeTierSelected(true);
      // null means "use the server default", which for a telemetry session is
      // the server's pilot_model — so there the pick is always stored
      // explicitly, or choosing it would collapse to the public default.
      const collapsible =
        !isPilotSession() && freeModelChoice === defaultFreeModelId(freeModels);
      writeFreeTierModel(
        freeModels.length > 1 && !collapsible ? freeModelChoice : null,
      );
      persistRunBudget();
      setSaveError(null);
      track('free_tier_selected', { model: readFreeTierModel() ?? undefined, surface });
      const chosenFree = freeModels.find((m) => m.id === freeModelChoice);
      toast.success(
        t('shared.byok.toast.freeSelected', {
          model: chosenFree ? freeModelLabel(chosenFree, t) : t('shared.byok.toast.freeDefaultModel'),
        }),
      );
      onSaved?.({
        provider: 'free',
        apiKey: '',
        model: readFreeTierModel() ?? '',
      });
      onOpenChange(false);
      return;
    }
    const problem = draftProblem({ provider, apiKey: typedKey, modelChoice, customModel, baseUrl });
    if (problem) {
      track('llm_key_save_failed', { reason: problem.reason, provider });
      setSaveError(problem.message);
      return;
    }
    const simpleKey = simpleOffered && simple ? resolveSimple(simple) : null;
    if (simpleKey && 'reason' in simpleKey) {
      track('llm_key_save_failed', { reason: simpleKey.reason, provider: simple?.provider });
      setSimpleError(simpleKey.message);
      return;
    }
    const effectiveBaseUrl = provider === 'local' ? baseUrl.trim() : undefined;
    const saved =
      writeLlmKey(provider, trimmedKey, effectiveModel, effectiveBaseUrl) &&
      (!simpleOffered || writeSimpleLlmKey(simpleKey));
    if (!saved) {
      track('llm_key_save_failed', { reason: 'storage', provider });
      setSaveError(
        t(
          'shared.byok.error.storage',
          'Could not store the key in this browser tab (sessionStorage is unavailable). Try enabling site storage or use a different browser.',
        ),
      );
      return;
    }
    // Arm the live agent socket now: through the given client, else through
    // whichever assistant connection is open. If the socket is down the key
    // still reaches it on the next (re)connect. Only a provider on the
    // assistant's allowlist reaches the agent (a Spec-Driven-only key never
    // does); the re-arm path applies the same list.
    let armed: 'sent' | 'error' | 'none' = 'none';
    if (!client) {
      armed = requestAssistantKeyArm();
    } else if (isAssistantKeyProvider(provider)) {
      const status = client.setUserApiKey({
        apiKey: trimmedKey,
        provider,
        model: effectiveModel || undefined,
        baseUrl: effectiveBaseUrl,
      });
      armed = status === 'error' ? 'error' : 'sent';
    }
    const savedMessage = t(
      armed === 'error' && isAssistantKeyProvider(provider)
        ? 'shared.byok.toast.keySavedReconnect'
        : 'shared.byok.toast.keySaved',
      {
        provider: selectedProvider.label,
        model: effectiveModel || t('shared.byok.toast.defaultModel'),
      },
    );
    if (armed === 'error' && isAssistantKeyProvider(provider)) {
      toast.warning(savedMessage);
    } else {
      toast.success(savedMessage);
    }
    // Persist the Spec-Driven run budget alongside the key (clamped; the server
    // enforces the real hard caps regardless).
    persistRunBudget();
    setSaveError(null);
    setKeyPresent(true);
    const modelSource =
      modelChoice === DEFAULT_MODEL_VALUE ? 'default' : modelChoice === CUSTOM_MODEL_VALUE ? 'custom' : 'preset';
    track('llm_key_saved', {
      provider,
      model_source: modelSource,
      // A typed custom id is never sent; a preset is a catalog id.
      model: modelSource === 'preset' ? modelChoice : undefined,
      surface,
      // Sent to an assistant connection, by the given client or the arm request.
      armed_assistant: armed !== 'none' && isAssistantKeyProvider(provider),
      budget_set: showRunBudget,
    });
    onSaved?.({ provider, apiKey: trimmedKey, model: effectiveModel, baseUrl: effectiveBaseUrl });
    onOpenChange(false);
  };

  const handleRemove = () => {
    setRemovePending(true);
    setApiKey('');
    setSaveError(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-5" />
            {title ?? t('assistant.chat.useOwnApiKey')}
          </DialogTitle>
          <DialogDescription>
            {description ?? (
              <>
                {t(
                  'shared.byok.description',
                  'Bring your own Anthropic, OpenAI, Mistral, or Nebius key to power the modeling assistant and the Spec-Driven generator with your own model and avoid shared rate limits.',
                )}{' '}
                <strong>
                  {t(
                    'shared.byok.privacy',
                    'Your key stays in this browser tab only and is used to power your modeling assistant and the Spec-Driven generator with your own model. It is never stored on our servers and it is cleared when you close the tab.',
                  )}
                </strong>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="llm-key-provider">{t('shared.byok.provider', 'Provider')}</Label>
            <select
              id="llm-key-provider"
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as LlmProvider)}
              className="block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              {visibleProviderOptions.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            {inferredProvider !== null &&
              !providerLockedByUser &&
              inferredProvider === provider &&
              typedKey.length > 0 &&
              !_isCustomEndpoint(provider) && (
                <p className="text-xs text-muted-foreground">
                  {t('shared.byok.providerAutoSelected', 'Provider auto-selected from the key prefix.')}
                </p>
              )}
            {isFreeProvider && (
              <p className="text-xs text-muted-foreground">
                {t(
                  'shared.byok.freeNote',
                  'No API key required — runs on the server-hosted free models. Applies to the Spec-Driven generator; quality is lower than the paid providers.',
                )}
              </p>
            )}
            {/* The backend opens the URL, so 'local' needs a local backend; a hosted one rejects it. */}
            {provider === 'local' && (
              <p className="text-xs text-warning">
                {t(
                  'shared.byok.localNote',
                  'The BESSER backend opens this URL, not your browser — so run the full WME locally, on the same machine/network as your model server.',
                )}
              </p>
            )}
          </div>

          {/* Free-tier model choice — shown only when the server advertises
              more than one free model. The list is rendered verbatim from the
              config endpoint (any number of entries: the default, any extra
              models on the same endpoint, a self-hosted fallback), so the
              server can add a free model without a frontend change. Reads and
              writes the same stored choice as the Spec-Driven run dialog. */}
          {isFreeProvider && freeModels.length > 1 && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium leading-none">{t('shared.byok.freeModelLegend', 'Model')}</legend>
              <div className="space-y-1" role="radiogroup" aria-label={t('shared.byok.freeModel', 'Free model')}>
                {freeModels.map((m) => (
                  <label
                    key={m.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-foreground has-[:checked]:border-brand"
                  >
                    <input
                      type="radio"
                      name="llm-key-free-model"
                      value={m.id}
                      checked={freeModelChoice === m.id}
                      onChange={() => setFreeModelChoice(m.id)}
                      className="accent-current"
                    />
                    <span>{freeModelLabel(m, t)}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  'shared.byok.freeModelNote',
                  'Every option is free. The self-hosted model runs on BESSER infrastructure; if it is unavailable your run reports an error instead of switching models.',
                )}
              </p>
            </fieldset>
          )}

          {provider === 'local' && (
            <div className="space-y-1.5">
              <Label htmlFor="llm-key-base-url">{t('shared.byok.localUrl', 'Local server URL')}</Label>
              <Input
                id="llm-key-base-url"
                type="text"
                value={baseUrl}
                onChange={(event) => {
                  setBaseUrl(event.target.value);
                  setSaveError(null);
                }}
                placeholder={DEFAULT_LOCAL_BASE_URL}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">
                <Trans
                  i18nKey="shared.byok.localUrlHint"
                  defaults="Your OpenAI-compatible endpoint. For Ollama use <code>{{url}}</code>."
                  values={{ url: DEFAULT_LOCAL_BASE_URL }}
                  components={{ code: <code /> }}
                />
              </p>
            </div>
          )}

          {!isFreeProvider && (
          <div className="space-y-1.5">
            <Label htmlFor="llm-key-api-key">{t('shared.byok.apiKey', 'API Key')}</Label>
            <SecretInput
              id="llm-key-api-key"
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                setSaveError(null);
              }}
              placeholder={selectedProvider.placeholder}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={saveError || providerMismatch ? true : undefined}
              aria-describedby={
                [
                  providerMismatch && 'llm-key-mismatch',
                  saveError && 'llm-key-error',
                ].filter(Boolean).join(' ') || undefined
              }
            />
            <p className="text-xs text-muted-foreground">{selectedProvider.hint}</p>
            {providerMismatch && (
              <p id="llm-key-mismatch" role="alert" className="text-xs font-medium text-destructive">
                {t(
                  'shared.byok.keyMismatch',
                  'This key looks like a {{detected}} key, but Provider is set to {{selected}}. Change one so they match — otherwise the API will reject the key.',
                  { detected: _providerLabel(inferredProvider, providerOptions, t), selected: selectedProvider.label },
                )}
              </p>
            )}
            {keepsStoredKey && (
              <p className="text-xs text-muted-foreground">
                {t('shared.byok.keyKept', 'Your saved key is kept. Leave this empty to change only the model.')}
              </p>
            )}
            {!providerMismatch && formatLooksWrong && (
              <p className="text-xs text-warning">
                {t(
                  'shared.byok.keyUnusual',
                  'That doesn’t look like a {{provider}} key, but the prefix is unusual enough that we can’t tell for sure. Save will still proceed.',
                  { provider: selectedProvider.label },
                )}
              </p>
            )}
            {saveError && (
              <p id="llm-key-error" role="alert" className="text-xs text-destructive">
                {saveError}
              </p>
            )}
          </div>
          )}

          {!isFreeProvider && (
          <div className="space-y-1.5">
            <ModelPicker
              id="llm-key-model"
              provider={provider}
              presets={modelPresets}
              choice={modelChoice}
              custom={customModel}
              onChoice={(next) => {
                modelTouchedRef.current = true;
                setModelChoice(next);
                if (next !== CUSTOM_MODEL_VALUE) {
                  setCustomModel('');
                }
                setSaveError(null);
              }}
              onCustom={(next) => {
                setCustomModel(next);
                setSaveError(null);
              }}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                'shared.byok.modelHelp',
                'Each option is labelled with its trade-off: “most capable” models give the best results but cost more and run slower, while “fast & cheap” models are quicker and lower-cost. Leave on “Recommended default” to let the backend pick a sensible default for your provider, or choose Custom for any model ID your account can access.',
              )}
            </p>
          </div>
          )}

          {simpleOffered && (!removePending || trimmedKey.length > 0) && (simple === null ? (
            <button
              type="button"
              onClick={() => {
                if (isKeyProvider(provider)) changeSimple(newSimpleDraft(provider, modelPresets));
              }}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <Plus className="size-3.5" aria-hidden />
              {t('shared.byok.simple.add', 'Second model for simple tasks')}
            </button>
          ) : (
            <div
              role="group"
              aria-label={t('shared.byok.simple.add', 'Second model for simple tasks')}
              className="space-y-3 rounded-md border border-border px-3 py-3"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {t('shared.byok.simple.purpose', 'When an app is generated, the model above does the complex work and this one the simple work. With Anthropic, OpenAI or Mistral above, this usually costs more, not less.')}
                </p>
                <button
                  type="button"
                  onClick={() => changeSimple(null)}
                  aria-label={t('shared.byok.simple.remove', 'Remove the second model')}
                  title={t('shared.byok.simple.remove', 'Remove the second model')}
                  className="shrink-0 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="llm-simple-provider">{t('shared.byok.provider', 'Provider')}</Label>
                <select
                  id="llm-simple-provider"
                  value={simple.provider}
                  onChange={(e) => changeSimple(newSimpleDraft(e.target.value as KeyProvider, modelPresets))}
                  className="block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  {providerOptions.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                {simpleSharesKey && (
                  <p className="text-xs text-muted-foreground">
                    {t('shared.byok.simple.sameKey', 'Uses the same API key as the model above.')}
                  </p>
                )}
              </div>
              {!simpleSharesKey && simple.provider === 'local' && (
                <div className="space-y-1.5">
                  <Label htmlFor="llm-simple-base-url">{t('shared.byok.localUrl', 'Local server URL')}</Label>
                  <Input
                    id="llm-simple-base-url"
                    type="text"
                    value={simple.baseUrl}
                    onChange={(e) => changeSimple({ ...simple, baseUrl: e.target.value })}
                    placeholder={DEFAULT_LOCAL_BASE_URL}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              )}
              {!simpleSharesKey && (
                <div className="space-y-1.5">
                  <Label htmlFor="llm-simple-api-key">{t('shared.byok.apiKey', 'API Key')}</Label>
                  <SecretInput
                    id="llm-simple-api-key"
                    value={simple.apiKey}
                    onChange={(e) => changeSimple({ ...simple, apiKey: e.target.value })}
                    placeholder={simpleOption?.placeholder}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={simpleError ? true : undefined}
                    aria-describedby={simpleError ? 'llm-simple-error' : undefined}
                  />
                  {!simple.apiKey.trim() && simpleStoredKey && (
                    <p className="text-xs text-muted-foreground">
                      {t('shared.byok.keyKept', 'Your saved key is kept. Leave this empty to change only the model.')}
                    </p>
                  )}
                </div>
              )}
              <div className="space-y-1.5">
                <ModelPicker
                  id="llm-simple-model"
                  provider={simple.provider}
                  presets={modelPresets}
                  choice={simple.modelChoice}
                  custom={simple.customModel}
                  onChoice={(next) => changeSimple({ ...simple, modelChoice: next, customModel: '' })}
                  onCustom={(next) => changeSimple({ ...simple, customModel: next })}
                />
              </div>
              {simpleError && (
                <p id="llm-simple-error" role="alert" className="text-xs text-destructive">
                  {simpleError}
                </p>
              )}
            </div>
          ))}

          {showRunBudget && (
            <div className="rounded-md border border-border">
              <button
                type="button"
                onClick={() => setBudgetOpen((v) => !v)}
                aria-expanded={budgetOpen}
                className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium text-foreground hover:bg-muted/50"
              >
                {t('shared.byok.budget.title', 'Spec-Driven Agent settings')}
                <ChevronDown
                  className={`size-4 transition-transform ${budgetOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {budgetOpen && (
                <div className="space-y-3 border-t border-border px-3 py-3">
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'shared.byok.budget.intro',
                      'Limits for a single Spec-Driven generation run (billed to your key). The server enforces these caps too.',
                    )}
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="llm-budget-cost">{t('shared.byok.budget.cost', 'Max spend / run (USD)')}</Label>
                      <Input
                        id="llm-budget-cost"
                        type="number"
                        min={0.1}
                        step={0.1}
                        max={budgetBounds.maxCostUsd}
                        value={maxCostInput}
                        onChange={(e) => setMaxCostInput(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="llm-budget-runtime">{t('shared.byok.budget.runtime', 'Max time / run (min)')}</Label>
                      <Input
                        id="llm-budget-runtime"
                        type="number"
                        min={1}
                        step={1}
                        max={budgetBounds.maxRuntimeMin}
                        value={maxRuntimeMinInput}
                        onChange={(e) => setMaxRuntimeMinInput(e.target.value)}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('shared.byok.budget.limit', 'Up to ${{cost}} and {{minutes}} min per run.', {
                      cost: budgetBounds.maxCostUsd,
                      minutes: budgetBounds.maxRuntimeMin,
                    })}
                  </p>
                </div>
              )}
            </div>
          )}

          {keyPresent && !removePending && (
            <button
              type="button"
              onClick={handleRemove}
              className="text-xs text-muted-foreground underline hover:text-foreground"
            >
              {t('shared.byok.removeKey', 'Remove key')}
            </button>
          )}
          {removePending && (
            <p role="status" className="text-xs text-muted-foreground">
              {t('shared.byok.removePending', 'Your key will be removed when you save.')}{' '}
              <button
                type="button"
                onClick={() => setRemovePending(false)}
                className="font-medium text-foreground underline"
              >
                {t('shared.byok.undo', 'Undo')}
              </button>
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={handleSave}
            disabled={!canSave}
            className="bg-brand text-brand-foreground hover:bg-brand-dark"
          >
            {saveLabel ?? t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
