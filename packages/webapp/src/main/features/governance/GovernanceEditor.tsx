import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppDispatch, useAppSelector } from '../../app/store/hooks';
import { selectProject, selectProjectId } from '../../app/store/workspaceSlice';
import { reportError } from '../../shared/services/errors/reportError';
import { downloadFile } from '../../shared/utils/download';
import { selectGovernanceDraft, updateGovernanceDraft, syncGovernanceParticipants } from './drafts';
import { ParticipantForms } from './ParticipantForms';
import { PolicyForms } from './PolicyForms';
import { ScopeForms } from './ScopeForms';
import { TemplateForm } from './TemplateForm';
import { GovernanceHelp } from './GovernanceHelp';
import { serializeGovernance } from './serialize';
import { teamProfileOptions } from './teamProfiles';
import type { DraftFieldsProps, GovernanceDraft } from './model';

const sections = {
  templates: TemplateForm,
  scopes: ScopeForms,
  participants: ParticipantForms,
  policies: PolicyForms,
};
const tabs = Object.keys(sections) as Array<keyof typeof sections>;

function PolicyPreview({ dsl }: { dsl: string }) {
  const { t } = useTranslation();
  const headingId = useId();
  const [copied, setCopied] = useState('');

  async function copyPolicy() {
    try {
      await navigator.clipboard.writeText(dsl);
      setCopied(dsl);
    } catch (error) {
      reportError(t('governance.errors.copy'), { error });
    }
  }

  function downloadPolicy() {
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
    downloadFile(dsl, `governance_policy_${timestamp}.txt`);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-3 rounded-lg border bg-card p-4 shadow-sm lg:sticky lg:top-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="font-semibold">
          {t('governance.preview.title')}
        </h2>
        <div className="flex flex-wrap gap-1">
          <Button type="button" size="sm" variant="ghost" disabled={!dsl} onClick={() => void copyPolicy()}>
            <Copy className="mr-1.5 size-4" aria-hidden="true" />
            {dsl && dsl === copied ? t('governance.preview.copied') : t('governance.preview.copy')}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!dsl} onClick={downloadPolicy}>
            <Download className="mr-1.5 size-4" aria-hidden="true" />
            {t('governance.preview.download')}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{t('governance.help.preview')}</p>
      <pre
        aria-label={t('governance.preview.title')}
        tabIndex={0}
        className="max-h-[60vh] min-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs leading-relaxed"
      >
        {dsl || t('governance.preview.empty')}
      </pre>
    </section>
  );
}

export function GovernanceWorkspace({
  draft,
  updateDraft,
  dsl,
  embedded = false,
  teamProfiles,
}: DraftFieldsProps & { dsl: string; embedded?: boolean }) {
  const { t } = useTranslation();
  const CurrentSection = sections[draft.tab];

  return (
    <div className={embedded ? 'min-h-0 overflow-auto' : 'h-full overflow-auto bg-background'}>
      <div className={embedded ? 'space-y-4 px-1 pb-1' : 'mx-auto max-w-screen-2xl space-y-5 p-4 sm:p-6'}>
        {!embedded && <header className="space-y-1">
          <h1 className="text-xl font-semibold text-foreground sm:text-2xl">{t('nav.route.governance')}</h1>
          <p className="text-sm text-muted-foreground">{t('governance.description')}</p>
        </header>}
        <details open={draft.tab === 'templates'} className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
            {t('governance.help.overviewTitle')}
          </summary>
          <div className="border-t p-4">
            <GovernanceHelp>{t('governance.help.overview')}</GovernanceHelp>
          </div>
        </details>
        <nav className="flex flex-wrap gap-1 border-b pb-2" aria-label={t('nav.route.governance')}>
          {tabs.map((tab) => (
            <Button
              key={tab}
              type="button"
              size="sm"
              variant={draft.tab === tab ? 'secondary' : 'ghost'}
              aria-pressed={draft.tab === tab}
              onClick={() => updateDraft({ tab })}
            >
              {t(`governance.tabs.${tab}`)}
            </Button>
          ))}
        </nav>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <CurrentSection draft={draft} updateDraft={updateDraft} allowEntryEdits={embedded} teamProfiles={teamProfiles} />
          <PolicyPreview dsl={dsl} />
        </div>
      </div>
    </div>
  );
}

function ProjectGovernanceWorkspace({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch();
  const draft = useAppSelector((state) => selectGovernanceDraft(state, projectId));
  const project = useAppSelector(selectProject);
  const teamProfiles = useMemo(() => teamProfileOptions(project?.teamCardModel), [project?.teamCardModel]);
  useEffect(() => {
    if (project?.teamCardModel) dispatch(syncGovernanceParticipants({ projectId, profiles: teamProfiles }));
  }, [dispatch, projectId, project?.teamCardModel, teamProfiles]);
  const dsl = useMemo(() => serializeGovernance(draft.document), [draft.document]);
  const updateDraft = (changes: Partial<GovernanceDraft>) => dispatch(updateGovernanceDraft({ projectId, changes }));
  return <GovernanceWorkspace draft={draft} updateDraft={updateDraft} dsl={dsl} teamProfiles={teamProfiles} />;
}

export function GovernanceEditor() {
  const projectId = useAppSelector(selectProjectId);
  return projectId ? <ProjectGovernanceWorkspace key={projectId} projectId={projectId} /> : null;
}
