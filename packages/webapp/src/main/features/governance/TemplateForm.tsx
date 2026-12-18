import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { GovernanceHelp } from './GovernanceHelp';
import { SelectField } from './fields';
import { emptyDraft } from './model';
import type { DraftFieldsProps } from './model';
import { RepositoryFields } from './RepositoryFields';
import { createFromTemplate, governanceTemplates } from './templates';
import type { TemplateId } from './templates';
import { readRepository } from './validation';

const templateIds = Object.keys(governanceTemplates) as TemplateId[];

export function TemplateForm({ draft, updateDraft }: DraftFieldsProps) {
  const { t } = useTranslation();
  const [error, setError] = useState<string>();
  const [applied, setApplied] = useState(false);
  const { templateRepository } = draft;
  const selected = templateIds.find((id) => id === draft.template);

  function applyTemplate() {
    if (!selected) {
      setError('templateRequired');
      return;
    }
    const repository = readRepository(templateRepository);
    setError(repository.error);
    if (repository.error) return;
    updateDraft({
      ...emptyDraft,
      template: selected,
      templateRepository,
      document: createFromTemplate(selected, repository.value),
    });
    setApplied(true);
  }

  return (
    <section className="space-y-4 rounded-lg border bg-card p-4 shadow-sm">
      <h2 className="font-semibold">{t('governance.sections.templates')}</h2>
      <GovernanceHelp>{t('governance.help.sections.templates')}</GovernanceHelp>
      <SelectField
        label={t('governance.fields.template')}
        helperText={t('governance.help.fields.template')}
        value={selected ?? ''}
        options={templateIds}
        optionLabel={(id) => t(`governance.templates.${id}.name`)}
        onChange={(template) => {
          setApplied(false);
          setError(undefined);
          updateDraft({ template });
        }}
      />
      <GovernanceHelp>
        {selected ? t(`governance.templates.${selected}.description`) : t('governance.help.templatePrompt')}
      </GovernanceHelp>
      <RepositoryFields
        context="template"
        input={templateRepository}
        onChange={(input) => {
          setApplied(false);
          updateDraft({ templateRepository: input });
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`governance.errors.${error}`)}
        </p>
      )}
      {applied && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('governance.templateApplied')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" onClick={applyTemplate}>
          {t('governance.applyTemplate')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('governance.templateReplaces')}</p>
      </div>
    </section>
  );
}
