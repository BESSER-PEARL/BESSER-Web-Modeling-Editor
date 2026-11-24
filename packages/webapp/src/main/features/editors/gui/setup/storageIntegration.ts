import type { Editor } from 'grapesjs';
import type React from 'react';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import {
  GrapesJSProjectData,
  isGrapesJSProjectData,
  normalizeToGrapesJSProjectData,
  createDefaultGUITemplate,
  getActiveDiagram,
} from '../../../../shared/types/project';
import { track, trackFailure } from '../../../../shared/services/analytics/events';
import { guiTraceRecorderOf } from '../guiTraceRecording';

// Personalization variant data lives on live GrapesJS page objects (set via
// page.set(...) in setupPageSystem.ts). It must survive into the STORED GUI
// model because per-version web-app generation reads from project storage, not
// the live editor. GrapesJS may already serialize these custom page attributes,
// but we copy them explicitly to be robust regardless of its serializer.
const VARIANT_PERSIST_FIELDS = ['besserPageVariants', 'besserBaseSnapshot', 'besserActiveVariantId'] as const;

export function applyVariantFieldsToSerializedPages(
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
            ProjectStorageRepository.updateDiagram(project.id, 'GUINoCodeDiagram', {
              ...activeDiagram,
              model: defaultTemplate,
              lastUpdate: new Date().toISOString(),
            });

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

        const grapesData = applyVariantFieldsToSerializedPages(editor, normalizeToGrapesJSProjectData(data));
        const targetDiagram = activeDiagram || getActiveDiagram(project, 'GUINoCodeDiagram');
        const updated = ProjectStorageRepository.updateDiagram(project.id, 'GUINoCodeDiagram', {
          ...targetDiagram,
          model: grapesData,
          lastUpdate: new Date().toISOString(),
        });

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
