import React, { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { labLlmKey, type LabLlmKey, type LabPreviewSlot } from '../../shared/api/lab';
import { llmProviderLabel } from '../../shared/components/byok/LlmKeyDialog';
import { readLlmKey, type KeyProvider } from '../../shared/services/llmKeyStorage';
import { useStoredLlmKey } from './useStoredLlmKey';

// The editor's own key dialog, loaded when first opened.
const LlmKeyDialog = React.lazy(() =>
  import('../../shared/components/byok/LlmKeyDialog').then((module) => ({ default: module.LlmKeyDialog })),
);

/** The keys the preview's modeling agent can run on (`_assistant_key` in the lab's `service.py`). */
const PREVIEW_KEY_PROVIDERS: readonly KeyProvider[] = ['openai', 'pia', 'gateway'];

/**
 * Whose key the preview's assistant runs on. Without one it asks for the user's: the key goes to the lab server,
 * never into the preview, whose code nobody has reviewed. Nothing when the lab pays with a key of its own.
 */
export const LabAssistantKey: React.FC<{
  slot: LabPreviewSlot;
  busy: boolean;
  /** Runs the slot's assistant on the key; null takes the slot's key away. */
  onKey: (key: LabLlmKey | null) => void;
}> = ({ slot, busy, onKey }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const stored = useStoredLlmKey();
  const usable = stored && PREVIEW_KEY_PROVIDERS.includes(stored.provider) ? stored : null;
  const agent = slot.services.find((service) => service.name === 'modeling_agent');
  if (slot.assistantKey === 'lab' || !agent || (agent.state === 'stopped' && agent.detail)) return null;

  if (slot.assistantKey === 'user') {
    return (
      <p data-testid="lab-assistant-key" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <KeyRound className="size-3.5 shrink-0 text-brand" aria-hidden />
        {t('lab.preview.assistantKey.inUse', {
          defaultValue: "The preview's assistant runs on @{{login}}'s key until another change takes this slot.",
          login: slot.assistantKeyLogin ?? '',
        })}
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => onKey(null)}>
          {t('lab.preview.assistantKey.remove', { defaultValue: 'Remove the key' })}
        </Button>
      </p>
    );
  }
  return (
    <div
      data-testid="lab-assistant-key"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5"
    >
      <div className="min-w-0 max-w-[70ch] text-sm">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <KeyRound className="size-4 shrink-0 text-brand" aria-hidden />
          {t('lab.preview.assistantKey.title', { defaultValue: 'To chat with the assistant in this preview, add your API key' })}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('lab.preview.assistantKey.description', {
            defaultValue:
              "An OpenAI or PIA key. The lab server keeps it in memory and this change's code never sees it. It pays for everyone who uses this preview, until another change takes the slot or you remove it.",
          })}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {usable && (
          <Button size="sm" disabled={busy} onClick={() => onKey(labLlmKey(usable))}>
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {t('lab.preview.assistantKey.useMine', {
              defaultValue: 'Use my {{provider}} key',
              provider: llmProviderLabel(usable.provider),
            })}
          </Button>
        )}
        <Button size="sm" variant={usable ? 'ghost' : 'default'} disabled={busy} onClick={() => setOpen(true)}>
          {usable
            ? t('lab.preview.assistantKey.another', { defaultValue: 'Use another key' })
            : t('lab.preview.assistantKey.add', { defaultValue: 'Add my key' })}
        </Button>
      </div>
      {open && (
        <Suspense fallback={null}>
          <LlmKeyDialog
            open
            onOpenChange={setOpen}
            preferKeyEntry
            showRunBudget={false}
            description={t('lab.preview.assistantKey.dialog', {
              defaultValue:
                "Choose OpenAI or PIA. The key is kept in this browser tab and also pays your runs; the preview's assistant uses it through the lab server.",
            })}
            onSaved={() => {
              const saved = labLlmKey(readLlmKey());
              if (saved) onKey(saved);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
