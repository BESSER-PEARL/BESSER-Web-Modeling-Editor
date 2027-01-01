import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import {
  Atom,
  Bot,
  Command,
  FileCode2,
  FileJson2,
  Layers3,
  Network,
  PackageOpen,
  Repeat2,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import i18n from '@/main/shared/i18n';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { Z_INDEX } from '../../constants/z-index';
import { track } from '../../services/analytics/events';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface CommandAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  /** Muted text after the label: what an element is and where. Not searched. */
  detail?: string;
  /** 'Elements' are listed only once something is typed. */
  category: 'Editors' | 'Navigation' | 'Actions' | 'Elements';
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

const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent);
const modKey = isMac ? '\u2318' : 'Ctrl';

/** Simple case-insensitive substring match. */
function fuzzyMatch(query: string, label: string): boolean {
  if (!query) return true;
  return label.toLowerCase().includes(query.toLowerCase());
}

const CATEGORY_ORDER: CommandAction['category'][] = ['Editors', 'Navigation', 'Actions', 'Elements'];

/** A project can hold thousands of elements; the rest is announced below the list. */
const MAX_ELEMENTS = 50;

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
  const { filtered, hiddenElements } = useMemo(() => {
    const matches = actions.filter((a) => (query.trim() || a.category !== 'Elements') && fuzzyMatch(query.trim(), a.label));
    // Exact names, then names that start with the query, then the rest.
    const typed = query.trim().toLowerCase();
    const rank = ({ label }: CommandAction) =>
      label.toLowerCase() === typed ? 0 : label.toLowerCase().startsWith(typed) ? 1 : 2;
    const elements = matches.filter((a) => a.category === 'Elements').sort((a, b) => rank(a) - rank(b));
    return {
      filtered: [...matches.filter((a) => a.category !== 'Elements'), ...elements.slice(0, MAX_ELEMENTS)],
      hiddenElements: Math.max(0, elements.length - MAX_ELEMENTS),
    };
  }, [query, actions]);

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
      const actionId = action.category === 'Elements' ? 'open-element' : action.id;
      track('ui_action', { action: 'command_palette_action', action_id: actionId });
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
        <DialogOverlay className="dark:bg-black/60" style={{ zIndex: Z_INDEX.OVERLAY }} />

        {/* Palette card */}
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[15vh] flex w-full max-w-[540px] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-elevation-3 focus:outline-none"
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
          <div className="flex items-center gap-3 border-b border-border px-4 py-3">
            <Search className="size-5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder={t('shared.commandPalette.searchPlaceholder', { defaultValue: 'Type a command or an element name…' })}
              className="flex-1 bg-transparent text-sm text-popover-foreground outline-none placeholder:text-muted-foreground"
              role="combobox"
              aria-label={t('shared.commandPalette.searchAllLabel', { defaultValue: 'Search commands and elements' })}
              aria-autocomplete="list"
              aria-expanded={flatItems.length > 0}
              aria-controls={listboxId}
              aria-activedescendant={activeAction ? optionId(activeAction.id) : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            <Kbd className="hidden sm:inline-flex">ESC</Kbd>
          </div>

          {/* Results list */}
          <div ref={listRef} className="max-h-[360px] overflow-y-auto overscroll-contain p-2">
            {flatItems.length === 0 && (
              <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                {t('shared.commandPalette.nothingFound', { defaultValue: 'No matching commands or elements' })}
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
                      className="mb-1 mt-2 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground first:mt-0"
                    >
                      {t(`shared.commandPalette.categories.${category.toLowerCase()}`, { defaultValue: category })}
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
                          className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                            isActive
                              ? 'bg-accent text-accent-foreground'
                              : 'text-popover-foreground hover:bg-accent/60'
                          }`}
                          onClick={() => handleSelect(action)}
                          onMouseEnter={() => setSelectedIndex(itemIndex)}
                        >
                          <span
                            className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${
                              isActive
                                ? 'bg-brand/15 text-brand'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {action.icon}
                          </span>
                          <span className="flex-1 truncate">{action.label}</span>
                          {action.detail && (
                            <span className="max-w-[60%] truncate text-xs text-muted-foreground">{action.detail}</span>
                          )}
                          {action.shortcut && (
                            <Kbd className="ml-auto shrink-0">{action.shortcut}</Kbd>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
                return categoryNode;
              })}
            </div>
            {hiddenElements > 0 && (
              <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
                {t('shared.commandPalette.moreElements', {
                  number: hiddenElements,
                  defaultValue: 'Elements not shown: {{number}}. Type more letters to narrow the list.',
                })}
              </p>
            )}
          </div>

          {/* Footer hint */}
          <div className="flex items-center gap-4 border-t border-border px-4 py-2">
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Kbd>&uarr;</Kbd>
              <Kbd>&darr;</Kbd>
              {t('shared.commandPalette.navigate')}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Kbd>&crarr;</Kbd>
              {t('shared.commandPalette.select')}
            </span>
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Command className="size-3" />
              {modKey}+K
            </span>
          </div>
          </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
};

/* ------------------------------------------------------------------ */
/*  Default action builder                                             */
/* ------------------------------------------------------------------ */

const ICON_SIZE = 'size-4';

/**
 * Diagram-type tokens used to gate the "Switch to …" entries. The strings
 * intentionally mirror `SupportedDiagramType` from the webapp project so
 * callers can pass a single predicate driven by the perspective settings.
 */
type SwitchableDiagramType =
  | 'ClassDiagram'
  | 'ObjectDiagram'
  | 'StateMachineDiagram'
  | 'AgentDiagram'
  | 'GUINoCodeDiagram'
  | 'QuantumCircuitDiagram';

interface BuildActionsOptions {
  onSwitchToClassDiagram: () => void;
  onSwitchToStateMachine: () => void;
  onSwitchToObjectDiagram: () => void;
  onSwitchToGUIEditor: () => void;
  onSwitchToAgentDiagram: () => void;
  onSwitchToQuantumCircuit: () => void;
  onGoToSettings: () => void;
  onExportJSON: () => void;
  onExportBUML: () => void;
  onQualityCheck: () => void;
  /**
   * Predicate driven by the modeling-perspective settings. When omitted, all
   * editor switch actions are shown. When provided, an action is included
   * only if the predicate returns `true` for its diagram type.
   */
  isDiagramVisible?: (type: SwitchableDiagramType) => boolean;
}

/**
 * Builds the default set of command-palette actions.
 * Kept as a factory so the host component can supply its own callbacks.
 */
export function buildDefaultActions(opts: BuildActionsOptions): CommandAction[] {
  const allowDiagram = opts.isDiagramVisible ?? (() => true);

  const candidateEditorActions: Array<{ type: SwitchableDiagramType; action: CommandAction }> = [
    {
      type: 'ClassDiagram',
      action: {
        id: 'switch-class',
        label: i18n.t('shared.commandPalette.actions.switchClass'),
        icon: <Network className={ICON_SIZE} />,
        category: 'Editors',
        onSelect: opts.onSwitchToClassDiagram,
      },
    },
    {
      type: 'StateMachineDiagram',
      action: {
        id: 'switch-state',
        label: i18n.t('shared.commandPalette.actions.switchState'),
        icon: <Repeat2 className={ICON_SIZE} />,
        category: 'Editors',
        onSelect: opts.onSwitchToStateMachine,
      },
    },
    {
      type: 'ObjectDiagram',
      action: {
        id: 'switch-object',
        label: i18n.t('shared.commandPalette.actions.switchObject'),
        icon: <Layers3 className={ICON_SIZE} />,
        category: 'Editors',
        onSelect: opts.onSwitchToObjectDiagram,
      },
    },
    {
      type: 'GUINoCodeDiagram',
      action: {
        id: 'switch-gui',
        label: i18n.t('shared.commandPalette.actions.switchGui'),
        icon: <PackageOpen className={ICON_SIZE} />,
        category: 'Editors',
        onSelect: opts.onSwitchToGUIEditor,
      },
    },
    {
      type: 'AgentDiagram',
      action: {
        id: 'switch-agent',
        label: i18n.t('shared.commandPalette.actions.switchAgent'),
        icon: <Bot className={ICON_SIZE} />,
        category: 'Editors',
        onSelect: opts.onSwitchToAgentDiagram,
      },
    },
    {
      type: 'QuantumCircuitDiagram',
      action: {
        id: 'switch-quantum',
        label: i18n.t('shared.commandPalette.actions.switchQuantum'),
        icon: <Atom className={ICON_SIZE} />,
        category: 'Editors',
        onSelect: opts.onSwitchToQuantumCircuit,
      },
    },
  ];

  const editorActions = candidateEditorActions
    .filter(({ type }) => allowDiagram(type))
    .map(({ action }) => action);

  return [
    ...editorActions,
    // ── Navigation ──────────────────────────────────────────────────
    {
      id: 'go-settings',
      label: i18n.t('shared.commandPalette.actions.goSettings'),
      icon: <Settings className={ICON_SIZE} />,
      category: 'Navigation',
      onSelect: opts.onGoToSettings,
    },
    {
      id: 'go-quality-check',
      label: i18n.t('shared.commandPalette.actions.goQualityCheck'),
      icon: <ShieldCheck className={ICON_SIZE} />,
      category: 'Navigation',
      onSelect: opts.onQualityCheck,
    },
    // ── Actions ─────────────────────────────────────────────────────
    {
      id: 'export-json',
      label: i18n.t('shared.commandPalette.actions.exportJson'),
      icon: <FileJson2 className={ICON_SIZE} />,
      category: 'Actions',
      onSelect: opts.onExportJSON,
    },
    {
      id: 'export-buml',
      label: i18n.t('shared.commandPalette.actions.exportBuml'),
      icon: <FileCode2 className={ICON_SIZE} />,
      shortcut: `${modKey}+E`,
      category: 'Actions',
      onSelect: opts.onExportBUML,
    },
  ];
}
