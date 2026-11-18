import React from 'react';
import { useTranslation } from 'react-i18next';
import { Database, FileSpreadsheet, Loader2, Sparkles } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FormField } from '@/components/ui/form-field';
import { useFieldValidation } from '../../shared/hooks/useFieldValidation';
import { SdmxSourceFields, isSdmxSourceComplete, useSdmxProviders, type SdmxSourceValue } from './SdmxSourceFields';
import { PerspectivePicker } from './ProjectHubFormFields';
import { readableFileSize, defaultForm } from './projectHubHelpers';

interface ProjectHubSpreadsheetStepProps {
  form: typeof defaultForm;
  onFormChange: React.Dispatch<React.SetStateAction<typeof defaultForm>>;
  validation: ReturnType<typeof useFieldValidation<'name'>>;
  perspectiveKey: string;
  onPerspectiveChange: (key: string) => void;
  dataSource: 'files' | 'sdmx';
  onDataSourceChange: (source: 'files' | 'sdmx') => void;
  files: File[];
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  sdmxSource: SdmxSourceValue;
  onSdmxSourceChange: (value: SdmxSourceValue) => void;
  sdmxProviders: ReturnType<typeof useSdmxProviders>;
  isBusy: boolean;
  onStartFromFiles: () => void | Promise<void>;
  onStartFromSdmx: () => void | Promise<void>;
}

