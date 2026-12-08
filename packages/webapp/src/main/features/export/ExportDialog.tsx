import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BesserEditor, isV3Format } from '@besser/wme';
import { Download, FileCode2, FileImage, FileJson2, Loader2 } from 'lucide-react';
import { reportError } from '../../shared/services/errors/reportError';
import { errorProperties, track } from '../../shared/services/analytics/events';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  dialogDisplayTitleClass,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { UMLModel } from '@besser/wme';
import { useProject } from '../../app/hooks/useProject';
import {
  ProjectDiagram,
  SupportedDiagramType,
  getReferencedDiagram,
  isUMLModel,
  isKnowledgeGraphData,
  diagramHasContent,
} from '../../shared/types/project';
import { useExportPNG } from './useExportPng';
import { useExportSVG } from './useExportSvg';
import { useExportBUML } from './useExportBuml';
import { useExportJSON } from './useExportJson';
import { useExportKgRdf } from './useExportKgRdf';
import { KgRdfExportSection } from './KgRdfExportSection';
import type { KgRdfFormat, KgRdfVocab } from '../../shared/api/knowledgeGraph';
import { exportProjectById } from './useExportProjectJSON';
import { exportProjectAsSingleBUMLFile } from './useExportProjectBUML';
import type { ExportOutcome } from './exportOutcome';
import { useAppSelector } from '../../app/store/hooks';
import { selectActiveDiagram } from '../../app/store/workspaceSlice';
import { getWorkspaceContext } from '../../shared/utils/workspaceContext';
import { useProjectTrace } from '../../shared/traceability/traceStore';

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor?: BesserEditor;
  currentDiagramTitle: string;
}

type ExportFormat = 'SVG' | 'PNG_WHITE' | 'PNG' | 'JSON' | 'BUML' | 'SINGLE_JSON' | 'SINGLE_BUML' | 'KG_RDF';

const formatsRequiringSelection = new Set<ExportFormat>(['JSON', 'BUML']);

