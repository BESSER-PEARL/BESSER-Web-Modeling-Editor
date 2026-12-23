import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from 'grapesjs';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import '../../../shared/styles/grapesjs-styles.css';
import { getClassOptions, getAttributeOptionsByClassId, getDisplayAttribute, getEndsByClassId, getClassMetadata, getMethodsByClassId } from './diagram-helpers';
import { GuiEmptyState, pluralize } from './GuiEmptyState';
import { NavigationMapDialog } from './navigation/NavigationMapDialog';
import { useAppDispatch } from '../../../app/store/hooks';
import { switchDiagramTypeThunk } from '../../../app/store/workspaceSlice';
import { setupPageSystem, loadDefaultPages } from './setup/setupPageSystem';
import { registerAllComponents } from './registerAllComponents';
import { ensureDesignSystemStyles } from './designSystem';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { GrapesJSProjectData, isGrapesJSProjectData, normalizeToGrapesJSProjectData, createDefaultGUITemplate, getActiveDiagram, getReferencedDiagram } from '../../../shared/types/project';
import { downloadFile } from '../../../shared/utils/download';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { validateDiagram } from '../../../shared/services/validation/validateDiagram';
import { markTextEditable } from '../../../shared/utils/markTextEditable';
import { guiTraceRecorderOf } from './guiTraceRecording';
import i18n from '@/main/shared/i18n';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import grapesjsLocaleLb from './i18n/grapesjsLocaleLb';

// Personalization variant data lives on live GrapesJS page objects (set via
// page.set(...) in setupPageSystem.ts). It must survive into the STORED GUI
// model because per-version web-app generation reads from project storage, not
// the live editor. GrapesJS may already serialize these custom page attributes,
// but we copy them explicitly to be robust regardless of its serializer.
const VARIANT_PERSIST_FIELDS = [
  'besserPageVariants',
  'besserBaseSnapshot',
  'besserActiveVariantId',
] as const;

function applyVariantFieldsToSerializedPages(
  editor: Editor,
  grapesData: GrapesJSProjectData,
): GrapesJSProjectData {
  try {
    const byId = new Map<string, any>();
    (editor.Pages?.getAll?.() ?? []).forEach((p: any) => {
      const id = p?.getId?.();
      if (id) byId.set(id, p);
    });
    (grapesData.pages ?? []).forEach((page: any) => {
      const live = page?.id ? byId.get(page.id) : undefined;
      if (!live) return;
      VARIANT_PERSIST_FIELDS.forEach((field) => {
        const value = live.get?.(field);
        if (value !== undefined && value !== null) page[field] = value;
      });
    });
  } catch (err) {
    console.warn('[GraphicalUIEditor] Failed to persist variant fields:', err);
  }
  return grapesData;
}

