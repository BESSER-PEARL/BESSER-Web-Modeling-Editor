import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { EntryForm, NumberField, SelectField, TextField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import { emptyDraft } from './model';
import type { DraftFieldsProps, GovernanceDocument } from './model';
import { validateParticipant } from './validation';
import { entryEditing } from './entryEditing';

const agentScores = ['confidence', 'autonomy', 'explainability'] as const;

export function ParticipantForms(props: DraftFieldsProps) {
  const { draft, updateDraft } = props;
  const { t } = useTranslation();
  const { document, role, individual, agent } = draft;
  const roles = document.roles.map(({ name }) => name);
  const profiles = props.teamProfiles ?? [];
  const roleEdit = entryEditing(props, 'roles', document.roles, (role) => ({ role }), { role: emptyDraft.role });
  const individualEdit = entryEditing(props, 'individuals', document.individuals,
    (individual) => ({ individual }), { individual: emptyDraft.individual });
  const agentEdit = entryEditing(props, 'agents', document.agents, (agent) => ({ agent }), { agent: emptyDraft.agent });

  const addParticipant = <K extends 'roles' | 'individuals' | 'agents'>(
    collection: K,
    participant: GovernanceDocument[K][number],
    editing: ReturnType<typeof entryEditing<GovernanceDocument[K][number]>>,
  ) => {
    const selectedProfile = collection === 'individuals' ? (participant as GovernanceDocument['individuals'][number]).profile : undefined;
    const profilesForValidation = [...document.profiles, ...profiles.filter(({ value }) => !document.profiles.some(({ name }) => name === value)).map(({ value }) => ({ name: value }))];
    const error = validateParticipant(participant, { ...document, profiles: profilesForValidation, [collection]: editing.others });
    if (error) return error;
    const oldName = collection === 'individuals' && editing.index !== undefined
      ? document.individuals[editing.index]?.name : undefined;
    const newName = participant.name.trim();
    const renameRule = <T extends GovernanceDocument['policies'][number] | GovernanceDocument['composedPolicies'][number]['phases'][number]>(rule: T): T => ({
      ...rule,
      participants: rule.participants.map((name) => name === oldName ? newName : name),
      conditions: rule.conditions.map((condition) => 'participants' in condition
        ? { ...condition, participants: condition.participants.map((name) => name === oldName ? newName : name) }
        : condition),
    });
    updateDraft({
      ...editing.stop(),
      document: {
        ...document,
        [collection]: editing.replace({ ...participant, name: newName }),
        ...(oldName && oldName !== newName ? {
          policies: document.policies.map(renameRule),
          composedPolicies: document.composedPolicies.map((policy) => ({ ...policy, phases: policy.phases.map(renameRule) })),
        } : {}),
        profiles: selectedProfile && !document.profiles.some(({ name }) => name === selectedProfile)
          ? [...document.profiles, { name: selectedProfile }] : document.profiles,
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
        entries={document.individuals.map(({ name, profile, role: roleName }) => {
          const label = profiles.find((option) => option.value === profile && name === profile)?.label ?? name;
          return roleName ? `${label} · ${roleName}` : label;
        })}
        editing={individualEdit.controls}
        onClear={() => updateDraft({ ...individualEdit.clear(), document: { ...document, individuals: [] } })}
        onAdd={() => addParticipant('individuals', individual, individualEdit)}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={t('governance.fields.profile')}
            helperText={<Trans i18nKey="governance.help.fields.profile" components={{
              teamCard: <Link to="/team-card" className="font-semibold text-foreground underline underline-offset-2" />,
            }} />}
            value={individual.profile ?? ''}
            options={profiles.map(({ value }) => value)}
            optionLabel={(value) => profiles.find((option) => option.value === value)?.label ?? value}
            onChange={(profileName) =>
              updateDraft({ individual: { ...individual, name: profileName, profile: profileName || undefined,
                teamParticipantId: profiles.find((option) => option.value === profileName)?.id } })
            }
            optional
          />
          <NumberField
            label={t('governance.fields.voteValue')}
            helperText={t('governance.help.fields.individualVoteValue')}
            value={individual.voteValue}
            min={0}
            onChange={(voteValue) => updateDraft({ individual: { ...individual, voteValue } })}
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

    </div>
  );
}
