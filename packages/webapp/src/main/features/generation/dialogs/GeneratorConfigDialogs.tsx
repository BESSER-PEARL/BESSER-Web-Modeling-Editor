import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Circle, Info, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FormField } from '@/components/ui/form-field';
import type { WebAppVersionMode } from '../../../shared/utils/buildWebAppVersions';
import type {
  ForecasterConfig,
  JSONSchemaConfig,
  QiskitConfig,
  SQLAlchemyConfig,
  SQLConfig,
  SupabaseConfig,
} from '../hooks/useGenerateCode';
import {
  SPRING_BOOT_VERSIONS,
  SPRING_JAVA_VERSIONS,
  type SpringBootVersion,
  type SpringJavaVersion,
} from '../hooks/useGenerateCode';
import type { ConfigDialog } from '../generator-dialog-config';
import { SHOW_FULL_AGENT_CONFIGURATION } from '../../../shared/constants/constant';
import type {
  StoredAgentConfiguration,
  StoredAgentProfileConfigurationMapping,
} from '../../../shared/services/storage/local-storage-types';
import {
  DEFAULT_AGENT_RUNTIME_CONFIG,
  normalizeAgentRuntimeConfig,
  type AgentRuntimeConfig,
} from '../../../shared/services/storage/local-storage-repository';
import type {
  AgentGenerationMode,
  AgentGenerationVariantOption,
  WebAppChecklistInfo,
  WebAppChecklistDiagramInfo,
} from '../useGeneratorExecution';
import {
  validateProjectName,
  validateMinimum,
  validateNumberRange,
  validateJavaClassName,
  validateJavaPackageName,
} from '../../../shared/utils/validation';
import { useFieldValidation } from '../../../shared/hooks/useFieldValidation';
import { useProject } from '../../../app/hooks/useProject';
import { getActiveDiagram } from '../../../shared/types/project';

/**
 * Props for the <GeneratorConfigDialogs /> component.
 *
 * This component renders one <Dialog /> per generator (Django, Spring, SQL,
 * SQLAlchemy, JSON Schema, Agent, Qiskit, Forecaster). Only one dialog is visible at a time, controlled
 * by `configDialog`.
 *
 * State and callbacks are provided by the `useGeneratorExecution` hook via the
 * `GeneratorConfigState` interface. The parent simply spreads the config bag:
 *
 *   <GeneratorConfigDialogs {...configState} isLocalEnvironment={…} />
 */
interface GeneratorConfigDialogsProps {
  // ── Dialog control ───────────────────────────────────────────────────────
  /** Which config dialog is currently visible ('none' when closed). */
  configDialog: ConfigDialog;
  /** Open or close a config dialog by key. */
  setConfigDialog: (dialog: ConfigDialog) => void;
  /** True when running against localhost — enables the Django "Deploy" button. */
  isLocalEnvironment: boolean;

  // ── Django ───────────────────────────────────────────────────────────────
  djangoProjectName: string;
  djangoAppName: string;
  useDocker: boolean;

  // ── Spring ───────────────────────────────────────────────────────────────
  /** Name of the generated project folder / zip. */
  springProjectName: string;
  /** Java application class name (also the Maven artifactId). */
  springAppName: string;
  /** Base Java package — becomes the generated source directory path. */
  springPackageName: string;
  springBootVersion: SpringBootVersion;
  springJavaVersion: SpringJavaVersion;

  // ── SQL ──────────────────────────────────────────────────────────────────
  sqlDialect: SQLConfig['dialect'];

  // ── Supabase ─────────────────────────────────────────────────────────────
  supabaseUserRoot: string;

  // ── SQLAlchemy ───────────────────────────────────────────────────────────
  sqlAlchemyDbms: SQLAlchemyConfig['dbms'];

  // ── JSON Schema ──────────────────────────────────────────────────────────
  jsonSchemaMode: JSONSchemaConfig['mode'];

  // ── Agent ────────────────────────────────────────────────────────────────
  /** Source language for the agent (e.g. 'english'). 'none' = not set. */
  sourceLanguage: string;
  /** Language currently picked in the dropdown but not yet added. */
  pendingAgentLanguage: string;
  /** Languages the agent will be translated to. */
  selectedAgentLanguages: string[];
  /** Whether at least one saved agent configuration preset exists. */
  hasSavedAgentConfiguration: boolean;
  /** Advanced mode selector (visible only when SHOW_FULL_AGENT_CONFIGURATION). */
  agentMode: 'original' | 'configuration' | 'personalization';
  /** Stored agent configuration presets. */
  storedAgentConfigurations: StoredAgentConfiguration[];
  /** Profile → configuration mappings for personalization mode. */
  storedAgentMappings: Array<
    StoredAgentProfileConfigurationMapping & { userProfileLabel: string; agentConfigurationLabel: string }
  >;
  /** IDs of the currently selected stored configurations / mappings. */
  selectedStoredAgentConfigIds: string[];
  /** Personalized variants available in the active Agent tab. */
  agentVariantOptions: AgentGenerationVariantOption[];
  /** Selected personalized variant to generate. Empty means base/original model. */
  selectedAgentVariantId: string;
  /** Generation strategy for variants: one selected variant or personalization-all. */
  agentGenerationMode: AgentGenerationMode;

  // ── Qiskit ───────────────────────────────────────────────────────────────
  qiskitBackend: QiskitConfig['backend'];
  qiskitShots: number;

  // ── Forecaster ───────────────────────────────────────────────────────────
  forecasterConfig: ForecasterConfig;

