import { AgentComponentType, ApollonEditor, CanvasView, LineageProvider, UMLModel, diagramBridge } from '@besser/wme';
import type { GatewayGovernanceRequest } from '@besser/wme';
import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useContext, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { toEditorLocale } from '../../../shared/i18n/languages';
import { ApollonEditorContext } from './apollon-editor-context';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { isUMLModel } from '../../../shared/types/project';
import { consumeAutoLayoutRequest } from '../../../shared/utils/autoLayoutSignal';
import { consumeElementFocusRequest, focusElementOnCanvas } from '../../../shared/utils/elementFocusSignal';
import { getAgentComponents } from '../../../shared/utils/projectExportUtils';
import {
  updateDiagramModelThunk,
  selectActiveDiagram,
  selectEditorOptions,
  selectEditorRevision,
  selectStateMachineDiagrams,
  selectQuantumCircuitDiagrams,
  selectProject,
  selectPerspectives,
  openDiagramThunk,
  selectNNDiagrams,
} from '../../../app/store/workspaceSlice';
import { notifyError, reportError } from '../../../shared/services/errors/reportError';
import { isAgenticModeEnabled } from '../../../shared/perspectives';
import { useAgentDiagramLinker, useElementPickerProvider } from '../../inter-diagram';
import { useTraceabilityProvider } from '../../traceability';
import { loadGatewayGovernanceDialog } from '../../governance';
import { teamProfileOptions } from '../../governance/teamProfiles';

const GatewayGovernanceDialog = lazy(() =>
  loadGatewayGovernanceDialog().then(({ GatewayGovernanceDialog }) => ({
    default: GatewayGovernanceDialog,
  })),
);

interface GatewayGovernanceSession {
  request: GatewayGovernanceRequest;
  revision: number;
  apply: (dsl: string) => boolean;
}

// Zoom and scroll per diagram id, kept for the session so a rebuilt editor reopens where the user left it.
const canvasViews = new Map<string, CanvasView>();

