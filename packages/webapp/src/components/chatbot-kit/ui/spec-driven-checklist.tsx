/**
 * The agent's checklist on the run card. Split out of chat-message.tsx.
 */
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Circle, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { SpecDrivenChecklistItem } from '@/main/features/spec-driven/types';

const CHECKLIST_ICONS = {
  done: <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />,
  open: <Circle className="mt-px h-3.5 w-3.5 shrink-0 text-muted-foreground" />,
  blocked: <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" />,
  dropped: <XCircle className="mt-px h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />,
} as const;

/** The agent's checklist: a count ("3 of 8 done") that expands to the items and their state. */
export function SpecDrivenChecklist({ items }: { items: SpecDrivenChecklistItem[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  // A dropped item was not asked for: it is listed, not counted.
  const counted = items.filter((item) => item.state !== 'dropped');
  const done = counted.filter((item) => item.state === 'done').length;
  const blocked = counted.filter((item) => item.state === 'blocked').length;
  return (
    <div className="border-t border-border px-3 py-1.5 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <ChevronRight className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span>{t('assistant.runCard.checklist', { done, total: counted.length })}</span>
        {blocked > 0 ? (
          <span className="text-amber-700 dark:text-amber-400">
            · {t('assistant.runCard.checklistBlocked', { count: blocked })}
          </span>
        ) : null}
      </button>
      {open ? (
        <ul className="mt-1 flex flex-col gap-1 pl-1">
          {items.map((item) => (
            <li key={item.id} className="flex min-w-0 items-start gap-1.5">
              {CHECKLIST_ICONS[item.state]}
              <span className="sr-only">{t(`assistant.runCard.checklistState.${item.state}`)}: </span>
              <span
                className={cn(
                  'min-w-0 break-words',
                  item.state === 'done' || item.state === 'dropped' ? 'text-muted-foreground' : 'text-foreground',
                  item.state === 'dropped' && 'line-through',
                )}
              >
                {item.text}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
