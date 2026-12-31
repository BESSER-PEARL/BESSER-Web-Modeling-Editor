import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { settingsService, ClassNotation } from '@besser/wme';
import { toast } from 'react-toastify';
import { reportError } from '../../shared/services/errors/reportError';
import { track, trackFailure } from '../../shared/services/analytics/events';
import { useTranslation } from 'react-i18next';
import { Download, FileSearch, FolderKanban, KeyRound, Layers3, Monitor, Settings, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useProject } from '../../app/hooks/useProject';
import {
  ALL_DIAGRAM_TYPES,
  ProjectDiagram,
  SIDEBAR_DIAGRAM_ORDER,
  SupportedDiagramType,
  diagramHasContent,
  isPerspectiveVisible,
} from '../../shared/types/project';
import { PERSPECTIVES, PerspectiveDefinition, isPresetActive } from '../../shared/perspectives';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FormField } from '@/components/ui/form-field';
import { validateProjectName } from '../../shared/utils/validation';
import { useFieldValidation } from '../../shared/hooks/useFieldValidation';
import { DIAGRAM_TYPE_BADGE } from '../../shared/constants/diagramTypeStyles';
import { useAppDispatch } from '../../app/store/hooks';
import { DatabaseDeviations } from './DatabaseSourceFields';
import { ReSyncDialog } from './ReSyncDialog';
import { applyPerspectivePresetThunk, refreshApplicationViewThunk, setPerspectiveEnabledThunk } from '../../app/store/workspaceSlice';
import { LlmKeyDialog } from '../../shared/components/byok/LlmKeyDialog';
import { readLlmKey } from '../../shared/services/llmKeyStorage';
import { setApiKeyPresent } from '../spec-driven';
import { GitHubAutosaveSetting } from '../github';

// Same nav.diagram.* labels the workspace sidebar uses (app/shell/workspace-navigation.tsx).
const DIAGRAM_NAV_LABEL_KEY: Record<SupportedDiagramType, string> = {
  ClassDiagram: 'nav.diagram.class',
  ObjectDiagram: 'nav.diagram.object',
  StateMachineDiagram: 'nav.diagram.state',
  AgentDiagram: 'nav.diagram.agent',
  BPMN: 'nav.diagram.bpmn',
  ComponentDiagram: 'nav.diagram.component',
  DeploymentDiagram: 'nav.diagram.deployment',
  UserDiagram: 'nav.diagram.user',
  NNDiagram: 'nav.diagram.neuralNet',
  GUINoCodeDiagram: 'nav.diagram.gui',
  QuantumCircuitDiagram: 'nav.diagram.quantum',
  KnowledgeGraphDiagram: 'nav.diagram.kg',
};

