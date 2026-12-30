/**
 * useModelInjection -- Model injection handling, undo, and diagram switching.
 *
 * Owns:
 *  - `handleInjection()` -- processes InjectionCommand payloads
 *  - `ensureTargetDiagramReady()` -- switches to the correct diagram before injection
 *  - `handleUndoLast()` / `handleUndoGui()` -- take back what the assistant changed last
 */

import { useRef } from 'react';
import { toast } from 'react-toastify';
import { applyNewRelationMultiplicities, layoutModel, isV3Format, type BesserEdge } from '@besser/wme';
import { reportError } from '../../../shared/services/errors/reportError';
import { errorProperties, track } from '../../../shared/services/analytics/events';
import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import type { AppDispatch } from '../../../app/store/store';
import type { InjectionCommand, UMLModelingService, ClassSpec, ModelModification, ModelUpdate } from '../services';
import {
  updateDiagramModelThunk,
  switchDiagramIndexThunk,
  addDiagramThunk,
  addAndSwitchDiagramThunk,
  bumpEditorRevision,
  updateDiagramReferencesThunk,
  removeDiagramThunk,
} from '../../../app/store/workspaceSlice';
import {
  forgetEdit, isCodeNewerThanEdits, lastRequestEdits, rememberEdit, type AssistantEdit,
} from '../services/undoStack';
import { undoMerge } from '../services/undoMerge';
import { partialReply, type ChangeResult } from '../services/modifiers/partialReply';
import { applyModelToEditor } from '../services/UMLModelingService';
import { loadIntoGuiEditor, rememberSentGui, sentGuiOf, waitForGuiEditor } from '../services/guiEditor';
import { sameGuiPart } from '../../../shared/utils/guiAssistantEdit';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { freeCanvasSize, fitEditorAroundAssistantPanel, isAssistantPanelOpen } from './panelAwareViewport';

/** User-facing notice for classes a modification removed without being asked to. */
export function describeCollateralRemoval(classNames: string[]): string {
  return `This change also removed ${classNames.join(', ')}, which you did not ask to delete. ` +
    'Check the diagram before continuing.';
}
import { markTextEditable } from '../../../shared/utils/markTextEditable';
import type { GrapesJSProjectData, ProjectDiagram, SupportedDiagramType } from '../../../shared/types/project';
import { getActiveDiagram } from '../../../shared/types/project';
import i18n from '../../../shared/i18n';
import type { MessageMeta, SuggestedAction } from './useAssistantLogic';
import { stopTimer, startTimer } from './useStreamingResponse';
import { canAssistantWriteTo } from '../services/assistantSupport';
import { diagramShownBy, isAskedAbout, untilVersionsPicked } from '../../editors';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

type ModelBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
};

/**
 * Absolute canvas rectangles of every node in a v4 model. Child nodes
 * (`parentId`, e.g. BPMN lanes inside a pool, tasks inside a lane) store
 * their position RELATIVE to the parent, so walk the parent chain to get
 * canvas coordinates before measuring.
 */
function absoluteNodeRects(model: any): Array<{ x: number; y: number; width: number; height: number }> {
  const nodes: any[] = Array.isArray(model?.nodes) ? model.nodes : [];
  if (!nodes.length) return [];
  const byId = new Map<string, any>(nodes.map((n) => [n.id, n]));
  const absCache = new Map<string, { x: number; y: number }>();

  const absPosition = (node: any, depth = 0): { x: number; y: number } => {
    const cached = absCache.get(node.id);
    if (cached) return cached;
    let x = node.position?.x ?? 0;
    let y = node.position?.y ?? 0;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent && depth < 64) {
      const p = absPosition(parent, depth + 1);
      x += p.x;
      y += p.y;
    }
    const abs = { x, y };
    absCache.set(node.id, abs);
    return abs;
  };

  return nodes.map((n) => {
    const { x, y } = absPosition(n);
    return {
      x,
      y,
      width: n.width ?? n.measured?.width ?? 0,
      height: n.height ?? n.measured?.height ?? 0,
    };
  });
}

