import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { AddedEntries, MultiField, NumberField, SelectField, TextField, ToggleField } from './fields';
import { GovernanceHelp } from './GovernanceHelp';
import {
  activityTypes,
  conditionInput,
  conditionTypes,
  decisionTypes,
  emptyCondition,
  evaluationModes,
  isVotingPolicy,
  participantNames,
  policyReferenceLabel,
  policyTypes,
  timeUnits,
} from './model';
import type { GovernanceDocument, RuleInput } from './model';
import { serializeCondition } from './serialize';
import { policyReferences, readCondition } from './validation';

type UpdateRule = (changes: Partial<RuleInput>) => void;
type RuleKind = 'policy' | 'phase';

function Conditions({
  input,
  update,
  participants,
  kind,
  editable,
}: {
  input: RuleInput;
  update: UpdateRule;
  participants: string[];
  kind: RuleKind;
  editable?: boolean;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState<string>();
  const { condition, conditions, conditionIndex } = input;
  const updateCondition = (changes: Partial<RuleInput['condition']>) =>
    update({ condition: { ...condition, ...changes } });
  const timed = condition.type === 'Deadline' || condition.type === 'MinDecisionTime';
  const timeHelp =
    condition.type === 'Deadline' ? 'deadline' : condition.type === 'MinDecisionTime' ? 'minDecision' : 'minTime';
  const evaluationHelp =
    condition.type === 'CheckCiCd'
      ? 'checkCiCdMode'
      : condition.type === 'MinTime'
        ? 'minTimeMode'
        : condition.type === 'LabelCondition'
          ? 'labelMode'
          : undefined;
  const helpSection = kind === 'phase' ? 'phaseConditions' : 'conditions';

  function addCondition() {
    const result = readCondition(condition, conditions.filter((_, index) => index !== conditionIndex), participants);
    setError(result.error);
    if (!result.value) return;
    const value = result.value;
    update({
      conditions: conditionIndex === undefined ? [...conditions, value] :
        conditions.map((current, index) => index === conditionIndex ? value : current),
      condition: emptyCondition,
      conditionIndex: undefined,
    });
  }

  return (
    <details className="rounded-md border bg-muted/20">
      <summary className="cursor-pointer p-3 text-sm font-medium">
        {t('governance.sections.conditions')}
        {conditions.length > 0 && <span className="ml-2 text-muted-foreground">({conditions.length})</span>}
      </summary>
      <div className="space-y-3 border-t p-3">
        <GovernanceHelp>{t(`governance.help.sections.${helpSection}`)}</GovernanceHelp>
        <SelectField
          label={t('governance.fields.conditionType')}
          helperText={t(`governance.help.fields.${kind}ConditionType`)}
          value={condition.type}
          options={conditionTypes}
          onChange={(type) => {
            setError(undefined);
            update({ condition: { ...emptyCondition, type } });
          }}
        />
        {(condition.type === 'VetoRight' || condition.type === 'ParticipantExclusion') && (
          <MultiField
            label={t(
              `governance.fields.${condition.type === 'VetoRight' ? 'vetoParticipants' : 'excludedParticipants'}`,
            )}
            helperText={t(`governance.help.fields.${kind}${condition.type === 'VetoRight' ? 'Veto' : 'Exclusion'}`)}
            value={condition.participants}
            options={participants}
            onChange={(selected) => updateCondition({ participants: selected })}
          />
        )}
        {condition.type === 'MinParticipants' && (
          <NumberField
            label={t('governance.fields.minimumParticipants')}
            helperText={t(`governance.help.fields.${kind}Minimum`)}
            value={condition.value}
            min={1}
            onChange={(value) => updateCondition({ value })}
          />
        )}
        {evaluationHelp && (
          <SelectField
            label={t('governance.fields.evaluationMode')}
            helperText={t(`governance.help.fields.${evaluationHelp}`)}
            value={condition.mode ?? ''}
            options={evaluationModes}
            onChange={(selected) => updateCondition({ mode: selected || undefined })}
            optional
          />
        )}
        {condition.type === 'MinTime' && (
          <SelectField
            label={t('governance.fields.activityType')}
            helperText={t('governance.help.fields.minTimeActivity')}
            value={condition.activity}
            options={activityTypes}
            onChange={(activity) => updateCondition({ activity: activity || 'Activity' })}
          />
        )}
        {(timed || condition.type === 'MinTime') && (
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label={t('governance.fields.offset')}
              helperText={t(`governance.help.fields.${timeHelp}Offset`)}
              value={condition.value}
              min={1}
              onChange={(value) => updateCondition({ value })}
            />
            <SelectField
              label={t('governance.fields.unit')}
              helperText={t(`governance.help.fields.${timeHelp}Unit`)}
              value={condition.unit}
              options={timeUnits}
              onChange={(unit) => updateCondition({ unit: unit || 'days' })}
            />
          </div>
        )}
        {timed && (
          <TextField
            label={t('governance.fields.date')}
            helperText={t(`governance.help.fields.${timeHelp}Date`)}
            value={condition.date}
            placeholder={t(`governance.help.placeholders.${timeHelp}Date`)}
            onChange={(date) => updateCondition({ date })}
          />
        )}
        {condition.type === 'CheckCiCd' && (
          <ToggleField
            label={t('governance.fields.checkCiCd')}
            helperText={t('governance.help.fields.checkCiCd')}
            value={condition.enabled}
            onChange={(enabled) => updateCondition({ enabled })}
          />
        )}
        {condition.type === 'LabelCondition' && (
          <div className="space-y-3">
            <TextField
              label={t('governance.fields.labels')}
              helperText={t('governance.help.fields.labels')}
              placeholder={t('governance.help.placeholders.labels')}
              value={condition.labels}
              onChange={(labels) => updateCondition({ labels })}
              required
            />
            <ToggleField
              label={t('governance.fields.excludeLabels')}
              helperText={t('governance.help.fields.labelOperator')}
              value={condition.exclude}
              onChange={(exclude) => updateCondition({ exclude })}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`governance.errors.${error}`)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={addCondition}>
            {t(conditionIndex === undefined ? 'governance.add.condition' : 'governance.saveCondition')}
          </Button>
          {conditionIndex !== undefined && (
            <Button type="button" size="sm" variant="ghost" onClick={() => {
              setError(undefined);
              update({ condition: emptyCondition, conditionIndex: undefined });
            }}>
              {t('governance.cancelEdit')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!conditions.length}
            onClick={() => {
              setError(undefined);
              update({ conditions: [], conditionIndex: undefined });
            }}
          >
            {t('governance.clearConditions')}
          </Button>
        </div>
        <AddedEntries section={helpSection} entries={conditions.map(serializeCondition)} onEdit={editable && conditionIndex === undefined ? (index) => {
          setError(undefined);
          update({ condition: conditionInput(conditions[index]), conditionIndex: index });
        } : undefined} />
      </div>
    </details>
  );
}

export function RuleFields({
  kind,
  input,
  update,
  document,
  scope,
  fixedName,
  allowConditionEdits,
}: {
  kind: RuleKind;
  input: RuleInput;
  update: UpdateRule;
  document: GovernanceDocument;
  scope: string;
  fixedName?: boolean;
  allowConditionEdits?: boolean;
}) {
  const { t } = useTranslation();
  const participants = participantNames(document);
  const reference = policyReferenceLabel(input.type);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t('governance.fields.name')}
          helperText={t(`governance.help.fields.${kind}Name`)}
          placeholder={t(`governance.help.placeholders.${kind}Name`)}
          value={input.name}
          onChange={(name) => update({ name })}
          readOnly={fixedName}
          required
        />
        <SelectField
          label={t('governance.fields.policyType')}
          helperText={t(`governance.help.fields.${kind}Type`)}
          value={input.type}
          options={policyTypes}
          onChange={(type) => update({ type: type || 'MajorityPolicy', reference: '' })}
        />
        <SelectField
          label={t('governance.fields.decisionType')}
          value={input.decision}
          options={decisionTypes}
          onChange={(decision) => update({ decision: decision || 'BooleanDecision' })}
        />
        <TextField
          label={t('governance.fields.channel')}
          helperText={t(`governance.help.fields.${kind}Channel`)}
          placeholder={t(`governance.help.placeholders.${kind}Channel`)}
          value={input.channel}
          onChange={(channel) => update({ channel })}
        />
        {input.decision === 'StringList' && (
          <TextField
            label={t('governance.fields.decisionOptions')}
            helperText={t('governance.help.fields.decisionOptions')}
            placeholder={t('governance.help.placeholders.decisionOptions')}
            value={input.stringOptions}
            onChange={(stringOptions) => update({ stringOptions })}
            required
          />
        )}
        {isVotingPolicy(input.type) && (
          <NumberField
            label={t('governance.fields.ratio')}
            helperText={t('governance.help.fields.votingRatio')}
            value={input.ratio}
            min={0}
            max={1}
            onChange={(ratio) => update({ ratio })}
          />
        )}
        {reference && (
          <SelectField
            label={t(`governance.fields.${reference}Policy`)}
            helperText={t(`governance.help.fields.${kind}${reference === 'default' ? 'Default' : 'Fallback'}`)}
            value={input.reference}
            options={policyReferences(document, scope).filter((name) => kind === 'phase' || name !== input.name)}
            onChange={(value) => update({ reference: value })}
            optional
          />
        )}
      </div>
      {input.decision === 'ElementList' && (
        <MultiField
          label={t('governance.fields.elementOptions')}
          helperText={t('governance.help.fields.elementOptions')}
          value={input.elementOptions}
          options={document.individuals.map(({ name }) => name)}
          onChange={(elementOptions) => update({ elementOptions })}
        />
      )}
      <MultiField
        label={t('governance.fields.participantList')}
        helperText={t(`governance.help.fields.${kind}Participants`)}
        value={input.participants}
        options={participants}
        onChange={(selected) => update({ participants: selected })}
      />
      <Conditions input={input} update={update} participants={participants} kind={kind} editable={allowConditionEdits} />
    </div>
  );
}
