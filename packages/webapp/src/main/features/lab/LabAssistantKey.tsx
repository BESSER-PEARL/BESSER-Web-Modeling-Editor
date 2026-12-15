import React, { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { labLlmKey, type LabLlmKey, type LabPreviewSlot } from '../../shared/api/lab';
import { llmProviderLabel } from '../../shared/components/byok/LlmKeyDialog';
import { readLlmKey, type KeyProvider } from '../../shared/services/llmKeyStorage';
import { useStoredLlmKey } from './useStoredLlmKey';

// The editor's own key dialog, loaded when first opened.
const LlmKeyDialog = React.lazy(() =>
  import('../../shared/components/byok/LlmKeyDialog').then((module) => ({ default: module.LlmKeyDialog })),
);

/** The keys the preview's modeling agent can run on (`_assistant_key` in the lab's `service.py`). */
const PREVIEW_KEY_PROVIDERS: readonly KeyProvider[] = ['openai', 'anthropic', 'pia', 'gateway'];

/**
 * Beside the modeling agent's state: whose key it runs on, or the request for the user's. The key goes to the lab
 * server, never into the preview, whose code nobody has reviewed. Nothing when the lab pays with a key of its own.
 */
export const LabAssistantKey: React.FC<{
  slot: LabPreviewSlot;
  busy: boolean;
  /** Runs the slot's modeling agent on the key; null takes the slot's key away. */
  onKey: (key: LabLlmKey | null) => void;
}> = ({ slot, busy, onKey }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState<'choice' | 'entry' | null>(null);
  const stored = useStoredLlmKey();
  const usable = stored && PREVIEW_KEY_PROVIDERS.includes(stored.provider) ? stored : null;
  if (slot.assistantKey === 'lab') return null;

  const given = slot.assistantKey === 'user';
  const title = given
    ? t('lab.preview.agentKey.inUse', { defaultValue: "Runs on @{{login}}'s key", login: slot.assistantKeyLogin ?? '' })
    : t('lab.preview.agentKey.add', { defaultValue: 'Add your key for the modeling agent' });
  const description = t('lab.preview.agentKey.description', {
    defaultValue:
      "An OpenAI, Anthropic or PIA key. The lab server keeps it in memory and this change's code never sees it. It pays for everyone who uses this preview, until another change takes the slot or someone removes it.",
  });
  const give = (key: LabLlmKey | null) => {
    setOpen(null);
    onKey(key);
  };
  return (
    <>
      <button
        type="button"
        data-testid="lab-agent-key"
        disabled={busy}
        onClick={() => setOpen(given || usable ? 'choice' : 'entry')}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-60',
          given
            ? 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
            : 'border-warning/50 bg-warning/10 text-foreground hover:bg-warning/20',
        )}
      >
        {busy ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : (
          <KeyRound className={cn('size-3.5 shrink-0', given && 'text-brand')} aria-hidden />
        )}
        {title}
      </button>
      <Dialog open={open === 'choice'} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            {given && (
              <Button variant="ghost" onClick={() => give(null)}>
                {t('lab.preview.agentKey.remove', { defaultValue: 'Remove the key' })}
              </Button>
            )}
            <Button variant={usable ? 'outline' : 'default'} onClick={() => setOpen('entry')}>
              {t('lab.preview.agentKey.another', { defaultValue: 'Use another key' })}
            </Button>
            {usable && (
              <Button onClick={() => give(labLlmKey(usable))}>
                {t('lab.preview.agentKey.useMine', {
                  defaultValue: 'Use my {{provider}} key',
                  provider: llmProviderLabel(usable.provider),
                })}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {open === 'entry' && (
        <Suspense fallback={null}>
          <LlmKeyDialog
            open
            onOpenChange={(next) => !next && setOpen(null)}
            preferKeyEntry
            showRunBudget={false}
            description={`${description} ${t('lab.preview.agentKey.alsoRuns', {
              defaultValue: 'It is also kept in this browser tab and pays the runs you start.',
            })}`}
            onSaved={() => {
              const saved = labLlmKey(readLlmKey());
              if (saved) give(saved);
            }}
          />
        </Suspense>
      )}
    </>
  );
};
