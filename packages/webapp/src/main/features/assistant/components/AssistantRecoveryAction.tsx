import { KeyRound, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { getDesktopApi } from '../../../shared/types/desktop';
import type { MessageMeta } from '../hooks/useAssistantLogic';

interface AssistantRecoveryActionProps {
  meta: MessageMeta | undefined;
  onAddKey: () => void;
  className?: string;
}

/**
 * The action under an assistant error the user can fix: their own API key after a limit or an
 * auth error, or, when the desktop app's AI CLI engine is not installed or not signed in, that
 * engine's section in the app's Settings. An engine at its usage limit needs no button (the
 * agent's message says to wait), and certainly not "Add your API key".
 */
export function AssistantRecoveryAction({ meta, onAddKey, className }: AssistantRecoveryActionProps) {
  const { t } = useTranslation();
  const desktop = getDesktopApi();
  const buttonClass = 'h-8 gap-1.5 rounded-lg bg-brand text-brand-foreground hover:bg-brand-dark';

  if (meta?.engineAction) {
    if (meta.engineAction === 'rate-limited' || !desktop) return null;
    return (
      <div className={className ?? 'mt-2 flex justify-start'}>
        <Button type="button" size="sm" className={buttonClass} onClick={() => desktop.openSettings()}>
          <Settings2 className="size-3.5" />
          {t('desktop.assistant.openEngineSettings')}
        </Button>
      </div>
    );
  }
  if (!meta?.needsApiKey) return null;
  return (
    <div className={className ?? 'mt-2 flex justify-start'}>
      <Button type="button" size="sm" className={buttonClass} onClick={onAddKey}>
        <KeyRound className="size-3.5" />
        {t('assistant.chat.addApiKey')}
      </Button>
    </div>
  );
}