export const ApollonEditorComponent: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<ApollonEditor | null>(null);
  const modelSubscriptionRef = useRef<number | null>(null);
  const debouncedSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setupRunRef = useRef(0);
  const lastHandledRevisionRef = useRef(0);
  // The diagram the mounted editor shows (the active one in Redux may already be the next).
  const shownDiagramIdRef = useRef<string | null>(null);
  const dispatch = useAppDispatch();
  const reduxDiagram = useAppSelector(selectActiveDiagram);
  const options = useAppSelector(selectEditorOptions);
  const editorRevision = useAppSelector(selectEditorRevision);
  const [gatewayGovernance, setGatewayGovernance] = useState<GatewayGovernanceSession | null>(null);
  const stateMachineDiagrams = useAppSelector(selectStateMachineDiagrams);
  const quantumCircuitDiagrams = useAppSelector(selectQuantumCircuitDiagrams);
  const project = useAppSelector(selectProject);
  const nnDiagrams = useAppSelector(selectNNDiagrams);
  const agenticEnabled = isAgenticModeEnabled(useAppSelector(selectPerspectives));
  const agenticEnabledRef = useRef(agenticEnabled);
  agenticEnabledRef.current = agenticEnabled;
  const { setEditor } = useContext(ApollonEditorContext);
  // Element id to select after the next editor rebuild (set by
  // the lineage provider's onShowSource; consumed by the setup effect).
  const pendingSelectionRef = useRef<string | null>(null);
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
  const linker = useAgentDiagramLinker(editorRef);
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
        const srcEl = sourceModel?.elements[srcElId] ?? sourceModel?.relationships[srcElId];
        return {
          sourceElementId: srcElId,
          sourceDiagramTitle: sourceDiagram.title,
          sourceDiagramType: lineage.sourceDiagramType,
          sourceElementName: srcEl?.name,
          sourceElementType: srcEl?.type,
        };
      },
      onShowSource: async (resolved) => {
        // Selected by the setup effect once the source diagram's editor is mounted.
        pendingSelectionRef.current = resolved.sourceElementId;
        try {
          await dispatch(openDiagramThunk({ diagramType: lineage.sourceDiagramType, index: sourceIndex })).unwrap();
        } catch (err) {
          console.error('[lineage] opening the source diagram failed:', err);
          pendingSelectionRef.current = null;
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
  const destroyEditorDeferred = useCallback((editor: ApollonEditor) => {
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

  const rememberView = useCallback(() => {
    const editor = editorRef.current;
    const diagramId = shownDiagramIdRef.current;
    // A detached canvas reads scroll 0, so only an attached one is remembered.
    if (!editor || !diagramId || !containerRef.current?.isConnected) return;
    const view = editor.view;
    if (view) canvasViews.set(diagramId, view);
  }, []);

  // Unmounting for another editor (GUI, quantum, KG): a layout cleanup still sees the canvas attached.
  useLayoutEffect(() => () => rememberView(), [rememberView]);

  // Cleanup function
  const cleanupEditor = useCallback(async () => {
    rememberView();
    // Clear any pending debounced save
    if (debouncedSaveRef.current) {
      clearTimeout(debouncedSaveRef.current);
      debouncedSaveRef.current = null;
    }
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
  }, [destroyEditorDeferred, rememberView]);

  // Keep the diagramBridge's agentPlatform in sync with the active diagram's config.
  // This ensures editor popups read the correct platform even when the user hasn't
  // visited the agent config panel in this session.
  useEffect(() => {
    const platform = (reduxDiagram?.config?.agentPlatform as string | undefined) ?? 'websocket';
    diagramBridge.setAgentPlatform(platform);
  }, [reduxDiagram]);

  // Single writer of the agent component lists in diagramBridge (like the diagram
  // references below): state/transition popups read LLM/GUI/RAG/intent names from it.
  // Runs whenever the active diagram changes, including edits made in the agent
  // components panel (which persist to storage and flow back through Redux).
  useEffect(() => {
    const components = Object.values(getAgentComponents(reduxDiagram));
    const ofType = (type: AgentComponentType) => components.filter((component) => (component.type as string) === type);
    const named = (type: AgentComponentType) => ofType(type).filter((component) => component.name);

    diagramBridge.setAgentGUIs(
      ofType(AgentComponentType.AgentGUI)
        .map((gui) => ({ name: gui.gui_id || gui.id, gui_id: gui.gui_id || '', is_form: !!gui.is_form })),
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

    const neuralNetworks = neuralNetworkDiagrams
      .filter(d => d.id && d.title)
      .map(d => ({ id: d.id, name: d.title }));

    diagramBridge.setStateMachineDiagrams(stateMachines);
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
  // `set locale` recreates the editor internally while preserving the model.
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
      setGatewayGovernance(null);
      await cleanupEditor();
      if (!containerRef.current || runId !== setupRunRef.current) return;

      const currentOptions = optionsRef.current;
      const currentDiagram = reduxDiagramRef.current;
      const savedView = currentDiagram ? canvasViews.get(currentDiagram.id) : undefined;
      let savedGovernanceModel: string | undefined;

      const nextEditor = new ApollonEditor(containerRef.current, {
        ...currentOptions,
        ...(savedView && { scale: savedView.zoom }),
        locale: localeRef.current,
        agenticEnabled: agenticEnabledRef.current,
      });
      editorRef.current = nextEditor;
      shownDiagramIdRef.current = currentDiagram?.id ?? null;
      await nextEditor.nextRender;
      if (runId !== setupRunRef.current || editorRef.current !== nextEditor) {
        await destroyEditorDeferred(nextEditor);
        return;
      }

      // Load diagram model if available (only UML models)
      if (currentDiagram?.model && isUMLModel(currentDiagram.model)) {
        nextEditor.model = currentDiagram.model;
      }

      // If a lineage click-through requested a source-element
      // selection, apply it now that the new editor is mounted and the
      // model is loaded.
      // A "Your model" click raises the same kind of request from outside.
      const focusId = consumeElementFocusRequest();
      // A requested element focus or selection scrolls the canvas itself and wins over the saved view.
      const restoreView = savedView && !focusId && !pendingSelectionRef.current;
      if (focusId) {
        setTimeout(() => {
          try {
            focusElementOnCanvas(nextEditor, focusId);
          } catch (error) {
            console.warn('[model overview] focusing the element failed:', error);
          }
        }, 50);
      }
      if (pendingSelectionRef.current) {
        const elementId = pendingSelectionRef.current;
        pendingSelectionRef.current = null;
        // Small delay so the editor's internal model state has fully
        // settled after the .model setter triggers recreateEditor.
        setTimeout(() => {
          try {
            nextEditor.select({ elements: { [elementId]: true }, relationships: { [elementId]: true } });
          } catch (error) {
            console.warn('[lineage] selecting the source element failed:', error);
          }
        }, 50);
      }

      // Subscribe to model changes (debounced to avoid excessive localStorage writes on every keystroke)
      modelSubscriptionRef.current = nextEditor.subscribeToModelChange((model: UMLModel) => {
        // Apply persists immediately. Skip the engine's delayed echo of that exact model.
        if (savedGovernanceModel !== undefined) {
          const alreadySaved = JSON.stringify(model) === savedGovernanceModel;
          savedGovernanceModel = undefined;
          if (alreadySaved) return;
        }
        if (debouncedSaveRef.current) clearTimeout(debouncedSaveRef.current);
        debouncedSaveRef.current = setTimeout(() => {
          dispatch(updateDiagramModelThunk({ model }));
        }, 300);
      });

      // Register the host providers on the new editor. This has to happen
      // here: the effects below run before this async setup finishes, so
      // they only cover later identity changes of an already-mounted editor.
      nextEditor.setAgentDiagramLinker(linkerRef.current);
      nextEditor.setLineageProvider(lineageProviderRef.current);
      nextEditor.setElementPickerProvider(elementPickerRef.current);
      nextEditor.setTraceabilityProvider(traceabilityRef.current);
      nextEditor.setGatewayGovernanceEditor((request) => {
        setGatewayGovernance({
          request,
          revision: editorRevision,
          apply: (dsl) => {
            if (editorRef.current !== nextEditor || reduxDiagramRef.current?.id !== currentDiagram?.id ||
                !nextEditor.updateGatewayGovernance(request, dsl)) return false;
            if (dsl === request.dsl) return true;
            if (debouncedSaveRef.current) {
              clearTimeout(debouncedSaveRef.current);
              debouncedSaveRef.current = null;
            }
            const model = nextEditor.model;
            savedGovernanceModel = JSON.stringify(model);
            dispatch(updateDiagramModelThunk({ model })).unwrap().catch(notifyError('Saving governance policy'));
            return true;
          },
        });
      });

      setEditor!(nextEditor);

      // If the assistant just injected a freshly generated class diagram, let
      // ELK arrange it now that this new editor instance has the model loaded.
      // Setting `model` above triggers recreateEditor(), which rebuilds the
      // store + auto-layout saga and re-arms nextRender; we MUST await that
      // before dispatching autoLayout, otherwise the layout action fires before
      // the saga is listening and is silently dropped. Guards bail if the
      // editor was swapped/destroyed in the meantime.
      if (consumeAutoLayoutRequest()) {
        try {
          await nextEditor.nextRender;
          if (runId === setupRunRef.current && editorRef.current === nextEditor) {
            nextEditor.autoLayout();
          }
        } catch (error) {
          console.warn('[ApollonEditorComponent] auto-layout failed:', error);
        }
      } else if (restoreView) {
        // Setting `model` above rebuilt the canvas DOM; scroll the new one.
        await nextEditor.nextRender;
        if (runId === setupRunRef.current && editorRef.current === nextEditor) {
          nextEditor.restoreView(savedView);
        }
      }
    };

    setupEditor().catch(notifyError('Editor setup'));
  }, [editorRevision, cleanupEditor, destroyEditorDeferred, dispatch, setEditor]);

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

  return (
    <>
      <div
        ref={containerRef}
        className="flex flex-col grow overflow-hidden w-full h-full min-h-0"
        style={{ backgroundColor: 'var(--apollon-background, #ffffff)' }}
      />
      {gatewayGovernance?.revision === editorRevision && (
        <Suspense fallback={null}>
          <GatewayGovernanceDialog
            request={gatewayGovernance.request}
            teamProfiles={teamProfileOptions(project?.teamCardModel)}
            onApply={gatewayGovernance.apply}
            onClose={() => setGatewayGovernance(null)}
          />
        </Suspense>
      )}
    </>
  );
};