function getModelBounds(model: any): ModelBounds | null {
  const rects = absoluteNodeRects(model);
  if (!rects.length) return null;

  const xs = rects.flatMap((r) => [r.x, r.x + r.width]);
  const ys = rects.flatMap((r) => [r.y, r.y + r.height]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);

  return {
    minX,
    minY,
    maxX,
    maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Bring the injected content into view once the editor has rendered it, in
 * the part of the canvas the open assistant panel leaves visible (see
 * `panelAwareViewport`). After an `editorRevision` bump pass the editor being
 * replaced as `staleEditor`: the fit waits (up to ~3 s) for its successor,
 * whose own post-load fit it then replaces.
 *
 * The editor is resolved when the timer fires: the assistant handlers keep
 * the first render's `handleInjection`, whose captured editor is stale.
 */
function centerEditorViewport(getEditor: () => any, staleEditor?: unknown, delayMs = 200): void {
  let waits = 0;
  const fit = () => {
    const editor = getEditor();
    if (staleEditor && editor === staleEditor && ++waits < 15) {
      setTimeout(fit, 200);
      return;
    }
    fitEditorAroundAssistantPanel(editor).catch((error) => {
      console.warn('[useModelInjection] Could not re-center the editor viewport:', error);
    });
  };
  setTimeout(fit, delayMs);
}

/** Types whose generated diagrams the editor arranges; the other converters place their elements themselves. */
const ARRANGED_DIAGRAM_TYPES = new Set([
  'ClassDiagram',
  'ObjectDiagram',
  'StateMachineDiagram',
  'AgentDiagram',
  'UserDiagram',
]);

/** Flows read in either direction: which one opens large enough to read depends on their shape. */
const FLOW_DIAGRAM_TYPES = new Set(['StateMachineDiagram', 'AgentDiagram']);

/** Zoom at which `model` fits into `area`, at most 100%. */
function fitZoom(model: any, area: { width: number; height: number }): number {
  const bounds = getModelBounds(model);
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return 1;
  return Math.min(1, area.width / bounds.width, area.height / bounds.height);
}

/**
 * Arrange a flow top to bottom, or left to right where that opens larger in the
 * canvas area beside the assistant panel: a chain of states is too wide left to
 * right, an agent with many states next to each other too wide top to bottom.
 */
async function layoutFlow(model: any): Promise<any> {
  const vertical = await layoutModel(model, { strategy: 'vertical' });
  const area = freeCanvasSize();
  if (!area || fitZoom(vertical, area) >= 1) return vertical;
  const horizontal = await layoutModel(model, { strategy: 'horizontal' });
  return fitZoom(horizontal, area) > fitZoom(vertical, area) ? horizontal : vertical;
}

/** ELK-arrange a freshly generated diagram; the unarranged model if layout fails. */
async function layoutGeneratedDiagram(model: any, diagramType: string): Promise<any> {
  if (!ARRANGED_DIAGRAM_TYPES.has(diagramType)) return model;
  try {
    return FLOW_DIAGRAM_TYPES.has(diagramType) ? await layoutFlow(model) : await layoutModel(model);
  } catch (error) {
    console.warn('[useModelInjection] Auto-layout of the generated diagram failed:', error);
    return model;
  }
}

/** Diagram types the agent builds from the ACTIVE class tab (and that store a reference to one). */
const BUILT_FROM_ACTIVE_CLASS_DIAGRAM = new Set(['ObjectDiagram', 'GUINoCodeDiagram']);

/** Id of the class tab the agent read: the active one, as in its project snapshot. */
function activeClassDiagramId(project: any): string | undefined {
  const tabs: ProjectDiagram[] | undefined = project?.diagrams?.ClassDiagram;
  if (!Array.isArray(tabs) || tabs.length === 0) return undefined;
  const index = project?.currentDiagramIndices?.ClassDiagram ?? 0;
  return (tabs[index] ?? tabs[0])?.id;
}

const UML_DIAGRAM_TYPES = new Set([
  'ClassDiagram',
  'ObjectDiagram',
  'StateMachineDiagram',
  'AgentDiagram',
  'UserDiagram',
  'BPMN',
  'ComponentDiagram',
  'DeploymentDiagram',
]);
const isUmlDiagramType = (t?: string): boolean => (t ? UML_DIAGRAM_TYPES.has(t) : false);

function shouldCenterViewportAfterInjection(command: InjectionCommand, previousModel: any, nextModel: any): boolean {
  if (command.action === 'inject_complete_system') {
    return true;
  }

  const previousBounds = getModelBounds(previousModel);
  const nextBounds = getModelBounds(nextModel);

  if (!previousBounds && nextBounds) {
    return true;
  }

  if (!previousBounds || !nextBounds) {
    return false;
  }

  const centerShiftX = Math.abs(nextBounds.centerX - previousBounds.centerX);
  const centerShiftY = Math.abs(nextBounds.centerY - previousBounds.centerY);
  const widthGrowth = nextBounds.width - previousBounds.width;
  const heightGrowth = nextBounds.height - previousBounds.height;

  // Re-center when the assistant change effectively reframes the whole diagram,
  // not when it is just a small local tweak.
  return centerShiftX > 240 || centerShiftY > 180 || widthGrowth > 320 || heightGrowth > 240;
}

/**
 * `model` with the multiplicities the canvas gives the relations nobody edited. The editor does this for a model it
 * loads too, but does not save it: the project and its exports would keep the old ones. A locked relation keeps its own.
 */
function withCanvasMultiplicities<T>(model: T): T {
  const edges = (model as { edges?: BesserEdge[] } | null | undefined)?.edges;
  if (!Array.isArray(edges)) return model;
  const settled = applyNewRelationMultiplicities(edges);
  if (settled === edges) return model;
  return { ...model, edges: edges.map((edge, index) => (edge.locked ? edge : settled[index])) };
}

const createMessageId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

/** The target is an unmigrated v3 diagram, which stays read-only. */
class ReadOnlyDiagramError extends Error {}

/** The target diagram was closed or left before the change was written; nothing was written. */
class TargetDiagramLeftError extends Error {}

const toKitMessage = (
  role: 'user' | 'assistant',
  content: string,
  extras?: Partial<
    Pick<ChatKitMessage, 'isProgress' | 'progressStep' | 'progressTotal' | 'isError' | 'isStreaming' | 'injectionType'>
  >,
): ChatKitMessage => ({
  id: createMessageId(),
  role,
  content,
  createdAt: new Date(),
  ...extras,
});

const sanitizeForDisplay = (text: string): string => text.replace(/</g, '&lt;').replace(/>/g, '&gt;');

const waitForSwitchRender = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface UseModelInjectionOptions {
  dispatch: AppDispatch;
  editor: any;
  modelingServiceRef: React.MutableRefObject<UMLModelingService | null>;
  currentModelRef: React.MutableRefObject<any>;
  currentProjectRef: React.MutableRefObject<any>;
  currentDiagramTypeRef: React.MutableRefObject<string | undefined>;
  switchDiagramRef: React.MutableRefObject<(targetType: string) => Promise<boolean>>;
  setMessages: React.Dispatch<React.SetStateAction<ChatKitMessage[]>>;
  setMessageMeta: React.Dispatch<React.SetStateAction<Record<string, MessageMeta>>>;
  setProgressMessage: React.Dispatch<React.SetStateAction<string>>;
  /** Called after an assistant model update was successfully applied, with
   *  the model as it now stands. Used by the orchestrator's post-injection
   *  validate-and-repair loop. Must never throw into the injection path. */
  onModelApplied?: (info: { action: string; diagramType: string; diagramId?: string; model: any }) => void;
  /** Called when an assistant model update could not be applied. Returns true
   *  when it reported the failure itself, which skips the generic error reply. */
  onModelApplyFailed?: (info: { action: string; diagramType?: string; turnId?: string }) => boolean;
}

export interface UseModelInjectionReturn {
  handleInjection: (command: InjectionCommand) => Promise<void>;
  ensureTargetDiagramReady: (targetType?: string, targetDiagramId?: string) => Promise<boolean>;
  /** Take back what the assistant changed for the user's last request, in every diagram, and say what that was. */
  handleUndoLast: (options?: { isGenerating?: boolean }) => Promise<void>;
  /** The same for the open pages only: the button under a change of them. */
  handleUndoGui: () => Promise<void>;
}

/* ------------------------------------------------------------------ */
/*  Hook                                                               */
/* ------------------------------------------------------------------ */

export function useModelInjection({
  dispatch,
  editor,
  modelingServiceRef,
  currentModelRef,
  currentProjectRef,
  currentDiagramTypeRef,
  switchDiagramRef,
  setMessages,
  setMessageMeta,
  setProgressMessage,
  onModelApplied,
  onModelApplyFailed,
}: UseModelInjectionOptions): UseModelInjectionReturn {
  const editorRef = useRef(editor);
  editorRef.current = editor;

  /* ---- diagram switching helpers ---- */

  const findDiagramIndexById = (diagramType: string, diagramId: string): number => {
    const project = currentProjectRef.current;
    if (!project) return -1;
    const diagrams = (project.diagrams as Record<string, ProjectDiagram[]>)[diagramType];
    if (!Array.isArray(diagrams)) return -1;
    return diagrams.findIndex((d: ProjectDiagram) => d.id === diagramId);
  };

  /** The live editor when it already shows the target diagram, else null. */
  const mountedEditorFor = (diagramType: string, diagramId?: string): any => {
    const live = editorRef.current;
    if (typeof live?.applyModel !== 'function' || currentDiagramTypeRef.current !== diagramType) return null;
    if (!diagramId) return live;
    const project = currentProjectRef.current;
    const index = project?.currentDiagramIndices?.[diagramType as SupportedDiagramType] ?? 0;
    return findDiagramIndexById(diagramType, diagramId) === index ? live : null;
  };

  /** Id of the open `diagramType` diagram when that type is the one shown. */
  const shownDiagramId = (diagramType: string): string | undefined => {
    const project = currentProjectRef.current;
    if (!project || currentDiagramTypeRef.current !== diagramType) return undefined;
    return getActiveDiagram(project, diagramType as SupportedDiagramType)?.id;
  };

  /**
   * The editor the switch mounted for diagram `diagramId`, once it has loaded
   * it; null if none has within ~3 s or the user opened another diagram.
   * Until then the modeling service holds the editor from before the switch,
   * and the new one loaded the diagram as it was, so a change applied there
   * is saved over.
   */
  const editorShownAfterSwitch = async (diagramType: string, diagramId: string | undefined): Promise<unknown> => {
    for (let waits = 0; waits < 60; waits++) {
      if (shownDiagramId(diagramType) !== diagramId) return null;
      const live = editorRef.current;
      if (live && diagramId && diagramShownBy(live) === diagramId) return live;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  };

  const ensureTargetDiagramReady = async (targetType?: string, targetDiagramId?: string): Promise<boolean> => {
    // Step 1: switch diagram type if needed
    if (targetType && targetType !== currentDiagramTypeRef.current) {
      const switched = await switchDiagramRef.current(targetType);
      if (!switched) return false;
      await waitForSwitchRender();
      // Never write the model into whatever diagram happens to be open instead.
      if (currentDiagramTypeRef.current !== targetType) return false;
    }

    // Step 2: switch to the specific tab if diagramId is provided
    if (targetDiagramId && targetType) {
      const tabIndex = findDiagramIndexById(targetType, targetDiagramId);
      if (tabIndex < 0) return false;
      const project = currentProjectRef.current;
      const currentIndex = project?.currentDiagramIndices?.[targetType as SupportedDiagramType] ?? 0;
      if (tabIndex !== currentIndex) {
        try {
          await dispatch(
            switchDiagramIndexThunk({
              diagramType: targetType as SupportedDiagramType,
              index: tabIndex,
            }),
          ).unwrap();
          await waitForSwitchRender();
        } catch (error) {
          console.warn('[useModelInjection] Could not switch to diagram tab:', error);
          return false;
        }
      }
    }

    return true;
  };

  /* ---- meta helpers ---- */

  const attachMetaFromPayload = (
    messageId: string,
    payload: Record<string, unknown>,
    badge?: MessageMeta['badge'],
    badgeLabel?: string,
  ) => {
    const suggested = payload.suggestedActions;
    const hasSuggested = Array.isArray(suggested) && suggested.length > 0;
    if (hasSuggested || badge) {
      setMessageMeta((prev) => ({
        ...prev,
        [messageId]: {
          ...prev[messageId],
          ...(hasSuggested ? { suggestedActions: suggested as SuggestedAction[] } : {}),
          ...(badge ? { badge, badgeLabel } : {}),
        },
      }));
    }
  };

  const linkToClassDiagram = async (
    diagramType: string,
    classDiagramId: string | undefined,
    createdTab: { index: number; diagram: ProjectDiagram } | null,
  ): Promise<void> => {
    if (!classDiagramId) return;
    const project = currentProjectRef.current;
    const diagramIndex = createdTab?.index ?? project?.currentDiagramIndices?.[diagramType];
    const diagram: ProjectDiagram | undefined =
      createdTab?.diagram ?? project?.diagrams?.[diagramType]?.[diagramIndex];
    if (typeof diagramIndex !== 'number' || diagram?.references?.ClassDiagram === classDiagramId) return;
    try {
      await dispatch(
        updateDiagramReferencesThunk({
          diagramType: diagramType as SupportedDiagramType,
          diagramIndex,
          references: { ClassDiagram: classDiagramId },
        }),
      ).unwrap();
    } catch (error) {
      console.warn('[useModelInjection] Could not link the diagram to its class diagram:', error);
    }
  };

  /* ================================================================ */
  /*  handleInjection                                                  */
  /* ================================================================ */

  const handleInjection = async (command: InjectionCommand) => {
    try {
      startTimer('injection', 'Model injection');
      const targetDiagramType = command.diagramType || currentDiagramTypeRef.current || 'ClassDiagram';
      if (!canAssistantWriteTo(targetDiagramType)) {
        throw new Error('the assistant cannot edit a Knowledge Graph; use Import or Refine KG instead');
      }

      // Changed before the user has picked a version, the diagram would lose the one on the canvas.
      await untilVersionsPicked();

      const targetIsUml = isUmlDiagramType(targetDiagramType);
      let applied = false;
      let appliedModel: any = null;
      let createdTab: { index: number; diagram: ProjectDiagram } | null = null;
      // Read before any tab switch: the class tab the agent's snapshot had active.
      const sourceClassDiagramId = activeClassDiagramId(currentProjectRef.current);
      const sentGui = targetDiagramType === 'GUINoCodeDiagram'
        ? sentGuiOf(command.turnId, (id) => findDiagramIndexById('GUINoCodeDiagram', id) >= 0)
        : undefined;
      const targetId = command.diagramId ?? sentGui?.diagramId;
      let guiEditNote = '';
      let infoMessage =
        typeof command.message === 'string' && command.message.trim()
          ? command.message
          : 'Applied assistant model update.';
      let guiEdit: { model: unknown; base: unknown } | undefined;

      // New tab: create it, convert systemSpec -> model, write to Redux directly.
      //
      // This path previously dispatched THREE editor-
      // reinit-triggering actions for a single user-visible operation —
      // `addDiagramThunk` (bump #1), `switchDiagramIndexThunk` (bump #2),
      // and a manual `bumpEditorRevision()` after the model write
      // (bump #3). Each bump destroys + recreates the BesserEditor.
      //
      // Strategy:
      //  1. Convert the systemSpec to its UMLModel up-front (pure, no
      //     dispatch).
      //  2. Pass the seeded model through `addAndSwitchDiagramThunk`'s
      //     `initialModel` — the thunk writes both the new diagram and
      //     its initial model into storage BEFORE its reducer bumps
      //     editorRevision once. The editor then sets up exactly once
      //     with the seeded model in place.
      //
      // Net: one editor reinit per "new tab" assistant injection.
      if ((command as any).createNewTab) {
        try {
          let newModelForTab: any = null;
          if (command.systemSpec && typeof command.systemSpec === 'object') {
            const { ConverterFactory } = await import('../services/converters');
            const converter = ConverterFactory.getConverter(targetDiagramType as any);
            newModelForTab = converter.convertCompleteSystem(command.systemSpec);
          } else if (command.model) {
            newModelForTab = command.model;
          }
          // This tab bypasses the GUI editor's load path, so mark agent text
          // editable here too (no-op for UML models). See markTextEditable.
          if (newModelForTab && targetDiagramType === 'GUINoCodeDiagram') {
            markTextEditable(newModelForTab);
          }
          // Arranged before it is stored, so the new editor loads (and fits) the result.
          if (newModelForTab) {
            newModelForTab = await layoutGeneratedDiagram(newModelForTab, targetDiagramType);
          }

          const created = await dispatch(
            addAndSwitchDiagramThunk({
              diagramType: targetDiagramType as SupportedDiagramType,
              initialModel: newModelForTab ?? undefined,
              traceSource: 'assistant',
            }),
          ).unwrap();
          createdTab = created ? { index: created.index, diagram: created.diagram } : null;
          applied = true;
          if (newModelForTab) appliedModel = newModelForTab;
          if (targetIsUml && newModelForTab) centerEditorViewport(() => editorRef.current, editorRef.current);
        } catch (tabError) {
          console.error('[useModelInjection] New tab creation/injection failed:', tabError);
          throw tabError;
        }
      }

      // Read before any tab switch: an edit to the diagram already on the
      // canvas is applied in place, as one undoable step.
      const liveEditor = !applied ? mountedEditorFor(targetDiagramType, command.diagramId) : null;
      const shownBefore = shownDiagramId(targetDiagramType);

      if (!applied) {
        // The tab was closed, or another project opened, while the answer was on its way.
        if (targetId && findDiagramIndexById(targetDiagramType, targetId) < 0) {
          throw new TargetDiagramLeftError(
            i18n.t('assistant.errors.targetDiagramGone', {
              defaultValue: 'the diagram this change was for is no longer open, so nothing was changed',
            }),
          );
        }
        const diagramReady = await ensureTargetDiagramReady(command.diagramType, targetId);
        if (!diagramReady) {
          throw new Error(`Could not switch to ${command.diagramType || 'the target diagram'}`);
        }
      }
      // The diagram the change is computed from and must be written to.
      const targetDiagramId = shownDiagramId(targetDiagramType);
      const switchedDiagram = targetDiagramId !== shownBefore;
      const modelBefore = currentModelRef.current;
      // Writes go to the active diagram: refuse once the user has opened another one.
      const assertTargetStillShown = () => {
        if (shownDiagramId(targetDiagramType) === targetDiagramId) return;
        const diagrams = (currentProjectRef.current?.diagrams as Record<string, ProjectDiagram[]> | undefined)?.[
          targetDiagramType
        ];
        const title = diagrams?.find((d) => d.id === targetDiagramId)?.title ?? targetDiagramType;
        throw new TargetDiagramLeftError(
          `another diagram was opened before the change reached "${title}", so nothing was changed. ` +
            'Send the request again to apply it',
        );
      };

      // Direct converter/modifier + Redux path (no editor dependency!)
      if (!applied && targetIsUml) {
        const currentModel = currentModelRef.current;
        // An unmigrated v3 diagram is read-only; the agent must not replace it.
        if (isV3Format(currentModel, { projectModel: true })) {
          const title = currentProjectRef.current
            ? getActiveDiagram(currentProjectRef.current, targetDiagramType as SupportedDiagramType)?.title
            : undefined;
          throw new ReadOnlyDiagramError(i18n.t('editors.legacyDiagram.saveRefused', { title: title ?? targetDiagramType }));
        }

        let newModel: any = null;
        let staleEditor: unknown;
        let snapshotUpdate: ModelUpdate | undefined;

        // A rebuild of the open diagram keeps its element ids;
        // replaceExisting=false keeps its content as well.
        const rebuildsOpenDiagram =
          currentModel?.type === targetDiagramType && (currentModel?.nodes?.length ?? 0) > 0;
        const mergeIntoCurrent = command.replaceExisting === false && rebuildsOpenDiagram;
        const buildCompleteSystem = async () => {
          const { ConverterFactory } = await import('../services/converters');
          const { reuseExistingClassIds } = await import('../services/converters/reuseClassIds');
          const { mergeSystemIntoModel, placeBelow } = await import('../services/systemMerge');
          const converter = ConverterFactory.getConverter(targetDiagramType as any);
          const spec =
            targetDiagramType === 'ClassDiagram' && rebuildsOpenDiagram
              ? reuseExistingClassIds(command.systemSpec, currentModel, { guessRenames: !mergeIntoCurrent })
              : command.systemSpec;
          const built = converter.convertCompleteSystem(spec);
          if (!mergeIntoCurrent) return built;
          // Only the added part is arranged. Its routes would not survive the move below the existing content.
          const arranged = { ...(await layoutGeneratedDiagram(built, targetDiagramType)), edges: built.edges };
          return mergeSystemIntoModel(currentModel, placeBelow(arranged, currentModel));
        };

        switch (command.action) {
          case 'inject_complete_system':
            if (
              command.systemSpec &&
              typeof command.systemSpec === 'object' &&
              Array.isArray(
                command.systemSpec.classes ??
                  command.systemSpec.states ??
                  command.systemSpec.objects ??
                  command.systemSpec.profiles ??
                  command.systemSpec.intents ??
                  command.systemSpec.nodes,
              )
            ) {
              newModel = await buildCompleteSystem();
            } else if (
              command.systemSpec &&
              typeof command.systemSpec === 'object' &&
              Object.keys(command.systemSpec).length > 0
            ) {
              newModel = await buildCompleteSystem();
            } else if (command.systemSpec) {
              throw new Error(
                'inject_complete_system payload is missing a valid classes/states/objects/intents/nodes array',
              );
            } else if (targetDiagramType === 'ComponentDiagram' && command.model) {
              const { prepareComponentSnapshot } = await import('../services/converters/ComponentDiagramConverter');
              snapshotUpdate = prepareComponentSnapshot(command.model, command.message);
              newModel = snapshotUpdate?.data;
            }
            break;

          case 'inject_element':
            if (
              command.element &&
              typeof command.element === 'object' &&
              (command.element.className ||
                command.element.stateName ||
                command.element.objectName ||
                command.element.type)
            ) {
              if (modelingServiceRef.current) {
                const update = modelingServiceRef.current.processSimpleClassSpec(
                  command.element as ClassSpec,
                  targetDiagramType,
                );
                if (update) {
                  await modelingServiceRef.current.injectToEditor(update);
                  applied = true;
                }
              } else {
                // v4-native fallback when the modeling service isn't ready:
                // merge the converted {nodes, edges} fragment into the
                // current model. (Dispatching the bare fragment as a whole
                // model would blank the canvas.)
                const { ConverterFactory } = await import('../services/converters');
                const converter = ConverterFactory.getConverter(targetDiagramType as any);
                const fragment = converter.convertSingleElement(command.element);
                const base = currentModel
                  ? JSON.parse(JSON.stringify(currentModel))
                  : {
                      version: '4.0.0',
                      id: '',
                      title: '',
                      type: targetDiagramType,
                      nodes: [],
                      edges: [],
                      assessments: {},
                    };
                newModel = {
                  ...base,
                  nodes: [...(Array.isArray(base.nodes) ? base.nodes : []), ...(fragment?.nodes ?? [])],
                  edges: [...(Array.isArray(base.edges) ? base.edges : []), ...(fragment?.edges ?? [])],
                  // AgentDiagram fragments carry off-canvas components (e.g. intents).
                  ...(fragment?.components && { components: { ...(base.components ?? {}), ...fragment.components } }),
                };
              }
            } else if (command.element) {
              throw new Error('inject_element payload is missing a recognizable element specification');
            }
            break;

          case 'modify_model':
            // elementFound: false = agent refusal (no matching element).
            // Surface the message as a text reply without touching the model.
            if (
              Array.isArray(command.modifications) &&
              command.modifications.length === 0 &&
              (command as any).elementFound === false
            ) {
              applied = true;
              break;
            }
            if (Array.isArray(command.modifications) && command.modifications.length > 0) {
              const { ModifierFactory } = await import('../services/modifiers/factory');
              const { applyChange } = await import('../services/modifiers/applyChange');
              const modifier = ModifierFactory.getModifier(targetDiagramType as any);
              const modelBefore = currentModel ? JSON.parse(JSON.stringify(currentModel)) : {};
              let modifiedModel = modelBefore;
              const results: ChangeResult[] = [];
              // Apply each modification independently: a single bad sub-op
              // (e.g. an unsupported action or a failed transition) must NOT
              // discard the valid ones in the same batch. Commit what applies,
              // skip + log what doesn't, and only fail if nothing applied.
              for (const mod of command.modifications) {
                if (!mod || !mod.action) {
                  results.push({ action: '(missing action)', applied: false });
                  continue;
                }
                if (!modifier.canHandle(mod.action)) {
                  results.push({ action: mod.action, applied: false });
                  console.warn(`[modify_model] unsupported action '${mod.action}' for ${targetDiagramType} — skipping`);
                  continue;
                }
                const outcome = applyChange(modifier, modelBefore, modifiedModel, mod as ModelModification);
                modifiedModel = outcome.model;
                results.push({ action: mod.action, applied: outcome.applied, skipped: outcome.skipped });
              }
              // With the reason: which element was not found, or what is not supported.
              const failedActions = results
                .filter((one) => !one.applied || one.skipped)
                .map((one) => (one.skipped ? `${one.action} (${one.skipped})` : one.action));
              if (!results.some((one) => one.applied)) {
                throw new Error(
                  failedActions.length
                    ? `Could not apply any of the requested changes (${failedActions.join(', ')}).`
                    : 'modify_model did not apply any modifications',
                );
              }
              if (failedActions.length > 0) {
                console.warn(`[modify_model] skipped: ${failedActions.join(', ')}`);
                // The agent's summary describes intent, so a partial apply must be visible.
                infoMessage = partialReply(infoMessage, results);
              }

              // What the batch ACTUALLY did, independent of what it claimed.
              // The user-facing summary is written by the agent from intent, so
              // a modification that does something else still reads as success.
              const { summarizeModelDiff, classesNamedForRemoval } = await import(
                '../services/modifiers/base'
              );
              const diff = summarizeModelDiff(currentModel, modifiedModel);
              const intended = classesNamedForRemoval(command.modifications);
              const collateral = diff.removedClasses.filter((name) => !intended.has(name));
              console.info(
                `[modify_model] diff: -${diff.removedClasses.length} class(es), ` +
                `+${diff.addedClasses.length} class(es), ` +
                `-${diff.removedRelationships} / +${diff.addedRelationships} relationship(s)`,
              );
              if (collateral.length > 0) {
                console.error(
                  `[modify_model] ${collateral.length} class(es) were deleted that no ` +
                  `modification asked to remove: ${collateral.join(', ')}. ` +
                  `Requested: ${[...intended].join(', ') || '(none)'}.`,
                );
                toast.warning(describeCollateralRemoval(collateral));
              }

              newModel = modifiedModel;
            } else if (
              command.modification &&
              typeof command.modification === 'object' &&
              command.modification.action &&
              command.modification.target
            ) {
              const { ModifierFactory } = await import('../services/modifiers/factory');
              const { applyChange } = await import('../services/modifiers/applyChange');
              const modifier = ModifierFactory.getModifier(targetDiagramType as any);
              if (!modifier.canHandle(command.modification.action)) {
                throw new Error(
                  `Unsupported modification action '${command.modification.action}' for ${targetDiagramType}`,
                );
              }
              const modifiedModel = currentModel ? JSON.parse(JSON.stringify(currentModel)) : {};
              const outcome = applyChange(modifier, modifiedModel, modifiedModel, command.modification as ModelModification);
              if (!outcome.applied) throw new Error(outcome.skipped || 'modify_model did not apply the modification');
              infoMessage = partialReply(infoMessage, [{ action: command.modification.action, ...outcome }]);
              newModel = outcome.model;
            } else if (command.modification) {
              throw new Error('modify_model payload is missing required action or target fields');
            } else {
              throw new Error('modify_model payload is missing modifications or modification field');
            }
            break;

          default:
            break;
        }

        if (newModel && currentModel && command.action === 'modify_model' && targetDiagramType === 'AgentDiagram') {
          const { dropTransitionsOfRemovedIntents } = await import('../services/shared/removedIntentTransitions');
          const { model, dropped } = dropTransitionsOfRemovedIntents(currentModel, newModel);
          newModel = model;
          // The agent's summary names the intent only.
          if (dropped.length > 0) {
            toast.warning(
              i18n.t('assistant.edit.transitionsRemoved', {
                defaultValue: 'Also removed, because their intent is gone: {{transitions}}.',
                transitions: dropped.join(', '),
              }),
            );
          }
        }

        if (newModel && !applied) {
          // Here, so that what is written, remembered for an undo and checked afterwards is the same model.
          newModel = withCanvasMultiplicities(newModel);
          // Prefer the modeling service so the live editor stays in sync without
          // being destroyed and re-created. The editor-reinit path
          // (bumpEditorRevision) is only used as a fallback when the service
          // isn't available yet.
          const service = command.action === 'modify_model' || snapshotUpdate ? modelingServiceRef.current : null;
          // After a switch, through the editor the switch mounted; without one, re-created below.
          const switchedEditor =
            service && switchedDiagram ? await editorShownAfterSwitch(targetDiagramType, targetDiagramId) : null;
          // Asked about since the change was computed: compute it again, from the version that stays.
          if (isAskedAbout()) return await handleInjection(command);
          if (service && (!switchedDiagram || switchedEditor)) {
            assertTargetStillShown();
            if (switchedEditor) service.updateEditorReference(switchedEditor);
            await service.injectToEditor(
              snapshotUpdate ?? {
                type: 'modification',
                data: newModel,
                message:
                  typeof command.message === 'string' && command.message.trim()
                    ? command.message
                    : 'Applied model modification',
              },
            );
          } else {
            // A freshly generated complete diagram is ELK-arranged; incremental edits keep their positions.
            if (command.action === 'inject_complete_system' && !mergeIntoCurrent) {
              newModel = await layoutGeneratedDiagram(newModel, targetDiagramType);
              if (isAskedAbout()) return await handleInjection(command);
            }
            assertTargetStillShown();
            if (liveEditor && liveEditor === editorRef.current && modelingServiceRef.current) {
              // The target is on the canvas: one undoable step (Ctrl+Z reverts it).
              await modelingServiceRef.current.injectToEditor({
                type: 'modification',
                data: newModel,
                message: typeof command.message === 'string' ? command.message : '',
              });
            } else {
              // Another diagram (the tab was just switched): the editor is
              // re-created from storage, which starts a fresh undo history.
              staleEditor = editorRef.current;
              await dispatch(updateDiagramModelThunk({ model: newModel, traceSource: 'assistant' }));
              dispatch(bumpEditorRevision());
            }
          }
          applied = true;
          appliedModel = newModel;
          // With the assistant panel open, any change may land behind it.
          if (shouldCenterViewportAfterInjection(command, currentModel, newModel) || isAssistantPanelOpen()) {
            centerEditorViewport(() => editorRef.current, staleEditor);
          }
        }
      }

      if (!applied && command.model) {
        const targetDiagramIsGui = targetDiagramType === 'GUINoCodeDiagram';

        // The tab may just have been opened: an editor still loading would not show a model written to storage.
        if (targetDiagramIsGui && (await waitForGuiEditor())) {
          const loadResult = await loadIntoGuiEditor({
            model: command.model,
            base: sentGui?.model,
            changedPages: Array.isArray(command.changedPages) ? command.changedPages : undefined,
          });
          if (!loadResult.ok) {
            throw new Error(loadResult.error || 'Failed to load GUI model into editor');
          }
          const diagramId = shownDiagramId('GUINoCodeDiagram');
          if (diagramId && loadResult.undo) {
            guiEdit = loadResult.undo;
            // A second edit of this turn starts from this answer.
            if (command.turnId) rememberSentGui(command.turnId, { diagramId, model: command.model });
          }
          for (const [note, pages] of [['kept', loadResult.keptPages], ['otherVersions', loadResult.otherVersions]] as const) {
            if (pages?.length) guiEditNote += `\n\n${i18n.t(`assistant.guiEdit.${note}`, { pages: pages.join(', ') })}`;
          }
          applied = true;
        } else {
          if (isAskedAbout()) return await handleInjection(command);
          // Editor-not-ready fallback: persist straight to storage. This also
          // bypasses the GUI editor's load path, so mark agent text editable
          // before persisting so the reloaded GUI is double-click editable.
          if (targetDiagramIsGui) markTextEditable(command.model as any);
          const result = await dispatch(updateDiagramModelThunk({ model: command.model as any, traceSource: 'assistant' }));
          if (updateDiagramModelThunk.rejected.match(result)) {
            throw new Error(result.error.message || 'Failed to persist assistant model update');
          }
          applied = true;
          appliedModel = command.model;
        }
      }

      if (!applied) {
        throw new Error('Assistant did not provide a valid update payload');
      }

      // An object / GUI diagram built by the assistant came from the active
      // class tab; record that, or the diagram shows (and generates against)
      // the default first class tab instead.
      if (
        BUILT_FROM_ACTIVE_CLASS_DIAGRAM.has(targetDiagramType) &&
        (createdTab || command.action === 'inject_complete_system')
      ) {
        await linkToClassDiagram(targetDiagramType, sourceClassDiagramId, createdTab);
      }

      track('assistant_model_applied', { action: command.action, diagram_type: targetDiagramType });

      setProgressMessage('');

      // Post-injection quality check: hand the applied model to the
      // orchestrator so it can run the backend validator and, when needed,
      // ask the agent to repair its own output (validate-and-repair loop).
      if (onModelApplied && appliedModel) {
        try {
          onModelApplied({
            action: command.action,
            diagramType: targetDiagramType,
            diagramId: createdTab?.diagram.id ?? targetDiagramId,
            model: appliedModel,
          });
        } catch (hookError) {
          console.warn('[useModelInjection] onModelApplied hook failed:', hookError);
        }
      }

      const injectionTiming = stopTimer('injection');
      const totalTiming = stopTimer('total');

      const injMsg = toKitMessage('assistant', infoMessage + guiEditNote, {
        injectionType: command.action,
      });
      setMessages((prev) => [...prev, injMsg]);
      const diagramType = command.diagramType || currentDiagramTypeRef.current;
      attachMetaFromPayload(
        injMsg.id,
        command as unknown as Record<string, unknown>,
        'injection',
        i18n.t('assistant.appliedTo', { diagram: i18n.t(`diagramTypes.${diagramType}`) }),
      );
      const isInGuiEditor = targetDiagramType === 'GUINoCodeDiagram' && !createdTab && !appliedModel;
      const change = guiEdit ?? (createdTab ? { model: null, base: appliedModel ?? createdTab.diagram.model }
        : { model: modelBefore, base: appliedModel ?? currentModelRef.current });
      const project = currentProjectRef.current;
      const changedDiagram: ProjectDiagram | undefined = createdTab?.diagram ??
        (project ? getActiveDiagram(project, targetDiagramType as SupportedDiagramType) : undefined);
      if (changedDiagram && (guiEdit || !isInGuiEditor)) {
        rememberEdit({
          ...structuredClone(change), projectId: project?.id, diagramType: targetDiagramType, diagramId: changedDiagram.id,
          title: changedDiagram.title, turnId: command.turnId, messageId: injMsg.id, said: infoMessage,
        });
      }

      // Show timing summary after injection
      if (injectionTiming || totalTiming) {
        const timingText = [injectionTiming, totalTiming].filter(Boolean).join(' \u00b7 ');
        setMessages((prev) => [...prev, toKitMessage('assistant', timingText, { isProgress: true })]);
      }
    } catch (error) {
      setProgressMessage('');
      track('assistant_model_apply_failed', {
        action: command.action,
        diagram_type: command.diagramType,
        ...errorProperties(error),
      });
      const errorMessage = sanitizeForDisplay(error instanceof Error ? error.message : 'Unknown error');
      reportError(`Could not apply assistant update: ${errorMessage}`, { error });
      let reported = false;
      try {
        reported =
          onModelApplyFailed?.({ action: command.action, diagramType: command.diagramType, turnId: command.turnId }) ===
          true;
      } catch (hookError) {
        console.warn('[useModelInjection] onModelApplyFailed hook failed:', hookError);
      }
      if (reported) return;
      // Rephrasing cannot help with a read-only diagram, or one that was closed or left.
      const advice =
        error instanceof ReadOnlyDiagramError || error instanceof TargetDiagramLeftError
          ? ''
          : ' Try rephrasing your request.';
      const errMsg = toKitMessage(
        'assistant',
        `I wasn't able to apply that change \u2014 ${errorMessage.replace(/\.+$/, '')}.${advice}`,
        { isError: true },
      );
      setMessages((prev) => [...prev, errMsg]);
      attachMetaFromPayload(errMsg.id, {}, 'error', 'Update failed');
    }
  };

  /* ---- undo ---- */

  /** What an undo did in one diagram: names what the user changed since and kept. */
  type Undone = { ok: boolean; isChanged: boolean; kept: string[] };
  const NOT_DONE: Undone = { ok: false, isChanged: false, kept: [] };

  /** Undo one edit of the pages; the page editor merges and asks. */
  const undoGuiEdit = async (edit: AssistantEdit): Promise<Undone> => {
    if (!(await waitForGuiEditor())) return NOT_DONE;
    const result = await loadIntoGuiEditor({ model: edit.model, base: edit.base as GrapesJSProjectData, source: 'user' });
    return { ok: result.ok, isChanged: Boolean(result.undo), kept: result.keptPages ?? [] };
  };

  /** Undo one edit of any other diagram, keeping what the user did since; where both changed the same, the user decides. */
  const undoModelEdit = async (edit: AssistantEdit): Promise<Undone> => {
    await untilVersionsPicked();
    const live = currentModelRef.current;
    const title = edit.title ?? edit.diagramType;
    let undone = undoMerge(edit.model, edit.base, live, { title });
    let kept: string[] = [];
    if (undone.clashes.length > 0) {
      const pages = undone.clashes.join(', ');
      const replace = await globalConfirm({
        title: i18n.t('assistant.guiEdit.undoClashTitle', { pages }),
        description: i18n.t('assistant.guiEdit.undoClashDescription', { pages }),
        confirmLabel: i18n.t('assistant.guiEdit.undoClashReplace'),
        cancelLabel: i18n.t('assistant.guiEdit.undoClashKeep'),
      });
      // The question about the versions took the place of this one: start again from the version that stays.
      if (isAskedAbout()) return undoModelEdit(edit);
      if (!replace) {
        kept = undone.clashes;
        undone = undoMerge(edit.model, edit.base, live, { title, keep: true });
      }
    }
    const diagramType = edit.diagramType as SupportedDiagramType;
    // A tab the edit created goes with it, unless something of the user is in it.
    if (edit.model === null && kept.length === 0 && !(undone.model as { nodes?: unknown[] } | undefined)?.nodes?.length) {
      const index = findDiagramIndexById(edit.diagramType, edit.diagramId);
      await dispatch(removeDiagramThunk({ diagramType, index })).unwrap();
      return { ok: true, isChanged: true, kept };
    }
    if (sameGuiPart(undone.model, live)) return { ok: true, isChanged: false, kept };
    // Saving an agent without components keeps the stored ones: say that there are none.
    const model: any = edit.diagramType === 'AgentDiagram'
      ? { components: {}, ...(undone.model as object) }
      : withCanvasMultiplicities(undone.model);
    // The user takes the edit back: the reverting change is the user's and answers no request.
    await dispatch(updateDiagramModelThunk({ model, traceSource: 'user', undoesAssistantEdit: true })).unwrap();
    const shown = isUmlDiagramType(edit.diagramType) ? editorRef.current : null;
    if (typeof shown?.applyModel === 'function' && diagramShownBy(shown) === edit.diagramId) applyModelToEditor(shown, model);
    else dispatch(bumpEditorRevision());
    return { ok: true, isChanged: true, kept };
  };

  /** Undo the edits of one request (the newest first) and say, per diagram, what became of them. */
  const undoEdits = async (edits: AssistantEdit[], note = '') => {
    // Undone before the user has picked a version, the diagram would lose the one on the canvas.
    await untilVersionsPicked();
    const parts: string[] = [];
    for (const diagramId of new Set(edits.map((edit) => edit.diagramId))) {
      const own = edits.filter((edit) => edit.diagramId === diagramId);
      const { diagramType, title } = own[0];
      const kept = new Set<string>();
      let isChanged = false;
      let isDone = true;
      const isThere = findDiagramIndexById(diagramType, diagramId) >= 0;
      if (!isThere) own.forEach(forgetEdit);
      else isDone = await ensureTargetDiagramReady(diagramType, diagramId);
      for (const edit of isThere ? own : []) {
        if (!isDone) break;
        const isPages = diagramType === 'GUINoCodeDiagram' && edit.model !== null;
        const result = await (isPages ? undoGuiEdit(edit) : undoModelEdit(edit)).catch((error): Undone => {
          console.error('[useModelInjection] Undo failed:', error);
          return NOT_DONE;
        });
        isDone = result.ok;
        isChanged ||= result.isChanged;
        result.kept.forEach((name) => kept.add(name));
        // What was left as it is can still be undone later.
        if (result.ok && result.kept.length === 0) forgetEdit(edit);
      }
      const outcome = !isDone ? 'failed' : kept.size ? (isChanged ? 'part' : 'kept') : isChanged ? 'done' : 'gone';
      const said = own.map((edit) => (edit.said ?? '').split('\n\n')[0].trim()).filter(Boolean).reverse();
      parts.push([
        i18n.t(`assistant.undo.${outcome}`, { diagram: `**${title || i18n.t(`diagramTypes.${diagramType}`)}**`, names: [...kept].join(', ') }),
        ...said.map((text) => text.split('\n').map((line) => `> ${line}`).join('\n')),
      ].join('\n\n'));
    }
    setMessages((prev) => [...prev, toKitMessage('assistant', [...parts, note].filter(Boolean).join('\n\n'))]);
  };

  const handleUndoLast = async ({ isGenerating = false } = {}) => {
    const edits = lastRequestEdits(currentProjectRef.current?.id);
    if (!edits.length) {
      setMessages((prev) => [...prev, toKitMessage('assistant', i18n.t('assistant.undo.nothing'))]);
      return;
    }
    const isCodeNewer = isCodeNewerThanEdits();
    if (isCodeNewer) {
      const change = edits.map((edit) => (edit.said ?? edit.title ?? '').split('\n\n')[0].replace(/\*\*/g, '')).reverse().join(' ');
      const isWanted = await globalConfirm({
        title: i18n.t('assistant.undo.codeTitle'),
        description: i18n.t('assistant.undo.codeDescription', { change }),
        confirmLabel: i18n.t('assistant.undo.codeConfirm'),
        cancelLabel: i18n.t('assistant.guiEdit.undoClashKeep'),
      });
      if (!isWanted) {
        setMessages((prev) => [...prev, toKitMessage('assistant', i18n.t('assistant.undo.codeKept'))]);
        return;
      }
    }
    await undoEdits(edits, isGenerating ? i18n.t('assistant.undo.generating') : isCodeNewer ? i18n.t('assistant.undo.codeStays') : '');
  };

  const handleUndoGui = async () => {
    const project = currentProjectRef.current;
    const pages = project && getActiveDiagram(project, 'GUINoCodeDiagram');
    const edits = pages ? lastRequestEdits(project.id, pages.id) : [];
    if (edits.length) await undoEdits(edits);
  };

  return {
    handleInjection,
    handleUndoLast,
    handleUndoGui,
    ensureTargetDiagramReady,
  };
}
