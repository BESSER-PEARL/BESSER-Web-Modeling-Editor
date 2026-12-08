/**
 * The run's model changes, offered on the run card. Split out of chat-message.tsx.
 */
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useRunModelOffer } from '@/main/features/spec-driven/runModelOffer';

/** The model the run's model sync changed, offered rather than loaded (features/spec-driven/runModelOffer). */
export function RunModelOfferPanel({
  runId,
  changes,
  wholeResult,
}: {
  runId: string;
  changes: string[];
  wholeResult: boolean;
}) {
  const { t } = useTranslation();
  const offer = useRunModelOffer(runId, wholeResult);
  if (offer.state === 'none') return null;
  if (offer.state === 'closed') {
    return (
      <div className="border-t border-border px-3 py-1.5 text-2xs">
        <Button type="button" size="xs" variant="ghost" onClick={offer.reopen}>
          {t('assistant.runCard.modelOffer.show', { defaultValue: 'Show what the run added to the model' })}
        </Button>
      </div>
    );
  }
  const edited = offer.state === 'edited';
  const title = t('assistant.runCard.modelOffer.title', { defaultValue: 'The run added to the model' });

  return (
    <section aria-label={title} className="space-y-1.5 border-t border-border px-3 py-2 text-2xs">
      <p className="font-medium text-foreground">{title}</p>
      {changes.length ? (
        <ul className="space-y-0.5 text-muted-foreground">
          {changes.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      ) : null}
      <p className={edited ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}>
        {edited
          ? t('assistant.runCard.modelOffer.editedWarning', {
              defaultValue:
                "Your diagram changed after this run started, or the editor cannot tell. Replacing it puts the run's class diagram in place of yours: changes you made to it since the run started are lost.",
            })
          : t('assistant.runCard.modelOffer.intro', { defaultValue: 'Your diagram does not show these yet.' })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="xs"
          variant={edited ? 'outline' : 'default'}
          disabled={offer.busy}
          onClick={() => void offer.take(edited)}
        >
          {offer.busy ? <Loader2 className="animate-spin" /> : null}
          {edited
            ? t('assistant.runCard.modelOffer.replace', { defaultValue: 'Replace my diagram' })
            : t('assistant.runCard.modelOffer.update', { defaultValue: 'Update my diagram' })}
        </Button>
        <Button type="button" size="xs" variant="ghost" disabled={offer.busy} onClick={offer.close}>
          {t('assistant.runCard.modelOffer.notNow', { defaultValue: 'Not now' })}
        </Button>
      </div>
    </section>
  );
}
