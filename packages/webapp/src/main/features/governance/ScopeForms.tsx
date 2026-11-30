import React from 'react';
import { useTranslation } from 'react-i18next';
import { EntryForm, SelectField, TextField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import { emptyDraft, scopeNames, taskActions } from './model';
import type { DraftFieldsProps, TaskKind } from './model';
import { readRepository, validateName, validateTask } from './validation';
import { RepositoryFields } from './RepositoryFields';
import { entryEditing } from './entryEditing';

const taskKinds: TaskKind[] = ['Pull request', 'MemberLifecycle'];

export function ScopeForms(props: DraftFieldsProps) {
  const { draft, updateDraft } = props;
  const { t } = useTranslation();
  const { document, project, activity, task } = draft;
  const projects = document.projects.map(({ name }) => name);
  const activities = document.activities.map(({ name }) => name);
  const projectEdit = entryEditing(props, 'projects', document.projects, ({ name, repository }) => {
    if (!repository) return { project: { ...emptyDraft.project, name } };
    const parts = repository.path.split('/');
    const repo = parts.pop() ?? '';
    return {
      project: {
        name,
        repository: { mode: 'manual', platform: repository.platform, owner: parts.join('/'), name: repo, url: '' },
      },
    };
  }, { project: emptyDraft.project });
  const activityEdit = entryEditing(props, 'activities', document.activities, (activity) => ({
    activity,
  }), { activity: emptyDraft.activity });
  const taskEdit = entryEditing(props, 'tasks', document.tasks, (task) => ({ task }), { task: emptyDraft.task });

  return (
    <div className="space-y-4">
      <GovernanceHelp>{t('governance.help.sections.scopes')}</GovernanceHelp>
      <EntryForm
        section="projects"
        addLabel={t('governance.add.project')}
        entries={document.projects.map(({ name, repository }) => (repository ? `${name} · ${repository.path}` : name))}
        editing={projectEdit.controls}
        onClear={() => updateDraft({ ...projectEdit.stop(), document: { ...document, projects: [] } })}
        onAdd={() => {
          const current = { ...document, projects: projectEdit.others };
          const error = validateName(project.name, scopeNames(current));
          if (error) return error;
          const repository = readRepository(project.repository, current);
          if (repository.error) return repository.error;
          updateDraft({
            ...projectEdit.stop(),
            document: {
              ...document,
              projects: projectEdit.replace({ name: project.name.trim(), repository: repository.value }),
            },
          });
        }}
      >
        <TextField
          label={t('governance.fields.name')}
          value={project.name}
          placeholder={t('governance.help.placeholders.projectName')}
          helperText={t('governance.help.fields.projectName')}
          onChange={(name) => updateDraft({ project: { ...project, name } })}
          readOnly={projectEdit.index !== undefined}
          required
        />
        <RepositoryFields
          context="project"
          input={project.repository}
          onChange={(repository) => updateDraft({ project: { ...project, repository } })}
        />
      </EntryForm>

      <EntryForm
        section="activities"
        addLabel={t('governance.add.activity')}
        entries={document.activities.map(({ name, project: parent }) => (parent ? `${parent} / ${name}` : name))}
        editing={activityEdit.controls}
        onClear={() => updateDraft({ ...activityEdit.clear(), document: { ...document, activities: [] } })}
        onAdd={() => {
          const error = validateName(activity.name, scopeNames({ ...document, activities: activityEdit.others }));
          if (error) return error;
          if (activity.project && !projects.includes(activity.project)) return 'unknownParent';
          updateDraft({
            ...activityEdit.stop(),
            document: {
              ...document,
              activities: activityEdit.replace({ ...activity, name: activity.name.trim() }),
            },
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={activity.name}
            placeholder={t('governance.help.placeholders.activityName')}
            helperText={t('governance.help.fields.activityName')}
            onChange={(name) => updateDraft({ activity: { ...activity, name } })}
            readOnly={activityEdit.index !== undefined}
            required
          />
          <SelectField
            label={t('governance.fields.parentProject')}
            helperText={t('governance.help.fields.parentProject')}
            value={activity.project ?? ''}
            options={projects}
            onChange={(projectName) => updateDraft({ activity: { ...activity, project: projectName || undefined } })}
            optional
          />
        </div>
      </EntryForm>

      <EntryForm
        section="tasks"
        addLabel={t('governance.add.task')}
        entries={document.tasks.map(({ name, kind }) => (kind ? `${name} · ${kind}` : name))}
        editing={taskEdit.controls}
        onClear={() => updateDraft({ ...taskEdit.clear(), document: { ...document, tasks: [] } })}
        onAdd={() => {
          const error = validateTask(task, { ...document, tasks: taskEdit.others });
          if (error) return error;
          updateDraft({
            ...taskEdit.stop(),
            document: { ...document, tasks: taskEdit.replace({ ...task, name: task.name.trim() }) },
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={task.name}
            placeholder={t('governance.help.placeholders.taskName')}
            helperText={t('governance.help.fields.taskName')}
            onChange={(name) => updateDraft({ task: { ...task, name } })}
            readOnly={taskEdit.index !== undefined}
            required
          />
          <SelectField
            label={t('governance.fields.parentActivity')}
            helperText={t('governance.help.fields.parentActivity')}
            value={task.activity ?? ''}
            options={activities}
            onChange={(parent) => updateDraft({ task: { ...task, activity: parent || undefined } })}
            optional
          />
          <SelectField
            label={t('governance.fields.taskType')}
            helperText={t('governance.help.fields.taskType')}
            value={task.kind ?? ''}
            options={taskKinds}
            onChange={(kind) => updateDraft({ task: { ...task, kind: kind || undefined, action: undefined } })}
            optional
          />
          {task.kind && (
            <SelectField
              label={t('governance.fields.action')}
              helperText={t('governance.help.fields.action')}
              value={task.action ?? ''}
              options={taskActions[task.kind]}
              onChange={(action) => updateDraft({ task: { ...task, action: action || undefined } })}
              optional
            />
          )}
        </div>
      </EntryForm>
    </div>
  );
}
