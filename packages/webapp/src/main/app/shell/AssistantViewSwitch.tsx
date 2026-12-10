import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface AssistantViewSwitchProps {
  /** The assistant drawer is open (the "Describe" view is in front). */
  isAssistantOpen: boolean;
  onAssistantOpenChange: (open: boolean) => void;
  className?: string;
}

/** Top-bar "Model | Describe" switch: which view is in front, the model or the assistant drawer over it. */
export const AssistantViewSwitch: React.FC<AssistantViewSwitchProps> = ({
  isAssistantOpen,
  onAssistantOpenChange,
  className,
}) => {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('topbar.view.label')}
      className={cn('items-center rounded-lg border border-border/70 bg-muted/60 p-0.5', className)}
    >
      {([false, true] as const).map((open) => {
        const active = isAssistantOpen === open;
        return (
          <button
            key={open ? 'describe' : 'model'}
            type="button"
            aria-pressed={active}
            onClick={() => onAssistantOpenChange(open)}
            className={cn(
              'h-7 rounded-md px-3 text-xs font-medium transition-[color,background-color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50',
              active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {open ? t('topbar.view.describe') : t('topbar.view.model')}
          </button>
        );
      })}
    </div>
  );
};
