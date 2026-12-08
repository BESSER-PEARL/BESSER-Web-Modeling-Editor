/**
 * What the next Spec-Driven generation will use (own key, free tier, the
 * server's local engine or nothing), shown beside the chat; clicking it opens
 * the key dialog. In the desktop app with a CLI engine the backend cannot run
 * generation on, and no key, it names the assistant's engine instead.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { KeyRound, Sparkles, SquareTerminal } from 'lucide-react';

import { cn } from '@/lib/utils';
import { llmProviderLabel } from '../../../shared/components/byok/LlmKeyDialog';
import { useGenerationKey, type GenerationKey } from '../../spec-driven';
import { getDesktopApi, isBundledDesktopAssistant } from '../../../shared/types/desktop';

const ENGINE_LABEL_KEYS = {
  'claude-code': 'assistant.generationKey.engineClaudeCode',
  codex: 'assistant.generationKey.engineCodex',
} as const;

/**
 * In the desktop app, the user's installed AI CLI answering the bundled assistant (its label
 * key), else null. In a browser, and with the API-key engine, there is none.
 */
export function desktopEngineLabelKey(): string | null {
  if (!isBundledDesktopAssistant()) return null;
  const engine = getDesktopApi()?.runtime.assistantEngine;
  return engine && engine !== 'api-key' ? (ENGINE_LABEL_KEYS[engine] ?? null) : null;
}

export function generationKeyLabel(key: GenerationKey, t: TFunction): string {
  if (key.tier === 'local') return key.label || t('assistant.generationKey.engineClaudeCode');
  if (key.tier === 'own') {
    return t('assistant.generationKey.own', {
      provider: llmProviderLabel(key.provider ?? ''),
      model: key.model || t('assistant.generationKey.defaultModel'),
    });
  }
  return key.tier === 'free' ? t('assistant.generationKey.free') : t('assistant.generationKey.none');
}

export const GenerationKeyChip: React.FC<{ onClick: () => void; className?: string }> = ({ onClick, className }) => {
  const { t } = useTranslation();
  const key = useGenerationKey();
  // Unknown until the server says whether the free tier is offered.
  if (!key) return null;
  // Desktop app, the assistant answered by the user's installed CLI and no key for generation:
  // name the engine rather than "No API key" (the chat works without one).
  const engineKey = key.tier === 'none' ? desktopEngineLabelKey() : null;
  const label = engineKey ? t(engineKey) : generationKeyLabel(key, t);
  const title = engineKey
    ? t('assistant.generationKey.engineTitle', { engine: label })
    : t('assistant.generationKey.title', { label });
  const Icon = engineKey || key.tier === 'local' ? SquareTerminal : key.tier === 'free' ? Sparkles : KeyRound;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={cn(
        'inline-flex min-w-0 max-w-56 items-center gap-1 rounded-full border border-border bg-background/60 px-2 py-0.5 text-2xs font-medium text-muted-foreground transition-colors hover:border-brand/30 hover:bg-accent hover:text-foreground',
        className,
      )}
    >
      <Icon
        className={cn('size-3 shrink-0', key.tier === 'none' && !engineKey ? 'text-muted-foreground' : 'text-brand')}
      />
      <span className="truncate">{label}</span>
    </button>
  );
};
