import React from 'react';
import { useTranslation } from 'react-i18next';
import { EntryForm, SelectField, TextField, ToggleField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import { emptyComposed, emptyRule, executionTypes, participantNames, ruleInput, scopeNames } from './model';
import type { DraftFieldsProps } from './model';
import { policyNames, readCondition, readRule, validateComposed } from './validation';
import { RuleFields } from './RuleFields';
import { entryEditing } from './entryEditing';

export function PolicyForms(props: DraftFieldsProps) {
  const { draft, updateDraft } = props;
  const { t } = useTranslation();
  const { document, policy, composed, phase } = draft;
  const scopes = scopeNames(document);
  const singleEdit = entryEditing(props, 'singlePolicies', document.policies,
    (entry) => ({ policy: { ...ruleInput(entry), scope: entry.scope } }),
    { policy: { ...emptyRule, ratio: 1, scope: '' } });
  const composedEdit = entryEditing(props, 'composedPolicies', document.composedPolicies,
    (composed) => ({ composed, phase: emptyRule }), { composed: emptyComposed, phase: emptyRule });
  const phaseEdit = entryEditing(props, 'phases', composed.phases,
    (entry) => ({ phase: ruleInput(entry) }), { phase: { ...emptyRule, ratio: 1 } });

  function addSinglePolicy() {
    if (policy.conditionIndex !== undefined) return 'saveCondition';
    if (!scopes.includes(policy.scope)) return 'scopeRequired';
    let input = policy;
    // The Gradio form also accepted one populated condition alongside a single policy.
    if (!policy.conditions.length && policy.condition.type) {
      const condition = readCondition(policy.condition, [], participantNames(document));
      if (condition.error) return condition.error;
      input = { ...policy, conditions: [condition.value] };
    }
    const current = { ...document, policies: singleEdit.others };
    const result = readRule(input, current, policy.scope, policyNames(current));
    if (result.error) return result.error;
    updateDraft({
      ...singleEdit.stop(),
      document: { ...document, policies: singleEdit.replace({ ...result.value, scope: policy.scope }) },
    });
  }

  function addPhase() {
    if (phase.conditionIndex !== undefined) return 'saveCondition';
    const result = readRule(
      phase,
      document,
      composed.scope,
      phaseEdit.others.map(({ name }) => name),
    );
    if (result.error) return result.error;
    updateDraft({
      ...phaseEdit.stop(),
      composed: { ...composed, phases: phaseEdit.replace(result.value) },
    });
  }

  function addComposedPolicy() {
    if (phaseEdit.index !== undefined) return 'savePhase';
    const error = validateComposed(composed, { ...document, composedPolicies: composedEdit.others });
    if (error) return error;
    updateDraft({
      ...composedEdit.stop(),
      document: {
        ...document,
        composedPolicies: composedEdit.replace({ ...composed, name: composed.name.trim() }),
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
        editing={singleEdit.controls}
        onAdd={addSinglePolicy}
        onClear={() => updateDraft({ ...singleEdit.clear(), document: { ...document, policies: [] } })}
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
          allowConditionEdits={props.allowEntryEdits}
          fixedName={singleEdit.index !== undefined}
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
        editing={composedEdit.controls}
        onAdd={addComposedPolicy}
        onClear={() => updateDraft({ ...composedEdit.clear(), document: { ...document, composedPolicies: [] } })}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('governance.fields.name')}
            helperText={t('governance.help.fields.composedName')}
            placeholder={t('governance.help.placeholders.composedName')}
            value={composed.name}
            onChange={(name) => updateDraft({ composed: { ...composed, name } })}
            readOnly={composedEdit.index !== undefined}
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
          editing={phaseEdit.controls}
          onAdd={addPhase}
          onClear={() => updateDraft({ ...phaseEdit.clear(), composed: { ...composed, phases: [] } })}
        >
          <RuleFields
            kind="phase"
            allowConditionEdits={props.allowEntryEdits}
            fixedName={phaseEdit.index !== undefined}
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
