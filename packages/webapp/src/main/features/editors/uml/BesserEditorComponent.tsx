import { AgentComponentType, BesserEditor, UMLDiagramType, UMLModel, diagramBridge, isV3Format } from '@besser/wme';
import type { CanvasView, LineageProvider } from '@besser/wme';
import React, { useEffect, useLayoutEffect, useRef, useContext, useCallback, useMemo } from 'react';
import { useStore } from 'react-redux';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react';

import { toEditorLocale } from '../../../shared/i18n/languages';
import { BesserEditorContext, markDiagramShown } from './besser-editor-context';
import { describeLineageSource } from './lineageSource';
import {
  clearPendingLineageSelection,
  setPendingLineageSelection,
  takePendingLineageSelection,
} from './pendingLineageSelection';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { isUMLModel } from '../../../shared/types/project';
import type { RootState } from '../../../app/store/store';
import { consumeElementFocusRequest, focusElementOnCanvas } from '../../../shared/utils/elementFocusSignal';
import {
  updateDiagramModelThunk,
  type DiagramTarget,
  bumpEditorRevision,
  isSavedByOtherTab,
  isStored,
  syncProjectFromStorage,
  selectActiveDiagram,
  selectEditorOptions,
  selectEditorRevision,
  selectOtherTabRevision,
  selectStateMachineDiagrams,
  selectQuantumCircuitDiagrams,
  selectProject,
  selectPerspectives,
  openDiagramThunk,
  selectNNDiagrams,
} from '../../../app/store/workspaceSlice';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { notifyError, reportError } from '../../../shared/services/errors/reportError';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { getAgentComponents } from '../../../shared/utils/projectExportUtils';
import { isAgenticModeEnabled } from '../../../shared/perspectives';
import { useAgentDiagramLinker, useElementPickerProvider } from '../../inter-diagram';
import { useTraceabilityProvider } from '../../traceability';

// Zoom and scroll per diagram id, kept for the session so a rebuilt editor reopens where the user left it.
const canvasViews = new Map<string, CanvasView>();

