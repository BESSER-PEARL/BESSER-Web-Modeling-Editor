import React, { useMemo, useRef, useState } from 'react';
import { UMLDiagramType, UMLModel } from '@besser/wme';
import { toast } from 'react-toastify';
import { reportError } from '../../shared/services/errors/reportError';
import { track, trackFailure } from '../../shared/services/analytics/events';
import { trackProjectCreated } from '../../shared/services/analytics/interfaceChoice';
import { useTranslation, Trans } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Check, Layers, Sparkles, AlertTriangle, FolderTree } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  dialogDisplayTitleClass,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import {
  switchDiagramTypeThunk,
  updateQuantumDiagramThunk,
  addDiagramThunk,
  switchDiagramIndexThunk,
  updateDiagramModelThunk,
  loadProjectThunk,
  selectProject,
  selectActiveDiagramType,
  bumpEditorRevision,
} from '../../app/store/workspaceSlice';
import { MODEL_GENERATORS, recordDiagramUpdate } from '../../shared/traceability/traceStore';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import {
  toSupportedDiagramType,
  getActiveDiagram,
  diagramHasContent,
  SupportedDiagramType,
} from '../../shared/types/project';
import { QuantumCircuitData } from '../../shared/types/project';
import { importProjectFromJson } from '../../shared/services/project-import/projectImport';
import { TemplateFactory } from './create-diagram-from-template-modal/template-factory';
import {
  FULL_PROJECT_DIAGRAM_TYPE,
  SoftwarePatternCategory,
  SoftwarePatternTemplate,
  SoftwarePatternType,
} from './create-diagram-from-template-modal/software-pattern/software-pattern-types';

/** A template's diagram is written by the template library: a model generator, in the project trace. */
const TEMPLATE_SOURCE = { generator: MODEL_GENERATORS.template };

/**
 * Shifts all top-level nodes so their combined bounding box is centered at
 * canvas origin (0, 0). Mirrors the same transform in
 * bpmn-xml-importer.ts::centerOnOrigin so templates load centered in the
 * viewport — the same way imported .bpmn files do.
 *
 * Only root nodes move: React Flow child positions are relative to their
 * parent, so nested nodes (pool lanes, intent rows, …) follow automatically.
 * Absolute edge waypoints (`data.points`) are shifted by the same delta.
 * Anything that is not a v4 model is returned untouched.
 */
function centerModelOnOrigin<T>(model: T): T {
  const m = model as unknown as {
    nodes?: Array<{
      parentId?: string;
      position: { x: number; y: number };
      width?: number;
      height?: number;
      measured?: { width?: number; height?: number };
    }>;
    edges?: Array<{ data?: { points?: Array<{ x: number; y: number }> } }>;
  };
  if (!Array.isArray(m?.nodes) || !Array.isArray(m?.edges)) return model;
  const roots = m.nodes.filter((n) => !n.parentId && n.position);
  if (roots.length === 0) return model;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const n of roots) {
    const width = n.width ?? n.measured?.width ?? 0;
    const height = n.height ?? n.measured?.height ?? 0;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + width);
    maxY = Math.max(maxY, n.position.y + height);
  }
  const dx = -Math.round((minX + maxX) / 2);
  const dy = -Math.round((minY + maxY) / 2);
  if (dx === 0 && dy === 0) return model;
  const nodes = m.nodes.map((n) =>
    n.parentId || !n.position ? n : { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } },
  );
  const edges = m.edges.map((e) =>
    Array.isArray(e.data?.points) && e.data.points.length > 0
      ? { ...e, data: { ...e.data, points: e.data.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) } }
      : e,
  );
  return { ...(model as object), nodes, edges } as T;
}