/** The "From data" step of ProjectHubDialog: CSV/XLSX files or an SDMX dataflow. */
export const ProjectHubSpreadsheetStep: React.FC<ProjectHubSpreadsheetStepProps> = ({
  form,
  onFormChange,
  validation,
  perspectiveKey,
  onPerspectiveChange,
  dataSource,
  onDataSourceChange,
  files: spreadsheetFiles,
  fileInputRef,
  sdmxSource,
  onSdmxSourceChange,
  sdmxProviders,
  isBusy,
  onStartFromFiles,
  onStartFromSdmx,
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="border-border shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg tracking-tight">{t('project.hub.spreadsheet.cardTitle')}</CardTitle>
            <CardDescription>{t('project.hub.spreadsheet.cardDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FormField
              label={t('project.field.name')}
              htmlFor="spreadsheet-project-name"
              required
              error={validation.getError('name')}
            >
              <Input
                id="spreadsheet-project-name"
                name="spreadsheet-project-name"
                autoComplete="off"
                spellCheck={false}
                value={form.name}
                onChange={(event) => onFormChange((previous) => ({ ...previous, name: event.target.value }))}
                onBlur={() => validation.markTouched('name')}
                placeholder="My_Spreadsheet_Project…"
                className={
                  validation.getError('name')
                    ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                    : ''
                }
              />
            </FormField>
            <FormField label={t('project.field.owner')} htmlFor="spreadsheet-project-owner">
              <Input
                id="spreadsheet-project-owner"
                name="spreadsheet-project-owner"
                autoComplete="name"
                value={form.owner}
                onChange={(event) => onFormChange((previous) => ({ ...previous, owner: event.target.value }))}
                placeholder="BESSER User…"
              />
            </FormField>
            <FormField label={t('project.field.description')} htmlFor="spreadsheet-project-description">
              <Textarea
                id="spreadsheet-project-description"
                value={form.description}
                onChange={(event) => onFormChange((previous) => ({ ...previous, description: event.target.value }))}
                placeholder={t('project.field.descriptionPlaceholder')}
                className="min-h-24"
              />
            </FormField>
            <PerspectivePicker selected={perspectiveKey} onSelect={onPerspectiveChange} idPrefix="spreadsheet" />

            <FormField label={t('project.hub.spreadsheet.sourceLabel')} htmlFor="data-source">
              <div
                id="data-source"
                role="radiogroup"
                aria-label={t('project.hub.spreadsheet.sourceLabel')}
                className="grid grid-cols-2 gap-2"
              >
                {[
                  {
                    key: 'files' as const,
                    icon: FileSpreadsheet,
                    label: t('project.hub.spreadsheet.sourceTabFiles'),
                  },
                  { key: 'sdmx' as const, icon: Database, label: t('project.hub.spreadsheet.sourceTabSdmx') },
                ].map(({ key, icon: Icon, label }) => {
                  const active = dataSource === key;
                  return (
                    <Button
                      key={key}
                      type="button"
                      variant={active ? 'default' : 'outline'}
                      size="sm"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onDataSourceChange(key)}
                      disabled={isBusy}
                      className="gap-2"
                      data-testid={`data-source-${key}`}
                    >
                      <Icon className="size-4" />
                      {label}
                    </Button>
                  );
                })}
              </div>
            </FormField>

            {dataSource === 'files' ? (
              <>
                <div className="rounded-xl border-2 border-dashed border-border bg-muted/10 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-sm font-semibold tracking-tight">{t('project.hub.spreadsheet.sourceFiles')}</p>
                    <Badge variant="secondary" className="rounded-full font-mono text-3xs">
                      {spreadsheetFiles.length}
                    </Badge>
                  </div>
                  <Button
                    variant="outline"
                    className="w-full gap-2 border-brand/20 text-brand shadow-xs hover:border-brand/30 hover:bg-accent"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isBusy}
                  >
                    <FileSpreadsheet className="size-4" />
                    {t('project.hub.spreadsheet.selectFiles')}
                  </Button>
                  {spreadsheetFiles.length > 0 && (
                    <div className="mt-3 flex flex-col gap-1.5">
                      {spreadsheetFiles.map((file) => (
                        <div
                          key={`${file.name}-${file.size}`}
                          className="flex items-center justify-between rounded-lg border border-border bg-background/80 dark:bg-muted px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium">{file.name}</span>
                          <span className="font-mono text-3xs text-muted-foreground">
                            {readableFileSize(file.size)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <Button
                  onClick={() => void onStartFromFiles()}
                  disabled={isBusy || !validation.isValid || spreadsheetFiles.length === 0}
                  className="w-full gap-2"
                >
                  {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                  {t('project.hub.spreadsheet.submit')}
                </Button>
              </>
            ) : (
              <>
                <div className="rounded-xl border-2 border-dashed border-border bg-muted/10 p-4">
                  <SdmxSourceFields
                    value={sdmxSource}
                    onChange={onSdmxSourceChange}
                    providers={sdmxProviders.providers}
                    customUrlAllowed={sdmxProviders.customUrlAllowed}
                    loading={sdmxProviders.loading}
                    failed={sdmxProviders.failed}
                    disabled={isBusy}
                  />
                </div>
                <Button
                  onClick={() => void onStartFromSdmx()}
                  disabled={isBusy || !validation.isValid || !isSdmxSourceComplete(sdmxSource)}
                  className="w-full gap-2"
                >
                  {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                  {t('project.hub.spreadsheet.sdmxSubmit')}
                </Button>
                {/* Always rendered: screen readers announce a live region's changes, not its arrival. */}
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {isBusy ? t('project.hub.spreadsheet.sdmxWait') : ''}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="border-border shadow-xs">
          <CardHeader>
            <CardTitle className="text-base tracking-tight">{t('project.hub.spreadsheet.howTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-xs text-muted-foreground">
            <div className="flex items-start gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-3xs font-bold text-brand">
                1
              </span>
              <p>{t('project.hub.spreadsheet.step1')}</p>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-3xs font-bold text-brand">
                2
              </span>
              <p>{t(dataSource === 'sdmx' ? 'project.hub.spreadsheet.sdmxStep2' : 'project.hub.spreadsheet.step2')}</p>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-3xs font-bold text-brand">
                3
              </span>
              <p>{t('project.hub.spreadsheet.step3')}</p>
            </div>
            <p className="mt-1 rounded-lg bg-muted/30 px-3 py-2 font-mono text-3xs tracking-wide">
              {t(dataSource === 'sdmx' ? 'project.hub.spreadsheet.sdmxAccepted' : 'project.hub.spreadsheet.accepted')}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
