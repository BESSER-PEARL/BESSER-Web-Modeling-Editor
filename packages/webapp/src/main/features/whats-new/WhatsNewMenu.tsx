import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Megaphone } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { selectProject, setPerspectiveEnabledThunk } from '../../app/store/workspaceSlice';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isPerspectiveVisible, type SupportedDiagramType } from '../../shared/types/project';
import { countUnread, markAllSeen, WHATS_NEW } from './whatsNew';
import { track } from '../../shared/services/analytics/events';

interface WhatsNewMenuProps {
  /** The sidebar's own button classes. */
  className: string;
  /** Expanded sidebar: icon and label; collapsed: icon only, named by a tooltip. */
  isSidebarExpanded: boolean;
  /** Where the panel opens: beside the sidebar, or above the item in the narrow phone menu. */
  side?: 'right' | 'top';
  onSwitchDiagramType: (type: SupportedDiagramType) => void;
}

/**
 * Sidebar "What's new", pinned at its foot: a dot until the user opens it after
 * a release, and an entry for a new diagram type opens that editor, first
 * showing it in the sidebar if the project hides it (older projects get new
 * types hidden). The panel opens to the side, over the canvas.
 */
export const WhatsNewMenu: React.FC<WhatsNewMenuProps> = ({ className, isSidebarExpanded, side = 'right', onSwitchDiagramType }) => {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useAppSelector(selectProject);
  const [unread, setUnread] = useState(() => countUnread(WHATS_NEW));
  // Entries that were new when the panel opened keep their badge while it stays open.
  const [highlighted, setHighlighted] = useState(0);

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }),
    [i18n.language],
  );

  const title = t('whatsNew.title');
  const triggerLabel = unread > 0 ? t('whatsNew.unread', { count: unread }) : title;

  const handleOpenChange = (open: boolean) => {
    if (!open) return;
    track('ui_action', { action: 'whats_new_opened', unread_count: unread });
    if (unread === 0) return;
    setHighlighted(unread);
    markAllSeen(WHATS_NEW);
    setUnread(0);
  };

  const openDiagram = async (type: SupportedDiagramType, entryId: string) => {
    track('ui_action', { action: 'whats_new_entry_opened', entry_id: entryId, diagram_type: type });
    if (!isPerspectiveVisible(project?.settings?.perspectives, type)) {
      await dispatch(setPerspectiveEnabledThunk({ type, enabled: true }));
    }
    onSwitchDiagramType(type);
  };

  const trigger = (
    <DropdownMenuTrigger asChild>
      <button type="button" className={className} aria-label={triggerLabel} title={isSidebarExpanded ? triggerLabel : undefined}>
        <span className="relative inline-flex shrink-0">
          {/* Not a sparkle: in this app the sparkle stands for the AI assistant. */}
          <Megaphone className="size-4" aria-hidden="true" />
          {unread > 0 && (
            <span
              aria-hidden="true"
              data-testid="whats-new-dot"
              className="absolute -right-1 -top-1 size-2 rounded-full bg-brand ring-2 ring-card"
            />
          )}
        </span>
        {isSidebarExpanded && <span className="min-w-0 truncate">{title}</span>}
      </button>
    </DropdownMenuTrigger>
  );

  return (
    <DropdownMenu onOpenChange={handleOpenChange}>
      {isSidebarExpanded ? (
        trigger
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          <TooltipContent side="right" className="text-xs">{triggerLabel}</TooltipContent>
        </Tooltip>
      )}
      <DropdownMenuContent className="w-80 max-w-[calc(100vw-1rem)] p-0" side={side} align={side === 'right' ? 'end' : 'start'} sideOffset={8} collisionPadding={8}>
        <DropdownMenuLabel className="px-4 pb-2 pt-3 text-sm font-semibold">{title}</DropdownMenuLabel>
        <DropdownMenuSeparator className="my-0" />
        <div className="max-h-[70vh] overflow-y-auto py-1">
          {WHATS_NEW.map((entry, index) => (
            <section key={entry.id} aria-labelledby={`whats-new-${entry.id}`} className="px-4 py-3">
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>v{entry.version}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={entry.date}>{dateFormat.format(new Date(`${entry.date}T12:00:00`))}</time>
                {index < highlighted && (
                  <span className="ml-auto rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand">
                    {t('whatsNew.new')}
                  </span>
                )}
              </p>
              <h3 id={`whats-new-${entry.id}`} className="mt-1 text-sm font-semibold text-foreground">
                {t(`whatsNew.entries.${entry.id}.title`)}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t(`whatsNew.entries.${entry.id}.body`)}
              </p>
              {entry.diagramType && project && (
                <DropdownMenuItem
                  className="-mx-2 mt-1.5 w-fit gap-1.5 font-medium text-brand focus:text-brand"
                  onSelect={() => void openDiagram(entry.diagramType!, entry.id)}
                >
                  {t(`whatsNew.entries.${entry.id}.action`)}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </DropdownMenuItem>
              )}
            </section>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