interface TemplateLibraryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const categoryOrder: SoftwarePatternCategory[] = [
  SoftwarePatternCategory.FULL_PROJECT,
  SoftwarePatternCategory.STRUCTURAL,
  SoftwarePatternCategory.BEHAVIORAL,
  SoftwarePatternCategory.CREATIONAL,
  SoftwarePatternCategory.STATE_MACHINE,
  SoftwarePatternCategory.BPMN,
  SoftwarePatternCategory.AGENT,
  SoftwarePatternCategory.MULTI_AGENT,
  SoftwarePatternCategory.QUANTUM_CIRCUIT,
  SoftwarePatternCategory.NN,
];

const diagramTypeToCategory: Partial<Record<SupportedDiagramType, SoftwarePatternCategory>> = {
  ClassDiagram: SoftwarePatternCategory.STRUCTURAL,
  StateMachineDiagram: SoftwarePatternCategory.STATE_MACHINE,
  AgentDiagram: SoftwarePatternCategory.AGENT,
  BPMN: SoftwarePatternCategory.BPMN,
  QuantumCircuitDiagram: SoftwarePatternCategory.QUANTUM_CIRCUIT,
  NNDiagram: SoftwarePatternCategory.NN,
};

/**
 * For full-project templates, summarize which diagrams are populated so users
 * can tell apart e.g. "class only" from "class + agent + GUI" at a glance.
 */
const summarizeFullProjectDiagrams = (template: SoftwarePatternTemplate, multiDiagramLabel: string): string => {
  const project = (template.diagram as { project?: { diagrams?: Record<string, unknown[]> } })?.project;
  const diagrams = project?.diagrams;
  if (!diagrams) return multiDiagramLabel;
  const labels: string[] = [];
  const order: Array<[string, string]> = [
    ['ClassDiagram', 'Class'],
    ['ObjectDiagram', 'Object'],
    ['StateMachineDiagram', 'State'],
    ['BPMN', 'BPMN'],
    ['AgentDiagram', 'Agent'],
    ['ComponentDiagram', 'Component'],
    ['DeploymentDiagram', 'Deployment'],
    ['UserDiagram', 'User'],
    ['GUINoCodeDiagram', 'GUI'],
    ['QuantumCircuitDiagram', 'Quantum'],
    ['NNDiagram', 'NN'],
  ];
  for (const [key, label] of order) {
    const arr = diagrams[key];
    if (Array.isArray(arr) && arr.length > 0) labels.push(label);
  }
  return labels.length ? labels.join(' · ') : multiDiagramLabel;
};

