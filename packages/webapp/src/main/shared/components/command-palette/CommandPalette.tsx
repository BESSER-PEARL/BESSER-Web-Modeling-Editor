import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { Z_INDEX } from '../../constants/z-index';
import { modKeyLabel } from '../../utils/platform';
import { track } from '../../services/analytics/events';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export type CommandCategory = 'Editors' | 'File' | 'Generate' | 'Navigation' | 'Actions' | 'Preferences' | 'Help';

export interface CommandAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  /** Extra words the search also matches (e.g. a generator's group). */
  keywords?: string;
  category: CommandCategory;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: CommandAction[];
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Case-insensitive match of every query word against the label and keywords. */
function matches(query: string, action: CommandAction): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = `${action.label} ${action.keywords ?? ''}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

const CATEGORY_ORDER: CommandCategory[] = [
  'Editors',
  'File',
  'Generate',
  'Navigation',
  'Actions',
  'Preferences',
  'Help',
];

/* ------------------------------------------------------------------ */
/*  Keyboard shortcut hook                                             */
/* ------------------------------------------------------------------ */

/**
 * Registers Ctrl+K / Cmd+K globally to open the command palette.
 * Should be called once in the component that owns the open state.
 */
export function useCommandPaletteShortcut(onOpen: () => void) {
  const handler = useCallback(
    (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        onOpen();
      }
    },
    [onOpen],
  );

  useEffect(() => {
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handler]);
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onOpenChange, actions }) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const idPrefix = useId();
  const listboxId = `${idPrefix}-listbox`;
  const optionId = (actionId: string) => `${idPrefix}-option-${actionId}`;

  // Filter actions by query
  const filtered = useMemo(() => actions.filter((a) => matches(query, a)), [query, actions]);

  // Group by category, preserving category order
  const grouped = useMemo(() => {
    const map = new Map<string, CommandAction[]>();
    for (const cat of CATEGORY_ORDER) {
      const items = filtered.filter((a) => a.category === cat);
      if (items.length > 0) map.set(cat, items);
    }
    return map;
  }, [filtered]);

  // Flat list of visible items (for keyboard navigation indexing)
  const flatItems = useMemo(() => {
    const items: CommandAction[] = [];
    for (const group of grouped.values()) {
      items.push(...group);
    }
    return items;
  }, [grouped]);

  // Reset state when opening / closing
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  // Keep selectedIndex in bounds when filtered list changes
  useEffect(() => {
    setSelectedIndex((prev) => Math.min(prev, Math.max(flatItems.length - 1, 0)));
  }, [flatItems.length]);

  // Scroll the active item into view
  useEffect(() => {
    if (!listRef.current) return;
    const active = listRef.current.querySelector('[data-active="true"]') as HTMLElement | null;
    active?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const handleSelect = useCallback(
    (action: CommandAction) => {
      track('ui_action', { action: 'command_palette_action', action_id: action.id });
      close();
      // Run callback after closing so dialogs opened by the action don't collide
      requestAnimationFrame(() => action.onSelect());
    },
    [close],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((i) => (i + 1) % flatItems.length);
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
          break;
        case 'Enter':
          e.preventDefault();
          if (flatItems[selectedIndex]) {
            handleSelect(flatItems[selectedIndex]);
          }
          break;
        // Escape is handled by the Radix dialog (onOpenChange).
      }
    },
    [flatItems, selectedIndex, handleSelect],
  );

  let runningIndex = 0;
  const activeAction = flatItems[selectedIndex];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        {/* Above the assistant widget (NOTIFICATION), which would otherwise cover the palette. */}
        <DialogOverlay
          className="bg-black/20 backdrop-blur-[2px] dark:bg-black/50"
          style={{ zIndex: Z_INDEX.OVERLAY }}
        />

        {/* Palette card */}
        <DialogPrimitive.Content
          className="dropdown-glass fixed left-1/2 top-[12vh] flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl text-popover-foreground duration-150 focus:outline-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98] data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
          style={{ zIndex: Z_INDEX.OVERLAY }}
          aria-modal="true"
          aria-describedby={undefined}
          onKeyDown={handleKeyDown}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <DialogTitle className="sr-only">{t('shared.commandPalette.dialogLabel')}</DialogTitle>
          {/* Search input */}
          <div className="flex h-11 items-center gap-2.5 border-b border-border px-3.5">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder={t('shared.commandPalette.placeholder')}
              className="h-full flex-1 bg-transparent text-sm text-popover-foreground outline-hidden placeholder:text-muted-foreground focus-visible:outline-hidden"
              role="combobox"
              aria-label={t('shared.commandPalette.searchLabel')}
              aria-autocomplete="list"
              aria-expanded={flatItems.length > 0}
              aria-controls={listboxId}
              aria-activedescendant={activeAction ? optionId(activeAction.id) : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            <Kbd className="hidden sm:inline-flex">Esc</Kbd>
          </div>

          {/* Results list */}
          <div ref={listRef} className="max-h-[min(420px,60vh)] scroll-py-2 overflow-y-auto overscroll-contain p-1.5">
            {flatItems.length === 0 && (
              <div className="px-3 py-10 text-center text-sm text-muted-foreground">
                {t('shared.commandPalette.noResults')}
              </div>
            )}
            <div id={listboxId} role="listbox" aria-label={t('shared.commandPalette.dialogLabel')}>
              {Array.from(grouped.entries()).map(([category, items]) => {
                const headingId = `${idPrefix}-group-${category}`;
                const categoryNode = (
                  <div key={category} role="group" aria-labelledby={headingId}>
                    <div
                      id={headingId}
                      role="presentation"
                      className="px-2 pb-1 pt-2.5 text-2xs font-medium text-muted-foreground"
                    >
                      {t(`shared.commandPalette.categories.${category.toLowerCase()}`)}
                    </div>
                    {items.map((action) => {
                      const itemIndex = runningIndex++;
                      const isActive = itemIndex === selectedIndex;
                      return (
                        <div
                          key={action.id}
                          id={optionId(action.id)}
                          role="option"
                          aria-selected={isActive}
                          data-active={isActive}
                          className={`flex h-8 w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 text-left text-sm ${
                            isActive ? 'bg-foreground/[0.07] text-foreground' : 'text-popover-foreground'
                          }`}
                          onClick={() => handleSelect(action)}
                          onMouseEnter={() => setSelectedIndex(itemIndex)}
                        >
                          <span
                            aria-hidden="true"
                            className={`flex size-4 shrink-0 items-center justify-center [&_svg]:size-4 ${
                              isActive ? 'text-foreground' : 'text-muted-foreground'
                            }`}
                          >
                            {action.icon}
                          </span>
                          <span className="flex-1 truncate">{action.label}</span>
                          {action.shortcut && <Kbd className="ml-auto shrink-0">{action.shortcut}</Kbd>}
                        </div>
                      );
                    })}
                  </div>
                );
                return categoryNode;
              })}
            </div>
          </div>

          {/* Footer hint */}
          <div className="flex h-9 items-center gap-4 border-t border-border bg-muted/40 px-3.5">
            <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <Kbd>&uarr;</Kbd>
              <Kbd>&darr;</Kbd>
              {t('shared.commandPalette.navigate')}
            </span>
            <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <Kbd>&crarr;</Kbd>
              {t('shared.commandPalette.select')}
            </span>
            <span className="ml-auto flex items-center gap-1 text-2xs text-muted-foreground">
              <Kbd>{modKeyLabel}</Kbd>
              <Kbd>K</Kbd>
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
};
