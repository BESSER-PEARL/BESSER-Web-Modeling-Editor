import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from 'grapesjs';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import '../../../shared/styles/grapesjs-styles.css';
import { getClassOptions, getAttributeOptionsByClassId } from './diagram-helpers';
import { GuiEmptyState, pluralize } from './GuiEmptyState';
import { NavigationMapDialog } from './navigation/NavigationMapDialog';
import { useAppDispatch } from '../../../app/store/hooks';
import { switchDiagramTypeThunk } from '../../../app/store/workspaceSlice';
import { setupPageSystem } from './setup/setupPageSystem';
import { setupCanvasChrome } from './setup/setupCanvasChrome';
import { registerAllComponents } from './registerAllComponents';
import { ensureDesignSystemStyles } from './designSystem';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { isGrapesJSProjectData, normalizeToGrapesJSProjectData, getActiveDiagram } from '../../../shared/types/project';
import { markTextEditable } from '../../../shared/utils/markTextEditable';
import { guiTraceRecorderOf } from './guiTraceRecording';
import i18n from '@/main/shared/i18n';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import { applyVariantFieldsToSerializedPages, setupProjectStorageIntegration } from './setup/storageIntegration';
import { initializeEditor } from './setup/initializeEditor';
import { setupCommands } from './setup/editorCommands';
import { setupKeyboardShortcuts } from './setup/keyboardShortcuts';
import {
  addAutoGenerateGUIButton,
  autoGenerateGUIFromClassDiagram,
  generationFailureReason,
} from './setup/autoGenerate';
import { setupSidebarButtonHoverLabels, setupAutoOpenTraitsPanel } from './setup/sidebarPanels';
import { setupDataBindingTraits } from './setup/dataBindingTraits';

// Re-exported for the storage tests, which import it from here.
export { setupProjectStorageIntegration };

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
        if (cancelled) {
          editor.destroy();
          return;
        }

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
            track('editor_action', {
              editor: 'gui',
              action: 'navigation_map_opened',
              pages_count: editor.Pages.getAll().length,
            });
          },
        });

        const handleAssistantAutoGenerate = async () => {
          try {
            const pagesCount = await autoGenerateGUIFromClassDiagram(editor);
            track('editor_action', {
              editor: 'gui',
              action: 'generate_from_classes',
              pages_count: pagesCount,
              kind: 'assistant',
            });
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
                const grapesData = applyVariantFieldsToSerializedPages(editor, normalizeToGrapesJSProjectData(data));
                const diagrams = project.diagrams.GUINoCodeDiagram ?? [];
                const targetIndex = diagrams.findIndex((d) => d.id === mountDiagramId);
                if (targetIndex >= 0) {
                  ProjectStorageRepository.updateDiagram(
                    project.id,
                    'GUINoCodeDiagram',
                    {
                      ...diagrams[targetIndex],
                      model: grapesData,
                      lastUpdate: new Date().toISOString(),
                    },
                    targetIndex,
                  );
                }
              }
            }
            window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation-done', { detail: { ok: true } }));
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
                      ProjectStorageRepository.updateDiagram(
                        project.id,
                        'GUINoCodeDiagram',
                        {
                          ...diagrams[targetIndex],
                          model: grapesData,
                          lastUpdate: new Date().toISOString(),
                        },
                        targetIndex,
                      );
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
        ? getClassOptions().map((c) => ({
            name: c.label,
            attributes: getAttributeOptionsByClassId(c.value).map((a) => a.label),
          }))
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
        className="pointer-events-none absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-2.5 py-1 text-2xs font-medium shadow-xs backdrop-blur-xs"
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
                <span className="font-mono text-3xs text-muted-foreground/70">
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
  setupCanvasChrome(editor);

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
    'link-block', // Link Block
    'quote', // Quote
    // 'link',            // Link
    'video', // Video
    // 'map' is our custom Leaflet map block — do NOT remove it
    'sect100', // Section blocks
    'sect50',
    'sect30',
    'sect37',
    'divider',
    'text-sect',
    // Form blocks (removing for now as requested)
    'form', // Form
    'input', // Input Field
    'textarea', // Text Area
    'select', // Dropdown
    'button', // Button (default form button, we have custom)
    'label', // Label
    'checkbox', // Checkbox
    'radio', // Radio
  ];

  // Remove unwanted blocks by ID
  blocksToRemove.forEach((blockId) => {
    try {
      blockManager.remove(blockId);
      // console.log(`[Block Manager] Removed block: ${blockId}`);
    } catch (e) {
      // Block might not exist, ignore
    }
  });

  // console.log('[Block Manager] Unwanted blocks removed, keeping Basic, Layout, and Charts');
}
