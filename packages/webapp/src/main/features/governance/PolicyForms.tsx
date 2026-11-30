import React from 'react';
import { useTranslation } from 'react-i18next';
import { EntryForm, SelectField, TextField, ToggleField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import { emptyComposed, emptyRule, executionTypes, participantNames, scopeNames } from './model';
import type { DraftFieldsProps } from './model';
import { policyNames, readCondition, readRule, validateComposed } from './validation';
import { RuleFields } from './RuleFields';

export function PolicyForms({ draft, updateDraft }: DraftFieldsProps) {
  const { t } = useTranslation();
  const { document, policy, composed, phase } = draft;
  const scopes = scopeNames(document);

  function addSinglePolicy() {
    if (!scopes.includes(policy.scope)) return 'scopeRequired';
    let input = policy;
    // The Gradio form also accepted one populated condition alongside a single policy.
    if (!policy.conditions.length && policy.condition.type) {
      const condition = readCondition(policy.condition, [], participantNames(document));
      if (condition.error) return condition.error;
      input = { ...policy, conditions: [condition.value] };
    }
    const result = readRule(input, document, policy.scope, policyNames(document));
    if (result.error) return result.error;
    updateDraft({
      policy: { ...emptyRule, ratio: 1, scope: '' },
      document: { ...document, policies: [...document.policies, { ...result.value, scope: policy.scope }] },
    });
  }

  function addPhase() {
    const result = readRule(
      phase,
      document,
      composed.scope,
      composed.phases.map(({ name }) => name),
    );
    if (result.error) return result.error;
    updateDraft({
      phase: { ...emptyRule, ratio: 1 },
      composed: { ...composed, phases: [...composed.phases, result.value] },
    });
  }

  function addComposedPolicy() {
    const error = validateComposed(composed, document);
    if (error) return error;
    updateDraft({
      composed: emptyComposed,
      phase: emptyRule,
      document: {
        ...document,
        composedPolicies: [...document.composedPolicies, { ...composed, name: composed.name.trim() }],
      },
    });
  }

  return (
    <div className="space-y-4">
      <GovernanceHelp>{t('governance.help.sections.policies')}</GovernanceHelp>
      <EntryForm
        section="singlePolicies"
        addLabel={t('governance.add.policy')}
        entries={document.policies.map(({ name, type, scope }) => `${name} · ${type} · ${scope}`)}
        onAdd={addSinglePolicy}
        onClear={() => updateDraft({ document: { ...document, policies: [] } })}
      >
        <SelectField
          label={t('governance.fields.scope')}
          helperText={t('governance.help.fields.policyScope')}
          value={policy.scope}
          options={scopes}
          onChange={(scope) => updateDraft({ policy: { ...policy, scope, reference: '' } })}
        />
        <RuleFields
          kind="policy"
          input={policy}
          document={document}
          scope={policy.scope}
          update={(changes) => updateDraft({ policy: { ...policy, ...changes } })}
        />
      </EntryForm>

      <EntryForm
        section="composedPolicies"
        addLabel={t('governance.add.composedPolicy')}
        entries={document.composedPolicies.map(
          ({ name, scope, phases }) => `${name} · ${scope} · ${t('governance.phaseCount', { count: phases.length })}`,
        )}
        onAdd={addComposedPolicy}
        onClear={() => updateDraft({ document: { ...document, composedPolicies: [] } })}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            helperText={t('governance.help.fields.composedName')}
            placeholder={t('governance.help.placeholders.composedName')}
            value={composed.name}
            onChange={(name) => updateDraft({ composed: { ...composed, name } })}
            required
          />
          <SelectField
            label={t('governance.fields.scope')}
            helperText={t('governance.help.fields.composedScope')}
            value={composed.scope}
            options={scopes}
            onChange={(scope) => updateDraft({ composed: { ...composed, scope }, phase: { ...phase, reference: '' } })}
          />
        </div>
        <div className="space-y-3">
          <GovernanceHelp>{t('governance.help.execution')}</GovernanceHelp>
          <SelectField
            label={t('governance.fields.execution')}
            helperText={t('governance.help.fields.execution')}
            value={composed.execution}
            options={executionTypes}
            onChange={(execution) => updateDraft({ composed: { ...composed, execution: execution || 'sequential' } })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <ToggleField
              label={t('governance.fields.requireAll')}
              helperText={t('governance.help.fields.requireAll')}
              value={composed.requireAll}
              onChange={(requireAll) => updateDraft({ composed: { ...composed, requireAll } })}
            />
            <ToggleField
              label={t('governance.fields.carryOver')}
              helperText={t('governance.help.fields.carryOver')}
              value={composed.carryOver}
              onChange={(carryOver) => updateDraft({ composed: { ...composed, carryOver } })}
            />
          </div>
        </div>
        <GovernanceHelp>{t('governance.help.phaseManagement')}</GovernanceHelp>
        <EntryForm
          section="phases"
          addLabel={t('governance.add.phase')}
          entries={composed.phases.map(({ name, type }) => `${name} · ${type}`)}
          onAdd={addPhase}
          onClear={() => updateDraft({ composed: { ...composed, phases: [] } })}
        >
          <RuleFields
            kind="phase"
            input={phase}
            document={document}
            scope={composed.scope}
            update={(changes) => updateDraft({ phase: { ...phase, ...changes } })}
          />
        </EntryForm>
      </EntryForm>
    </div>
  );
}