export const ProjectSettingsPanel: React.FC = () => {
  const { t } = useTranslation();
  const diagramLabel = (type: SupportedDiagramType): string =>
    DIAGRAM_NAV_LABEL_KEY[type] ? t(DIAGRAM_NAV_LABEL_KEY[type]) : String(type).replace('Diagram', '');
  const [isExporting, setIsExporting] = useState(false);
  const [resyncOpen, setResyncOpen] = useState(false);
  const [showInstancedObjects, setShowInstancedObjects] = useState(false);
  const [showIconView, setShowIconView] = useState(false);
  const [showAssociationNames, setShowAssociationNames] = useState(false);
  const [usePropertiesPanel, setUsePropertiesPanel] = useState(false);
  const [classNotation, setClassNotation] = useState<ClassNotation>('UML');
  // Unified LLM BYOK key (shared by the assistant + Spec-Driven generator).
  const [llmKeyOpen, setLlmKeyOpen] = useState(false);
  const [llmKeyInfo, setLlmKeyInfo] = useState(() => readLlmKey());

  const { currentProject, loading, error, updateProject, exportProject } = useProject();
  const dispatch = useAppDispatch();
  const clearGeneratedParts = useCallback(() => {
    dispatch(refreshApplicationViewThunk({ generator: null }))
      .unwrap()
      .then(() => toast.success(t('project.settings.sourceImport.clearGeneratedDone')))
      .catch((error: unknown) => {
        console.warn('The generated parts could not be cleared.', error);
        toast.error(t('project.settings.sourceImport.clearGeneratedFailed'));
      });
  }, [dispatch, t]);

  const perspectives = currentProject?.settings?.perspectives;
  const enabledPerspectiveCount = useMemo(
    () => ALL_DIAGRAM_TYPES.filter((t) => isPerspectiveVisible(perspectives, t)).length,
    [perspectives],
  );

  const handlePerspectiveToggle = useCallback(
    (type: SupportedDiagramType, enabled: boolean) => {
      dispatch(setPerspectiveEnabledThunk({ type, enabled }))
        .unwrap()
        .then(() => track('settings_changed', { area: 'perspective', setting: type, value: enabled }))
        .catch((err: unknown) => {
          trackFailure('settings_change_failed', err, { area: 'perspective', setting: type });
          reportError(err instanceof Error ? err.message : t('project.settings.toasts.updatePerspectiveFailed'), { error: err });
        });
    },
    [dispatch, t],
  );

  const handleApplyPreset = useCallback(
    (preset: PerspectiveDefinition) => {
      dispatch(applyPerspectivePresetThunk({ diagrams: preset.diagrams }))
        .unwrap()
        .then(() => track('settings_changed', { area: 'perspective', setting: 'preset', value: preset.key }))
        .catch((err: unknown) => {
          trackFailure('settings_change_failed', err, { area: 'perspective', setting: 'preset' });
          reportError(err instanceof Error ? err.message : t('project.settings.toasts.applyPresetFailed'), { error: err });
        });
    },
    [dispatch, t],
  );

  useEffect(() => {
    setShowInstancedObjects(settingsService.shouldShowInstancedObjects());
    setShowIconView(settingsService.shouldShowIconView());
    setShowAssociationNames(settingsService.shouldShowAssociationNames());
    setUsePropertiesPanel(settingsService.shouldUsePropertiesPanel());
    setClassNotation(settingsService.getClassNotation());
  }, []);

  const diagrams = useMemo(() => {
    if (!currentProject) return [];
    return Object.entries(currentProject.diagrams).flatMap(([type, diagramArr]) =>
      (diagramArr as ProjectDiagram[])
        .filter((diagram) => diagramHasContent(diagram))
        .map((diagram, index) => ({
          type: type as SupportedDiagramType,
          diagram,
          index,
        })),
    );
  }, [currentProject]);

  const settingsValidators = useMemo(() => ({
    name: () => validateProjectName(currentProject?.name ?? ''),
  }), [currentProject?.name]);
  const settingsValidation = useFieldValidation(settingsValidators);

  // Fields save on every keystroke: report each field once per visit, never its value.
  const editedFieldsRef = useRef(new Set<string>());
  const handleProjectField = useCallback((field: 'name' | 'description' | 'owner', value: string) => {
    if (!currentProject) return;
    updateProject({ [field]: value });
    if (!editedFieldsRef.current.has(field)) {
      editedFieldsRef.current.add(field);
      track('settings_changed', { area: 'project', setting: field });
    }
  }, [currentProject, updateProject]);

  const updateDisplaySetting = <K extends 'showInstancedObjects' | 'showAssociationNames' | 'usePropertiesPanel' | 'classNotation'>(
    setting: K,
    value: K extends 'classNotation' ? ClassNotation : boolean,
  ) => {
    settingsService.updateSetting(setting, value as never);
    track('settings_changed', { area: 'display', setting, value });
  };

  const handleExportProject = async () => {
    if (!currentProject) return;

    try {
      setIsExporting(true);

      const graphicalEditor = (window as any).editor;
      if (graphicalEditor && currentProject.currentDiagramType === 'GUINoCodeDiagram') {
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('GrapesJS save timeout')), 5000);
          graphicalEditor.store(() => {
            clearTimeout(timeout);
            setTimeout(resolve, 250);
          });
        });
      }

      await exportProject(currentProject.id, true);
      track('diagram_exported', { format: 'project_json', source: 'settings' });
      toast.success(t('project.settings.toasts.exported'));
    } catch (exportError) {
      trackFailure('diagram_export_failed', exportError, { format: 'project_json', reason: 'exception', source: 'settings' });
      reportError(t('project.settings.toasts.exportFailed', { error: exportError instanceof Error ? exportError.message : t('project.settings.unknownError') }), { error: exportError });
    } finally {
      setIsExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="text-sm text-muted-foreground">{t('project.settings.loadingProject')}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="text-sm text-destructive">{error}</p>
      </div>
    );
  }

  if (!currentProject) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="text-sm text-muted-foreground">{t('project.settings.noProject')}</p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto">
      {/* Page header */}
      <div className="border-b border-border/40 px-6 py-5 sm:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand ring-1 ring-brand/15">
              <Settings className="size-4" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">{t('project.settings.title')}</h1>
              <p className="text-sm text-muted-foreground">{t('project.settings.subtitle')}</p>
            </div>
          </div>
          <Button onClick={handleExportProject} disabled={isExporting} variant="outline" className="gap-2">
            <Download className="size-4" />
            {isExporting ? t('project.settings.exporting') : t('project.settings.exportProject')}
          </Button>
        </div>
      </div>

      {/* Page body — two-column layout */}
      <div className="px-6 py-8 sm:px-10">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">

          {/* Left column */}
          <div className="flex flex-col gap-6">
            {/* General */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <FolderKanban className="size-4 text-brand" />
                  <CardTitle className="text-base">{t('project.settings.general.title')}</CardTitle>
                </div>
                <CardDescription>{t('project.settings.general.description')}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <FormField label={t('project.settings.general.projectName')} htmlFor="settings-name" required error={settingsValidation.getError('name')}>
                  <Input
                    id="settings-name"
                    name="settings-name"
                    autoComplete="off"
                    spellCheck={false}
                    value={currentProject.name}
                    onChange={(event) => handleProjectField('name', event.target.value)}
                    onBlur={() => settingsValidation.markTouched('name')}
                    className={settingsValidation.getError('name') ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20' : ''}
                  />
                </FormField>
                <FormField label={t('project.field.owner')} htmlFor="settings-owner">
                  <Input id="settings-owner" name="settings-owner" autoComplete="name" value={currentProject.owner} onChange={(event) => handleProjectField('owner', event.target.value)} />
                </FormField>
                <FormField label={t('project.field.description')} htmlFor="settings-description">
                  <Textarea
                    id="settings-description"
                    value={currentProject.description}
                    onChange={(event) => handleProjectField('description', event.target.value)}
                    className="min-h-24"
                  />
                </FormField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
                    <p className="text-xs font-medium text-muted-foreground">{t('project.settings.general.created')}</p>
                    <p className="mt-1 text-sm">{new Date(currentProject.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
                    <p className="text-xs font-medium text-muted-foreground">{t('project.settings.general.activeEditor')}</p>
                    <p className="mt-1 text-sm">{diagramLabel(currentProject.currentDiagramType)}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* What the project was imported from, with the deviations found then (database / SQL import). */}
            {currentProject.sourceImport && (
              <Card data-testid="source-import-report">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-2">
                    <FileSearch className="size-4 text-brand" />
                    <CardTitle className="text-base">{t('project.settings.sourceImport.title')}</CardTitle>
                  </div>
                  <CardDescription>
                    {t('project.settings.sourceImport.description', {
                      source: currentProject.sourceImport.name ?? t(`project.settings.sourceImport.kind_${currentProject.sourceImport.kind}`),
                      dialect: currentProject.sourceImport.dialect,
                      date: new Date(currentProject.sourceImport.importedAt).toLocaleString(),
                    })}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <DatabaseDeviations deviations={currentProject.sourceImport.deviations} />
                  {!!currentProject.sourceImport.generatedWith?.length && (
                    <div className="mt-3">
                      <Button variant="outline" size="sm" onClick={clearGeneratedParts} data-testid="clear-generated-parts">
                        {t('project.settings.sourceImport.clearGenerated')}
                      </Button>
                      <p className="mt-1 text-xs text-muted-foreground">{t('project.settings.sourceImport.clearGeneratedHint')}</p>
                    </div>
                  )}
                  {currentProject.sourceImport.baseDiagram && (
                    <>
                      <Button variant="outline" size="sm" className="mt-3" onClick={() => setResyncOpen(true)} data-testid="resync-open">
                        {t('project.resync.open')}
                      </Button>
                      <ReSyncDialog project={currentProject} open={resyncOpen} onOpenChange={setResyncOpen} />
                    </>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Display */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <Monitor className="size-4 text-brand" />
                  <CardTitle className="text-base">{t('project.settings.display.title')}</CardTitle>
                </div>
                <CardDescription>{t('project.settings.display.description')}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-1 py-3 transition-colors hover:bg-muted/30">
                  <div>
                    <p className="text-sm font-medium">{t('project.settings.display.showInstancedObjects')}</p>
                    <p className="text-xs text-muted-foreground">{t('project.settings.display.showInstancedObjectsDesc')}</p>
                  </div>
                  <Checkbox
                    checked={showInstancedObjects}
                    onCheckedChange={(checked) => {
                      setShowInstancedObjects(checked);
                      updateDisplaySetting('showInstancedObjects', checked);
                    }}
                  />
                </label>
                <Separator />
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-1 py-3 transition-colors hover:bg-muted/30">
                  <div>
                    <p className="text-sm font-medium">{t('project.settings.display.iconView')}</p>
                    <p className="text-xs text-muted-foreground">{t('project.settings.display.iconViewDesc')}</p>
                  </div>
                  <input
                    type="checkbox"
                    className="size-4 accent-brand"
                    checked={showIconView}
                    data-testid="display-toggle-icon-view"
                    onChange={(event) => {
                      setShowIconView(event.target.checked);
                      settingsService.updateSetting('showIconView', event.target.checked);
                    }}
                  />
                </label>
                <Separator />
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-1 py-3 transition-colors hover:bg-muted/30">
                  <div>
                    <p className="text-sm font-medium">{t('project.settings.display.showAssociationNames')}</p>
                    <p className="text-xs text-muted-foreground">{t('project.settings.display.showAssociationNamesDesc')}</p>
                  </div>
                  <Checkbox
                    checked={showAssociationNames}
                    onCheckedChange={(checked) => {
                      setShowAssociationNames(checked);
                      updateDisplaySetting('showAssociationNames', checked);
                    }}
                  />
                </label>
                <Separator />
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-1 py-3 transition-colors hover:bg-muted/30">
                  <div>
                    <p className="text-sm font-medium">{t('project.settings.display.propertiesPanel')}</p>
                    <p className="text-xs text-muted-foreground">{t('project.settings.display.propertiesPanelDesc')}</p>
                  </div>
                  <Checkbox
                    checked={usePropertiesPanel}
                    onCheckedChange={(checked) => {
                      setUsePropertiesPanel(checked);
                      updateDisplaySetting('usePropertiesPanel', checked);
                    }}
                  />
                </label>
                <Separator />
                <div className="flex items-center justify-between gap-4 rounded-lg px-1 py-3">
                  <div>
                    <p className="text-sm font-medium">{t('project.settings.display.classNotation')}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('project.settings.display.classNotationDesc')}
                    </p>
                  </div>
                  <RadioGroup
                    className="shrink-0"
                    aria-label={t('project.settings.display.classNotation')}
                    value={classNotation}
                    onValueChange={(value) => {
                      const next = value as ClassNotation;
                      setClassNotation(next);
                      updateDisplaySetting('classNotation', next);
                    }}
                  >
                    {(['UML', 'ER'] as const).map((value) => (
                      <RadioGroupItem
                        key={value}
                        value={value}
                        data-testid={`class-notation-${value.toLowerCase()}`}
                      >
                        {value}
                      </RadioGroupItem>
                    ))}
                  </RadioGroup>
                </div>
              </CardContent>
            </Card>

            {/* AI / LLM API Key — the single place to set the BYOK key used by
                BOTH the modeling assistant and the Spec-Driven generator. */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <KeyRound className="size-4 text-brand" />
                  <CardTitle className="text-base">{t('project.settings.apiKey.title', { defaultValue: 'AI / LLM API Key' })}</CardTitle>
                </div>
                <CardDescription>
                  {t('project.settings.apiKey.description', {
                    defaultValue:
                      'Use your own Anthropic, OpenAI, Mistral or Nebius key. Entered once here, it powers both the modeling assistant and the Spec-Driven generator (Nebius powers the generator only). Stored only in this browser tab, never on our servers.',
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/50 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-36">
                    {llmKeyInfo ? (
                      <>
                        <p className="truncate text-sm font-medium">
                          {t('project.settings.apiKey.keySet', { defaultValue: 'Key set · {{provider}}', provider: llmKeyInfo.provider })}
                          {llmKeyInfo.model ? ` · ${llmKeyInfo.model}` : ''}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t('project.settings.apiKey.keySetHint', { defaultValue: 'Applies to the assistant and generator' })}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="truncate text-sm font-medium">
                          {t('project.settings.apiKey.noKey', { defaultValue: 'No key set' })}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t('project.settings.apiKey.noKeyHint', { defaultValue: 'Using the shared server key + rate limits' })}
                        </p>
                      </>
                    )}
                  </div>
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setLlmKeyOpen(true)}>
                    <KeyRound className="size-3.5" />
                    {llmKeyInfo
                      ? t('project.settings.apiKey.change', { defaultValue: 'Change Key' })
                      : t('project.settings.apiKey.set', { defaultValue: 'Set API Key' })}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* GitHub autosave — only once the project is linked to a repository. */}
            <GitHubAutosaveSetting />
          </div>

          {/* Right column — Diagrams + Modeling Perspectives */}
          <div className="flex flex-col gap-6">
            <Card className="h-fit">
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <Layers3 className="size-4 text-brand" />
                  <CardTitle className="text-base">{t('project.settings.diagrams.title')}</CardTitle>
                </div>
                <CardDescription>
                  {diagrams.length > 0
                    ? t('project.settings.diagrams.countWithContent', { count: diagrams.length })
                    : t('project.settings.diagrams.noneWithContent')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-2">
                  {diagrams.map(({ type, diagram, index }) => (
                    <div key={`${type}-${index}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/50 px-4 py-3 transition-colors hover:bg-muted/30">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{diagram.title}</p>
                        <p className="text-xs text-muted-foreground">{t('project.settings.diagrams.updated', { date: new Date(diagram.lastUpdate).toLocaleString() })}</p>
                      </div>
                      <Badge className={DIAGRAM_TYPE_BADGE[type]}>{diagramLabel(type)}</Badge>
                    </div>
                  ))}
                  {diagrams.length === 0 && (
                    <p className="py-6 text-center text-sm text-muted-foreground">{t('project.settings.diagrams.empty')}</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Modeling Perspectives — preset row + per-diagram toggles */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="size-4 text-brand" />
                  <CardTitle className="text-base">{t('project.settings.perspectives.title')}</CardTitle>
                </div>
                <CardDescription>
                  {t('project.settings.perspectives.description')}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {/* Preset row */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <Sparkles className="size-3.5" />
                    <span>{t('project.settings.perspectives.quickPresets')}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PERSPECTIVES.map((preset) => {
                      const active = isPresetActive(preset, perspectives);
                      return (
                        <Button
                          key={preset.key}
                          type="button"
                          variant={active ? 'default' : 'outline'}
                          size="sm"
                          title={t(`project.settings.perspectives.presets.${preset.key}.description`)}
                          onClick={() => handleApplyPreset(preset)}
                          data-testid={`perspective-preset-${preset.key}`}
                          aria-pressed={active}
                        >
                          {t(`project.settings.perspectives.presets.${preset.key}.label`)}
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <Separator />

                {/* Per-diagram toggles */}
                <div className="flex flex-col gap-1">
                  {SIDEBAR_DIAGRAM_ORDER.map((type, index) => {
                    const checked = isPerspectiveVisible(perspectives, type);
                    const isLastEnabled = checked && enabledPerspectiveCount === 1;
                    const labelId = `perspective-toggle-${type}`;
                    return (
                      <React.Fragment key={type}>
                        {index > 0 && <Separator />}
                        <label
                          htmlFor={labelId}
                          className={`flex items-center justify-between gap-4 rounded-lg px-1 py-3 transition-colors ${
                            isLastEnabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:bg-muted/30'
                          }`}
                          title={isLastEnabled ? t('project.settings.perspectives.lastEnabledTitle') : undefined}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium">{t(`diagramTypes.${type}`)}</p>
                              <Badge className={DIAGRAM_TYPE_BADGE[type]}>
                                {diagramLabel(type)}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {t(`project.settings.perspectives.diagrams.${type}`)}
                            </p>
                          </div>
                          <Checkbox
                            id={labelId}
                            checked={checked}
                            disabled={isLastEnabled}
                            aria-label={t('project.settings.perspectives.toggleAria', { label: t(`diagramTypes.${type}`) })}
                            data-testid={`perspective-toggle-${type}`}
                            onCheckedChange={(next) => handlePerspectiveToggle(type, next)}
                          />
                        </label>
                      </React.Fragment>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>

        </div>
      </div>

      <LlmKeyDialog
        surface="project_settings"
        open={llmKeyOpen}
        onOpenChange={setLlmKeyOpen}
        onSaved={(detail) => {
          // A free-tier save stores no key — only flip the "key present"
          // flag for real BYOK saves.
          if (detail.provider !== 'free') {
            dispatch(setApiKeyPresent(true));
          }
          setLlmKeyInfo(readLlmKey());
        }}
        onRemoved={() => {
          dispatch(setApiKeyPresent(false));
          setLlmKeyInfo(readLlmKey());
        }}
      />
    </div>
  );
};