export const GraphicalUIEditor: React.FC = () => {
  const editorRef = useRef<Editor | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  // Empty-page guidance: shown over the canvas while the current page has no components.
  const [isPageEmpty, setIsPageEmpty] = useState(false);
  const [isDraggingBlock, setIsDraggingBlock] = useState(false);
  const [canvasEl, setCanvasEl] = useState<HTMLElement | null>(null);
  const [isNavigationMapOpen, setIsNavigationMapOpen] = useState(false);
  const dispatch = useAppDispatch();
  const saveIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Track the active language so a switch remounts the editor (see the init
  // effect's dependency array). GrapesJS labels come from many imperative
  // subsystems (blocks, traits, DOM-built panels); remounting re-runs every
  // registrar/setup/config so they all read the new language. Canvas content
  // survives via the remote StorageManager (autosave/autoload) plus the unmount
  // flush; the only tradeoff is that undo history resets on a language switch.
  const [lang, setLang] = useState(i18n.language);

  useEffect(() => {
    const handleLanguageChanged = (lng: string) => setLang(lng);
    i18n.on('languageChanged', handleLanguageChanged);
    return () => {
      i18n.off('languageChanged', handleLanguageChanged);
    };
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;
    let cleanupFn: (() => void) | undefined;

    (async () => {
    try {
      // Capture which diagram this editor instance belongs to BEFORE any async
      // operations or tab switches can change the active index.  This prevents
      // the unmount cleanup from accidentally saving to the wrong diagram slot.
      const mountProject = ProjectStorageRepository.getCurrentProject();
      const mountDiagramIndex = mountProject?.currentDiagramIndices?.GUINoCodeDiagram ?? 0;
      const mountDiagram = mountProject?.diagrams?.GUINoCodeDiagram?.[mountDiagramIndex];
      const mountDiagramId = mountDiagram?.id ?? null;

      // Initialize GrapesJS editor (async - dynamically imports GrapesJS and plugins)
      const editor = await initializeEditor(containerRef.current!);
      if (cancelled) { editor.destroy(); return; }

      // Store editor reference
      editorRef.current = editor;
      if (import.meta.env.DEV) {
        (window as any).editor = editor;
      }

      // Setup all editor features
      const cleanup = setupEditorFeatures(editor, setSaveStatus, saveIntervalRef, saveTimeoutRef);

      editor.Commands.add('open-navigation-map', {
        run() {
          setIsNavigationMapOpen(true);
          track('editor_action', { editor: 'gui', action: 'navigation_map_opened', pages_count: editor.Pages.getAll().length });
        },
      });

      const handleAssistantAutoGenerate = async () => {
        try {
          const pagesCount = await autoGenerateGUIFromClassDiagram(editor);
          track('editor_action', { editor: 'gui', action: 'generate_from_classes', pages_count: pagesCount, kind: 'assistant' });
          editor.runCommand('notifications:add', {
            type: 'success',
            message: `✓ ${i18n.t('editors.gui.guiGeneratedFromClass')}`,
            group: 'Assistant Auto-Generate',
          });
          window.dispatchEvent(
            new CustomEvent('wme:assistant-auto-generate-gui-done', {
              detail: { ok: true },
            }),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : i18n.t('editors.gui.unknownError');
          console.error('[Assistant Auto-Generate] Error:', error);
          trackFailure('editor_action_failed', error, {
            editor: 'gui',
            action: 'generate_from_classes',
            reason: generationFailureReason(error),
          });
          editor.runCommand('notifications:add', {
            type: 'error',
            message: `✗ ${i18n.t('editors.gui.errorGeneratingGui', { message })}`,
            group: 'Assistant Auto-Generate',
          });
          window.dispatchEvent(
            new CustomEvent('wme:assistant-auto-generate-gui-done', {
              detail: { ok: false, error: message },
            }),
          );
        }
      };

      const handleAssistantLoadModel = async (event: Event) => {
        try {
          const detail = (event as CustomEvent).detail;
          const model = detail?.model;
          if (!model || !isGrapesJSProjectData(model)) {
            throw new Error('Invalid GrapesJS model data');
          }

          // GrapesJS only allows double-click text editing when a component has
          // BOTH type:'text' AND editable:true. Models loaded via loadProjectData
          // use their component defs as-is (the preset-webpage plugin's defaults
          // are NOT applied), so agent-generated text arrives locked. Walk the
          // model and mark every text component editable (and coerce bare text
          // tags like <p> to editable text) so generated GUIs can be edited just
          // like manually-created ones. Mutating `model` here fixes both the live
          // load (below) and the persisted copy (saved further down). The shared
          // helper is reused on the assistant's editor-bypass injection paths.
          markTextEditable(model);

          // Clear existing pages
          const pages = editor.Pages;
          if (pages) {
            const existing = pages.getAll();
            existing.forEach((page: any) => pages.remove(page));
          }

          // Load the new project data into the live editor
          editor.loadProjectData(model);

          // The undo stack now spans two unrelated documents — Ctrl+Z would
          // walk back into a mix of the old and new pages. Programmatic loads
          // are a fresh baseline, not an edit: clear the history.
          editor.UndoManager?.clear?.();

          // Older agent models may predate the ds-* stylesheet — make sure
          // the design system exists so palette blocks stay on-theme.
          ensureDesignSystemStyles(editor);

          // Persist to ProjectStorageRepository (Redux sync happens
          // automatically via useStorageSync listening to notifyChange)
          const project = ProjectStorageRepository.getCurrentProject();
          if (project) {
            const normalized = normalizeToGrapesJSProjectData(model);
            const currentGuiDiagram = getActiveDiagram(project, 'GUINoCodeDiagram');
            if (currentGuiDiagram) {
              ProjectStorageRepository.updateDiagram(project.id, 'GUINoCodeDiagram', {
                ...currentGuiDiagram,
                model: normalized,
                lastUpdate: new Date().toISOString(),
              });
              guiTraceRecorderOf(editor).recordLoaded(project, currentGuiDiagram, 'assistant');
            }
          }

          editor.runCommand('notifications:add', {
            type: 'success',
            message: `✓ ${i18n.t('editors.gui.guiModelLoaded')}`,
            group: 'Assistant Load Model',
          });
          window.dispatchEvent(
            new CustomEvent('wme:assistant-load-gui-model-done', {
              detail: { ok: true },
            }),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error';
          console.error('[Assistant Load Model] Error:', error);
          window.dispatchEvent(
            new CustomEvent('wme:assistant-load-gui-model-done', {
              detail: { ok: false, error: message },
            }),
          );
        }
      };

      // Pre-generation sync: capture the active page's live canvas into its
      // snapshot and persist the full model (incl. variant fields) to storage,
      // so per-version web-app generation reads the latest content. Uses the
      // event pattern (not window.editor, which is DEV-only) so it works in prod.
      const handleFlushForGeneration = () => {
        try {
          editor.runCommand('personalization:flush-active');
          const data = editor.getProjectData();
          if (isGrapesJSProjectData(data) && mountDiagramId) {
            const project = ProjectStorageRepository.getCurrentProject();
            if (project) {
              const grapesData = applyVariantFieldsToSerializedPages(
                editor,
                normalizeToGrapesJSProjectData(data),
              );
              const diagrams = project.diagrams.GUINoCodeDiagram ?? [];
              const targetIndex = diagrams.findIndex((d) => d.id === mountDiagramId);
              if (targetIndex >= 0) {
                ProjectStorageRepository.updateDiagram(project.id, 'GUINoCodeDiagram', {
                  ...diagrams[targetIndex],
                  model: grapesData,
                  lastUpdate: new Date().toISOString(),
                }, targetIndex);
              }
            }
          }
          window.dispatchEvent(
            new CustomEvent('wme:flush-gui-for-generation-done', { detail: { ok: true } }),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error';
          console.warn('[GraphicalUIEditor] flush-for-generation failed:', error);
          window.dispatchEvent(
            new CustomEvent('wme:flush-gui-for-generation-done', {
              detail: { ok: false, error: message },
            }),
          );
        }
      };

      window.addEventListener('wme:assistant-auto-generate-gui', handleAssistantAutoGenerate as EventListener);
      window.addEventListener('wme:assistant-load-gui-model', handleAssistantLoadModel as EventListener);
      window.addEventListener('wme:flush-gui-for-generation', handleFlushForGeneration as EventListener);

      // Empty-page state: re-check after anything that can add/remove components or switch pages.
      const updateEmptyState = () => {
        const wrapper = editor.getWrapper();
        setIsPageEmpty(Boolean(wrapper) && wrapper!.components().length === 0);
        setCanvasEl(editor.Canvas.getElement() ?? null);
      };
      const deferEmptyCheck = () => setTimeout(updateEmptyState, 0);
      const onBlockDragStart = () => setIsDraggingBlock(true);
      // GrapesJS passes the dropped component (undefined when the drop was cancelled) and the palette block.
      const onBlockDragStop = (component?: unknown, block?: { getId?: () => string }) => {
        setIsDraggingBlock(false);
        deferEmptyCheck();
        if (component) track('editor_action', { editor: 'gui', action: 'block_added', block_id: block?.getId?.() });
      };
      editor.on('load page:select component:add component:remove', deferEmptyCheck);
      editor.on('block:drag:start', onBlockDragStart);
      editor.on('block:drag:stop', onBlockDragStop);
      updateEmptyState();
      (window as any).__WME_GUI_EDITOR_READY__ = true;
      window.dispatchEvent(new CustomEvent('wme:gui-editor-ready'));

      // Custom components, blocks and traits are registered once in
      // setupEditorFeatures() via registerAllComponents().

      // Stored data is loaded by the StorageManager itself (autoload: true in
      // the init config) — no manual re-load here: a second load re-imported
      // the project on top of the already-loaded document.

      // Blank/manual projects get the baseline ds-* stylesheet so palette
      // blocks render in the same design language as agent-generated pages.
      // (Agent projects already carry their own themed ds-* rules — no-op.)
      editor.on('load', () => ensureDesignSystemStyles(editor));

      // Store cleanup so the synchronous teardown can call it
      cleanupFn = () => {
        // Clear save interval
        if (saveIntervalRef.current) {
          clearInterval(saveIntervalRef.current);
          saveIntervalRef.current = null;
        }

        // Flush pending debounced save instead of discarding it
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
          // Immediately persist current editor state so edits aren't lost.
          // IMPORTANT: Use the diagram ID/index captured at mount time, NOT
          // getActiveDiagram(), because a tab switch may have already changed
          // the active index before React processes this unmount cleanup.
          if (editorRef.current && mountDiagramId) {
            try {
              const data = editorRef.current.getProjectData();
              if (isGrapesJSProjectData(data)) {
                const project = ProjectStorageRepository.getCurrentProject();
                if (project) {
                  const grapesData = applyVariantFieldsToSerializedPages(
                    editorRef.current,
                    normalizeToGrapesJSProjectData(data),
                  );
                  // Find the diagram by the ID we captured at mount time
                  const diagrams = project.diagrams.GUINoCodeDiagram ?? [];
                  const targetIndex = diagrams.findIndex((d) => d.id === mountDiagramId);
                  if (targetIndex >= 0) {
                    ProjectStorageRepository.updateDiagram(project.id, 'GUINoCodeDiagram', {
                      ...diagrams[targetIndex],
                      model: grapesData,
                      lastUpdate: new Date().toISOString(),
                    }, targetIndex);
                  }
                }
              }
            } catch (e) {
              console.warn('[GraphicalUIEditor] Failed to flush pending save on unmount:', e);
            }
          }
        }

        // Call cleanup function
        if (cleanup) cleanup();

        window.removeEventListener('wme:assistant-auto-generate-gui', handleAssistantAutoGenerate as EventListener);
        window.removeEventListener('wme:assistant-load-gui-model', handleAssistantLoadModel as EventListener);
        window.removeEventListener('wme:flush-gui-for-generation', handleFlushForGeneration as EventListener);
        editor.off('load page:select component:add component:remove', deferEmptyCheck);
        editor.off('block:drag:start', onBlockDragStart);
        editor.off('block:drag:stop', onBlockDragStop);
        (window as any).__WME_GUI_EDITOR_READY__ = false;

        // Destroy editor and clean up global reference
        if (editorRef.current) {
          editorRef.current.destroy();
          editorRef.current = null;
        }
        if (import.meta.env.DEV) {
          delete (window as any).editor;
        }

        console.log('[GraphicalUIEditor] Cleanup complete');
      };
    } catch (error) {
      console.error('[GraphicalUIEditor] Failed to initialize editor:', error);
    }
    })();

    // Synchronous cleanup returned to React
    return () => {
      cancelled = true;
      // The map reads this editor instance, which is about to be destroyed.
      setIsNavigationMapOpen(false);
      if (cleanupFn) cleanupFn();
    };
    // `lang` is a dependency so switching language remounts the editor and every
    // GrapesJS registrar/config re-runs in the new language (see the `lang` state above).
  }, [lang]);

  // Stamp the "Saved · hh:mm" time whenever a save round-trip completes.
  useEffect(() => {
    if (saveStatus === 'saved') {
      setLastSavedAt(new Date());
    }
  }, [saveStatus]);

  // Classes of the referenced class diagram, read when the empty state is about to show.
  const emptyStateClasses = useMemo(
    () =>
      isPageEmpty
        ? getClassOptions().map((c) => ({ name: c.label, attributes: getAttributeOptionsByClassId(c.value).map((a) => a.label) }))
        : [],
    [isPageEmpty],
  );

  const openBlocksPanel = () => {
    const button = editorRef.current?.Panels?.getButton?.('views', 'open-blocks');
    if (button && !button.get('active')) button.set('active', true);
  };

  const describeScreen = () => {
    const first = emptyStateClasses.find((c) => c.attributes.length > 0) ?? emptyStateClasses[0];
    const prompt = first
      ? i18n.t('editors.gui.emptyState.starterPrompt', { page: pluralize(first.name).toLowerCase() })
      : i18n.t('editors.gui.emptyState.starterPromptNoClasses');
    // Opens the bottom assistant with the prompt typed in (not sent), so the user can adjust it.
    window.dispatchEvent(new CustomEvent('wme:assistant-prefill', { detail: { prompt } }));
  };

  return (
    <div className="relative h-full min-h-0">
      <div ref={containerRef} id="gjs"></div>
      {isPageEmpty &&
        !isDraggingBlock &&
        canvasEl &&
        createPortal(
          <GuiEmptyState
            classes={emptyStateClasses}
            onGenerate={() => editorRef.current?.runCommand('auto-generate-gui')}
            onOpenBlocks={openBlocksPanel}
            onDescribe={describeScreen}
            onAddClasses={() => void dispatch(switchDiagramTypeThunk({ diagramType: 'ClassDiagram' }))}
          />,
          canvasEl,
        )}
      <NavigationMapDialog
        editor={editorRef.current}
        open={isNavigationMapOpen}
        onOpenChange={setIsNavigationMapOpen}
      />
      {/* Save-status badge — the only user-visible confirmation that edits
          persist. Driven by the storage listeners above; pointer-events-none
          so it never blocks canvas interaction. */}
      <div
        aria-live="polite"
        className="pointer-events-none absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-full border border-border/60 bg-background/90 px-2.5 py-1 text-[11px] font-medium shadow-sm backdrop-blur-sm"
      >
        {saveStatus === 'saving' && (
          <>
            <Loader2 className="size-3 animate-spin text-brand" />
            <span className="text-muted-foreground">{i18n.t('editors.gui.statusSaving')}</span>
          </>
        )}
        {saveStatus === 'saved' && (
          <>
            <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
            <span className="text-muted-foreground">
              {i18n.t('editors.gui.statusSaved')}
              {lastSavedAt && (
                <span className="font-mono text-[10px] text-muted-foreground/70">
                  {' · '}
                  {lastSavedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </span>
          </>
        )}
        {saveStatus === 'error' && (
          <>
            <AlertTriangle className="size-3 text-destructive" />
            <span className="text-destructive">{i18n.t('editors.gui.statusErrorSaving')}</span>
          </>
        )}
      </div>
    </div>
  );
};

// ============================================
// EDITOR INITIALIZATION
// ============================================

/**
 * Initialize GrapesJS editor with configuration.
 * GrapesJS core and plugins are dynamically imported so they are only
 * loaded when this editor component is actually mounted.
 */
async function initializeEditor(container: HTMLDivElement): Promise<Editor> {
  const [
    { default: grapesjs },
    { default: gjsPresetWebpage },
    { default: gjsStyleBg },
    { default: gjsBlocksBasic },
    { default: gjsLocaleDe },
    { default: gjsLocaleFr },
    { default: gjsLocaleEs },
    { default: gjsLocaleCa },
  ] = await Promise.all([
    import('grapesjs'),
    import('grapesjs-preset-webpage'),
    import('grapesjs-style-bg'),
    // @ts-ignore
    import('grapesjs-blocks-basic'),
    // GrapesJS built-in locale packs translate the editor's own chrome
    // (Style Manager property labels, panel tooltips, selector/trait managers).
    // No pack ships for `lb`; we provide `grapesjsLocaleLb` in `messagesAdd`.
    // @ts-ignore - locale subpaths have no bundled type declarations
    import('grapesjs/locale/de'),
    // @ts-ignore
    import('grapesjs/locale/fr'),
    // @ts-ignore
    import('grapesjs/locale/es'),
    // @ts-ignore
    import('grapesjs/locale/ca'),
  ]);
  // Load GrapesJS CSS as a side-effect
  await import('grapesjs/dist/css/grapes.min.css');

  // Match GrapesJS's own locale to the app language (base code, no region).
  const grapesjsLocale = (i18n.language || 'en').split('-')[0];

  return grapesjs.init({
    container,
    height: '100%',
    width: 'auto',
    fromElement: false,
    telemetry: false,
    components: '', // Empty initially - pages will load default content

    // Load the design typefaces (Inter + Fraunces, shipped same-origin in
    // /public/fonts) into the canvas iframe — the CSP blocks external font
    // hosts, so real typography has to come from our own origin. The agent's
    // design-system tokens reference these families.
    canvas: {
      styles: ['/fonts/design-fonts.css'],
      scripts: [],
    },

    // Translate GrapesJS's built-in UI chrome. `en` is the default; `lb` uses our
    // own pack (`grapesjsLocaleLb`) since GrapesJS ships none.
    //  - `detectLocale: false` — otherwise GrapesJS overrides `locale` with the
    //    browser language, ignoring the app's selected language.
    //  - `messagesAdd` (not `messages`) — extends the built-in `en` set instead
    //    of replacing it, so the English base and fallback stay intact.
    i18n: {
      locale: grapesjsLocale,
      localeFallback: 'en',
      detectLocale: false,
      messagesAdd: {
        de: gjsLocaleDe,
        fr: gjsLocaleFr,
        es: gjsLocaleEs,
        ca: gjsLocaleCa,
        // GrapesJS ships no `lb` pack; supply our own so the editor's own chrome
        // (Settings/Trait panel title, managers, device names) is translated in
        // Luxembourgish instead of falling back to English.
        lb: grapesjsLocaleLb,
      },
    },

    // Storage configuration
    storageManager: {
      type: 'remote',
      autosave: true,
      autoload: true,
      stepsBeforeSave: 1,
    },

    // Essential plugins only
    plugins: [
      gjsPresetWebpage as any,
      gjsStyleBg as any,
      gjsBlocksBasic as any,
    ],

    pluginsOpts: {
      'grapesjs-preset-webpage': {
        modalImportTitle: i18n.t('editors.gui.importTemplate'),
        modalImportButton: i18n.t('editors.gui.importButton'),
        modalImportLabel: `<div style="margin-bottom: 10px; font-size: 13px;">${i18n.t('editors.gui.importTemplateLabel')}</div>`,
        modalImportContent: (editor: Editor) => editor.getHtml() + '<style>' + editor.getCss() + '</style>',
        filestackOpts: null,
        aviaryOpts: false,
        blocksBasicOpts: {
          blocks: ['column1', 'column2', 'column3', 'text', 'image'],
          flexGrid: true,
        },
        customStyleManager: [
          {
            name: i18n.t('editors.gui.styleManager.position'),
            open: true,
            buildProps: ['position', 'top', 'right', 'bottom', 'left', 'z-index'],
          },
          {
            name: i18n.t('editors.gui.styleManager.dimension'),
            open: false,
            buildProps: ['width', 'height', 'max-width', 'min-height', 'padding', 'margin'],
          },
          {
            name: i18n.t('editors.gui.styleManager.typography'),
            open: false,
            buildProps: ['font-size', 'font-weight', 'font-family', 'color', 'line-height', 'text-align'],
          },
          {
            name: i18n.t('editors.gui.styleManager.decorations'),
            open: false,
            buildProps: ['background-color', 'border-radius', 'border', 'box-shadow'],
          },
        ],
      },
      'grapesjs-style-bg': {},
      'grapesjs-blocks-basic': {
        blocks: ['column1', 'column2', 'column3', 'text', 'image'],
        flexGrid: true,
      },
    },

    showOffsets: true,
  });
}

/**
 * Setup all editor features in organized order
 */
function setupEditorFeatures(
  editor: Editor,
  setSaveStatus: (status: 'saved' | 'saving' | 'error') => void,
  saveIntervalRef: React.MutableRefObject<NodeJS.Timeout | null>,
  saveTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>,
): () => void {
  // Core features
  const cleanupStorage = setupProjectStorageIntegration(editor, setSaveStatus, saveIntervalRef, saveTimeoutRef);
  setupCommands(editor);
  setupKeyboardShortcuts(editor);

  // Remove unwanted blocks after editor loads
  editor.on('load', () => {
    removeUnwantedBlocks(editor);
  });

  // Page system (consolidated)
  if (editor.Pages) {
    setupPageSystem(editor);
    addAutoGenerateGUIButton(editor);
  } else {
    console.warn('[GraphicalUIEditor] Pages API not available');
  }

  setupSidebarButtonHoverLabels(editor);
  setupAutoOpenTraitsPanel(editor);

  // Additional features
  setupDataBindingTraits(editor);
  // Shared components, blocks and traits (also used by AgentGUIEditor).
  registerAllComponents(editor);

  // Return cleanup function
  return cleanupStorage;
}

/**
 * Remove unwanted blocks from the Block Manager
 */
function removeUnwantedBlocks(editor: Editor) {
  const blockManager = editor.BlockManager;

  // Blocks to explicitly remove (unwanted blocks)
  const blocksToRemove = [
    'link-block',      // Link Block
    'quote',           // Quote
    // 'link',            // Link
    'video',           // Video
    // 'map' is our custom Leaflet map block — do NOT remove it
    'sect100',         // Section blocks
    'sect50',
    'sect30',
    'sect37',
    'divider',
    'text-sect',
    // Form blocks (removing for now as requested)
    'form',            // Form
    'input',           // Input Field
    'textarea',        // Text Area
    'select',          // Dropdown
    'button',          // Button (default form button, we have custom)
    'label',           // Label
    'checkbox',        // Checkbox
    'radio',           // Radio
  ];

  // Remove unwanted blocks by ID
  blocksToRemove.forEach(blockId => {
    try {
      blockManager.remove(blockId);
      // console.log(`[Block Manager] Removed block: ${blockId}`);
    } catch (e) {
      // Block might not exist, ignore
    }
  });

  // console.log('[Block Manager] Unwanted blocks removed, keeping Basic, Layout, and Charts');
}

// ============================================
// STORAGE INTEGRATION
// ============================================

/**
 * Setup ProjectStorageRepository integration
 */
export function setupProjectStorageIntegration(
  editor: Editor,
  setSaveStatus: (status: 'saved' | 'saving' | 'error') => void,
  saveIntervalRef: React.MutableRefObject<NodeJS.Timeout | null>,
  saveTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>,
): () => void {
  const sm = editor.StorageManager;

  // Capture the diagram ID at init time to prevent saving to the wrong diagram
  // if a tab switch races with a pending save.
  const initProject = ProjectStorageRepository.getCurrentProject();
  const initDiagramId = initProject
    ? (initProject.diagrams?.GUINoCodeDiagram?.[initProject.currentDiagramIndices?.GUINoCodeDiagram ?? 0]?.id ?? null)
    : null;

  sm.add('remote', {
    async load() {
      try {
        const project = ProjectStorageRepository.getCurrentProject();
        const model = project ? getActiveDiagram(project, 'GUINoCodeDiagram')?.model : undefined;

        // If model exists and has valid GrapesJS data with pages, load it
        if (isGrapesJSProjectData(model)) {
          if (Array.isArray(model.pages) && model.pages.length > 0) {
            // console.log('[Storage] Loading GrapesJS data from project storage');
            return model;
          }

          // Model exists but has no pages - this is a new/empty diagram (first visit)
          const activeDiagram = project ? getActiveDiagram(project, 'GUINoCodeDiagram') : undefined;
          if (project && activeDiagram && Array.isArray(model.pages) && model.pages.length === 0) {
            console.log('[Storage] First visit to GUI editor - initializing with default template');
            const defaultTemplate = createDefaultGUITemplate();

            // Save the template to the project (Redux sync via useStorageSync)
            ProjectStorageRepository.updateDiagram(
              project.id,
              'GUINoCodeDiagram',
              {
                ...activeDiagram,
                model: defaultTemplate,
                lastUpdate: new Date().toISOString(),
              }
            );

            return defaultTemplate;
          }

          // console.log('[Storage] Stored data has no pages, keeping defaults');
          return {};
        }

        // console.log('[Storage] No GrapesJS data found, starting fresh');
        return {};
      } catch (error) {
        console.error('[Storage] Error loading:', error);
        setSaveStatus('error');
        return {};
      }
    },

    async store(data: unknown) {
      try {
        setSaveStatus('saving');
        const project = ProjectStorageRepository.getCurrentProject();

        if (!project) {
          console.warn('[Storage] No active project found');
          setSaveStatus('error');
          return;
        }

        if (!isGrapesJSProjectData(data)) {
          console.warn('[Storage] Invalid GrapesJS format, skipping save');
          setSaveStatus('error');
          return;
        }

        // Verify this editor is still for the active GUI diagram to prevent
        // saving stale data to the wrong diagram slot during tab switches.
        const activeIndex = project.currentDiagramIndices?.GUINoCodeDiagram ?? 0;
        const activeDiagram = project.diagrams?.GUINoCodeDiagram?.[activeIndex];
        if (activeDiagram && initDiagramId && activeDiagram.id !== initDiagramId) {
          console.warn('[Storage] Editor diagram mismatch — skipping save (stale editor)');
          return;
        }

        const grapesData = applyVariantFieldsToSerializedPages(
          editor,
          normalizeToGrapesJSProjectData(data),
        );
        const targetDiagram = activeDiagram || getActiveDiagram(project, 'GUINoCodeDiagram');
        const updated = ProjectStorageRepository.updateDiagram(
          project.id,
          'GUINoCodeDiagram',
          {
            ...targetDiagram,
            model: grapesData,
            lastUpdate: new Date().toISOString(),
          }
        );

        if (updated) {
          // Redux sync happens automatically via useStorageSync
          setSaveStatus('saved');
          if (targetDiagram) guiTraceRecorderOf(editor).record(project, targetDiagram, grapesData);
        } else {
          console.error('[Storage] Failed to save data');
          setSaveStatus('error');
          track('editor_action_failed', { editor: 'gui', action: 'save', reason: 'storage' });
        }
      } catch (error) {
        console.error('[Storage] Error saving:', error);
        setSaveStatus('error');
        trackFailure('editor_action_failed', error, { editor: 'gui', action: 'save', reason: 'exception' });
      }
    },
  });

  // Listen to storage events
  editor.on('storage:start', () => {
    setSaveStatus('saving');
  });

  editor.on('storage:end', () => {
    setSaveStatus('saved');
  });

  editor.on('storage:error', () => {
    setSaveStatus('error');
  });

  // Wait for editor to be fully loaded before setting up auto-save
  let isEditorReady = false;

  editor.on('load', () => {
    // Add a delay to ensure everything is fully initialized
    setTimeout(() => {
      // The project trace compares each save with the model as it loaded (ids given to traced components).
      const traceRecorder = guiTraceRecorderOf(editor, () => ProjectStorageRepository.getCurrentProject());
      traceRecorder.start();
      editor.on('component:add', (component: any) => traceRecorder.added(component));
      isEditorReady = true;
      // console.log('[Storage] Editor fully loaded, auto-save enabled');

      let isEditingText = false;
      let pendingSaveDuringEdit = false;

      // Fix #437: Track when user is editing text inline (RTE = Rich Text Editor)
      // to avoid auto-save resetting the cursor position
      editor.on('rte:enable', () => {
        isEditingText = true;
        // Cancel any pending save to prevent cursor reset
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
          pendingSaveDuringEdit = true;
        }
      });

      editor.on('rte:disable', () => {
        isEditingText = false;
        // Save any pending changes now that editing is done
        if (pendingSaveDuringEdit) {
          pendingSaveDuringEdit = false;
          debouncedSave();
        }
      });

      // Safe save function that checks if editor is ready
      const safeSave = () => {
        if (!isEditorReady) {
          console.log('[Storage] Editor not ready, skipping save');
          return;
        }

        // Fix #437: Defer save while user is editing text to avoid cursor reset
        if (isEditingText) {
          pendingSaveDuringEdit = true;
          return;
        }

        // Check if editor and its internals are still available
        if (!editor || !(editor as any).em || !(editor as any).em.storables) {
          console.log('[Storage] Editor not available or destroyed, skipping save');
          return;
        }

        try {
          // console.log('[Storage] Auto-saving changes...');
          editor.store();
        } catch (error) {
          console.error('[Storage] Auto-save error:', error);
        }
      };

      // Debounced save function to avoid too many saves
      const debouncedSave = () => {
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(safeSave, 2000); // Wait 2 seconds after last change
      };

      // Auto-save on changes
      editor.on('component:add component:remove component:update', debouncedSave);
      editor.on('page:add page:remove page:update', debouncedSave);
      editor.on('style:update', debouncedSave);

      // Periodic backup save every 30 seconds - store in ref so we can clear it.
      // Skipped when nothing changed: each store replaces the whole project
      // and re-renders the shell.
      saveIntervalRef.current = setInterval(() => {
        if (editor.getDirtyCount() === 0) return;
        safeSave();
      }, 30000);

      // console.log('[Storage] Auto-save listeners initialized');
    }, 2000); // Wait 2 seconds after load event
  });

  // Return cleanup function
  return () => {
    // console.log('[Storage] Cleaning up storage integration');
    isEditorReady = false;

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }

    if (saveIntervalRef.current) {
      clearInterval(saveIntervalRef.current);
      saveIntervalRef.current = null;
    }
  };
}

// ============================================
// COMMANDS
// ============================================

/**
 * Setup custom commands for export, JSON, etc.
 */
/**
 * Setup custom commands for export, JSON, etc.
 */
function setupCommands(editor: Editor) {
  // Export template command
  editor.Commands.add('export-template', {
    run(editor: Editor) {
      const html = editor.getHtml() || '';
      const css = editor.getCss() || '';
      const fullCode = generateHTMLTemplate(html, css);

      const downloadBtn = createDownloadButton('download-html-btn', `📥 ${i18n.t('editors.gui.downloadHtml')}`);

      editor.Modal
        .setTitle(i18n.t('editors.gui.exportTemplate'))
        .setContent(createModalContent(downloadBtn, fullCode, 'export-code-textarea'))
        .open();

      setTimeout(() => {
        attachDownloadHandler('download-html-btn', fullCode, 'index.html', 'text/html');
      }, 100);
    },
  });

  // Show JSON command
  editor.Commands.add('show-json', {
    run(editor: Editor) {
      const projectData = JSON.stringify(editor.getProjectData(), null, 2);
      const downloadBtn = createDownloadButton('download-json-btn', `📥 ${i18n.t('editors.gui.downloadJson')}`);

      editor.Modal
        .setTitle(i18n.t('editors.gui.projectJson'))
        .setContent(createModalContent(downloadBtn, projectData, 'json-data-textarea'))
        .open();

      setTimeout(() => {
        attachDownloadHandler('download-json-btn', projectData, 'project.json', 'application/json');
      }, 100);
    },
  });

  // Clear canvas command
  editor.Commands.add('clear-canvas', {
    async run(editor: Editor) {
      const confirmed = await globalConfirm({
        title: i18n.t('editors.gui.clearCanvasTitle'),
        description: i18n.t('editors.gui.clearCanvasDescription'),
        confirmLabel: i18n.t('editors.gui.clearCanvasConfirm'),
        variant: 'danger',
      });
      if (confirmed) {
        editor.DomComponents.clear();
        editor.CssComposer.clear();
      }
    },
  });

}

/**
 * Generate HTML template with CSS
 */
function generateHTMLTemplate(html: string, css: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
${css}
  </style>
</head>
<body>
${html}
  <script>
    console.log('Page loaded successfully');
  </script>
</body>
</html>`;
}

/**
 * Create download button HTML
 */
function createDownloadButton(id: string, label: string): string {
  return `
    <button id="${id}" style="margin-bottom: 15px; background: hsl(var(--brand)); color: hsl(var(--brand-foreground)); border: none; padding: 12px 24px; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: 14px;">
      ${label}
    </button>
  `;
}

/**
 * Create modal content with textarea
 */
function createModalContent(downloadBtn: string, content: string, textareaId: string): string {
  return `
    <div style="padding: 20px;">
      ${downloadBtn}
      <textarea id="${textareaId}" style="width:100%; height: 450px; font-family: 'Courier New', monospace; font-size: 12px; padding: 15px; border: 1px solid hsl(var(--border)); border-radius: 8px; background: hsl(var(--muted)); color: hsl(var(--foreground));">${content}</textarea>
    </div>
  `;
}

/**
 * Attach download handler to button
 */
function attachDownloadHandler(buttonId: string, content: string, filename: string, mimeType: string) {
  const btn = document.getElementById(buttonId);
  if (btn) {
    btn.addEventListener('click', () => {
      downloadFile(content, filename, mimeType);
    });
  }
}

// ============================================
// KEYBOARD SHORTCUTS
// ============================================

/**
 * Setup keyboard shortcuts
 */
/**
 * Setup keyboard shortcuts
 */
export function setupKeyboardShortcuts(editor: Editor) {
  editor.on('load', () => {
    const keymaps = editor.Keymaps;
    // Keymaps ignores a handler's return value; only opts.prevent stops the browser's own
    // Save / Print / Bookmark dialog. Copy and paste keep the default so native text copy works.
    const prevent = { prevent: true };
    
    const shortcuts = [
      { id: 'core:save', keys: 'ctrl+s, ⌘+s', action: () => { editor.store(); }, opts: prevent },
      { id: 'core:preview-toggle', keys: 'ctrl+p, ⌘+p', action: () => { editor.runCommand('preview'); }, opts: prevent },
      { id: 'core:undo', keys: 'ctrl+z, ⌘+z', action: () => { editor.runCommand('core:undo'); }, opts: prevent },
      { id: 'core:redo', keys: 'ctrl+shift+z, ⌘+shift+z', action: () => { editor.runCommand('core:redo'); }, opts: prevent },
      { id: 'core:copy', keys: 'ctrl+c, ⌘+c', action: () => { editor.runCommand('core:copy'); return false; } },
      { id: 'core:paste', keys: 'ctrl+v, ⌘+v', action: () => { editor.runCommand('core:paste'); return false; } },
      { id: 'core:component-delete', keys: 'delete, backspace', action: () => { 
        const selected = editor.getSelected();
        if (selected) selected.remove();
        return false;
      }},
      { id: 'core:component-duplicate', keys: 'ctrl+d, ⌘+d', action: () => {
        const selected = editor.getSelected();
        if (selected) {
          const cloned = selected.clone();
          const parent = selected.parent();
          if (parent) {
            parent.append(cloned);
            editor.select(cloned);
          }
        }
      }, opts: prevent },
      { id: 'core:component-select-parent', keys: 'escape', action: () => {
        const selected = editor.getSelected();
        if (selected) {
          const parent = selected.parent();
          if (parent && parent.get('type') !== 'wrapper') {
            editor.select(parent);
          }
        }
        return false;
      }},
      { id: 'core:export', keys: 'ctrl+e, ⌘+e', action: () => { editor.runCommand('export-template'); }, opts: prevent },
      { id: 'core:show-json', keys: 'ctrl+j, ⌘+j', action: () => { editor.runCommand('show-json'); }, opts: prevent },
    ];
    
    shortcuts.forEach(({ id, keys, action, opts }) => {
      keymaps.add(id, keys, action, opts);
    });

    // console.log('[Keyboard] Shortcuts registered');
  });
}

// ============================================
// PAGE ROUTING
// ============================================

/**
 * Add Auto-Generate GUI button to the devices panel
 */
function addAutoGenerateGUIButton(editor: Editor) {
  editor.on('load', () => {
    const panelManager = editor.Panels;

    // Remove preview button (eye icon) - moved here from removed addPagesButton
    try {
      const previewBtn = document.querySelector('[title="Preview"]');
      if (previewBtn) {
        previewBtn.remove();
      }
    } catch (error) {
      console.warn('[Toolbar] Could not remove preview button:', error);
    }

    // Add button to devices panel (where monitor, tablet, cellphone icons are)
    if (!panelManager.getButton('devices-c', 'auto-generate-gui')) {
      panelManager.addButton('devices-c', {
        id: 'auto-generate-gui',
        command: 'auto-generate-gui',
        attributes: { title: i18n.t('editors.gui.autoGenerateTitle') },
        label: '<svg viewBox="0 0 24 24" style="width: 18px; height: 18px; fill: currentColor;"><path d="M7.5,5.6L5,7L6.4,4.5L5,2L7.5,3.4L10,2L8.6,4.5L10,7L7.5,5.6M19.5,15.4L22,14L20.6,16.5L22,19L19.5,17.6L17,19L18.4,16.5L17,14L19.5,15.4M22,2L20.6,4.5L22,7L19.5,5.6L17,7L18.4,4.5L17,2L19.5,3.4L22,2M13.34,12.78L15.78,10.34L13.66,8.22L11.22,10.66L13.34,12.78M14.37,7.29L16.71,9.63C17.1,10 17.1,10.65 16.71,11.04L5.04,22.71C4.65,23.1 4,23.1 3.63,22.71L1.29,20.37C0.9,20 0.9,19.35 1.29,18.96L12.96,7.29C13.35,6.9 14,6.9 14.37,7.29Z" /></svg>',
      });
    }

  });

  // Define the command for auto-generating GUI
  editor.Commands.add('auto-generate-gui', {
    run(editor: Editor) {

      // Show custom confirmation modal
      const modal = editor.Modal;
      modal.setTitle(i18n.t('editors.gui.autoGenerateTitle'));

      const modalContent = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <p style="margin: 0 0 1rem 0; color: inherit; font-size: 1rem; line-height: 1.5;">
            ${i18n.t('editors.gui.autoGenerateIntro')}
          </p>

          <div style="background-color: rgba(127, 127, 127, 0.08); border: 1px solid rgba(127, 127, 127, 0.25); border-radius: 0.375rem; padding: 1rem; margin-bottom: 1rem;">
            <div style="display: flex; align-items: center; margin-bottom: 0.5rem;">
              <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" style="color: hsl(var(--brand)); margin-right: 0.5rem;">
                <path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zm-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z"/>
              </svg>
              <strong style="font-size: 0.875rem;">${i18n.t('editors.gui.autoGenerateCreatedTitle')}</strong>
            </div>
            <ul style="margin: 0; padding-left: 1.5rem; color: inherit; font-size: 0.875rem; line-height: 1.8;">
              <li>${i18n.t('editors.gui.autoGenerateItemNav')}</li>
              <li>${i18n.t('editors.gui.autoGenerateItemPage')}</li>
              <li>${i18n.t('editors.gui.autoGenerateItemMethods')}</li>
            </ul>
          </div>

          <div style="background-color: rgba(255, 193, 7, 0.14); border: 1px solid rgba(255, 193, 7, 0.55); border-radius: 0.375rem; padding: 0.75rem; margin-bottom: 1rem;">
            <div style="display: flex; align-items: center; color: inherit;">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" style="color: #d39e00; margin-right: 0.5rem;">
                <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/>
              </svg>
              <strong style="font-size: 0.875rem;">${i18n.t('editors.gui.autoGenerateCannotUndo')}</strong>
            </div>
          </div>

          <p style="margin: 0 0 1rem 0; color: inherit; font-size: 1rem; font-weight: 500;">
            ${i18n.t('editors.gui.autoGenerateConfirmQuestion')}
          </p>

          <div style="display: flex; gap: 0.5rem; justify-content: flex-end; padding-top: 1rem; border-top: 1px solid rgba(127, 127, 127, 0.25);">
            <button id="modal-cancel-btn" style="padding: 0.375rem 0.75rem; background-color: transparent; color: hsl(var(--foreground)); border: 1px solid hsl(var(--border)); border-radius: 0.375rem; font-size: 1rem; cursor: pointer; transition: background-color 0.15s ease-out, border-color 0.15s ease-out;">
              ${i18n.t('common.cancel')}
            </button>
            <button id="modal-confirm-btn" style="padding: 0.375rem 0.75rem; background-color: hsl(var(--brand)); color: hsl(var(--brand-foreground)); border: 1px solid hsl(var(--brand)); border-radius: 0.375rem; font-size: 1rem; cursor: pointer; transition: background-color 0.15s ease-out, border-color 0.15s ease-out;">
              ${i18n.t('editors.gui.generateGui')}
            </button>
          </div>
        </div>
      `;

      modal.setContent(modalContent);
      modal.open();

      // Add hover effects matching Bootstrap buttons
      const confirmBtn = document.getElementById('modal-confirm-btn');
      const cancelBtn = document.getElementById('modal-cancel-btn');

      if (confirmBtn) {
        confirmBtn.onmouseover = () => {
          confirmBtn.style.backgroundColor = 'hsl(var(--brand-dark))';
          confirmBtn.style.borderColor = 'hsl(var(--brand-dark))';
        };
        confirmBtn.onmouseout = () => {
          confirmBtn.style.backgroundColor = 'hsl(var(--brand))';
          confirmBtn.style.borderColor = 'hsl(var(--brand))';
        };
        confirmBtn.onclick = async () => {
          modal.close();
          try {
            const pagesCount = await autoGenerateGUIFromClassDiagram(editor);
            track('editor_action', { editor: 'gui', action: 'generate_from_classes', pages_count: pagesCount, kind: 'manual' });
            // Show success notification using GrapesJS notification system
            editor.runCommand('notifications:add', {
              type: 'success',
              message: `✓ ${i18n.t('editors.gui.guiGeneratedSuccess')}`,
              group: 'Auto-Generate'
            });
          } catch (error) {
            console.error('[Auto-Generate] Error:', error);
            trackFailure('editor_action_failed', error, {
              editor: 'gui',
              action: 'generate_from_classes',
              reason: generationFailureReason(error),
            });
            editor.runCommand('notifications:add', {
              type: 'error',
              message: `✗ ${i18n.t('editors.gui.errorGeneratingGui', { message: (error as Error).message })}`,
              group: 'Auto-Generate'
            });
          }
        };
      }

      if (cancelBtn) {
        cancelBtn.onmouseover = () => {
          cancelBtn.style.backgroundColor = 'hsl(var(--muted))';
        };
        cancelBtn.onmouseout = () => {
          cancelBtn.style.backgroundColor = 'transparent';
        };
        cancelBtn.onclick = () => {
          modal.close();
        };
      }
    }
  });
}

/** Thrown once the class diagram failed validation; its errors are already shown in a modal. */
class ClassDiagramInvalidError extends Error {
  constructor() {
    super(i18n.t('editors.gui.qualityCheckFailed'));
    this.name = 'ClassDiagramInvalidError';
  }
}

const generationFailureReason = (error: unknown): string =>
  error instanceof ClassDiagramInvalidError ? 'validation' : 'exception';

/**
 * Auto-generate GUI pages and components from the class diagram.
 * Resolves to the number of pages created.
 */
export async function autoGenerateGUIFromClassDiagram(editor: Editor): Promise<number> {
  // Get class diagram model for validation
  const project = ProjectStorageRepository.getCurrentProject();
  if (!project) {
    throw new Error(i18n.t('editors.gui.noActiveProject'));
  }
  const activeGUI = getActiveDiagram(project, 'GUINoCodeDiagram');
  const classDiagramData = getReferencedDiagram(project, activeGUI, 'ClassDiagram');
  const classDiagramModel = classDiagramData?.model;
  if (!classDiagramModel) {
    throw new Error(i18n.t('editors.gui.noClassDiagramFound'));
  }

  // Run backend validation before generating GUI
  // Suppress toasts for GUI generation validation
  const result: any = await validateDiagram(null, 'ClassDiagram', { ...classDiagramModel, _suppressToasts: true });
  if (!result.isValid) {
    // Show errors in a custom modal
    const modal = editor.Modal;
    const errorList = (result.errors && result.errors.length > 0)
      ? result.errors.map((e: string) => `<li style='margin-bottom:8px;'>${e}</li>`).join('')
      : `<li>${i18n.t('editors.gui.unknownError')}</li>`;
    const modalContent = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
        <h2 style="color:hsl(var(--destructive)); margin-bottom:1rem;">${i18n.t('editors.gui.qualityCheckFailed')}</h2>
        <p style="font-size:1rem; color:inherit; margin-bottom:1rem;">
          ${i18n.t('editors.gui.qualityCheckFailedMessage')}
        </p>
        <ul style="background:hsl(var(--destructive) / 0.08); border:1px solid hsl(var(--destructive) / 0.5); border-radius:6px; padding:1rem; color:hsl(var(--destructive)); font-size:1rem;">
          ${errorList}
        </ul>
        <div style="display:flex; justify-content:flex-end; margin-top:1.5rem;">
          <button id="modal-close-errors-btn" style="padding:0.5rem 1.2rem; background-color:hsl(var(--destructive)); color:hsl(var(--destructive-foreground)); border:none; border-radius:4px; font-size:1rem; cursor:pointer;">${i18n.t('common.close')}</button>
        </div>
      </div>
    `;
    modal.setTitle(i18n.t('editors.gui.classDiagramErrors'));
    modal.setContent(modalContent);
    modal.open();
    setTimeout(() => {
      const closeBtn = document.getElementById('modal-close-errors-btn');
      if (closeBtn) {
        closeBtn.onclick = () => modal.close();
      }
    }, 100);
    throw new ClassDiagramInvalidError();
  }

  // Get all classes from the class diagram
  const classes = getClassOptions();

  if (classes.length === 0) {
    throw new Error(i18n.t('editors.gui.noClassesFound'));
  }

  // From clearing the pages to the last save, the GUI generator's saves are one run in the project trace.
  const traceRecorder = guiTraceRecorderOf(editor);
  traceRecorder.beginDerivation();
  try {
    // Clear all existing pages
    const pages = editor.Pages;
    if (pages) {
      const existingPages = pages.getAll();
      existingPages.forEach((page: any) => {
        pages.remove(page);
      });
    }

    // Create all pages and force render each one to ensure proper styling
    const createdPages: any[] = [];

    classes.forEach((classOption: any, index: number) => {
      const className = classOption.label;
      const classId = classOption.value;
      const pageName = className.toLowerCase().replace(/\s+/g, '-');
      const pageRoute = `/${pageName}`;

      // Get class metadata (attributes and methods)
      const classMetadata = getClassMetadata(classId);
      const methods = getMethodsByClassId(classId);

      // Create the page with route_path
      const page = pages.add({
        id: `page-${pageName}-${index}`,
        name: className,
      });

      // Set the route_path on the page
      if (page) {
        page.set('route_path', pageRoute);
      }

      // Store created page
      createdPages.push({ page, className, classId, classMetadata, methods, index });
    });

    // Process each page sequentially with delays to ensure GrapesJS renders each one
    // This ensures all pages get proper IDs and normalized styles
    const processPages = async () => {
      const initializations: Promise<void>[] = [];
      for (let i = 0; i < createdPages.length; i++) {
        const { page, className, classId, classMetadata, methods, index } = createdPages[i];

        // Select the page to force GrapesJS to render it
        pages.select(page);

        // Build the page components
        initializations.push(buildPageComponents(editor, page, className, classId, classMetadata, methods, classes, index));

        // Wait for GrapesJS to process the page (render and assign IDs)
        await new Promise(resolve => setTimeout(resolve, 150));

        // Trigger a canvas refresh to ensure components are processed
        editor.refresh();
      }

      // Every page's components are initialized before the GUI is saved and recorded.
      await Promise.all(initializations);

      addPhoneLayoutRules(editor);

      // Return to the first page after all pages are processed
      if (createdPages.length > 0) {
        pages.select(createdPages[0].page);
      }

      await new Promise(resolve => setTimeout(resolve, 120));
      await editor.store();

      // Auto-generate replaced every page: the undo history behind it mixes
      // the old and new documents. Reset it so Ctrl+Z can't corrupt the result.
      editor.UndoManager?.clear?.();
    };

    await processPages();
    return createdPages.length;
  } finally {
    traceRecorder.endDerivation();
  }
}

/**
 * On a phone the sidebar of a generated page goes on top of its content. `!important`, because the generated
 * React app writes the layout's own styles inline.
 */
const PHONE_LAYOUT_RULES: Array<[className: string, style: Record<string, string>]> = [
  ['auto-page', { 'flex-direction': 'column !important', height: 'auto !important', 'min-height': '100vh' }],
  ['auto-page-nav', { width: 'auto !important', padding: '16px !important' }],
  ['auto-page-links', { 'flex-direction': 'row !important', 'flex-wrap': 'wrap' }],
  ['auto-page-main', { padding: '16px !important', 'min-width': '0' }],
];

/** Marks a layout element for PHONE_LAYOUT_RULES. Private: the Style Manager keeps styling the element itself. */
const layoutClass = (name: string) => [{ name, private: true }];

function addPhoneLayoutRules(editor: Editor): void {
  PHONE_LAYOUT_RULES.forEach(([name, style]) => {
    editor.Css.setRule(`.${name}`, style, { atRuleType: 'media', atRuleParams: '(max-width: 640px)' });
  });
}

/**
 * Build page components programmatically using GrapesJS API
 */
function buildPageComponents(
  editor: Editor,
  page: any,
  className: string,
  classId: string,
  classMetadata: any,
  methods: any[],
  allClasses: any[],
  pageCounter: number
): Promise<void> {
  const wrapper = page.getMainComponent();

  // Generate a unique table ID for this page using counter
  const tableId = `table-${className.toLowerCase()}-${pageCounter}`;

  // Build navigation links
  const navLinksComponents = allClasses.map(c => {
    const isActive = c.label === className;
    return {
      tagName: 'a',
      type: 'link',
      attributes: { href: `/${c.label.toLowerCase()}` },
      components: [{ type: 'textnode', content: c.label }],
      style: {
        color: 'white',
        'text-decoration': 'none',
        padding: '10px 15px',
        display: 'block',
        background: isActive ? 'rgba(255,255,255,0.2)' : 'transparent',
        'border-radius': '4px',
        'margin-bottom': '5px',
      }
    };
  });

  // Create method buttons components
  const methodButtonsComponents: any[] = [];
  if (methods && methods.length > 0) {
    methods.forEach((method, idx) => {

      // Create action-button component with proper traits
      const buttonComponent = {
        type: 'action-button',
        attributes: {
          class: 'action-button-component',
          type: 'button',
          'data-button-label': method.name,
          'data-action-type': 'run-method',
          'data-method-class': classId,
          'data-method': method.id,
          'data-instance-source': tableId,
        },
        // Set the traits as top-level properties (these will be read by the component's init)
        'button-label': method.name,
        'action-type': 'run-method',
        'method-class': classId,
        'method': method.id,
        'instance-source': tableId,
        'confirmation-required': false,
        components: [{ type: 'textnode', content: method.name }],
      };

      methodButtonsComponents.push(buttonComponent);
    });
  }

  // Build the page structure
  const pageStructure = {
    tagName: 'div',
    classes: layoutClass('auto-page'),
    style: {
      display: 'flex',
      height: '100vh',
      'font-family': 'Arial, sans-serif',
    },
    components: [
      // Left Navigation Panel
      {
        tagName: 'nav',
        classes: layoutClass('auto-page-nav'),
        style: {
          width: '250px',
          background: 'linear-gradient(135deg, #4b3c82 0%, #5a3d91 100%)',
          color: 'white',
          padding: '20px',
          'overflow-y': 'auto',
          display: 'flex',
          'flex-direction': 'column',
        },
        components: [
          // BESSER Title
          {
            tagName: 'h2',
            type: 'text',
            components: [{ type: 'textnode', content: 'BESSER' }],
            style: {
              'margin-top': '0',
              'font-size': '24px',
              'margin-bottom': '30px',
              'font-weight': 'bold',
            }
          },
          // Navigation links container
          {
            tagName: 'div',
            classes: layoutClass('auto-page-links'),
            style: {
              display: 'flex',
              'flex-direction': 'column',
              flex: '1',
            },
            components: navLinksComponents,
          },
          // Copyright footer
          {
            tagName: 'div',
            type: 'text',
            components: [{ type: 'textnode', content: '© 2026 BESSER. All rights reserved.' }],
            style: {
              'margin-top': 'auto',
              'padding-top': '20px',
              'border-top': '1px solid rgba(255,255,255,0.2)',
              'font-size': '11px',
              opacity: '0.8',
              'text-align': 'center',
            }
          }
        ]
      },
      // Main Content Area
      {
        tagName: 'main',
        classes: layoutClass('auto-page-main'),
        style: {
          flex: '1',
          padding: '40px',
          'overflow-y': 'auto',
          background: '#f5f5f5',
        },
        components: [
          // Page title
          {
            tagName: 'h1',
            type: 'text',
            components: [{ type: 'textnode', content: className }],
            style: {
              'margin-top': '0',
              color: '#333',
              'font-size': '32px',
              'margin-bottom': '10px',
            }
          },
          // Page description
          {
            tagName: 'p',
            type: 'text',
            components: [{ type: 'textnode', content: `Manage ${className} data` }],
            style: {
              color: '#666',
              'margin-bottom': '30px',
            }
          },
          // Table component with proper traits and PRE-GENERATED columns
          (() => {
            // Pre-generate columns from class metadata (same logic as in registerTableComponent)
            const autoColumns: any[] = [];

            // Add Field columns from class attributes
            if (classMetadata?.attributes?.length) {
              classMetadata.attributes.forEach((attr: any) => {
                autoColumns.push({
                  field: attr.name,
                  label: attr.name.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()),
                  columnType: 'field',
                  _expanded: false,
                });
              });
            }

            // Add Lookup columns from class relationship ends
            const classEnds = getEndsByClassId(classId);
            if (classEnds?.length) {
              classEnds.forEach((end: any) => {
                const targetClassMetadata = getClassMetadata(end.value);
                const firstAttribute = getDisplayAttribute(targetClassMetadata);
                autoColumns.push({
                  field: end.label || end.value,
                  label: (end.label || end.value).replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()),
                  columnType: 'lookup',
                  lookupEntity: end.value,
                  lookupField: firstAttribute?.name || '',
                  _expanded: false,
                });
              });
            }

            const tableComponent = {
              type: 'table',
              attributes: {
                class: 'table-component',
                id: tableId,
                'chart-title': `${className} List`,
                'data-source': classId,
                'show-header': 'true',
                'striped-rows': 'false',
                'show-pagination': 'true',
                'action-buttons': 'true',
                'rows-per-page': '5',
                'filter': '',
                'columns': autoColumns,  // Pre-generated columns!
              },
              // Set table traits as top-level properties (for the traits panel)
              'chart-title': `${className} List`,
              'data-source': classId,
              'show-header': true,
              'striped-rows': false,
              'show-pagination': true,
              'action-buttons': true,
              'rows-per-page': 5,
              'filter': '',
              'columns': autoColumns,  // Pre-generated columns!
            };
            return tableComponent;
          })(),
          // Method buttons container
          ...(methodButtonsComponents.length > 0 ? [{
            tagName: 'div',
            style: {
              'margin-top': '20px',
              display: 'flex',
              gap: '10px',
              'flex-wrap': 'wrap',
            },
            components: methodButtonsComponents,
          }] : [])
        ]
      }
    ]
  };

  // Clear existing components and add the new structure
  wrapper.components().reset();
  wrapper.append(pageStructure);

  // Force the page to be selected to ensure components are properly initialized
  editor.Pages?.select(page);

  return initializePageComponents(editor, page, classId, tableId);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Initialize a generated page's table and method buttons once GrapesJS has rendered them, by setting their traits
 * again. Resolves when they are all set.
 */
async function initializePageComponents(editor: Editor, page: any, classId: string, tableId: string): Promise<void> {
  await wait(300);
  try {
    // Re-select the page to ensure we're working with the right context
    editor.Pages?.select(page);
    const pageWrapper = page.getMainComponent();

    // Find the table component by ID within this page
    const tableComp = (pageWrapper?.find(`#${tableId}`) || [])[0];
    if (!tableComp) {
      console.warn(`[Auto-Generate] Table not found with id: ${tableId}`);
      return;
    }

    // Force re-initialization by clearing and setting the data source again
    const currentDataSource = tableComp.get('data-source') || classId;
    tableComp.set('data-source', '');
    await wait(100);
    tableComp.set('data-source', currentDataSource);
    await wait(100);

    // After the table is initialized, initialize the buttons
    const buttons: any[] = pageWrapper?.find('.action-button-component') || [];
    await Promise.all(buttons.map(async (buttonComp: any, btnIdx: number) => {
      const methodClass = buttonComp.get('method-class');
      const methodId = buttonComp.get('method');
      const instanceSource = buttonComp.get('instance-source');

      // Force the button to re-initialize its traits
      buttonComp.set('method-class', '');
      await wait(50);
      buttonComp.set('method-class', methodClass);
      await wait(50);
      if (methodId) buttonComp.set('method', methodId);
      await wait(50);
      if (instanceSource) {
        buttonComp.set('instance-source', instanceSource);
        console.log(`[Auto-Generate] Button ${btnIdx + 1} instance-source set to: ${instanceSource}`);
      }
    }));
  } catch (e) {
    console.warn('[Auto-Generate] Could not trigger component initialization:', e);
  }
}

// ============================================
// SIDEBAR HOVER LABELS
// ============================================

/**
 * Add hover labels for GrapesJS sidebar buttons.
 */
function setupSidebarButtonHoverLabels(editor: Editor) {
  editor.on('load', () => {
    const labelOverrides: Record<string, string> = {
      'open-blocks': i18n.t('editors.gui.sidebarBlocks'),
      'open-sm': i18n.t('editors.gui.sidebarStyles'),
      'open-tm': i18n.t('editors.gui.sidebarTraits'),
      'open-layers': i18n.t('editors.gui.sidebarLayers'),
      'open-pages-tab': i18n.t('editors.gui.sidebarPages'),
    };

    const selector = '.gjs-pn-views .gjs-pn-btn, .gjs-pn-commands .gjs-pn-btn';
    const measurementEl = createTooltipMeasurementElement();

    const updatePlacement = (button: HTMLElement, label: string) => {
      measurementEl.textContent = label;
      const tooltipWidth = measurementEl.getBoundingClientRect().width;
      const rect = button.getBoundingClientRect();
      const rightSpace = window.innerWidth - rect.right;
      const leftSpace = rect.left;
      const prefersRight = rightSpace >= tooltipWidth + 12;
      const prefersLeft = leftSpace >= tooltipWidth + 12;
      const placement = prefersRight ? 'right' : prefersLeft ? 'left' : 'right';
      button.setAttribute('data-tooltip-placement', placement);
    };

    document.querySelectorAll<HTMLElement>(selector).forEach((button) => {
      const label = resolveSidebarButtonLabel(button, labelOverrides);
      if (!label) return;

      button.setAttribute('data-tooltip', label);
      button.setAttribute('aria-label', label);
      updatePlacement(button, label);

      button.addEventListener('mouseenter', () => updatePlacement(button, label));
      button.addEventListener('focus', () => updatePlacement(button, label));

      if (button.getAttribute('title')) {
        button.removeAttribute('title');
      }
    });

    const handleResize = () => {
      document.querySelectorAll<HTMLElement>(selector).forEach((button) => {
        const label = button.getAttribute('data-tooltip');
        if (!label) return;
        updatePlacement(button, label);
      });
    };

    window.addEventListener('resize', handleResize);
    editor.on('destroy', () => {
      window.removeEventListener('resize', handleResize);
    });
  });
}

// ============================================
// PANEL AUTO-SELECTION
// ============================================

/**
 * Ensure Traits (Settings) panel opens when a component is selected.
 */
function setupAutoOpenTraitsPanel(editor: Editor) {
  const openTraitsPanel = () => {
    const panels = editor.Panels;
    const traitsButton = panels?.getButton?.('views', 'open-tm');
    const stylesButton = panels?.getButton?.('views', 'open-sm');

    if (stylesButton?.get('active')) {
      stylesButton.set('active', false);
    }
    if (traitsButton && !traitsButton.get('active')) {
      traitsButton.set('active', true);
    }
    editor.runCommand('open-tm');
  };

  editor.on('load', () => {
    openTraitsPanel();
  });

  editor.on('component:selected', (component: any) => {
    if (!component) return;
    // Let GrapesJS finish its own selection logic before forcing traits open.
    setTimeout(openTraitsPanel, 0);
  });
}

function createTooltipMeasurementElement(): HTMLDivElement {
  let measurementEl = document.getElementById('gjs-tooltip-measure') as HTMLDivElement | null;
  if (measurementEl) return measurementEl;

  measurementEl = document.createElement('div');
  measurementEl.id = 'gjs-tooltip-measure';
  measurementEl.style.position = 'fixed';
  measurementEl.style.top = '-9999px';
  measurementEl.style.left = '-9999px';
  measurementEl.style.whiteSpace = 'nowrap';
  measurementEl.style.fontSize = '11px';
  measurementEl.style.lineHeight = '1';
  measurementEl.style.padding = '6px 8px';
  measurementEl.style.fontFamily = 'inherit';
  measurementEl.style.fontWeight = '500';
  measurementEl.style.visibility = 'hidden';
  document.body.appendChild(measurementEl);
  return measurementEl;
}

function resolveSidebarButtonLabel(
  button: HTMLElement,
  labelOverrides: Record<string, string>
): string | null {
  const existingLabel = button.getAttribute('data-tooltip')
    || button.getAttribute('aria-label')
    || button.getAttribute('title');
  if (existingLabel) return existingLabel;

  const id = button.getAttribute('id');
  if (!id) return null;
  if (labelOverrides[id]) return labelOverrides[id];

  const cleaned = id.replace(/^open-/, '').replace(/-/g, ' ').trim();
  if (!cleaned) return null;

  return cleaned.replace(/\b\w/g, (char) => char.toUpperCase());
}

// ============================================
// DATA BINDING
// ============================================

/**
 * Setup data binding traits for components
 */
/**
 * Setup data binding traits for components
 */
function setupDataBindingTraits(editor: Editor) {
  const dataBindableTypes = ['text', 'input', 'select', 'textarea', 'default', 'list', 'data-list', 'table'];

  // Bindings are picked from the class diagram, never typed by hand: the
  // class dropdown lists the referenced diagram's classes, and the two field
  // dropdowns list the chosen class's attributes. Options are rebuilt on
  // every selection so they track class-diagram changes.
  const fieldOptions = (classId: string) => {
    const meta = classId ? getClassMetadata(classId) : null;
    const attrs = (meta?.attributes || []).map((a: any) => ({ value: a.name, label: a.name }));
    return [{ value: '', label: '—' }, ...attrs];
  };

  const currentValue = (component: any, name: string) =>
    component.get(name) ?? component.getAttributes()[name] ?? '';

  const rebuildBindingTraits = (component: any) => {
    const traits = component.get('traits');
    const classId = currentValue(component, 'data-source');
    const defs = [
      {
        type: 'select',
        label: i18n.t('editors.gui.traitDataSource'),
        name: 'data-source',
        options: [{ value: '', label: '—' }, ...getClassOptions()],
        changeProp: 1,
      },
      {
        type: 'select',
        label: i18n.t('editors.gui.traitDisplayField'),
        name: 'label-field',
        options: fieldOptions(classId),
        changeProp: 1,
      },
      {
        type: 'select',
        label: i18n.t('editors.gui.traitValueField'),
        name: 'value-field',
        options: fieldOptions(classId),
        changeProp: 1,
      },
    ];
    defs.forEach((def) => {
      const existing = traits.where({ name: def.name })[0];
      if (existing) traits.remove(existing);
      traits.add({ ...def, value: currentValue(component, def.name) });
    });
  };

  editor.on('component:selected', (component: any) => {
    if (!component) return;

    const compType = component.get('type');
    if (!dataBindableTypes.includes(compType) && component.get('tagName') !== 'input') return;

    rebuildBindingTraits(component);

    if (!component.__dsBindingWired) {
      component.__dsBindingWired = true;
      // Mirror binding values into HTML attributes (what the generator
      // reads) and refresh the field dropdowns when the class changes.
      ['data-source', 'label-field', 'value-field'].forEach((name) => {
        component.on(`change:${name}`, () => {
          const attrs = { ...component.getAttributes() };
          attrs[name] = component.get(name) || '';
          component.setAttributes(attrs);
        });
      });
      component.on('change:data-source', () => rebuildBindingTraits(component));
    }
  });

  // Visual indicator for components with data binding
  editor.on('component:update', (component: any) => {
    const attrs = component.getAttributes();
    if (attrs['data-source'] || attrs['data-bind']) {
      component.addClass('has-data-binding');
    } else {
      component.removeClass('has-data-binding');
    }
  });

  console.log('[Data Binding] System initialized');
}
