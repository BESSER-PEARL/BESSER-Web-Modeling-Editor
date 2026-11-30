import React from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField, TextField } from './fields';
import { platforms } from './model';
import type { RepositoryInput } from './model';
import { parseRepositoryUrl } from './validation';

const modes = ['none', 'url', 'manual'] as const;

export function RepositoryFields({
  context,
  input,
  onChange,
}: {
  context: 'template' | 'project';
  input: RepositoryInput;
  onChange: (input: RepositoryInput) => void;
}) {
  const { t } = useTranslation();
  const parsed = input.mode === 'url' ? parseRepositoryUrl(input.url) : undefined;
  const repository = `${context}Repository`;

  return (
    <div className="space-y-3">
      <SelectField
        label={t('governance.repository.label')}
        helperText={t(`governance.help.fields.${repository}`)}
        value={input.mode}
        options={modes}
        optionLabel={(mode) => t(`governance.repository.${mode}`)}
        onChange={(mode) => onChange({ ...input, mode: mode || 'none' })}
      />
      {input.mode === 'url' && (
        <>
          <TextField
            label={t('governance.repository.urlLabel')}
            helperText={t(`governance.help.fields.${repository}Url`)}
            value={input.url}
            onChange={(url) => onChange({ ...input, url })}
            placeholder={t(`governance.help.placeholders.${repository}Url`)}
            required
          />
          {parsed && (
            <p className="break-words text-sm text-muted-foreground">
              {parsed.platform} · {parsed.path}
            </p>
          )}
        </>
      )}
      {input.mode === 'manual' && (
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label={t('governance.repository.platform')}
            value={input.platform}
            options={platforms}
            onChange={(platform) => onChange({ ...input, platform: platform || 'GitHub' })}
          />
          <TextField
            label={t('governance.repository.owner')}
            helperText={t(`governance.help.fields.${repository}Owner`)}
            placeholder={t(`governance.help.placeholders.${repository}Owner`)}
            value={input.owner}
            onChange={(owner) => onChange({ ...input, owner })}
            required
          />
          <TextField
            label={t('governance.repository.name')}
            helperText={t(`governance.help.fields.${repository}Name`)}
            placeholder={t(`governance.help.placeholders.${repository}Name`)}
            value={input.name}
            onChange={(name) => onChange({ ...input, name })}
            required
          />
        </div>
      )}
    </div>
  );
}
