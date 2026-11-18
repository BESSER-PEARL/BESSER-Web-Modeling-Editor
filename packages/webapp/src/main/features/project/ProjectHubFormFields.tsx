import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Github } from 'lucide-react';
import { FormField } from '@/components/ui/form-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InterfaceMode } from '../../shared/types/project';
import { PERSPECTIVES } from '../../shared/perspectives';
import { normalizeProjectName } from '../../shared/utils/projectName';
import { repoSlug } from './saveProjectOnGithub';

// The pickers and fields of the create / spreadsheet forms of ProjectHubDialog.

// Low-code vs agentic picker shown inside the create form. Seeded from the
// landing choice (pendingPreferredInterface) so clicking "Describe it" on the
// landing preselects Agentic here, and vice versa; the user can still flip it.
// When Agentic is chosen the modelling-perspective picker is hidden (below),
// since the agentic path drops the user straight into the assistant drawer.
export const InterfaceModePicker: React.FC<{
  selected: InterfaceMode | null;
  onSelect: (mode: InterfaceMode) => void;
}> = ({ selected, onSelect }) => {
  const { t } = useTranslation();
  const mode: InterfaceMode = selected ?? 'model';
  const options: { key: InterfaceMode; label: string; description: string }[] = [
    {
      key: 'model',
      label: t('project.hub.interface.model.label', { defaultValue: 'Low-code' }),
      description: t('project.hub.interface.model.description', {
        defaultValue: 'Build visually with UML diagrams on the modelling canvas.',
      }),
    },
    {
      key: 'agent',
      label: t('project.hub.interface.agent.label', { defaultValue: 'Agentic' }),
      description: t('project.hub.interface.agent.description', {
        defaultValue: 'Describe your app in natural language; the assistant builds it.',
      }),
    },
  ];
  const label = t('project.hub.interface.label', { defaultValue: 'View' });
  return (
    <FormField
      label={label}
      htmlFor="create-interface-mode"
      helperText={t('project.hub.interface.helper', {
        defaultValue: "Choose how you'll build. You can switch anytime from the assistant drawer.",
      })}
    >
      <div id="create-interface-mode" role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = opt.key === mode;
          return (
            <Button
              key={opt.key}
              type="button"
              variant={active ? 'default' : 'outline'}
              size="sm"
              role="radio"
              aria-checked={active}
              title={opt.description}
              onClick={() => onSelect(opt.key)}
              data-testid={`create-interface-${opt.key}`}
            >
              {opt.label}
            </Button>
          );
        })}
      </div>
    </FormField>
  );
};

export const PerspectivePicker: React.FC<{
  selected: string;
  onSelect: (key: string) => void;
  idPrefix: string;
}> = ({ selected, onSelect, idPrefix }) => {
  const { t } = useTranslation();
  return (
    <FormField
      label={t('project.hub.perspective.label')}
      htmlFor={`${idPrefix}-perspective`}
      helperText={t('project.hub.perspective.helper')}
    >
      <div
        id={`${idPrefix}-perspective`}
        role="radiogroup"
        aria-label={t('project.hub.perspective.label')}
        className="flex flex-wrap gap-2"
      >
        {PERSPECTIVES.map((preset) => {
          const active = preset.key === selected;
          return (
            <Button
              key={preset.key}
              type="button"
              variant={active ? 'default' : 'outline'}
              size="sm"
              role="radio"
              aria-checked={active}
              title={preset.description}
              onClick={() => onSelect(preset.key)}
              data-testid={`${idPrefix}-perspective-${preset.key}`}
            >
              {preset.label}
            </Button>
          );
        })}
      </div>
    </FormField>
  );
};

// "Save it on GitHub": a checkbox (on by default) when signed in, a connect link otherwise.
export const SaveOnGithubField: React.FC<{
  isAuthenticated: boolean;
  saveOnGithub: boolean;
  onSaveOnGithubChange: (value: boolean) => void;
  onConnect: () => void;
  projectName: string;
}> = ({ isAuthenticated, saveOnGithub, onSaveOnGithubChange, onConnect, projectName }) => {
  const { t } = useTranslation();
  const title = (
    <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
      <Github aria-hidden className="size-3.5" />
      {t('project.hub.create.github.label', { defaultValue: 'Save it on GitHub' })}
    </span>
  );
  if (!isAuthenticated) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5">
        <span className="min-w-0">
          {title}
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {t('project.hub.create.github.connectHint', {
              defaultValue: 'Connect GitHub to keep this project in a private repository of your own.',
            })}
          </span>
        </span>
        <Button
          type="button"
          variant="link"
          size="xs"
          className="shrink-0 px-0"
          onClick={onConnect}
          data-testid="create-github-connect"
        >
          {t('project.hub.create.github.connect', { defaultValue: 'Connect GitHub' })}
        </Button>
      </div>
    );
  }
  return (
    <label
      htmlFor="create-save-github"
      className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2.5 transition-colors hover:border-brand/30"
    >
      <Checkbox
        id="create-save-github"
        className="mt-0.5"
        checked={saveOnGithub}
        onCheckedChange={onSaveOnGithubChange}
        data-testid="create-save-github"
      />
      <span className="min-w-0">
        {title}
        <span className="mt-0.5 block text-xs text-muted-foreground">
          <Trans
            i18nKey="project.hub.create.github.privateRepo"
            defaults="A private repository named <repo>{{repo}}</repo> keeps your model and code."
            values={{ repo: repoSlug(normalizeProjectName(projectName)) }}
            components={{ repo: <code className="break-all font-mono text-2xs text-foreground" /> }}
          />
        </span>
      </span>
    </label>
  );
};
