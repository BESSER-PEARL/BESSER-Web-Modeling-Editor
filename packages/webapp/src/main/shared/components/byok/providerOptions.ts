/**
 * The key dialog's provider options: the built-in wording per key provider, the
 * keyless free tier and the server's local engine. Split out of LlmKeyDialog.tsx.
 */

import { isKeyProvider, KEY_PROVIDERS, type KeyProvider, type LlmProvider } from '../../services/llmKeyStorage';
import { peekSpecDrivenConfig } from '../../services/specDrivenConfig';

export interface ProviderOption {
  value: LlmProvider;
  label: string;
  placeholder: string;
  hint: string;
  expectedPrefix: string;
}

type ProviderCopy = Omit<ProviderOption, 'value'>;

export const PROVIDER_COPY: Record<KeyProvider, ProviderCopy> = {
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
    hint: 'Paste your Mistral API key (no fixed prefix)',
    expectedPrefix: '',
  },
  nebius: {
    label: 'Nebius Token Factory',
    placeholder: 'Your Nebius Token Factory API key',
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
    hint: 'Your personal gateway key.',
    expectedPrefix: '',
  },
  local: {
    label: 'Local (self-hosted)',
    placeholder: 'ollama (any value)',
    hint: 'A local OpenAI-compatible server (Ollama, llama.cpp, vLLM, LM Studio…). Most need no key — leave it as "ollama".',
    expectedPrefix: '',
  },
};

/** The key providers, in LLM_PROVIDERS order; 'free' has its own option below. */
export const PROVIDER_OPTIONS: readonly ProviderOption[] = KEY_PROVIDERS.map((value) => ({
  value,
  ...PROVIDER_COPY[value],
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
export const FREE_PROVIDER_OPTION: ProviderOption = {
  value: 'free',
  label: 'Free — included, no key required',
  placeholder: '',
  hint: 'Runs on the server-hosted free models. No API key required.',
  expectedPrefix: '',
};

/**
 * The server's local engine (the desktop app's installed Claude Code CLI),
 * offered only when GET /spec-driven/config says `local_engine.available`. No
 * key and no model: the run uses the CLI as the user set it up.
 */
export const localEngineOption = (label: string): ProviderOption => ({
  value: 'claude-code',
  label,
  placeholder: '',
  hint: '',
  expectedPrefix: '',
});
