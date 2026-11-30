import React from 'react';
import { useTranslation } from 'react-i18next';
import { EntryForm, NumberField, SelectField, TextField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import { emptyDraft, genders, languages, races } from './model';
import type { DraftFieldsProps, GovernanceDocument, GovernanceDraft } from './model';
import { validateParticipant, validateProfile } from './validation';

const agentScores = ['confidence', 'autonomy', 'explainability'] as const;

export function ParticipantForms({ draft, updateDraft }: DraftFieldsProps) {
  const { t } = useTranslation();
  const { document, profile, role, individual, agent } = draft;
  const roles = document.roles.map(({ name }) => name);
  const profiles = document.profiles.map(({ name }) => name);

  const addParticipant = <K extends 'roles' | 'individuals' | 'agents'>(
    collection: K,
    participant: GovernanceDocument[K][number],
    reset: Partial<GovernanceDraft>,
  ) => {
    const error = validateParticipant(participant, document);
    if (error) return error;
    updateDraft({
      ...reset,
      document: {
        ...document,
        [collection]: [...document[collection], { ...participant, name: participant.name.trim() }],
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
        onClear={() => updateDraft({ document: { ...document, roles: [] } })}
        onAdd={() => addParticipant('roles', role, { role: emptyDraft.role })}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={role.name}
            placeholder={t('governance.help.placeholders.roleName')}
            onChange={(name) => updateDraft({ role: { ...role, name } })}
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
        onClear={() => updateDraft({ document: { ...document, individuals: [] } })}
        onAdd={() => addParticipant('individuals', individual, { individual: emptyDraft.individual })}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={individual.name}
            placeholder={t('governance.help.placeholders.individualName')}
            onChange={(name) => updateDraft({ individual: { ...individual, name } })}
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
        onClear={() => updateDraft({ document: { ...document, agents: [] } })}
        onAdd={() => addParticipant('agents', agent, { agent: emptyDraft.agent })}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            value={agent.name}
            placeholder={t('governance.help.placeholders.agentName')}
            onChange={(name) => updateDraft({ agent: { ...agent, name } })}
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
        onClear={() => updateDraft({ document: { ...document, profiles: [] } })}
        onAdd={() => {
          const value = { ...profile, name: profile.name.trim(), language: profile.language?.trim() };
          const error = validateProfile(value, document);
          if (error) return error;
          updateDraft({
            profile: emptyDraft.profile,
            document: { ...document, profiles: [...document.profiles, value] },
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