export const BesserEditorComponent: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<BesserEditor | null>(null);
  const modelSubscriptionRef = useRef<number | null>(null);
  const debouncedSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setupRunRef = useRef(0);
  const lastHandledRevisionRef = useRef(0);
  // The diagram the mounted editor shows and saves to (the active one in Redux may already be the next).
  const shownDiagramRef = useRef<DiagramTarget | null>(null);
  // The diagram the user is asked about, because two browser tabs changed it: its saves wait for the answer.
  const askedAboutRef = useRef<DiagramTarget | null>(null);
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const reduxDiagram = useAppSelector(selectActiveDiagram);
  const options = useAppSelector(selectEditorOptions);
  const editorRevision = useAppSelector(selectEditorRevision);
  const otherTabRevision = useAppSelector(selectOtherTabRevision);
  const seenOtherTabRevisionRef = useRef(otherTabRevision);
  const stateMachineDiagrams = useAppSelector(selectStateMachineDiagrams);
  const quantumCircuitDiagrams = useAppSelector(selectQuantumCircuitDiagrams);
  const project = useAppSelector(selectProject);
  const nnDiagrams = useAppSelector(selectNNDiagrams);
  const agenticEnabled = isAgenticModeEnabled(useAppSelector(selectPerspectives));
  const agenticEnabledRef = useRef(agenticEnabled);
  agenticEnabledRef.current = agenticEnabled;
  const { setEditor } = useContext(BesserEditorContext);
  const { t, i18n } = useTranslation();
  const localeRef = useRef(toEditorLocale(i18n.resolvedLanguage ?? i18n.language));
  localeRef.current = toEditorLocale(i18n.resolvedLanguage ?? i18n.language);

  // Stable refs so the setup effect can read current values without
  // needing them in its dependency array (avoids destroy/recreate loops).
  const reduxDiagramRef = useRef(reduxDiagram);
  reduxDiagramRef.current = reduxDiagram;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // Agent-diagram linker held in a ref so the setup effect can
  // register it on the freshly-created editor without taking it as a
  // dependency (which would force editor recreation on every linker
  // identity change). Pass editorRef so the linker can read the editor's
  // in-memory model and flush pending edits before the Define click
  // triggers a diagram switch.
  const cancelPendingSave = useCallback(() => {
    if (debouncedSaveRef.current) clearTimeout(debouncedSaveRef.current);
    debouncedSaveRef.current = null;
  }, []);
  const linker = useAgentDiagramLinker(editorRef, cancelPendingSave);
  const linkerRef = useRef(linker);
  linkerRef.current = linker;

  // Host-side element-picker provider (cross-diagram `realizes`).
  const elementPicker = useElementPickerProvider();
  const elementPickerRef = useRef(elementPicker);
  elementPickerRef.current = elementPicker;

  // Host-side traceability provider: "Show traceability" in the popups of traced elements.
  const traceability = useTraceabilityProvider(project);
  const traceabilityRef = useRef(traceability);
  traceabilityRef.current = traceability;

  // Lineage provider for derived diagrams: resolves a derived element to its
  // source element and opens the source diagram with that element selected.
  const lineageProvider = useMemo<LineageProvider | null>(() => {
    const lineage = reduxDiagram?.derivedFrom;
    if (!project || !reduxDiagram || !lineage) return null;
    const sourceDiagrams = project.diagrams[lineage.sourceDiagramType] ?? [];
    const sourceIndex = sourceDiagrams.findIndex((d) => d.id === lineage.sourceDiagramId);
    if (sourceIndex < 0) return null;
    const sourceDiagram = sourceDiagrams[sourceIndex];
    const elementMapping = project.elementLineage?.[reduxDiagram.id] ?? {};
    // Only UML source models can name the source element; for others the
    // link falls back to diagram-level wording.
    const sourceModel = isUMLModel(sourceDiagram.model) ? sourceDiagram.model : null;

    return {
      resolveSource: (derivedId: string) => {
        const srcElId = elementMapping[derivedId];
        if (!srcElId) return null;
        const source = describeLineageSource(sourceModel, srcElId);
        return {
          sourceElementId: srcElId,
          sourceDiagramTitle: sourceDiagram.title,
          sourceDiagramType: lineage.sourceDiagramType,
          sourceElementName: source.name,
          sourceElementType: source.type,
        };
      },
      onShowSource: async (resolved) => {
        // Selected by the setup effect once the source diagram's editor is mounted.
        setPendingLineageSelection(sourceDiagram.id, resolved.sourceElementId);
        try {
          await dispatch(openDiagramThunk({ diagramType: lineage.sourceDiagramType, index: sourceIndex })).unwrap();
        } catch (err) {
          console.error('[lineage] opening the source diagram failed:', err);
          clearPendingLineageSelection();
          reportError(t('editors.diagramTabs.lineage.openFailed'), { error: err });
        }
      },
    };
  }, [dispatch, project, reduxDiagram, t]);
  const lineageProviderRef = useRef(lineageProvider);
  lineageProviderRef.current = lineageProvider;

  // Destroys run one after another, and a new editor waits for all of them: a late
  // destroy of an old instance otherwise removes DOM the next instance is mounted into
  // (rapid revision bumps, e.g. "New diagram tab", left a blank canvas).
  const pendingDestroyRef = useRef<Promise<void>>(Promise.resolve());
  const destroyEditorDeferred = useCallback((editor: BesserEditor) => {
    const run = pendingDestroyRef.current.then(
      () =>
        new Promise<void>((resolve) => {
          // Defer destroy to avoid React unmount race warnings during render transitions.
          setTimeout(() => {
            try {
              editor.destroy();
            } catch (error) {
              console.warn('Error destroying editor:', error);
            } finally {
              resolve();
            }
          }, 0);
        }),
    );
    pendingDestroyRef.current = run;
    return run;
  }, []);

  /** Puts the stored model on the open canvas, with the same zoom and a new undo history. */
  const showStoredModel = useCallback(() => {
    const editor = editorRef.current;
    const diagram = selectActiveDiagram(store.getState());
    // Another diagram became the active one: its editor is being set up.
    if (editor && diagram?.id !== shownDiagramRef.current?.diagramId) return;
    if (!editor || modelSubscriptionRef.current === null || !isUMLModel(diagram?.model)) {
      dispatch(bumpEditorRevision());
      return;
    }
    const view = editor.canvasView;
    editor.model = diagram.model;
    cancelPendingSave(); // what was loaded is no edit
    if (view) editor.restoreView(view);
  }, [cancelPendingSave, dispatch, store]);

  /** Saves an edit of the canvas; where another browser tab changed the diagram meanwhile, the user picks the version. */
  const saveEdit = useCallback(
    async (model: UMLModel, target: DiagramTarget, isOutdated?: boolean) => {
      if (askedAboutRef.current?.diagramId === target.diagramId) return;
      const project = selectProject(store.getState());
      if (!(isOutdated ?? isSavedByOtherTab(project, target)) || isStored(model, target)) {
        await dispatch(updateDiagramModelThunk({ model, target }));
        return;
      }
      askedAboutRef.current = target;
      const title = project?.diagrams[target.diagramType].find((d) => d.id === target.diagramId)?.title ?? '';
      const keepsThis = await globalConfirm({
        title: t('editors.changedInOtherTab.title', { title }),
        description: t('editors.changedInOtherTab.description'),
        confirmLabel: t('editors.changedInOtherTab.keepThis'),
        cancelLabel: t('editors.changedInOtherTab.loadOther'),
      });
      askedAboutRef.current = null;
      const shownEditor = shownDiagramRef.current === target ? editorRef.current : null;
      if (keepsThis) {
        await dispatch(updateDiagramModelThunk({ model: shownEditor?.model ?? model, target }));
      } else if (shownEditor && selectProject(store.getState())?.id === target.projectId) {
        const stored = ProjectStorageRepository.loadProject(target.projectId);
        if (stored) dispatch(syncProjectFromStorage(stored));
        showStoredModel();
      }
    },
    [dispatch, showStoredModel, store, t],
  );
  const saveEditRef = useRef(saveEdit);
  saveEditRef.current = saveEdit;

  // Another browser tab changed the shown diagram: show that, or ask when an edit made here is not saved yet.
  // Declared before the setup effect, which saves a pending edit when the other tab also opened another diagram.
  useEffect(() => {
    if (otherTabRevision === seenOtherTabRevisionRef.current) return;
    seenOtherTabRevisionRef.current = otherTabRevision;
    const editor = editorRef.current;
    const target = shownDiagramRef.current;
    // The answer to an open question takes what is stored by then.
    if (askedAboutRef.current && askedAboutRef.current.diagramId === target?.diagramId) return;
    if (editor && target && debouncedSaveRef.current) {
      cancelPendingSave();
      saveEditRef.current(editor.model, target, true).catch(notifyError('Diagram save'));
    } else {
      showStoredModel();
    }
  }, [cancelPendingSave, otherTabRevision, showStoredModel]);

  // Flush any pending debounced save synchronously. Redux has usually moved to
  // the next diagram by now, so the save names the diagram it belongs to; the
  // thunk drops it when that diagram or its project is gone.
  const flushPendingSave = useCallback(() => {
    if (!debouncedSaveRef.current) return;
    cancelPendingSave();
    const editor = editorRef.current;
    const target = shownDiagramRef.current;
    if (!editor || !target) return;
    try {
      // editor.model is a synchronous getter on the current state — by
      // dispatching the thunk inline (no await), we hand the latest model
      // to Redux before destroy() rips the editor down.
      saveEditRef.current(editor.model, target).catch(notifyError('Diagram save'));
    } catch (error) {
      console.warn('Failed to flush pending UML save on cleanup:', error);
    }
  }, [cancelPendingSave]);

  const rememberView = useCallback(() => {
    const editor = editorRef.current;
    const diagramId = shownDiagramRef.current?.diagramId;
    // A detached canvas reads scroll 0, so only an attached one is remembered.
    if (!editor || !diagramId || !containerRef.current?.isConnected) return;
    const view = editor.canvasView;
    if (view) canvasViews.set(diagramId, view);
    else canvasViews.delete(diagramId);
  }, []);

  // Unmounting for another editor (GUI, quantum, KG): a layout cleanup still sees the canvas attached.
  useLayoutEffect(() => () => rememberView(), [rememberView]);

  // Cleanup function
  const cleanupEditor = useCallback(async () => {
    rememberView();
    // Flush any pending debounced save before tearing the editor down.
    // Without this, a keystroke within the last 300 ms of editing is lost.
    flushPendingSave();
    const editor = editorRef.current;
    editorRef.current = null;
    if (!editor) {
      await pendingDestroyRef.current;
      return;
    }
    // Unsubscribe from model changes before destroying
    if (modelSubscriptionRef.current !== null) {
      editor.unsubscribeFromModelChange(modelSubscriptionRef.current);
      modelSubscriptionRef.current = null;
    }
    await destroyEditorDeferred(editor);
  }, [destroyEditorDeferred, flushPendingSave, rememberView]);

  // Keep the diagramBridge's agentPlatform in sync with the active diagram's config.
  // This ensures editor popups read the correct platform even when the user hasn't
  // visited the agent config panel in this session.
  useEffect(() => {
    const platform = (reduxDiagram?.config?.agentPlatform as string | undefined) ?? 'websocket';
    diagramBridge.setAgentPlatform(platform);
  }, [reduxDiagram]);

  // Single writer of the agent component lists in diagramBridge: the AgentState /
  // transition inspectors read LLM / GUI / RAG / intent names from it. Runs whenever
  // the active diagram changes, including edits made on the agent Components page
  // (which persist to storage and flow back through Redux). Components live in the
  // stored diagram's `model.components` (legacy canvas nodes are normalized in).
  useEffect(() => {
    const components = Object.values(getAgentComponents(reduxDiagram));
    const ofType = (type: AgentComponentType) => components.filter((component) => component.type === type);
    const named = (type: AgentComponentType) => ofType(type).filter((component) => component.name);

    diagramBridge.setAgentGUIs(
      ofType(AgentComponentType.AgentGUI).map((gui) => ({
        name: String(gui.gui_id || gui.name || gui.id),
        gui_id: String(gui.gui_id || ''),
        is_form: !!gui.is_form,
      })),
    );
    diagramBridge.setAgentIntents(
      named(AgentComponentType.AgentIntent).map((intent) => ({ name: String(intent.name), id: intent.id })),
    );
    diagramBridge.setAgentLLMs(
      named(AgentComponentType.AgentLLM).map((llm) => ({
        name: String(llm.name),
        provider: String(llm.provider || '').toLowerCase(),
      })),
    );
    diagramBridge.setAgentRAGs(named(AgentComponentType.AgentRagElement).map((rag) => ({ name: String(rag.name) })));
  }, [reduxDiagram]);

  useEffect(() => {
    const smDiagrams = stateMachineDiagrams ?? [];
    const qcDiagrams = quantumCircuitDiagrams ?? [];
    const neuralNetworkDiagrams = nnDiagrams ?? [];

    const stateMachines = smDiagrams
      .filter(d => d.id && d.title)
      .map(d => ({ id: d.id, name: d.title }));

    const quantumCircuits = qcDiagrams
      .filter(d => d.id && d.title)
      .map(d => ({ id: d.id, name: d.title }));

    diagramBridge.setStateMachineDiagrams(stateMachines);
    // Targets for methods implemented by a neural network (`neuralNetworkId`).
    const neuralNetworks = neuralNetworkDiagrams
      .filter(d => d.id && d.title)
      .map(d => ({ id: d.id, name: d.title }));

    diagramBridge.setQuantumCircuitDiagrams(quantumCircuits);
    diagramBridge.setNeuralNetworkDiagrams(neuralNetworks);
  }, [stateMachineDiagrams, quantumCircuitDiagrams, nnDiagrams]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      setupRunRef.current += 1;
      cleanupEditor().catch(notifyError('Editor cleanup'));
      setEditor!(undefined);
    };
  }, [cleanupEditor, setEditor]);

  // Keep the editor engine's UI language in sync with the app language.
  // `set locale` updates the editor's UI language in place, model preserved.
  useEffect(() => {
    const handleLanguageChange = (lng: string) => {
      const editor = editorRef.current;
      if (!editor) return;
      try {
        editor.locale = toEditorLocale(lng);
      } catch (error) {
        console.warn('Failed to update editor locale:', error);
      }
    };
    i18n.on('languageChanged', handleLanguageChange);
    return () => {
      i18n.off('languageChanged', handleLanguageChange);
    };
  }, [i18n]);

  // Handle editor creation/recreation (initial load + diagram switches/templates).
  // Only runs when editorRevision actually changes (not on every Redux update).
  useEffect(() => {
    if (editorRevision === 0 || editorRevision === lastHandledRevisionRef.current) return;

    const setupEditor = async () => {
      if (!containerRef.current) return;

      lastHandledRevisionRef.current = editorRevision;
      const runId = ++setupRunRef.current;

      // Always destroy old editor before creating a new one
      await cleanupEditor();
      if (!containerRef.current || runId !== setupRunRef.current) return;

      const currentOptions = optionsRef.current;
      const currentDiagram = reduxDiagramRef.current;
      const savedView = currentDiagram ? canvasViews.get(currentDiagram.id) : undefined;

      const { project: setupProject, activeDiagramType } = store.getState().workspace;
      const shown: DiagramTarget | null =
        setupProject && currentDiagram
          ? { projectId: setupProject.id, diagramType: activeDiagramType, diagramId: currentDiagram.id }
          : null;

      // A v3 model that failed to migrate cannot be shown; open read-only
      // so no edit can replace it (the save thunk refuses too).
      const legacyV3 = !!currentDiagram?.model && isV3Format(currentDiagram.model, { projectModel: true });
      if (legacyV3) {
        reportError(t('editors.legacyDiagram.openedReadOnly', { title: currentDiagram?.title ?? '' }), {
          toastId: `legacy-v3-${currentDiagram?.id}`,
        });
      }

      const nextEditor = new BesserEditor(containerRef.current, {
        ...currentOptions,
        ...(legacyV3 && { readonly: true }),
        locale: localeRef.current,
        agenticEnabled: agenticEnabledRef.current,
      });
      editorRef.current = nextEditor;
      shownDiagramRef.current = shown;
      await nextEditor.nextRender;
      if (runId !== setupRunRef.current || editorRef.current !== nextEditor) {
        // A newer setup (two quick revision bumps) or the unmount already took
        // this editor out of editorRef and destroys it; destroying it here too
        // would unobserve its Yjs maps twice.
        return;
      }

      // Library notices meant for the user; the other kinds are internal warnings.
      nextEditor.subscribeToBesserErrors((err) => {
        if (err.kind === 'pasteRefused') toast.info(err.message, { toastId: 'paste-refused' });
      });

      // Load diagram model if available (only UML models)
      if (currentDiagram?.model && isUMLModel(currentDiagram.model)) {
        nextEditor.model = currentDiagram.model;
      }

      // Seed the cross-diagram bridge from the freshly-loaded ClassDiagram
      // so the very first paint (before any user edits) has live data.
      if (currentOptions.type === UMLDiagramType.ClassDiagram && isUMLModel(nextEditor.model)) {
        try {
          diagramBridge.setClassDiagramData(nextEditor.model);
        } catch {
          /* bridge not available */
        }
      }

      // If a lineage click-through requested a source-element
      // selection, apply it now that the new editor is mounted and the
      // model is loaded.
      // A "Your model" click raises the same kind of request from outside.
      const focusId = consumeElementFocusRequest();
      const elementId = takePendingLineageSelection(currentDiagram?.id);
      // A requested element focus or selection moves the viewport itself and wins over the saved view.
      const restoreView = savedView && !focusId && !elementId;
      if (focusId) {
        setTimeout(() => {
          try {
            focusElementOnCanvas(nextEditor, focusId);
          } catch (error) {
            console.warn('[model overview] focusing the element failed:', error);
          }
        }, 50);
      }
      if (elementId) {
        // Small delay so the editor's internal model state has fully
        // settled after the model was applied.
        setTimeout(() => {
          try {
            nextEditor.select([elementId]);
          } catch (error) {
            console.warn('[lineage] selecting the source element failed:', error);
          }
        }, 50);
      }

      // Subscribe to model changes.
      // - Redux persistence is debounced (300 ms) to avoid excessive
      //   localStorage writes on every keystroke.
      // - The cross-diagram bridge (consumed by ObjectDiagram/UserDiagram
      //   palettes) is updated SYNCHRONOUSLY on every model commit so it
      //   never lags the live ClassDiagram editor. fix
      //   for: previously the bridge was fed from a debounced
      //   Redux selector in DiagramTabs.tsx, which trailed the editor by
      //   one 300 ms window.
      const isClassDiagram = currentOptions.type === UMLDiagramType.ClassDiagram;
      modelSubscriptionRef.current = nextEditor.subscribeToModelChange((model: UMLModel) => {
        if (isClassDiagram) {
          try {
            diagramBridge.setClassDiagramData(model);
          } catch {
            /* bridge not available */
          }
        }
        if (debouncedSaveRef.current) clearTimeout(debouncedSaveRef.current);
        debouncedSaveRef.current = setTimeout(() => {
          debouncedSaveRef.current = null;
          if (shown) saveEditRef.current(model, shown).catch(notifyError('Diagram save'));
        }, 300);
      });

      // Register the host providers on the new editor. This has to happen
      // here: the effects below run before this async setup finishes, so
      // they only cover later identity changes of an already-mounted editor.
      nextEditor.setAgentDiagramLinker(linkerRef.current);
      nextEditor.setLineageProvider(lineageProviderRef.current);
      nextEditor.setElementPickerProvider(elementPickerRef.current);
      nextEditor.setTraceabilityProvider(traceabilityRef.current);

      if (currentDiagram?.id) markDiagramShown(nextEditor, currentDiagram.id);
      setEditor!(nextEditor);

      if (restoreView) {
        // Restored after the load's own fit-view, which it replaces.
        nextEditor.restoreView(savedView);
      }
    };

    setupEditor().catch(notifyError('Editor setup'));
  }, [
    editorRevision,
    cleanupEditor,
    dispatch,
    setEditor,
    store,
    t,
  ]);

  // Show or hide the agentic BPMN controls when the perspectives change.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    try {
      editor.agenticEnabled = agenticEnabled;
    } catch (error) {
      console.warn('Failed to update the agentic controls:', error);
    }
  }, [agenticEnabled]);

  // Re-register the host providers on the mounted editor when their identity
  // changes (initial registration happens in the setup effect above).
  useEffect(() => {
    editorRef.current?.setLineageProvider(lineageProvider);
  }, [lineageProvider]);

  useEffect(() => {
    editorRef.current?.setElementPickerProvider(elementPicker);
  }, [elementPicker]);

  useEffect(() => {
    editorRef.current?.setTraceabilityProvider(traceability);
  }, [traceability]);

  useEffect(() => {
    editorRef.current?.setAgentDiagramLinker(linker);
  }, [linker]);

  // The editor cannot draw a v3 model, so the read-only canvas is blank:
  // explain why and how to recover, after the toast has gone.
  const legacyV3Title =
    reduxDiagram?.model && isV3Format(reduxDiagram.model, { projectModel: true }) ? (reduxDiagram.title ?? '') : null;

  return (
    <div className="relative flex h-full min-h-0 w-full grow flex-col overflow-hidden">
      <div
        ref={containerRef}
        className="flex flex-col grow overflow-hidden w-full h-full min-h-0"
        style={{ backgroundColor: 'var(--besser-background, #ffffff)' }}
      />
      {legacyV3Title !== null && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div
            role="status"
            data-testid="legacy-diagram-notice"
            className="pointer-events-auto max-w-md rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900 shadow-sm dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-100"
          >
            <p className="flex items-center gap-2 font-semibold">
              <Lock className="size-4 shrink-0" aria-hidden />
              {t('editors.legacyDiagram.readOnlyTitle')}
            </p>
            <p className="mt-2">{t('editors.legacyDiagram.readOnlyBody', { title: legacyV3Title })}</p>
            <p className="mt-2 text-amber-800 dark:text-amber-200">{t('editors.legacyDiagram.readOnlyRecover')}</p>
          </div>
        </div>
      )}
    </div>
  );
};