export const ExportDialog: React.FC<ExportDialogProps> = ({ open, onOpenChange, editor, currentDiagramTitle }) => {
  const { t } = useTranslation();
  const { currentProject } = useProject();
  const diagram = useAppSelector(selectActiveDiagram);
  const exportAsSVG = useExportSVG();
  const exportAsPNG = useExportPNG();
  const exportAsBUML = useExportBUML();
  const exportAsJSON = useExportJSON();
  const exportKgRdf = useExportKgRdf();
  const [selectedDiagrams, setSelectedDiagrams] = useState<SupportedDiagramType[]>([]);
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);
  // The trace is offered only once something was recorded, and is never pre-selected.
  const traceOperationCount = useProjectTrace(currentProject?.id)?.operations.length ?? 0;
  const [includeTrace, setIncludeTrace] = useState(false);
  // The ref blocks a second click in the same tick; the state drives the UI.
  const pendingRef = useRef<ExportFormat | null>(null);
  const [pendingFormat, setPendingFormat] = useState<ExportFormat | null>(null);

  /** All diagrams with content, grouped by type. */
  const diagramEntries = useMemo<[SupportedDiagramType, ProjectDiagram[]][]>(
    () => {
      if (!currentProject) return [];
      return Object.entries(currentProject.diagrams)
        .map(([type, diagrams]) => {
          const arr = Array.isArray(diagrams) ? diagrams : [];
          const withContent = (arr as ProjectDiagram[]).filter(diagramHasContent);
          return [type as SupportedDiagramType, withContent] as [SupportedDiagramType, ProjectDiagram[]];
        })
        .filter(([, diagrams]) => diagrams.length > 0);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentProject?.id, currentProject?.diagrams],
  );

  // Pre-select only ClassDiagram when dialog opens
  useEffect(() => {
    if (!open) {
      setHasInitializedSelection(false);
      return;
    }
    if (hasInitializedSelection) return;

    const hasClass = diagramEntries.some(([type]) => type === 'ClassDiagram');
    setSelectedDiagrams(hasClass ? ['ClassDiagram'] : []);
    setIncludeTrace(false);
    setHasInitializedSelection(true);
  }, [open, diagramEntries, hasInitializedSelection]);

  const toggleDiagramSelection = (diagramType: SupportedDiagramType) => {
    setSelectedDiagrams((previous) =>
      previous.includes(diagramType) ? previous.filter((type) => type !== diagramType) : [...previous, diagramType],
    );
  };

  const handleExport = async (format: ExportFormat) => {
    const isImageExport = format === 'SVG' || format === 'PNG' || format === 'PNG_WHITE';
    const isSingleDiagramExport = format === 'SINGLE_JSON' || format === 'SINGLE_BUML';
    const normalizedTitle = currentDiagramTitle.trim() || 'Diagram';

    if ((isImageExport || isSingleDiagramExport) && !editor) {
      reportError(t('export.toasts.openUmlFirst'));
      track('diagram_export_failed', { format, reason: 'no_model', source: 'dialog' });
      return;
    }

    if (!currentProject) {
      reportError(t('export.toasts.noProject'));
      track('diagram_export_failed', { format, reason: 'no_model', source: 'dialog' });
      return;
    }

    if (formatsRequiringSelection.has(format) && selectedDiagrams.length === 0) {
      reportError(t('export.toasts.selectAtLeastOne'));
      track('diagram_export_failed', { format, reason: 'validation', source: 'dialog' });
      return;
    }

    if (pendingRef.current) return;
    pendingRef.current = format;
    setPendingFormat(format);

    // The B-UML exporters toast their own errors and resolve, so they report how they ended.
    let outcome: ExportOutcome = { ok: true };
    try {
      if (format === 'SVG') {
        await exportAsSVG(editor!, normalizedTitle);
      } else if (format === 'PNG_WHITE') {
        await exportAsPNG(editor!, normalizedTitle, true);
      } else if (format === 'PNG') {
        await exportAsPNG(editor!, normalizedTitle, false);
      } else if (format === 'JSON') {
        await exportProjectById(currentProject, selectedDiagrams, includeTrace && traceOperationCount > 0);
      } else if (format === 'BUML') {
        outcome = await exportProjectAsSingleBUMLFile(
          currentProject,
          selectedDiagrams,
          includeTrace && traceOperationCount > 0,
        );
      } else if (format === 'SINGLE_BUML') {
        // Include the referenced ClassDiagram data for diagram types that depend on it
        let refData: UMLModel | undefined;
        const modelType = editor!.model?.type;
        if ((modelType === 'ObjectDiagram' || modelType === 'StateMachineDiagram') && currentProject && diagram) {
          const classDiagram = getReferencedDiagram(currentProject, diagram, 'ClassDiagram');
          if (isUMLModel(classDiagram?.model)) {
            refData = classDiagram.model;
          }
        }
        outcome = await exportAsBUML(editor!, normalizedTitle, refData);
      } else if (format === 'SINGLE_JSON') {
        if (diagram) await exportAsJSON(editor!, diagram as any);
      }

      if (outcome.ok) {
        track('diagram_exported', {
          format,
          diagram_count: formatsRequiringSelection.has(format) ? selectedDiagrams.length : 1,
          diagram_type: formatsRequiringSelection.has(format) ? undefined : currentProject.currentDiagramType,
          source: 'dialog',
        });
      } else {
        track('diagram_export_failed', {
          format,
          reason: outcome.reason,
          source: 'dialog',
          ...(outcome.error !== undefined ? errorProperties(outcome.error) : {}),
        });
      }
      onOpenChange(false);
    } catch (error) {
      reportError(
        t('export.toasts.failed', { error: error instanceof Error ? error.message : t('export.toasts.unknownError') }),
        { error },
      );
      track('diagram_export_failed', { format, reason: 'exception', source: 'dialog', ...errorProperties(error) });
    } finally {
      pendingRef.current = null;
      setPendingFormat(null);
    }
  };

  // A Knowledge Graph has no SVG/PNG/UML-JSON form; what you export from it is RDF.
  const { isKgContext: isKgDiagram } = getWorkspaceContext(currentProject?.currentDiagramType);
  const kgNodes = isKnowledgeGraphData(diagram?.model) ? diagram.model.nodes : [];
  // A v3 diagram that could not be migrated is not drawn, so it has no image or B-UML.
  const isUnmigrated = isV3Format(diagram?.model, { projectModel: true });

  const handleKgExport = async (format: KgRdfFormat, vocab: KgRdfVocab) => {
    if (pendingRef.current) return;
    pendingRef.current = 'KG_RDF';
    setPendingFormat('KG_RDF');
    try {
      if (await exportKgRdf(format, vocab)) onOpenChange(false);
    } finally {
      pendingRef.current = null;
      setPendingFormat(null);
    }
  };

  const exportIcon = (format: ExportFormat, Icon: typeof FileJson2) =>
    pendingFormat === format ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] overflow-y-auto overscroll-contain sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className={cn('flex items-center gap-2.5', dialogDisplayTitleClass)}>
            <div className="flex size-8 items-center justify-center rounded-xl bg-primary/8 text-primary ring-1 ring-primary/10">
              <Download className="size-4" />
            </div>
            {t('export.dialog.title')}
          </DialogTitle>
          <DialogDescription>{t('export.dialog.description')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="flex flex-col overflow-hidden rounded-xl border border-border bg-linear-to-b from-muted/30 to-background p-4 shadow-xs">
            <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold tracking-tight">
              <FileJson2 className="size-4 text-primary" />
              {t('export.dialog.multipleTitle')}
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">{t('export.dialog.multipleDescription')}</p>

            {diagramEntries.length > 0 ? (
              <>
                <div className="max-h-44 flex flex-col gap-1.5 overflow-y-auto overscroll-contain rounded-lg border border-border bg-background/80 dark:bg-muted p-3">
                  {diagramEntries.map(([type, diagrams]) => (
                    <label
                      key={type}
                      className="flex cursor-pointer items-start gap-2.5 rounded-md px-1.5 py-1 text-sm transition-colors hover:bg-muted/30"
                    >
                      <span className="mt-0.5 inline-flex">
                        <Checkbox
                          checked={selectedDiagrams.includes(type)}
                          onCheckedChange={() => toggleDiagramSelection(type)}
                        />
                      </span>
                      <div className="flex flex-col">
                        <span className="font-medium">{t(`export.diagramLabels.${type}`)}</span>
                        {diagrams.length > 1 && (
                          <span className="text-xs text-muted-foreground">
                            {t('export.dialog.diagramCount', {
                              count: diagrams.length,
                              titles: diagrams.map((d) => d.title).join(', '),
                            })}
                          </span>
                        )}
                      </div>
                    </label>
                  ))}
                  {traceOperationCount > 0 && (
                    <label className="mt-1 flex cursor-pointer items-start gap-2.5 rounded-md border-t border-border px-1.5 pb-1 pt-2.5 text-sm transition-colors hover:bg-muted/30">
                      <span className="mt-0.5 inline-flex">
                        <Checkbox checked={includeTrace} onCheckedChange={() => setIncludeTrace((value) => !value)} />
                      </span>
                      <div className="flex flex-col">
                        <span className="font-medium">{t('export.dialog.traceability')}</span>
                        <span className="text-xs text-muted-foreground">
                          {t('export.dialog.traceabilityDescription', { count: traceOperationCount })}
                        </span>
                      </div>
                    </label>
                  )}
                </div>

                <div className="mt-4 grid gap-2">
                  <Button
                    onClick={() => handleExport('JSON')}
                    disabled={pendingFormat !== null}
                    aria-busy={pendingFormat === 'JSON'}
                    className="justify-start gap-2 shadow-xs transition-shadow"
                  >
                    {exportIcon('JSON', FileJson2)}
                    {t('export.dialog.exportJson')}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => handleExport('BUML')}
                    disabled={pendingFormat !== null}
                    aria-busy={pendingFormat === 'BUML'}
                    className="justify-start gap-2"
                  >
                    {exportIcon('BUML', FileCode2)}
                    {t('export.dialog.exportBuml')}
                  </Button>
                </div>
              </>
            ) : (
              <p className="rounded-lg border-2 border-dashed border-border bg-muted/10 px-3 py-5 text-center text-xs text-muted-foreground">
                {t('export.dialog.noDiagrams')}
              </p>
            )}
          </section>

          <section className="flex flex-col overflow-hidden rounded-xl border border-border bg-linear-to-b from-muted/30 to-background p-4 shadow-xs">
            <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold tracking-tight">
              <FileImage className="size-4 text-violet-600 dark:text-violet-400" />
              {t('export.dialog.currentTitle')}
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">
              {isKgDiagram ? t('export.kg.dialog.description') : t('export.dialog.currentDescription')}
            </p>

            <div className="mb-4 rounded-lg border border-border bg-background/80 dark:bg-muted px-3 py-2.5 text-sm font-medium">
              {currentDiagramTitle || t('export.dialog.untitledDiagram')}
            </div>

            {isKgDiagram ? (
              <KgRdfExportSection nodes={kgNodes} busy={pendingFormat !== null} onExport={handleKgExport} />
            ) : (
              <>
                <div className="grid gap-2">
                  <Button
                    variant="outline"
                    onClick={() => handleExport('SVG')}
                    disabled={pendingFormat !== null || isUnmigrated}
                    aria-busy={pendingFormat === 'SVG'}
                    className="justify-start gap-2 border-border shadow-xs transition-shadow"
                  >
                    {exportIcon('SVG', FileCode2)}
                    {t('export.dialog.exportSvg')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleExport('PNG_WHITE')}
                    disabled={pendingFormat !== null || isUnmigrated}
                    aria-busy={pendingFormat === 'PNG_WHITE'}
                    className="justify-start gap-2 border-border"
                  >
                    {exportIcon('PNG_WHITE', FileImage)}
                    {t('export.dialog.exportPngWhite')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleExport('PNG')}
                    disabled={pendingFormat !== null || isUnmigrated}
                    aria-busy={pendingFormat === 'PNG'}
                    className="justify-start gap-2 border-border"
                  >
                    {exportIcon('PNG', FileImage)}
                    {t('export.dialog.exportPngTransparent')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleExport('SINGLE_JSON')}
                    disabled={pendingFormat !== null}
                    aria-busy={pendingFormat === 'SINGLE_JSON'}
                    className="justify-start gap-2 border-border"
                  >
                    {exportIcon('SINGLE_JSON', FileJson2)}
                    {t('export.dialog.exportDiagramJson')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleExport('SINGLE_BUML')}
                    disabled={pendingFormat !== null || isUnmigrated}
                    aria-busy={pendingFormat === 'SINGLE_BUML'}
                    className="justify-start gap-2 border-border"
                  >
                    {exportIcon('SINGLE_BUML', FileCode2)}
                    {t('export.dialog.exportDiagramBuml')}
                  </Button>
                </div>

                {isUnmigrated && (
                  <p
                    data-testid="export-unmigrated-notice"
                    className="mt-3 rounded-lg border border-amber-300/40 bg-amber-50/80 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    {t('export.dialog.unmigratedDiagram')}
                  </p>
                )}
                {!editor && (
                  <p className="mt-3 rounded-lg border border-amber-300/40 bg-amber-50/80 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-200">
                    {t('export.dialog.requiresUmlView')}
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
};