  // ── Field change handlers ────────────────────────────────────────────────
  onDjangoProjectNameChange: (value: string) => void;
  onDjangoAppNameChange: (value: string) => void;
  onUseDockerChange: (value: boolean) => void;
  onSpringProjectNameChange: (value: string) => void;
  onSpringAppNameChange: (value: string) => void;
  onSpringPackageNameChange: (value: string) => void;
  onSpringBootVersionChange: (value: SpringBootVersion) => void;
  onSpringJavaVersionChange: (value: SpringJavaVersion) => void;
  onSqlDialectChange: (value: SQLConfig['dialect']) => void;
  onSupabaseUserRootChange: (value: string) => void;
  onSqlAlchemyDbmsChange: (value: SQLAlchemyConfig['dbms']) => void;
  onJsonSchemaModeChange: (value: JSONSchemaConfig['mode']) => void;
  onSourceLanguageChange: (value: string) => void;
  onPendingAgentLanguageChange: (value: string) => void;
  onSelectedAgentLanguagesChange: (value: string[]) => void;
  onQiskitBackendChange: (value: QiskitConfig['backend']) => void;
  onQiskitShotsChange: (value: number) => void;
  /** Merge a partial update into the forecaster settings. */
  onForecasterConfigChange: (value: Partial<ForecasterConfig>) => void;
  onAgentModeChange: (value: 'original' | 'configuration' | 'personalization') => void;
  onStoredAgentConfigToggle: (id: string) => void;
  onSelectedAgentVariantIdChange: (value: string) => void;
  onAgentGenerationModeChange: (value: AgentGenerationMode) => void;

  // ── Web App checklist ──────────────────────────────────────────────────
  /** Pre-generation checklist info for the web_app generator. */
  webAppChecklist: WebAppChecklistInfo | null;
  /** Which version(s) to generate when the GUI has page variants. */
  webAppVersionMode: WebAppVersionMode;
  /** Selected profile id when webAppVersionMode === 'profile'. */
  webAppSelectedProfileId: string;
  onWebAppVersionModeChange: (value: WebAppVersionMode) => void;
  onWebAppSelectedProfileIdChange: (value: string) => void;

  // ── Execution callbacks (one per generator) ──────────────────────────────
  /** Validate inputs, call the backend, and close the dialog on success. */
  onDjangoGenerate: () => void;
  onDjangoDeploy: () => void;
  onSpringGenerate: () => void;
  onSqlGenerate: () => void;
  onSupabaseGenerate: () => void;
  onSqlAlchemyGenerate: () => void;
  onJsonSchemaGenerate: () => void;
  onAgentGenerate: () => void;
  onQiskitGenerate: () => void;
  onForecasterGenerate: () => void;
  onWebAppGenerate: () => void;
}

/** The forecaster's differencing choices: the Select value and the lag sent to the backend (null: the season). */
const DIFFERENCE_CHOICES = [
  { value: 'seasonal', lag: null, label: 'differenceSeasonal' },
  { value: 'first', lag: 1, label: 'differenceFirst' },
  { value: 'levels', lag: 0, label: 'differenceLevels' },
] as const satisfies ReadonlyArray<{ value: string; lag: ForecasterConfig['difference']; label: string }>;

const closeDialog = (setConfigDialog: (dialog: ConfigDialog) => void): void => {
  setConfigDialog('none');
};

/**
 * Enter in any field submits the dialog's primary action (when it is enabled).
 * Inside a form, Radix Select adds a hidden native select that can emit '' — Select handlers ignore empty values.
 */
const submitWith =
  (action: () => void, enabled = true) =>
  (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (enabled) action();
  };

