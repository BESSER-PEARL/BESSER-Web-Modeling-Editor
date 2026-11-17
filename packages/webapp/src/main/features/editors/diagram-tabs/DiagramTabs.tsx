import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { diagramBridge } from '@besser/wme';
import {
  Plus,
  X,
  FileText,
  Info,
  Link2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Wand2,
  ClipboardList,
  Sparkles,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import { globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import {
  generateObjectDiagram,
  isSemanticSearchRunning,
  semanticSearchErrorMessage,
  showSemanticSearchResult,
} from '../../../shared/services/validation/semanticCheck';
import {
  ProjectDiagram,
  MAX_DIAGRAMS_PER_TYPE,
  SupportedDiagramType,
  isUMLModel,
  isV3UMLModel,
  isGrapesJSProjectData,
  isQuantumCircuitData,
} from '../../../shared/types/project';
import { migrateUMLModelV3ToV4 } from '../../../shared/services/storage/migrate-uml-v3-to-v4';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { QualityCheckState } from '../../../shared/types/quality-check';
import {
  addDiagramThunk,
  removeDiagramThunk,
  renameDiagramThunk,
  switchDiagramIndexThunk,
  updateDiagramModelThunk,
  updateDiagramReferencesThunk,
  bumpEditorRevision,
  selectActiveDiagramIndex,
  selectDiagramsForActiveType,
  selectActiveDiagramType,
  selectClassDiagrams,
  selectProject,
} from '../../../app/store/workspaceSlice';
import { BesserEditorContext } from '../uml/besser-editor-context';
import { scaffoldObjectsFromClasses } from './scaffoldObjectsFromClasses';
import { UserProfileFormPanel } from '../user-profile-form/UserProfileFormPanel';
import { DiagramLineageBanner } from './DiagramLineageBanner';

interface DiagramTabsProps {
  onRequestTabSwitch?: (index: number) => Promise<boolean> | boolean;
  userModelValidationStatusById?: Record<string, QualityCheckState>;
}

/* Info icon next to reference labels; the shared Tooltip portals out of the editor's stacking context. */
const InfoTooltip: React.FC<{ text: string }> = ({ text }) => (
  <TooltipProvider delayDuration={200}>
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help" tabIndex={0} aria-label={text}>
          <Info className="size-3 text-muted-foreground" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="w-56 leading-snug">
        {text}
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

/* ------------------------------------------------------------------ */
/*  Helper: detect whether a diagram's model is essentially empty      */
/* ------------------------------------------------------------------ */
const isDiagramEmpty = (diagram: ProjectDiagram | undefined): boolean => {
  if (!diagram?.model) return true;
  if (isUMLModel(diagram.model)) {
    const nodeCount = Array.isArray(diagram.model.nodes) ? diagram.model.nodes.length : 0;
    const edgeCount = Array.isArray(diagram.model.edges) ? diagram.model.edges.length : 0;
    return nodeCount === 0 && edgeCount === 0;
  }
  if (isGrapesJSProjectData(diagram.model)) {
    const pages = diagram.model.pages ?? [];
    if (pages.length === 0) return true;
    // A default empty GUI diagram has one page with a wrapper whose components array is empty.
    // Check whether any page has meaningful (non-empty) content inside its frames.
    const hasContent = pages.some((page: any) => {
      const frames: any[] = Array.isArray(page.frames) ? page.frames : [];
      return frames.some((frame: any) => {
        const comps: any[] = frame?.component?.components ?? [];
        return comps.length > 0;
      });
    });
    return !hasContent;
  }
  if (isQuantumCircuitData(diagram.model)) {
    const cols = diagram.model.cols ?? [];
    return cols.length === 0;
  }
  return false;
};

export const DiagramTabs: React.FC<DiagramTabsProps> = ({ onRequestTabSwitch, userModelValidationStatusById }) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const diagrams = useAppSelector(selectDiagramsForActiveType);
  const currentIndex = useAppSelector(selectActiveDiagramIndex);
  const currentDiagramType = useAppSelector(selectActiveDiagramType);
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [profileFormOpen, setProfileFormOpen] = useState(false);

  const isUserDiagram = currentDiagramType === 'UserDiagram';

  // --- Cross-diagram references ---
  const needsClassRef = currentDiagramType === 'ObjectDiagram' || currentDiagramType === 'GUINoCodeDiagram';
  // Agent diagrams are referenced per-component inside the GUI editor (drag & drop),
  // not as a single diagram-level reference, so no dropdown is needed here.

  const classDiagrams = useAppSelector(selectClassDiagrams);
  const activeClassIndex = useAppSelector(selectProject)?.currentDiagramIndices?.ClassDiagram ?? 0;
  // Same fallback as getReferencedDiagram: the stored reference, else the active class diagram.
  const activeClassDiagramId = classDiagrams[Math.min(activeClassIndex, classDiagrams.length - 1)]?.id ?? '';

  // Read the active diagram's persisted references (ID-based)
  // Clamp the index to prevent out-of-bounds access when diagrams array
  // shrinks (e.g. after deletion) before Redux state catches up.
  const safeIndex = diagrams.length > 0 ? Math.min(currentIndex, diagrams.length - 1) : 0;
  const activeDiagram = diagrams[safeIndex];
  const [classRefId, setClassRefId] = useState<string>(
    () => activeDiagram?.references?.ClassDiagram ?? activeClassDiagramId,
  );

  // When the active diagram tab changes or its references update, restore persisted references
  useEffect(() => {
    setClassRefId(activeDiagram?.references?.ClassDiagram ?? activeClassDiagramId);
  }, [activeDiagram?.id, activeDiagram?.references?.ClassDiagram, activeClassDiagramId]);

  // Sync the bridge when ClassDiagram reference changes (ObjectDiagram needs it)
  const prevClassRefIdRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (!needsClassRef || classDiagrams.length === 0 || !classRefId) return;
    const refDiagram = classDiagrams.find((d) => d.id === classRefId);
    const refModel = refDiagram?.model;

    if (currentDiagramType === 'ObjectDiagram') {
      if (isUMLModel(refModel)) {
        diagramBridge.setClassDiagramData(refModel);
        if (prevClassRefIdRef.current !== null && prevClassRefIdRef.current !== classRefId) {
          dispatch(bumpEditorRevision());
        }
        prevClassRefIdRef.current = classRefId;
      }
    }
    // For GUI: no bridge side-effect needed — diagram-helpers reads per-diagram references
  }, [needsClassRef, currentDiagramType, classRefId, classDiagrams, dispatch]);

  const handleClassRefChange = useCallback(
    (newId: string) => {
      setClassRefId(newId);
      dispatch(
        updateDiagramReferencesThunk({
          diagramType: currentDiagramType,
          diagramIndex: safeIndex,
          references: { ClassDiagram: newId },
        }),
      );
    },
    [dispatch, currentDiagramType, safeIndex],
  );

  const { editor: besserEditor } = useContext(BesserEditorContext);

  const handleGenerateObjectsFromClasses = useCallback(async () => {
    if (currentDiagramType !== 'ObjectDiagram') return;
    if (!besserEditor || !besserEditor.model) {
      reportError(t('editors.diagramTabs.editorNotReady'));
      return;
    }
    const refDiagram = classDiagrams.find((d) => d.id === classRefId);
    const refModel = refDiagram?.model;
    if (!isUMLModel(refModel)) {
      reportError(t('editors.diagramTabs.pickClassRefFirst'));
      return;
    }
    const classCount = (refModel.nodes ?? []).filter((n: any) => n?.type === 'class' || n?.type === 'Class').length;
    if (classCount === 0) {
      toast.warning(t('editors.diagramTabs.noClassesToInstantiate'));
      return;
    }

    const {
      model: nextModel,
      created,
      skipped,
      links,
    } = scaffoldObjectsFromClasses({
      classModel: refModel,
      objectModel: besserEditor.model,
    });

    // Push to redux first so a refresh / undo stack snapshot reflects the
    // generated objects, then propagate to the BESSER WME editor canvas.
    try {
      await dispatch(updateDiagramModelThunk({ model: nextModel as any })).unwrap();
      await besserEditor.nextRender;
      // One undoable step (the `model` setter is a load that wipes undo history).
      const generated = { ...nextModel } as any;
      if (typeof besserEditor.applyModel === 'function') besserEditor.applyModel(generated);
      else besserEditor.model = generated;
      await besserEditor.nextRender;
    } catch (error) {
      console.error('[DiagramTabs] generating objects from classes failed', error);
      trackFailure('editor_action_failed', error, {
        editor: 'uml',
        action: 'objects_from_classes',
        reason: 'exception',
      });
      return;
    }

    const linksFragment = links > 0 ? t('editors.diagramTabs.linksFragment', { count: links }) : '';
    if (created === 0 && links === 0 && skipped > 0) {
      toast.info(t('editors.diagramTabs.allClassesHaveInstance', { count: skipped }));
    } else if (skipped > 0) {
      toast.success(t('editors.diagramTabs.generatedWithSkipped', { count: created, links: linksFragment, skipped }));
    } else {
      toast.success(t('editors.diagramTabs.generatedFromClassDiagram', { count: created, links: linksFragment }));
    }
    track('object_diagram_generated_from_class', { created, skipped, links });
  }, [besserEditor, classDiagrams, classRefId, currentDiagramType, dispatch, t]);

  // The semantic generation in progress, aborted when the user leaves its object diagram or picks
  // another class diagram for it: its result is an instance of one class diagram, for one object
  // diagram, and would otherwise replace whichever diagram is active when the search ends.
  const generationRef = useRef<AbortController | null>(null);
  useEffect(() => () => generationRef.current?.abort(), [activeDiagram?.id, classRefId]);

  // Replaces the object diagram with an instance of the referenced class diagram that satisfies
  // its OCL constraints, searched for by the backend's semantic check.
  const handleGenerateFromConstraints = useCallback(async () => {
    if (currentDiagramType !== 'ObjectDiagram') return;
    if (isSemanticSearchRunning()) {
      toast.info(t('validation.semantic.alreadyRunning'));
      return;
    }
    if (!besserEditor || !besserEditor.model) {
      reportError(t('editors.diagramTabs.editorNotReady'));
      return;
    }
    const refDiagram = classDiagrams.find((d) => d.id === classRefId);
    const refModel = refDiagram?.model;
    if (!refDiagram || !isUMLModel(refModel)) {
      reportError(t('editors.diagramTabs.pickClassRefFirst'));
      return;
    }
    const currentModel = besserEditor.model;
    const hasContent = (currentModel.nodes ?? []).length > 0 || (currentModel.edges ?? []).length > 0;
    if (hasContent) {
      const confirmed = await globalConfirm({
        title: t('editors.diagramTabs.replaceConfirmTitle'),
        description: t('editors.diagramTabs.replaceConfirmDescription'),
        confirmLabel: t('editors.diagramTabs.replaceConfirmAction'),
        variant: 'danger',
      });
      if (!confirmed) return;
    }

    const generation = new AbortController();
    generationRef.current = generation;
    const toastId = toast.loading(t('editors.diagramTabs.searchingInstance'));
    try {
      const result = await generateObjectDiagram(
        refDiagram.title,
        refModel,
        (event) => {
          toast.update(toastId, { render: event.message });
        },
        generation.signal,
      );
      toast.dismiss(toastId);
      if (generation.signal.aborted) {
        toast.info(t('editors.diagramTabs.generationDiscarded'));
        return;
      }
      if (!result.isValid) {
        showSemanticSearchResult(result);
        return;
      }
      // The backend may still answer with a v3 (`elements`/`relationships`) object diagram.
      const nextModel = isV3UMLModel(result.object_model)
        ? migrateUMLModelV3ToV4(result.object_model, 'ObjectDiagram')
        : result.object_model;
      if (!isUMLModel(nextModel)) {
        reportError(t('editors.diagramTabs.payloadMissing'));
        return;
      }

      await dispatch(updateDiagramModelThunk({ model: nextModel as any })).unwrap();
      await besserEditor.nextRender;
      // One undoable step (the `model` setter is a load that wipes undo history).
      const generated = { ...nextModel } as any;
      if (typeof besserEditor.applyModel === 'function') besserEditor.applyModel(generated);
      else besserEditor.model = generated;
      await besserEditor.nextRender;

      showSemanticSearchResult(result);
      track('object_diagram_generated_from_constraints', {
        elements: (nextModel.nodes ?? []).length,
        relationships: (nextModel.edges ?? []).length,
      });
    } catch (error) {
      // Leaving the diagram aborts the stream, which then ends as an error
      if (generation.signal.aborted) {
        toast.dismiss(toastId);
        toast.info(t('editors.diagramTabs.generationDiscarded'));
        return;
      }
      reportError(semanticSearchErrorMessage(error), {
        error,
        updateToast: toastId,
        isLoading: false,
        autoClose: 5000,
      });
    } finally {
      if (generationRef.current === generation) generationRef.current = null;
    }
  }, [besserEditor, classDiagrams, classRefId, currentDiagramType, dispatch, t]);

  const showTabs = diagrams.length > 0;
  const [refsCollapsed, setRefsCollapsed] = useState(false);

  // --- Reference status helpers ---
  const classRefDiagram = useMemo(() => classDiagrams.find((d) => d.id === classRefId), [classDiagrams, classRefId]);

  const classRefBroken = needsClassRef && classRefId !== '' && !classRefDiagram;
  const classRefEmpty = needsClassRef && !!classRefDiagram && isDiagramEmpty(classRefDiagram);

  // Tooltip descriptions per diagram type
  const classRefTooltip =
    currentDiagramType === 'ObjectDiagram'
      ? t('editors.diagramTabs.classRefTooltipObject')
      : t('editors.diagramTabs.classRefTooltipGui');

  const handleSwitchTab = useCallback(
    async (index: number) => {
      if (index === safeIndex) {
        return;
      }

      if (onRequestTabSwitch) {
        const canSwitch = await onRequestTabSwitch(index);
        if (!canSwitch) {
          return;
        }
      }

      dispatch(switchDiagramIndexThunk({ diagramType: currentDiagramType, index }));
    },
    [dispatch, currentDiagramType, safeIndex, onRequestTabSwitch],
  );

  const handleAddDiagram = useCallback(async () => {
    if (diagrams.length >= MAX_DIAGRAMS_PER_TYPE) {
      toast.warning(t('editors.diagramTabs.maxDiagrams', { count: MAX_DIAGRAMS_PER_TYPE }));
      track('diagram_create_failed', { type: currentDiagramType, reason: 'limit_reached' });
      return;
    }
    try {
      await dispatch(addDiagramThunk({ diagramType: currentDiagramType })).unwrap();
      track('diagram_created', { type: currentDiagramType });
    } catch (error) {
      trackFailure('diagram_create_failed', error, { type: currentDiagramType, reason: 'exception' });
    }
  }, [dispatch, currentDiagramType, diagrams.length]);

  // Removing a tab deletes the diagram from the project, so confirm first.
  const handleRemoveDiagram = useCallback(
    async (e: React.MouseEvent, index: number) => {
      e.stopPropagation();
      if (diagrams.length <= 1) {
        return;
      }
      const confirmed = await globalConfirm({
        title: t('editors.diagramTabs.deleteConfirmTitle'),
        description: t('editors.diagramTabs.deleteConfirmDescription', { title: diagrams[index]?.title ?? '' }),
        confirmLabel: t('editors.diagramTabs.deleteConfirmAction'),
        variant: 'danger',
      });
      if (!confirmed) {
        return;
      }
      try {
        await dispatch(removeDiagramThunk({ diagramType: currentDiagramType, index })).unwrap();
        track('diagram_deleted', { type: currentDiagramType, remaining: diagrams.length - 1 });
      } catch (error) {
        trackFailure('editor_action_failed', error, { editor: 'uml', action: 'diagram_deleted', reason: 'exception' });
      }
    },
    [dispatch, currentDiagramType, diagrams, t],
  );

  const handleStartRename = useCallback(
    (index: number) => {
      setRenamingIndex(index);
      setRenameValue(diagrams[index]?.title ?? '');
    },
    [diagrams],
  );

  const handleFinishRename = useCallback(() => {
    if (renamingIndex === null) return;
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== diagrams[renamingIndex]?.title) {
      dispatch(renameDiagramThunk({ diagramType: currentDiagramType, index: renamingIndex, newTitle: trimmed }))
        .unwrap()
        .then(
          () => track('diagram_renamed', { type: currentDiagramType }),
          (error: unknown) => trackFailure('diagram_rename_failed', error, { type: currentDiagramType }),
        );
    }
    setRenamingIndex(null);
  }, [dispatch, currentDiagramType, renamingIndex, renameValue, diagrams]);

  const tabRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Deferred so the rename input has unmounted first; focusing the tab while it is
  // still mounted would blur it and run handleFinishRename a second time.
  const focusTabLater = useCallback((index: number) => {
    requestAnimationFrame(() => tabRefs.current[index]?.focus());
  }, []);

  const handleRenameKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (renamingIndex === null) return;
      if (e.key === 'Enter') {
        handleFinishRename();
        focusTabLater(renamingIndex);
      }
      if (e.key === 'Escape') {
        setRenamingIndex(null);
        focusTabLater(renamingIndex);
      }
    },
    [handleFinishRename, focusTabLater, renamingIndex],
  );

  const handleTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, index: number) => {
      // Ignore keys bubbling up from the rename input or the delete button.
      if (e.target !== e.currentTarget) return;
      const last = diagrams.length - 1;
      let target: number | null = null;
      switch (e.key) {
        case 'ArrowRight':
          target = index === last ? 0 : index + 1;
          break;
        case 'ArrowLeft':
          target = index === 0 ? last : index - 1;
          break;
        case 'Home':
          target = 0;
          break;
        case 'End':
          target = last;
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          void handleSwitchTab(index);
          return;
        case 'F2':
          e.preventDefault();
          handleStartRename(index);
          return;
        default:
          return;
      }
      e.preventDefault();
      tabRefs.current[target]?.focus();
      void handleSwitchTab(target);
    },
    [diagrams.length, handleSwitchTab, handleStartRename],
  );

  if (!showTabs) return null;

  const hasReferences = needsClassRef;

  const selectClasses =
    'h-7 w-auto min-w-[140px] gap-2 rounded-md border-border bg-card px-2 text-xs font-medium text-foreground shadow-xs transition-colors duration-150 hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1';

  return (
    <div className="relative overflow-visible border-b border-brand/12 bg-card/80 backdrop-blur-xs">
      {/* Top row: tabs */}
      <div className="flex items-center gap-0 px-1">
        <div className="flex min-w-0 items-end gap-px pl-1">
          <div
            role="tablist"
            aria-label={t('editors.diagramTabs.tablistLabel')}
            className="flex min-w-0 items-end gap-px overflow-x-auto py-1"
          >
            {diagrams.map((diagram: ProjectDiagram, index: number) => {
              const isActive = index === safeIndex;
              const isRenaming = renamingIndex === index;
              const userValidationStatus =
                currentDiagramType === 'UserDiagram'
                  ? (userModelValidationStatusById?.[diagram.id] ?? 'not_validated')
                  : undefined;

              const validationBadge =
                userValidationStatus === 'valid'
                  ? { label: t('editors.diagramTabs.validationValidated'), className: 'bg-emerald-500' }
                  : userValidationStatus === 'errors'
                    ? { label: t('editors.diagramTabs.validationIssues'), className: 'bg-red-500' }
                    : userValidationStatus === 'stale'
                      ? { label: t('editors.diagramTabs.validationNeedsValidation'), className: 'bg-amber-500' }
                      : { label: t('editors.diagramTabs.validationNotValidated'), className: 'bg-slate-400' };

              return (
                <div
                  key={diagram.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  role="tab"
                  tabIndex={isActive ? 0 : -1}
                  aria-selected={isActive}
                  aria-label={t('editors.diagramTabs.diagramTabLabel', { title: diagram.title })}
                  className={[
                    'group relative flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40',
                    isActive
                      ? 'rounded-b-none border-b-2 border-brand bg-card text-brand-dark shadow-elevation-1 ring-1 ring-brand/10'
                      : 'text-muted-foreground hover:bg-brand/4 hover:text-foreground',
                  ].join(' ')}
                  onClick={() => {
                    void handleSwitchTab(index);
                  }}
                  onDoubleClick={() => handleStartRename(index)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {isRenaming ? (
                    <Input
                      className="h-5 w-auto min-w-24 rounded-sm border-input bg-card px-1.5 py-0 text-xs shadow-inner focus-visible:ring-1 focus-visible:ring-ring"
                      value={renameValue}
                      size={Math.max(renameValue.length + 1, 12)}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={handleFinishRename}
                      onKeyDown={handleRenameKeyDown}
                      autoFocus
                      aria-label={t('editors.diagramTabs.renameDiagram')}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <>
                      <FileText className={`size-3 shrink-0 ${isActive ? 'text-brand' : 'text-muted-foreground'}`} />
                      <span className="max-w-[140px] truncate">{diagram.title}</span>
                      {currentDiagramType === 'UserDiagram' && (
                        <span
                          className={`size-2 rounded-full ${validationBadge.className}`}
                          title={validationBadge.label}
                          aria-label={t('editors.diagramTabs.validationStatusLabel', { status: validationBadge.label })}
                        />
                      )}
                    </>
                  )}

                  {diagrams.length > 1 && !isRenaming && (
                    <button
                      className={[
                        'ml-0.5 rounded-sm p-0.5 transition-colors',
                        isActive
                          ? 'text-muted-foreground hover:bg-muted hover:text-destructive'
                          : 'invisible text-muted-foreground hover:bg-muted hover:text-destructive focus-visible:visible group-hover:visible group-focus-within:visible',
                      ].join(' ')}
                      onClick={(e) => void handleRemoveDiagram(e, index)}
                      aria-label={t('editors.diagramTabs.closeTabLabel', { title: diagram.title })}
                      title={t('editors.diagramTabs.closeTab')}
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Add button */}
          {diagrams.length < MAX_DIAGRAMS_PER_TYPE && (
            <button
              className="my-1 ml-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-brand/6 hover:text-brand"
              onClick={handleAddDiagram}
              aria-label={t('editors.diagramTabs.addNewDiagram')}
              title={t('editors.diagramTabs.addNewDiagram')}
            >
              <Plus className="size-3.5" />
            </button>
          )}
        </div>

        {/* Open the forms-based User Profile editor (UserDiagram only) */}
        {isUserDiagram && (
          <button
            className={[
              'ml-auto mr-1.5 flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors',
              profileFormOpen
                ? 'bg-brand-dark text-brand-foreground hover:bg-brand-dark/90'
                : 'bg-brand text-brand-foreground hover:bg-brand-dark',
            ].join(' ')}
            onClick={() => setProfileFormOpen((prev) => !prev)}
            aria-pressed={profileFormOpen}
            title={profileFormOpen ? t('editors.diagramTabs.closeFormTitle') : t('editors.diagramTabs.editAsFormTitle')}
          >
            <ClipboardList className="size-3.5" />
            <span>{profileFormOpen ? t('editors.diagramTabs.closeForm') : t('editors.diagramTabs.editAsForm')}</span>
          </button>
        )}

        {/* Collapse toggle for references (inline in tab bar, right-aligned) */}
        {hasReferences && (
          <button
            className="ml-auto mr-1 flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => setRefsCollapsed((prev) => !prev)}
            aria-label={
              refsCollapsed
                ? t('editors.diagramTabs.expandLinkedDiagrams')
                : t('editors.diagramTabs.collapseLinkedDiagrams')
            }
            aria-expanded={!refsCollapsed}
            title={
              refsCollapsed ? t('editors.diagramTabs.showLinkedDiagrams') : t('editors.diagramTabs.hideLinkedDiagrams')
            }
          >
            <Link2 className="size-3" />
            <span className="hidden sm:inline">{t('editors.diagramTabs.linkedDiagrams')}</span>
            {refsCollapsed ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
          </button>
        )}
      </div>

      <DiagramLineageBanner activeDiagram={activeDiagram} />

      {/* Linked Diagrams reference section (below tabs) */}
      {hasReferences && !refsCollapsed && (
        <div className="overflow-visible border-t border-border/40 bg-muted/30 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-4">
            {/* Section header */}
            <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Link2 className="size-3" aria-hidden="true" />
              {t('editors.diagramTabs.references')}
            </span>

            {/* ClassDiagram reference */}
            {needsClassRef && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="ref-class-diagram"
                  className="whitespace-nowrap text-xs font-medium text-muted-foreground"
                >
                  {t('editors.diagramTabs.classDiagram')}
                </label>
                <InfoTooltip text={classRefTooltip} />

                {classDiagrams.length > 0 ? (
                  <>
                    <Select value={classRefBroken ? '' : classRefId} onValueChange={handleClassRefChange}>
                      <SelectTrigger id="ref-class-diagram" className={selectClasses} aria-label={classRefTooltip}>
                        <SelectValue placeholder={t('editors.diagramTabs.referenceBroken')} />
                      </SelectTrigger>
                      <SelectContent>
                        {classDiagrams.map((cd) => (
                          <SelectItem key={cd.id} value={cd.id} className="text-xs">
                            {cd.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {classRefBroken && (
                      <span
                        role="img"
                        aria-label={t('editors.diagramTabs.referenceDeleted')}
                        title={t('editors.diagramTabs.referenceDeleted')}
                      >
                        <AlertTriangle aria-hidden="true" className="size-3.5 text-amber-500 dark:text-amber-400" />
                      </span>
                    )}
                    {!classRefBroken && classRefEmpty && (
                      <span
                        role="img"
                        aria-label={t('editors.diagramTabs.referenceEmpty')}
                        title={t('editors.diagramTabs.referenceEmpty')}
                      >
                        <AlertTriangle aria-hidden="true" className="size-3 text-muted-foreground" />
                      </span>
                    )}
                    {currentDiagramType === 'ObjectDiagram' && !classRefBroken && !classRefEmpty && (
                      <>
                        <button
                          type="button"
                          className="ml-1 inline-flex items-center gap-1 rounded-md border border-brand/15 bg-card px-2 py-0.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-brand/30 hover:bg-brand/4 focus:outline-hidden focus:ring-1 focus:ring-brand/20"
                          onClick={() => void handleGenerateObjectsFromClasses()}
                          title={t('editors.diagramTabs.generateObjectsTooltip')}
                        >
                          <Wand2 className="size-3" />
                          {t('editors.diagramTabs.generate')}
                        </button>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-md border border-brand/15 bg-card px-2 py-0.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-brand/30 hover:bg-brand/4 focus:outline-hidden focus:ring-1 focus:ring-brand/20"
                          onClick={() => void handleGenerateFromConstraints()}
                          title={t('editors.diagramTabs.generateFromConstraintsTooltip')}
                        >
                          <Sparkles className="size-3" />
                          {t('editors.diagramTabs.generateFromConstraints')}
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <span className="rounded-md border border-dashed border-border bg-muted/30 px-2 py-0.5 text-xs italic text-muted-foreground">
                    {t('editors.diagramTabs.noClassDiagramsAvailable')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {isUserDiagram && (
        <UserProfileFormPanel open={profileFormOpen} onClose={() => setProfileFormOpen(false)} editor={besserEditor} />
      )}
    </div>
  );
};