export const TemplateLibraryDialog: React.FC<TemplateLibraryDialogProps> = ({ open, onOpenChange }) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const activeDiagramType = useAppSelector(selectActiveDiagramType);

  const templates = useMemo(() => {
    return Object.values(SoftwarePatternType).map((pattern) => TemplateFactory.createSoftwarePattern(pattern));
  }, []);

  const categories = useMemo(() => {
    return categoryOrder.filter((category) =>
      templates.some((template) => template.softwarePatternCategory === category),
    );
  }, [templates]);

  const [selectedCategory, setSelectedCategory] = useState<SoftwarePatternCategory>(categories[0]);
  const categoryListRef = useRef<HTMLDivElement>(null);
  const newTabButtonRef = useRef<HTMLButtonElement>(null);

  // When dialog opens, jump to the category matching the active diagram type
  React.useEffect(() => {
    if (open) {
      const match = diagramTypeToCategory[activeDiagramType];
      if (match && categories.includes(match)) {
        setSelectedCategory(match);
      }
    }
  }, [open, activeDiagramType, categories]);
  const templatesInCategory = useMemo(
    () => templates.filter((template) => template.softwarePatternCategory === selectedCategory),
    [templates, selectedCategory],
  );

  const [selectedTemplateType, setSelectedTemplateType] = useState<SoftwarePatternType>(
    templatesInCategory[0]?.type ?? SoftwarePatternType.LIBRARY,
  );

  React.useEffect(() => {
    if (!templatesInCategory.find((template) => template.type === selectedTemplateType)) {
      setSelectedTemplateType(templatesInCategory[0]?.type ?? SoftwarePatternType.LIBRARY);
    }
  }, [templatesInCategory, selectedTemplateType]);

  const selectedTemplate = useMemo<SoftwarePatternTemplate | undefined>(
    () => templates.find((template) => template.type === selectedTemplateType),
    [templates, selectedTemplateType],
  );

  const currentProject = useAppSelector(selectProject);

  const isFullProjectTemplate = selectedTemplate?.diagramType === FULL_PROJECT_DIAGRAM_TYPE;

  const hasExistingModel = useMemo(() => {
    if (!currentProject || !selectedTemplate) return false;
    // Full-project templates always materialize a brand-new project alongside
    // existing ones, so the per-diagram "replace vs new tab" prompt doesn't
    // apply — never trigger it for them.
    if (selectedTemplate.diagramType === FULL_PROJECT_DIAGRAM_TYPE) return false;
    const supportedType = selectedTemplate.diagramType as SupportedDiagramType;
    const existing = getActiveDiagram(currentProject, supportedType);
    return existing ? diagramHasContent(existing) : false;
  }, [currentProject, selectedTemplate]);

  const handleLoadClick = () => {
    if (!selectedTemplate) return;
    if (hasExistingModel) {
      setShowConfirm(true);
    } else {
      doLoadTemplate();
    }
  };

  const doLoadTemplate = async (mode: 'replace' | 'new_tab' = 'replace') => {
    if (!selectedTemplate) return;
    setShowConfirm(false);

    try {
      setIsLoading(true);

      // Full-project templates: materialize a brand-new project from the
      // bundled V2 export envelope, then switch to it. Reuses the same JSON
      // import path the user-facing ``Import Project`` flow uses, so any
      // future schema migrations carry over for free.
      if (selectedTemplate.diagramType === FULL_PROJECT_DIAGRAM_TYPE) {
        const jsonStr = JSON.stringify(selectedTemplate.diagram);
        const file = new File([jsonStr], `${selectedTemplate.type}.json`, { type: 'application/json' });
        const importedProject = await importProjectFromJson(file);
        await dispatch(loadProjectThunk(importedProject.id)).unwrap();
        track('template_used', { mode: 'project', had_model: false });
        trackProjectCreated(importedProject.settings?.preferredInterface ?? 'model', 'template');
        navigate('/');
        toast.success(t('project.templates.toasts.loadedProjectTemplate', { name: selectedTemplate.type }));
        onOpenChange(false);
        return;
      }

      if (!selectedTemplate.isUMLDiagram && selectedTemplate.diagramType === 'QuantumCircuitDiagram') {
        const qType = 'QuantumCircuitDiagram' as const;

        if (mode === 'new_tab' && currentProject) {
          const addResult = await dispatch(
            addDiagramThunk({
              diagramType: qType,
              title: selectedTemplate.type,
              traceSource: TEMPLATE_SOURCE,
            }),
          ).unwrap();

          // Switch to the new tab first, then write the template through the store so
          // memory and storage stay in sync (writing storage directly left the tab blank).
          await dispatch(switchDiagramTypeThunk({ diagramType: 'QuantumCircuitDiagram' }));
          await dispatch(switchDiagramIndexThunk({ diagramType: qType, index: addResult.index }));
          await dispatch(
            updateQuantumDiagramThunk({
              model: selectedTemplate.diagram as QuantumCircuitData,
              traceSource: TEMPLATE_SOURCE,
            }),
          );
        } else {
          await dispatch(
            updateQuantumDiagramThunk({
              model: selectedTemplate.diagram as QuantumCircuitData,
              traceSource: TEMPLATE_SOURCE,
            }),
          );
          await dispatch(switchDiagramTypeThunk({ diagramType: 'QuantumCircuitDiagram' }));
        }

        navigate('/');
      } else {
        const umlType = selectedTemplate.diagramType as UMLDiagramType;
        const supportedType = toSupportedDiagramType(umlType);
        const centeredModel = centerModelOnOrigin(selectedTemplate.diagram as UMLModel);
        const existingDiagram = currentProject ? getActiveDiagram(currentProject, supportedType) : undefined;

        if (currentProject && (mode === 'new_tab' || !existingDiagram)) {
          // Create a new tab (addDiagram auto-suffixes a taken title). Also the path taken
          // when the project has no diagram of this type yet, so there is nothing to replace.
          const addResult = await dispatch(
            addDiagramThunk({
              diagramType: supportedType,
              title: selectedTemplate.type,
              traceSource: TEMPLATE_SOURCE,
            }),
          ).unwrap();

          // Switch to the new tab first, then write the template through the store so
          // memory and storage stay in sync (writing storage directly left the tab blank).
          await dispatch(switchDiagramTypeThunk({ diagramType: umlType }));
          await dispatch(switchDiagramIndexThunk({ diagramType: supportedType, index: addResult.index }));
          await dispatch(updateDiagramModelThunk({ model: centeredModel, traceSource: TEMPLATE_SOURCE }));
        } else if (currentProject && existingDiagram) {
          // Replace the active diagram
          const replaced = {
            ...existingDiagram,
            title: selectedTemplate.type,
            model: centeredModel,
            lastUpdate: new Date().toISOString(),
          };
          if (ProjectStorageRepository.updateDiagram(currentProject.id, supportedType, replaced)) {
            // The template library wrote the diagram, not the user.
            recordDiagramUpdate(
              currentProject,
              supportedType,
              { ...existingDiagram, ...replaced },
              existingDiagram.model,
              centeredModel,
              TEMPLATE_SOURCE,
            );
          }
          await dispatch(switchDiagramTypeThunk({ diagramType: umlType }));
        }

        // Force editor reinit so the viewport resets and centers on the loaded template.
        dispatch(bumpEditorRevision());
        navigate('/');
      }

      track('template_used', { diagram_type: selectedTemplate.diagramType, mode, had_model: hasExistingModel });
      // toast.success(`Loaded template: ${selectedTemplate.type}`);
      onOpenChange(false);
    } catch (error) {
      if (selectedTemplate.diagramType === FULL_PROJECT_DIAGRAM_TYPE) {
        trackFailure('project_creation_failed', error, { via: 'template', reason: 'exception' });
        trackFailure('template_failed', error, {});
      } else {
        trackFailure('template_failed', error, { diagram_type: selectedTemplate.diagramType });
      }
      reportError(
        t('project.templates.toasts.loadFailed', {
          error: error instanceof Error ? error.message : t('project.templates.unknownError'),
        }),
        { error },
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
        onOpenAutoFocus={(event) => {
          // Land focus on the category that will be selected (the one matching the
          // active diagram), not the first in the list, so focus and selection agree.
          const match = diagramTypeToCategory[activeDiagramType];
          const target = match && categories.includes(match) ? match : selectedCategory;
          const button = categoryListRef.current?.querySelector<HTMLButtonElement>(`[data-category="${target}"]`);
          if (button) {
            event.preventDefault();
            button.focus();
          }
        }}
      >
        <DialogHeader className="border-b border-border px-6 pb-4 pt-6">
          <DialogTitle className={cn('flex items-center gap-2', dialogDisplayTitleClass)}>
            <Sparkles className="size-5 text-brand" />
            {t('project.templates.title')}
          </DialogTitle>
          <DialogDescription>{t('project.templates.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:grid md:grid-cols-[220px_1fr] md:grid-rows-[minmax(0,1fr)]">
          {/* Below md the categories become a horizontal chip row so the list keeps the height. */}
          <div
            ref={categoryListRef}
            className="flex shrink-0 gap-2 overflow-x-auto overscroll-x-contain border-b border-border px-4 py-3 md:flex-col md:gap-1 md:overflow-y-auto md:border-b-0 md:border-r md:p-4"
          >
            {categories.map((category) => {
              const isActive = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  data-category={category}
                  aria-pressed={isActive}
                  onClick={() => setSelectedCategory(category)}
                  className={cn(
                    'flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-left text-sm transition-[transform,border-color,background-color,color] duration-200 ease-out active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 md:w-full md:whitespace-normal md:rounded-lg md:py-2',
                    isActive
                      ? 'border-brand/30 bg-brand/10 font-medium text-foreground'
                      : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground md:border-transparent',
                  )}
                >
                  <span className="min-w-0 flex-1 text-left leading-snug">
                    {t(`project.templates.categories.${category}`, { defaultValue: category })}
                  </span>
                  <Badge
                    className={cn(
                      'shrink-0 border-transparent px-2 font-mono text-3xs tabular-nums transition-colors',
                      isActive ? 'bg-brand/15 text-brand' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {templates.filter((template) => template.softwarePatternCategory === category).length}
                  </Badge>
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            <div
              role="radiogroup"
              aria-label={t(`project.templates.categories.${selectedCategory}`, { defaultValue: selectedCategory })}
              className="grid gap-3 md:grid-cols-2"
            >
              {templatesInCategory.map((template, index) => {
                const selected = selectedTemplate?.type === template.type;
                return (
                  <Card
                    key={template.type}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    className={cn(
                      'cursor-pointer border transition-[transform,border-color,background-color,box-shadow] duration-200 ease-out active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70',
                      selected ? 'border-brand/30 bg-brand/5 shadow-xs' : 'hover:border-border hover:bg-accent',
                    )}
                    onClick={() => setSelectedTemplateType(template.type)}
                    onKeyDown={(e) => {
                      // Radiogroup keyboard pattern: Space/Enter select, arrows move + select.
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        setSelectedTemplateType(template.type);
                        return;
                      }
                      const step = (
                        { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>
                      )[e.key];
                      if (!step) return;
                      e.preventDefault();
                      const next = (index + step + templatesInCategory.length) % templatesInCategory.length;
                      setSelectedTemplateType(templatesInCategory[next].type);
                      (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                    }}
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center justify-between text-base">
                        <span>{template.type}</span>
                        {selected && <Check className="size-4 text-brand" />}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        {template.diagramType === FULL_PROJECT_DIAGRAM_TYPE ? (
                          <>
                            <FolderTree className="size-3.5" />
                            <span>
                              {summarizeFullProjectDiagrams(template, t('project.templates.multiDiagramProject'))}
                            </span>
                          </>
                        ) : (
                          <>
                            <Layers className="size-3.5" />
                            <span>
                              {t(`diagramTypes.${template.diagramType}`, {
                                defaultValue: String(template.diagramType).replace('Diagram', ' Diagram'),
                              })}
                            </span>
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button onClick={handleLoadClick} disabled={!selectedTemplate || isLoading}>
            {isLoading ? t('common.loading') : t('project.templates.loadTemplate')}
          </Button>
        </DialogFooter>
      </DialogContent>

      <Dialog open={showConfirm} onOpenChange={setShowConfirm}>
        <DialogContent
          className="sm:max-w-md"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            newTabButtonRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-amber-500" />
              {t('project.templates.confirm.title')}
            </DialogTitle>
            <DialogDescription>
              <Trans
                i18nKey="project.templates.confirm.body"
                values={{
                  type: selectedTemplate
                    ? t(`diagramTypes.${selectedTemplate.diagramType}`, {
                        defaultValue: String(selectedTemplate.diagramType).replace('Diagram', ' Diagram'),
                      })
                    : '',
                }}
                components={{ strong: <strong /> }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            {/* The safe choice (a new tab) is primary and focused; replacing stays a quiet secondary action. */}
            <Button
              variant="ghost"
              onClick={() => doLoadTemplate('replace')}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
            >
              {t('project.templates.confirm.replace')}
            </Button>
            <Button variant="outline" onClick={() => setShowConfirm(false)}>
              {t('common.cancel')}
            </Button>
            <Button ref={newTabButtonRef} onClick={() => doLoadTemplate('new_tab')}>
              <Layers className="size-4" />
              {t('project.templates.confirm.newTab')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
};