export const GeneratorConfigDialogs: React.FC<GeneratorConfigDialogsProps> = ({
  configDialog,
  setConfigDialog,
  isLocalEnvironment,
  djangoProjectName,
  djangoAppName,
  useDocker,
  springProjectName,
  springAppName,
  springPackageName,
  springBootVersion,
  springJavaVersion,
  sqlDialect,
  supabaseUserRoot,
  sqlAlchemyDbms,
  jsonSchemaMode,
  sourceLanguage,
  pendingAgentLanguage,
  selectedAgentLanguages,
  qiskitBackend,
  qiskitShots,
  forecasterConfig,
  hasSavedAgentConfiguration,
  agentMode,
  storedAgentConfigurations,
  storedAgentMappings,
  selectedStoredAgentConfigIds,
  agentVariantOptions,
  selectedAgentVariantId,
  agentGenerationMode,
  onDjangoProjectNameChange,
  onDjangoAppNameChange,
  onUseDockerChange,
  onSpringProjectNameChange,
  onSpringAppNameChange,
  onSpringPackageNameChange,
  onSpringBootVersionChange,
  onSpringJavaVersionChange,
  onSqlDialectChange,
  onSupabaseUserRootChange,
  onSqlAlchemyDbmsChange,
  onJsonSchemaModeChange,
  onSourceLanguageChange,
  onPendingAgentLanguageChange,
  onSelectedAgentLanguagesChange,
  onQiskitBackendChange,
  onQiskitShotsChange,
  onForecasterConfigChange,
  onAgentModeChange,
  onStoredAgentConfigToggle,
  onSelectedAgentVariantIdChange,
  onAgentGenerationModeChange,
  webAppChecklist,
  webAppVersionMode,
  webAppSelectedProfileId,
  onWebAppVersionModeChange,
  onWebAppSelectedProfileIdChange,
  onDjangoGenerate,
  onDjangoDeploy,
  onSpringGenerate,
  onSqlGenerate,
  onSupabaseGenerate,
  onSqlAlchemyGenerate,
  onJsonSchemaGenerate,
  onAgentGenerate,
  onQiskitGenerate,
  onForecasterGenerate,
  onWebAppGenerate,
}) => {
  const navigate = useNavigate();
  const { t } = useTranslation();

  // ── Django inline validation ──────────────────────────────────────────
  const djangoValidators = useMemo(
    () => ({
      projectName: () => validateProjectName(djangoProjectName),
      appName: () =>
        validateProjectName(djangoAppName) ??
        (djangoAppName.trim() === djangoProjectName.trim() ? t('generation.toasts.namesMustDiffer') : undefined),
    }),
    [djangoProjectName, djangoAppName, t],
  );
  const djangoValidation = useFieldValidation(djangoValidators);

  // ── Spring inline validation ──────────────────────────────────────────
  // The backend turns `app_name` into a Java class file and `package_name`
  // into a source directory, so both need Java-identifier checks on top of the
  // generic project-name rules the Django dialog uses.
  const springValidators = useMemo(
    () => ({
      projectName: () => validateProjectName(springProjectName),
      appName: () => validateJavaClassName(springAppName),
      packageName: () => validateJavaPackageName(springPackageName),
    }),
    [springProjectName, springAppName, springPackageName],
  );
  const springValidation = useFieldValidation(springValidators);

  // ── Qiskit inline validation ──────────────────────────────────────────
  const qiskitValidators = useMemo(
    () => ({
      shots: () => validateNumberRange(qiskitShots, 1, 100000, t('generation.qiskit.shotsLabel')),
    }),
    [qiskitShots, t],
  );
  const qiskitValidation = useFieldValidation(qiskitValidators);

  // ── Forecaster inline validation ──────────────────────────────────────
  // The same lower bounds as the backend (ForecastConfig), which also checks
  // that the network fits them. The seed's lower bound is the UI's only:
  // the backend takes any integer.
  const forecasterValidators = useMemo(
    () => ({
      window: () => validateMinimum(forecasterConfig.window, 1, t('generation.forecaster.window')),
      horizon: () => validateMinimum(forecasterConfig.horizon, 1, t('generation.forecaster.horizon')),
      season: () => validateMinimum(forecasterConfig.season, 1, t('generation.forecaster.season')),
      seed: () => validateMinimum(forecasterConfig.seed, 0, t('generation.forecaster.seed')),
    }),
    [forecasterConfig, t],
  );
  const forecasterValidation = useFieldValidation(forecasterValidators);

  // ── Agent runtime config preview (read-only snapshot from active agent diagram) ─
  // Single source of truth: AgentDiagram.config. Falls back to hardcoded
  // defaults when the project has no agent diagram (edge case — the agent
  // generator dialog should normally only be reachable when one exists).
  const { currentProject } = useProject();
  const agentSystemConfig = useMemo<AgentRuntimeConfig | null>(() => {
    if (configDialog !== 'agent') return null;
    const activeAgentDiagram = currentProject ? getActiveDiagram(currentProject, 'AgentDiagram') : undefined;
    const diagramConfig = (activeAgentDiagram?.config ?? null) as Record<string, any> | null;
    if (!diagramConfig) {
      return { ...DEFAULT_AGENT_RUNTIME_CONFIG };
    }
    const llmBlock =
      typeof diagramConfig.llm === 'object' && diagramConfig.llm !== null
        ? (diagramConfig.llm as Record<string, any>)
        : null;
    return normalizeAgentRuntimeConfig({
      agentPlatform: typeof diagramConfig.agentPlatform === 'string' ? diagramConfig.agentPlatform : undefined,
      agentPlatformUseStreamlit:
        typeof diagramConfig.agentPlatformUseStreamlit === 'boolean'
          ? diagramConfig.agentPlatformUseStreamlit
          : undefined,
      intentRecognitionTechnology: diagramConfig.intentRecognitionTechnology,
      agentLlmProvider: llmBlock?.provider,
      agentLlmModel: typeof llmBlock?.model === 'string' ? llmBlock.model : undefined,
      agentCustomLlmModel: undefined,
      agentLlmName:
        typeof diagramConfig.agentLlmName === 'string'
          ? diagramConfig.agentLlmName
          : typeof llmBlock?.name === 'string'
            ? llmBlock.name
            : undefined,
    });
  }, [configDialog, currentProject]);
  const agentPlatformLabel = useMemo(() => {
    switch (agentSystemConfig?.agentPlatform) {
      case 'websocket':
        return agentSystemConfig.agentPlatformUseStreamlit
          ? t('generation.agent.platformWebSocketStreamlit')
          : t('generation.agent.platformWebSocket');
      case 'streamlit':
        return t('generation.agent.platformStreamlit');
      case 'telegram':
        return t('generation.agent.platformTelegram');
      default:
        return agentSystemConfig?.agentPlatform ?? '—';
    }
  }, [agentSystemConfig, t]);
  return (
    <>
      <Dialog
        open={configDialog === 'django'}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog(setConfigDialog);
            djangoValidation.resetTouched();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.django.title')}</DialogTitle>
            <DialogDescription>{t('generation.django.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onDjangoGenerate, djangoValidation.isValid)} className="grid gap-4">
            <div className="flex flex-col gap-4">
              <FormField
                label={t('generation.django.projectName')}
                htmlFor="django-project-name"
                required
                error={djangoValidation.getError('projectName')}
              >
                <Input
                  id="django-project-name"
                  autoComplete="off"
                  spellCheck={false}
                  value={djangoProjectName}
                  onChange={(event) => onDjangoProjectNameChange(event.target.value.replace(/\s/g, '_'))}
                  onBlur={() => djangoValidation.markTouched('projectName')}
                  placeholder="my_django_project"
                  className={
                    djangoValidation.getError('projectName')
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }
                />
              </FormField>
              <FormField
                label={t('generation.django.appName')}
                htmlFor="django-app-name"
                required
                error={djangoValidation.getError('appName')}
              >
                <Input
                  id="django-app-name"
                  autoComplete="off"
                  spellCheck={false}
                  value={djangoAppName}
                  onChange={(event) => onDjangoAppNameChange(event.target.value.replace(/\s/g, '_'))}
                  onBlur={() => djangoValidation.markTouched('appName')}
                  placeholder="my_app"
                  className={
                    djangoValidation.getError('appName')
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }
                />
              </FormField>
              <div className="flex items-center gap-2">
                <Checkbox id="django-use-docker" checked={useDocker} onCheckedChange={onUseDockerChange} />
                <Label htmlFor="django-use-docker" className="font-normal">
                  {t('generation.django.includeDocker')}
                </Label>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              {isLocalEnvironment && (
                <Button type="button" variant="outline" onClick={onDjangoDeploy} disabled={!djangoValidation.isValid}>
                  {t('generation.deploy')}
                </Button>
              )}
              <Button type="submit" disabled={!djangoValidation.isValid}>
                {t('generation.generate')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={configDialog === 'spring'}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog(setConfigDialog);
            springValidation.resetTouched();
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('generation.spring.title')}</DialogTitle>
            <DialogDescription>{t('generation.spring.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onSpringGenerate, springValidation.isValid)} className="grid gap-4">
            <div className="flex flex-col gap-4">
              <FormField
                label={t('generation.spring.projectName')}
                htmlFor="spring-project-name"
                required
                error={springValidation.getError('projectName')}
              >
                <Input
                  id="spring-project-name"
                  autoComplete="off"
                  spellCheck={false}
                  value={springProjectName}
                  onChange={(event) => onSpringProjectNameChange(event.target.value.replace(/\s/g, '_'))}
                  onBlur={() => springValidation.markTouched('projectName')}
                  placeholder="my_spring_project"
                  className={
                    springValidation.getError('projectName')
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }
                />
              </FormField>
              <FormField
                label={t('generation.spring.appName')}
                htmlFor="spring-app-name"
                required
                error={springValidation.getError('appName')}
                helperText={t('generation.spring.appNameHint')}
              >
                <Input
                  id="spring-app-name"
                  autoComplete="off"
                  spellCheck={false}
                  value={springAppName}
                  onChange={(event) => onSpringAppNameChange(event.target.value.replace(/\s/g, ''))}
                  onBlur={() => springValidation.markTouched('appName')}
                  placeholder="MyApplication"
                  className={
                    springValidation.getError('appName')
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }
                />
              </FormField>
              <FormField
                label={t('generation.spring.packageName')}
                htmlFor="spring-package-name"
                required
                error={springValidation.getError('packageName')}
                helperText={t('generation.spring.packageNameHint')}
              >
                <Input
                  id="spring-package-name"
                  autoComplete="off"
                  spellCheck={false}
                  value={springPackageName}
                  onChange={(event) => onSpringPackageNameChange(event.target.value.replace(/\s/g, ''))}
                  onBlur={() => springValidation.markTouched('packageName')}
                  placeholder="com.example"
                  className={
                    springValidation.getError('packageName')
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }
                />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="spring-boot-version">{t('generation.spring.bootVersion')}</Label>
                <Select
                  value={springBootVersion}
                  onValueChange={(value) => value && onSpringBootVersionChange(value as SpringBootVersion)}
                >
                  <SelectTrigger id="spring-boot-version">
                    <SelectValue placeholder={t('generation.spring.selectBootVersion')} />
                  </SelectTrigger>
                  <SelectContent>
                    {SPRING_BOOT_VERSIONS.map((version) => (
                      <SelectItem key={version} value={version}>
                        {version}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="spring-java-version">{t('generation.spring.javaVersion')}</Label>
                <Select
                  value={springJavaVersion}
                  onValueChange={(value) => value && onSpringJavaVersionChange(value as SpringJavaVersion)}
                >
                  <SelectTrigger id="spring-java-version">
                    <SelectValue placeholder={t('generation.spring.selectJavaVersion')} />
                  </SelectTrigger>
                  <SelectContent>
                    {SPRING_JAVA_VERSIONS.map((version) => (
                      <SelectItem key={version} value={version}>
                        {t('generation.spring.javaVersionOption', { version })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!springValidation.isValid}>
                {t('generation.generate')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={configDialog === 'sql'} onOpenChange={(open) => !open && closeDialog(setConfigDialog)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.sql.title')}</DialogTitle>
            <DialogDescription>{t('generation.sql.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onSqlGenerate)} className="grid gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sql-dialect">{t('generation.sql.dialect')}</Label>
              <Select
                value={sqlDialect}
                onValueChange={(value) => value && onSqlDialectChange(value as SQLConfig['dialect'])}
              >
                <SelectTrigger id="sql-dialect">
                  <SelectValue placeholder={t('generation.sql.selectDialect')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="sqlite">SQLite</SelectItem>
                  <SelectItem value="postgresql">PostgreSQL</SelectItem>
                  <SelectItem value="mysql">MySQL</SelectItem>
                  <SelectItem value="mssql">MS SQL Server</SelectItem>
                  <SelectItem value="mariadb">MariaDB</SelectItem>
                  <SelectItem value="oracle">Oracle</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('generation.generate')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={configDialog === 'supabase'} onOpenChange={(open) => !open && closeDialog(setConfigDialog)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.supabase.title')}</DialogTitle>
            <DialogDescription>
              {t('generation.supabase.descriptionBefore')} <code>auth.users</code>{' '}
              {t('generation.supabase.descriptionAfter')}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onSupabaseGenerate)} className="grid gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="supabase-user-root">{t('generation.supabase.userRootLabel')}</Label>
              <Input
                id="supabase-user-root"
                autoComplete="off"
                spellCheck={false}
                value={supabaseUserRoot}
                onChange={(event) => onSupabaseUserRootChange(event.target.value)}
                placeholder="User"
              />
              <p className="text-xs text-muted-foreground">
                {t('generation.supabase.hintBefore')} <code>auth.users</code> {t('generation.supabase.hintMiddle')}{' '}
                <code>User</code>.
              </p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('generation.generate')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={configDialog === 'sqlalchemy'} onOpenChange={(open) => !open && closeDialog(setConfigDialog)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.sqlAlchemy.title')}</DialogTitle>
            <DialogDescription>{t('generation.sqlAlchemy.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onSqlAlchemyGenerate)} className="grid gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sqlalchemy-dbms">{t('generation.sqlAlchemy.dbms')}</Label>
              <Select
                value={sqlAlchemyDbms}
                onValueChange={(value) => value && onSqlAlchemyDbmsChange(value as SQLAlchemyConfig['dbms'])}
              >
                <SelectTrigger id="sqlalchemy-dbms">
                  <SelectValue placeholder={t('generation.sqlAlchemy.selectDbms')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="sqlite">SQLite</SelectItem>
                  <SelectItem value="postgresql">PostgreSQL</SelectItem>
                  <SelectItem value="mysql">MySQL</SelectItem>
                  <SelectItem value="mssql">MS SQL Server</SelectItem>
                  <SelectItem value="mariadb">MariaDB</SelectItem>
                  <SelectItem value="oracle">Oracle</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('generation.generate')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={configDialog === 'jsonschema'} onOpenChange={(open) => !open && closeDialog(setConfigDialog)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.jsonSchema.title')}</DialogTitle>
            <DialogDescription>{t('generation.jsonSchema.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onJsonSchemaGenerate)} className="grid gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="jsonschema-mode">{t('generation.jsonSchema.mode')}</Label>
              <Select
                value={jsonSchemaMode}
                onValueChange={(value) => value && onJsonSchemaModeChange(value as JSONSchemaConfig['mode'])}
              >
                <SelectTrigger id="jsonschema-mode">
                  <SelectValue placeholder={t('generation.jsonSchema.selectMode')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="regular">{t('generation.jsonSchema.regular')}</SelectItem>
                  <SelectItem value="smart_data">Smart Data Models</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('generation.generate')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={configDialog === 'agent'} onOpenChange={(open) => !open && closeDialog(setConfigDialog)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('generation.agent.title')}</DialogTitle>
            <DialogDescription>{t('generation.agent.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onAgentGenerate)} className="grid gap-4">
            <div className="flex flex-col gap-4">
              {!hasSavedAgentConfiguration && (
                <div className="p-3 border rounded bg-muted/30">
                  <div className="text-sm text-muted-foreground mb-2">{t('generation.agent.noSavedConfig')}</div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      closeDialog(setConfigDialog);
                      navigate('/agent-config');
                    }}
                  >
                    {t('generation.agent.configureTechnologies')}
                  </Button>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="agent-source-language">{t('generation.agent.sourceLanguage')}</Label>
                <Select value={sourceLanguage} onValueChange={(value) => value && onSourceLanguageChange(value)}>
                  <SelectTrigger id="agent-source-language">
                    <SelectValue placeholder={t('generation.agent.selectLanguage')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('generation.agent.selectLanguage')}</SelectItem>
                    <SelectItem value="english">{t('generation.agent.languages.english')}</SelectItem>
                    <SelectItem value="french">{t('generation.agent.languages.french')}</SelectItem>
                    <SelectItem value="german">{t('generation.agent.languages.german')}</SelectItem>
                    <SelectItem value="luxembourgish">{t('generation.agent.languages.luxembourgish')}</SelectItem>
                    <SelectItem value="portuguese">{t('generation.agent.languages.portuguese')}</SelectItem>
                    <SelectItem value="spanish">{t('generation.agent.languages.spanish')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="agent-add-language">{t('generation.agent.addSpokenLanguage')}</Label>
                <div className="flex gap-2">
                  <Select
                    value={pendingAgentLanguage}
                    onValueChange={(value) => value && onPendingAgentLanguageChange(value)}
                  >
                    <SelectTrigger id="agent-add-language" className="flex-1">
                      <SelectValue placeholder={t('generation.agent.selectLanguage')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('generation.agent.selectLanguage')}</SelectItem>
                      <SelectItem value="english">{t('generation.agent.languages.english')}</SelectItem>
                      <SelectItem value="french">{t('generation.agent.languages.french')}</SelectItem>
                      <SelectItem value="german">{t('generation.agent.languages.german')}</SelectItem>
                      <SelectItem value="luxembourgish">{t('generation.agent.languages.luxembourgish')}</SelectItem>
                      <SelectItem value="portuguese">{t('generation.agent.languages.portuguese')}</SelectItem>
                      <SelectItem value="spanish">{t('generation.agent.languages.spanish')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      if (pendingAgentLanguage === 'none' || selectedAgentLanguages.includes(pendingAgentLanguage)) {
                        return;
                      }
                      onSelectedAgentLanguagesChange([...selectedAgentLanguages, pendingAgentLanguage]);
                      onPendingAgentLanguageChange('none');
                    }}
                  >
                    {t('generation.agent.addLanguage')}
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">{t('generation.agent.translatedToAll')}</p>
                <div className="text-sm text-warning flex items-center gap-1">
                  <AlertTriangle
                    role="img"
                    aria-label={t('generation.agent.warningAriaLabel')}
                    className="size-4 shrink-0"
                  />
                  <span>{t('generation.agent.moreLanguagesWarning')}</span>
                </div>
              </div>

              <div className="rounded-md border border-border/70 bg-muted/20 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{t('generation.agent.systemConfiguration')}</p>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => {
                      closeDialog(setConfigDialog);
                      navigate('/agent-config');
                    }}
                  >
                    {t('generation.agent.editInAgentConfig')}
                  </Button>
                </div>
                <dl className="grid gap-2 text-sm md:grid-cols-2">
                  <div className="flex justify-between gap-2 md:block">
                    <dt className="text-xs font-medium text-muted-foreground">{t('generation.agent.platform')}</dt>
                    <dd>{agentPlatformLabel}</dd>
                  </div>
                  <div className="flex justify-between gap-2 md:block">
                    <dt className="text-xs font-medium text-muted-foreground">
                      {t('generation.agent.intentRecognition')}
                    </dt>
                    <dd>
                      {agentSystemConfig?.intentRecognitionTechnology === 'classical'
                        ? t('generation.agent.classical')
                        : t('generation.agent.llmBased')}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-muted-foreground">{t('generation.agent.systemConfigHint')}</p>
              </div>

              {agentVariantOptions.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <Label id="agent-variant-mode-label">{t('generation.agent.personalizationStrategy')}</Label>
                  <RadioGroup
                    aria-labelledby="agent-variant-mode-label"
                    value={agentGenerationMode}
                    onValueChange={(value) => onAgentGenerationModeChange(value as AgentGenerationMode)}
                    className="self-start"
                  >
                    <RadioGroupItem value="none">{t('generation.agent.none')}</RadioGroupItem>
                    <RadioGroupItem value="personalization">{t('generation.agent.personalizationAll')}</RadioGroupItem>
                  </RadioGroup>

                  {agentGenerationMode === 'personalization' ? (
                    <p className="text-xs text-muted-foreground">{t('generation.agent.personalizationAllHint')}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">{t('generation.agent.personalizationNoneHint')}</p>
                  )}
                </div>
              )}

              {SHOW_FULL_AGENT_CONFIGURATION && (
                <div className="flex flex-col gap-1.5">
                  <Label id="agent-mode-label">{t('generation.agent.mode')}</Label>
                  <RadioGroup
                    aria-labelledby="agent-mode-label"
                    value={agentMode}
                    onValueChange={(value) =>
                      onAgentModeChange(value as 'original' | 'configuration' | 'personalization')
                    }
                    className="self-start"
                  >
                    <RadioGroupItem value="original">{t('generation.agent.modeOriginal')}</RadioGroupItem>
                    <RadioGroupItem value="configuration">{t('generation.agent.modeConfiguration')}</RadioGroupItem>
                    <RadioGroupItem value="personalization">{t('generation.agent.modePersonalization')}</RadioGroupItem>
                  </RadioGroup>
                </div>
              )}

              {SHOW_FULL_AGENT_CONFIGURATION && (agentMode === 'configuration' || agentMode === 'personalization') && (
                <div className="flex flex-col gap-1.5">
                  <Label>
                    {agentMode === 'personalization'
                      ? t('generation.agent.selectMappings')
                      : t('generation.agent.selectStoredConfigs')}
                  </Label>
                  {agentMode === 'personalization' ? (
                    storedAgentMappings.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t('generation.agent.noMappingsFound')}</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {storedAgentMappings.map((mapping) => (
                          <div key={mapping.id} className="flex items-center gap-2">
                            <Checkbox
                              id={`storedAgentMapping-${mapping.id}`}
                              checked={selectedStoredAgentConfigIds.includes(mapping.agentConfigurationId)}
                              onCheckedChange={() => onStoredAgentConfigToggle(mapping.agentConfigurationId)}
                            />
                            <Label htmlFor={`storedAgentMapping-${mapping.id}`} className="text-sm font-normal">
                              {mapping.userProfileLabel} → {mapping.agentConfigurationLabel} (
                              {new Date(mapping.savedAt).toLocaleString()})
                            </Label>
                          </div>
                        ))}
                        <p className="text-xs text-muted-foreground">{t('generation.agent.mappingsListHint')}</p>
                      </div>
                    )
                  ) : storedAgentConfigurations.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('generation.agent.noStoredConfigsFound')}</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {storedAgentConfigurations.map((entry) => (
                        <div key={entry.id} className="flex items-center gap-2">
                          <Checkbox
                            id={`storedAgentConfig-${entry.id}`}
                            checked={selectedStoredAgentConfigIds.includes(entry.id)}
                            onCheckedChange={() => onStoredAgentConfigToggle(entry.id)}
                          />
                          <Label htmlFor={`storedAgentConfig-${entry.id}`} className="text-sm font-normal">
                            {entry.name} ({new Date(entry.savedAt).toLocaleString()})
                          </Label>
                        </div>
                      ))}
                      <p className="text-xs text-muted-foreground">{t('generation.agent.storedConfigsListHint')}</p>
                    </div>
                  )}
                </div>
              )}

              {selectedAgentLanguages.length > 0 && (
                <div className="flex flex-col gap-2">
                  <Label>{t('generation.agent.selectedLanguages')}</Label>
                  <div className="flex flex-wrap gap-2">
                    {selectedAgentLanguages.map((language) => {
                      const languageLabel = t(`generation.agent.languages.${language}`, {
                        defaultValue: language.charAt(0).toUpperCase() + language.slice(1),
                      });
                      return (
                        <button
                          key={language}
                          type="button"
                          className="rounded-full border border-border/80 bg-muted/30 px-3 py-1 text-xs hover:bg-muted/60"
                          onClick={() =>
                            onSelectedAgentLanguagesChange(selectedAgentLanguages.filter((entry) => entry !== language))
                          }
                          aria-label={t('generation.agent.removeLanguage', { language: languageLabel })}
                        >
                          {languageLabel} ✕
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('generation.generate')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={configDialog === 'qiskit'}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog(setConfigDialog);
            qiskitValidation.resetTouched();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.qiskit.title')}</DialogTitle>
            <DialogDescription>{t('generation.qiskit.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onQiskitGenerate, qiskitValidation.isValid)} className="grid gap-4">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="qiskit-backend">{t('generation.qiskit.executionBackend')}</Label>
                <Select
                  value={qiskitBackend}
                  onValueChange={(value) => value && onQiskitBackendChange(value as QiskitConfig['backend'])}
                >
                  <SelectTrigger id="qiskit-backend">
                    <SelectValue placeholder={t('generation.qiskit.selectBackend')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aer_simulator">{t('generation.qiskit.backendAerSimulator')}</SelectItem>
                    <SelectItem value="fake_backend">{t('generation.qiskit.backendMockSimulation')}</SelectItem>
                    <SelectItem value="ibm_quantum">{t('generation.qiskit.backendIbmQuantum')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <FormField
                label={t('generation.qiskit.numberOfShots')}
                htmlFor="qiskit-shots"
                required
                error={qiskitValidation.getError('shots')}
              >
                <Input
                  id="qiskit-shots"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100000}
                  value={qiskitShots}
                  onChange={(event) => onQiskitShotsChange(Math.max(1, Number(event.target.value || 1024)))}
                  onBlur={() => qiskitValidation.markTouched('shots')}
                  className={
                    qiskitValidation.getError('shots')
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }
                />
              </FormField>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!qiskitValidation.isValid}>
                {t('generation.generate')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={configDialog === 'forecaster'}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog(setConfigDialog);
            forecasterValidation.resetTouched();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('generation.forecaster.title')}</DialogTitle>
            <DialogDescription>{t('generation.forecaster.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onForecasterGenerate, forecasterValidation.isValid)} className="grid gap-4">
            <div className="grid grid-cols-2 gap-4">
              {(['window', 'horizon', 'season', 'seed'] as const).map((key) => (
                <FormField
                  key={key}
                  label={t(`generation.forecaster.${key}`)}
                  htmlFor={`forecaster-${key}`}
                  required
                  error={forecasterValidation.getError(key)}
                  helperText={t(`generation.forecaster.${key}Hint`)}
                >
                  <Input
                    id={`forecaster-${key}`}
                    type="number"
                    inputMode="numeric"
                    min={key === 'seed' ? 0 : 1}
                    value={Number.isNaN(forecasterConfig[key]) ? '' : forecasterConfig[key]}
                    onChange={(event) =>
                      onForecasterConfigChange({
                        [key]: event.target.value === '' ? Number.NaN : Math.trunc(Number(event.target.value)),
                      })
                    }
                    onBlur={() => forecasterValidation.markTouched(key)}
                    className={
                      forecasterValidation.getError(key)
                        ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                        : ''
                    }
                  />
                </FormField>
              ))}
            </div>
            <FormField
              label={t('generation.forecaster.difference')}
              htmlFor="forecaster-difference"
              helperText={t('generation.forecaster.differenceHint')}
            >
              <Select
                value={DIFFERENCE_CHOICES.find((choice) => choice.lag === forecasterConfig.difference)?.value}
                onValueChange={(value) => {
                  const choice = DIFFERENCE_CHOICES.find((option) => option.value === value);
                  if (choice) onForecasterConfigChange({ difference: choice.lag });
                }}
              >
                <SelectTrigger id="forecaster-difference">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIFFERENCE_CHOICES.map((choice) => (
                    <SelectItem key={choice.value} value={choice.value}>
                      {t(`generation.forecaster.${choice.label}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <div className="flex flex-col gap-2">
              {(['log', 'calendar', 'standardize', 'channel_last'] as const).map((key) => (
                <div key={key} className="flex items-center gap-2">
                  <Checkbox
                    id={`forecaster-${key}`}
                    checked={forecasterConfig[key]}
                    onCheckedChange={(checked) => onForecasterConfigChange({ [key]: checked === true })}
                  />
                  <Label htmlFor={`forecaster-${key}`} className="font-normal">
                    {t(`generation.forecaster.${key === 'channel_last' ? 'channelLast' : key}`)}
                  </Label>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  closeDialog(setConfigDialog);
                  forecasterValidation.resetTouched();
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!forecasterValidation.isValid}>
                {t('generation.generate')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={configDialog === 'web_app_checklist'}
        onOpenChange={(open) => !open && closeDialog(setConfigDialog)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('generation.webApp.title')}</DialogTitle>
            <DialogDescription>{t('generation.webApp.description')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitWith(onWebAppGenerate, !!webAppChecklist?.canGenerate)} className="grid gap-4">
            {webAppChecklist ? (
              <div className="flex flex-col gap-4">
                {/* Required diagrams */}
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-muted-foreground">{t('generation.webApp.required')}</p>
                  <div className="flex flex-col gap-2">
                    <ChecklistRow diagram={webAppChecklist.classDiagram} />
                    <ChecklistRow diagram={webAppChecklist.guiDiagram} />
                  </div>
                </div>

                {/* Optional / informational */}
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-muted-foreground">{t('generation.webApp.optional')}</p>
                  <div className="flex flex-col gap-2">
                    <AgentChecklistRow diagram={webAppChecklist.agentDiagram} />
                  </div>
                </div>

                {/* Version selection — only when the GUI has page variants */}
                {webAppChecklist.hasAnyVariant && (
                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium text-muted-foreground">{t('generation.webApp.versions')}</p>
                    <p className="text-xs text-muted-foreground">{t('generation.webApp.versionsDescription')}</p>
                    <RadioGroup
                      value={webAppVersionMode}
                      onValueChange={(v) => onWebAppVersionModeChange(v as WebAppVersionMode)}
                      className="self-start"
                    >
                      <RadioGroupItem value="base">{t('generation.webApp.versionBase')}</RadioGroupItem>
                      <RadioGroupItem value="profile">{t('generation.webApp.versionProfile')}</RadioGroupItem>
                      <RadioGroupItem value="all">{t('generation.webApp.versionAll')}</RadioGroupItem>
                    </RadioGroup>
                    {webAppVersionMode === 'profile' && (
                      <Select
                        value={webAppSelectedProfileId}
                        onValueChange={(value) => value && onWebAppSelectedProfileIdChange(value)}
                      >
                        <SelectTrigger className="w-full" aria-label={t('generation.webApp.selectProfile')}>
                          <SelectValue placeholder={t('generation.webApp.selectProfile')} />
                        </SelectTrigger>
                        <SelectContent>
                          {webAppChecklist.variantProfiles.map((p) => (
                            <SelectItem key={p.profileId} value={p.profileId}>
                              {p.profileName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    {webAppVersionMode === 'all' && (
                      <p className="text-xs text-muted-foreground">{t('generation.webApp.versionAllHint')}</p>
                    )}
                  </div>
                )}

                {/* Hint */}
                <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{t('generation.webApp.referencesHint')}</span>
                </div>
              </div>
            ) : (
              <div className="p-3 text-sm text-destructive">{t('generation.webApp.noProjectLoaded')}</div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(setConfigDialog)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!webAppChecklist?.canGenerate}>
                {t('generation.generate')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};

// ─── Checklist row for the Web App pre-generation dialog ──────────────────────

const ChecklistRow: React.FC<{ diagram: WebAppChecklistDiagramInfo }> = ({ diagram }) => {
  const { t } = useTranslation();
  const { label, title, exists, hasContent, required, referencedFrom } = diagram;

  let Icon: typeof CheckCircle2;
  let iconClass: string;
  let status: string;
  let textClass: string;

  if (!exists && required) {
    Icon = XCircle;
    iconClass = 'text-destructive';
    status = t('generation.webApp.status.missing');
    textClass = 'text-destructive';
  } else if (exists && hasContent) {
    Icon = CheckCircle2;
    iconClass = 'text-success';
    status = t('generation.webApp.status.ready');
    textClass = 'text-foreground';
  } else if (exists && !hasContent && required) {
    Icon = AlertTriangle;
    iconClass = 'text-warning';
    status = t('generation.webApp.status.empty');
    textClass = 'text-warning';
  } else {
    // Optional and empty or missing -- will be skipped
    Icon = Circle;
    iconClass = 'text-muted-foreground';
    status = t('generation.webApp.status.skipped');
    textClass = 'text-muted-foreground';
  }

  const displayTitle = title || (exists ? t('generation.webApp.untitled') : t('generation.webApp.missing'));
  const emptyNote = exists && !hasContent ? t('generation.webApp.emptyWillBeSkipped') : '';

  return (
    <div className={`flex flex-col gap-0.5 rounded-md border border-border/60 px-3 py-2 text-sm ${textClass}`}>
      <div className="flex items-center gap-2">
        <Icon className={`size-4 shrink-0 ${iconClass}`} aria-hidden="true" />
        <span className="sr-only">{status}:</span>
        <span className="font-medium">{label}:</span>
        <span className="truncate">{`"${displayTitle}"${emptyNote}`}</span>
      </div>
      {referencedFrom && hasContent && (
        <div className="ml-6 text-xs text-muted-foreground">
          {t('generation.webApp.referencesClassDiagram', { title: referencedFrom })}
        </div>
      )}
      {!exists && required && (
        <div className="ml-6 text-xs text-destructive">{t('generation.webApp.diagramRequired')}</div>
      )}
      {exists && !hasContent && required && (
        <div className="ml-6 text-xs text-warning">{t('generation.webApp.diagramEmpty')}</div>
      )}
    </div>
  );
};

// ─── Agent checklist row — informational, not a blocker ───────────────────────

const AgentChecklistRow: React.FC<{ diagram: WebAppChecklistDiagramInfo }> = ({ diagram }) => {
  const { t } = useTranslation();
  const { label, exists } = diagram;

  // Agent diagrams are per-component in the GUI, so this is purely informational
  const Icon = exists ? Info : Circle;
  const textClass = 'text-muted-foreground';

  return (
    <div className={`flex flex-col gap-0.5 rounded-md border border-border/60 px-3 py-2 text-sm ${textClass}`}>
      <div className="flex items-center gap-2">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="font-medium">{label}:</span>
        <span className="truncate">{exists ? diagram.title : t('generation.webApp.noAgentDiagrams')}</span>
      </div>
      <div className="ml-6 text-xs text-muted-foreground">{t('generation.webApp.agentDiagramsHint')}</div>
    </div>
  );
};
