/**
 * What the next Spec-Driven run started from this tab would use: the one rule
 * the run start applies, also read by the key indicator and the assistant
 * context. Never exposes the key itself outside `RunTierChoice`.
 */

import { useEffect, useReducer } from 'react';

import type { SpecRunTier } from '../../shared/services/analytics/events';
import { getDemoToken } from '../../shared/services/demoMode';
import {
  LLM_KEY_CHANGED_EVENT,
  readFreeTierModel,
  readFreeTierSelected,
  readLlmKey,
  readLocalEngineSelected,
  type LlmKey,
} from '../../shared/services/llmKeyStorage';
import { getSpecDrivenConfig, peekServerSpecDrivenConfig } from '../../shared/services/specDrivenConfig';
import { readLastGeneration, type LastGeneration } from './lastGeneration';

/** The server's local engine (the desktop app's installed CLI): the run's provider and its name. */
export interface LocalEngine {
  provider: 'claude-code';
  label: string;
}

export type RunTierChoice =
  | { tier: 'sponsored'; demoToken: string }
  | { tier: 'free'; optedIn: boolean }
  | { tier: 'own_key'; key: LlmKey }
  | { tier: 'local'; engine: LocalEngine }
  | { tier: 'none' };

/** The local engine the server offers now, from its loaded config; null while unknown or not offered. */
export function readLocalEngine(): LocalEngine | null {
  const engine = peekServerSpecDrivenConfig()?.local_engine;
  return engine?.available && engine.provider && engine.label
    ? { provider: engine.provider, label: engine.label }
    : null;
}

/**
 * A demo link, the local engine picked in the key dialog, the opted-in free
 * tier, the stored key; else the server's local engine (no key needed), else
 * the free tier when the server offers it (the run opts in), else none (the
 * run asks for a key). A pick of the local engine counts only while the server
 * still offers it.
 */
export function readRunTier(freeTierOffered: boolean, localEngine = readLocalEngine()): RunTierChoice {
  const demoToken = getDemoToken();
  if (demoToken) return { tier: 'sponsored', demoToken };
  if (localEngine && readLocalEngineSelected()) return { tier: 'local', engine: localEngine };
  if (readFreeTierSelected()) return { tier: 'free', optedIn: true };
  const key = readLlmKey();
  if (key) return { tier: 'own_key', key };
  if (localEngine) return { tier: 'local', engine: localEngine };
  if (freeTierOffered) return { tier: 'free', optedIn: false };
  return { tier: 'none' };
}

/** The tier and provider this tab runs on now: for a run reattached after a reload, the best guess. */
export function currentRunTier(): { tier: SpecRunTier; provider: string } {
  const choice = readRunTier(false);
  if (choice.tier === 'sponsored') return { tier: 'sponsored', provider: 'sponsored' };
  if (choice.tier === 'free') return { tier: 'free', provider: 'free' };
  if (choice.tier === 'local') return { tier: 'local', provider: choice.engine.provider };
  return { tier: 'own_key', provider: choice.tier === 'own_key' ? choice.key.provider : 'unknown' };
}

/** The `generationKey` field the editor sends to the modeling agent (agent protocol 2.6 for `local`). */
export interface GenerationKey {
  tier: 'own' | 'free' | 'none' | 'local';
  provider?: string;
  /** The chosen model, or null for the provider's (or free tier's) default. */
  model?: string | null;
  /** The local engine's name, from the server (tier `local` only). */
  label?: string;
}

/**
 * What the next run would use, by the run start's rule. A demo link's
 * server-paid tier counts as free. Undefined while only the server's config
 * (is the free tier offered?) could decide.
 */
export function readGenerationKey(): GenerationKey | undefined {
  const config = peekServerSpecDrivenConfig();
  const choice = readRunTier(config?.free_tier.available ?? false);
  if (choice.tier === 'none' && !config) return undefined;
  switch (choice.tier) {
    case 'own_key':
      return { tier: 'own', provider: choice.key.provider, model: choice.key.model ?? null };
    case 'free':
      return { tier: 'free', provider: 'free', model: readFreeTierModel() };
    case 'sponsored':
      return { tier: 'free', provider: 'sponsored', model: null };
    case 'local':
      return { tier: 'local', provider: choice.engine.provider, label: choice.engine.label };
    default:
      return { tier: 'none' };
  }
}

/** The two fields every user message carries; asks for the server's config again while it is unknown. */
export function readGenerationContext(projectId: string | undefined): {
  generationKey?: GenerationKey;
  lastGeneration?: LastGeneration;
} {
  if (!peekServerSpecDrivenConfig()) void getSpecDrivenConfig();
  return { generationKey: readGenerationKey(), lastGeneration: readLastGeneration(projectId) };
}

/** `readGenerationKey`, kept current as the key, the free-tier choice or the server config change. */
export function useGenerationKey(): GenerationKey | undefined {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let active = true;
    const onChange = () => refresh();
    window.addEventListener(LLM_KEY_CHANGED_EVENT, onChange);
    void getSpecDrivenConfig().then(() => {
      if (active) refresh();
    });
    return () => {
      active = false;
      window.removeEventListener(LLM_KEY_CHANGED_EVENT, onChange);
    };
  }, []);
  return readGenerationKey();
}
