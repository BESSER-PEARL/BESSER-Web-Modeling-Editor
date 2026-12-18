import React from 'react';
import { useTranslation } from 'react-i18next';
import { EntryForm, NumberField, SelectField, TextField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import { emptyDraft, genders, languages, races } from './model';
import type { DraftFieldsProps, GovernanceDocument } from './model';
import { validateParticipant, validateProfile } from './validation';
import { entryEditing } from './entryEditing';

const agentScores = ['confidence', 'autonomy', 'explainability'] as const;

export function ParticipantForms(props: DraftFieldsProps) {
  const { draft, updateDraft } = props;
  const { t } = useTranslation();
  const { document, profile, role, individual, agent } = draft;
  const roles = document.roles.map(({ name }) => name);
  const profiles = document.profiles.map(({ name }) => name);
  const roleEdit = entryEditing(props, 'roles', document.roles, (role) => ({ role }), { role: emptyDraft.role });
  const individualEdit = entryEditing(props, 'individuals', document.individuals,
    (individual) => ({ individual }), { individual: emptyDraft.individual });
  const agentEdit = entryEditing(props, 'agents', document.agents, (agent) => ({ agent }), { agent: emptyDraft.agent });
  const profileEdit = entryEditing(props, 'profiles', document.profiles, (profile) => ({ profile }), { profile: emptyDraft.profile });

  const addParticipant = <K extends 'roles' | 'individuals' | 'agents'>(
    collection: K,
    participant: GovernanceDocument[K][number],
    editing: ReturnType<typeof entryEditing<GovernanceDocument[K][number]>>,
  ) => {
    const error = validateParticipant(participant, { ...document, [collection]: editing.others });
    if (error) return error;
    updateDraft({
      ...editing.stop(),
      document: {
        ...document,
        [collection]: editing.replace({ ...participant, name: participant.name.trim() }),
      },
    });
  };

  return (
    <div className="space-y-4">
      <GovernanceHelp>{t('governance.help.sections.participants')}</GovernanceHelp>
      <EntryForm
        section="roles"
        addLabel={t('governance.add.role')}
        entries={roles}
        editing={roleEdit.controls}
        onClear={() => updateDraft({ ...roleEdit.clear(), document: { ...document, roles: [] } })}
        onAdd={() => addParticipant('roles', role, roleEdit)}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={role.name}
            placeholder={t('governance.help.placeholders.roleName')}
            onChange={(name) => updateDraft({ role: { ...role, name } })}
            readOnly={roleEdit.index !== undefined}
            required
          />
          <NumberField
            label={t('governance.fields.voteValue')}
            helperText={t('governance.help.fields.roleVoteValue')}
            value={role.voteValue}
            min={0}
            onChange={(voteValue) => updateDraft({ role: { ...role, voteValue } })}
          />
        </div>
      </EntryForm>

      <EntryForm
        section="individuals"
        addLabel={t('governance.add.individual')}
        entries={document.individuals.map(({ name, role: roleName }) => (roleName ? `${name} · ${roleName}` : name))}
        editing={individualEdit.controls}
        onClear={() => updateDraft({ ...individualEdit.clear(), document: { ...document, individuals: [] } })}
        onAdd={() => addParticipant('individuals', individual, individualEdit)}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={individual.name}
            placeholder={t('governance.help.placeholders.individualName')}
            onChange={(name) => updateDraft({ individual: { ...individual, name } })}
            readOnly={individualEdit.index !== undefined}
            required
          />
          <NumberField
            label={t('governance.fields.voteValue')}
            helperText={t('governance.help.fields.individualVoteValue')}
            value={individual.voteValue}
            min={0}
            onChange={(voteValue) => updateDraft({ individual: { ...individual, voteValue } })}
          />
          <SelectField
            label={t('governance.fields.profile')}
            helperText={t('governance.help.fields.profile')}
            value={individual.profile ?? ''}
            options={profiles}
            onChange={(profileName) =>
              updateDraft({ individual: { ...individual, profile: profileName || undefined } })
            }
            optional
          />
          <SelectField
            label={t('governance.fields.role')}
            helperText={t('governance.help.fields.individualRole')}
            value={individual.role ?? ''}
            options={roles}
            onChange={(roleName) => updateDraft({ individual: { ...individual, role: roleName || undefined } })}
            optional
          />
        </div>
      </EntryForm>

      <EntryForm
        section="agents"
        addLabel={t('governance.add.agent')}
        entries={document.agents.map(({ name, role: roleName }) => (roleName ? `${name} · ${roleName}` : name))}
        editing={agentEdit.controls}
        onClear={() => updateDraft({ ...agentEdit.clear(), document: { ...document, agents: [] } })}
        onAdd={() => addParticipant('agents', agent, agentEdit)}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={agent.name}
            placeholder={t('governance.help.placeholders.agentName')}
            onChange={(name) => updateDraft({ agent: { ...agent, name } })}
            readOnly={agentEdit.index !== undefined}
            required
          />
          <NumberField
            label={t('governance.fields.voteValue')}
            helperText={t('governance.help.fields.agentVoteValue')}
            value={agent.voteValue}
            min={0}
            onChange={(voteValue) => updateDraft({ agent: { ...agent, voteValue } })}
          />
          {agentScores.map((score) => (
            <NumberField
              key={score}
              label={t(`governance.fields.${score}`)}
              helperText={t(`governance.help.fields.${score}`)}
              placeholder={t(`governance.help.placeholders.${score}`)}
              value={agent[score]}
              min={0}
              max={1}
              onChange={(value) => updateDraft({ agent: { ...agent, [score]: value } })}
            />
          ))}
          <SelectField
            label={t('governance.fields.role')}
            helperText={t('governance.help.fields.agentRole')}
            value={agent.role ?? ''}
            options={roles}
            onChange={(roleName) => updateDraft({ agent: { ...agent, role: roleName || undefined } })}
            optional
          />
        </div>
      </EntryForm>

      <EntryForm
        section="profiles"
        addLabel={t('governance.add.profile')}
        entries={profiles}
        editing={profileEdit.controls}
        onClear={() => updateDraft({ ...profileEdit.clear(), document: { ...document, profiles: [] } })}
        onAdd={() => {
          const value = { ...profile, name: profile.name.trim(), language: profile.language?.trim() };
          const error = validateProfile(value, { ...document, profiles: profileEdit.others });
          if (error) return error;
          updateDraft({
            ...profileEdit.stop(),
            document: { ...document, profiles: profileEdit.replace(value) },
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={profile.name}
            helperText={t('governance.help.fields.profileName')}
            placeholder={t('governance.help.placeholders.profileName')}
            onChange={(name) => updateDraft({ profile: { ...profile, name } })}
            readOnly={profileEdit.index !== undefined}
            required
          />
          <SelectField
            label={t('governance.fields.gender')}
            helperText={t('governance.help.fields.optionalAttribute')}
            value={profile.gender ?? ''}
            options={genders}
            onChange={(gender) => updateDraft({ profile: { ...profile, gender: gender || undefined } })}
            optional
          />
          <SelectField
            label={t('governance.fields.race')}
            helperText={t('governance.help.fields.optionalAttribute')}
            value={profile.race ?? ''}
            options={races}
            onChange={(race) => updateDraft({ profile: { ...profile, race: race || undefined } })}
            optional
          />
          <TextField
            label={t('governance.fields.language')}
            helperText={t('governance.help.fields.optionalAttribute')}
            value={profile.language}
            suggestions={languages}
            onChange={(language) => updateDraft({ profile: { ...profile, language } })}
          />
        </div>
      </EntryForm>
    </div>
  );
}
