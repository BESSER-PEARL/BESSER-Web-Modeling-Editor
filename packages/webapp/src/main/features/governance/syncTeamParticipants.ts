import { emptyDraft } from './model';
import type { Condition, GovernanceDraft, PolicyRule } from './model';
import type { TeamProfileOption } from './teamProfiles';

/** Reconcile only entries linked to Team Card; unrelated legacy entries stay intact. */
export function syncTeamParticipants(draft: GovernanceDraft, options: TeamProfileOption[]): GovernanceDraft {
  const byId = new Map(options.map((option) => [option.id, option]));
  const byValue = new Map(options.map((option) => [option.value, option]));
  const names = new Map<string, string | undefined>();
  const profileNames = new Map<string, string | undefined>();
  const individuals = draft.document.individuals.flatMap((person) => {
    const option = person.teamParticipantId ? byId.get(person.teamParticipantId)
      : person.profile && person.name === person.profile ? byValue.get(person.profile) : undefined;
    if (!option) {
      if (!person.teamParticipantId) return [person];
      names.set(person.name, undefined);
      if (person.profile) profileNames.set(person.profile, undefined);
      return [];
    }
    if (person.name !== option.value) names.set(person.name, option.value);
    if (person.profile && person.profile !== option.value) profileNames.set(person.profile, option.value);
    return [{ ...person, name: option.value, profile: option.value, teamParticipantId: option.id }];
  });
  const mapNames = (values: string[]) => values.flatMap((value) => {
    const replacement = names.has(value) ? names.get(value) : value;
    return replacement === undefined ? [] : [replacement];
  });
  const mapCondition = (condition: Condition): Condition => 'participants' in condition
    ? { ...condition, participants: mapNames(condition.participants) } : condition;
  const mapRule = <T extends PolicyRule>(rule: T): T => ({
    ...rule, participants: mapNames(rule.participants), conditions: rule.conditions.map(mapCondition),
  });
  const mapInput = <T extends GovernanceDraft['phase']>(rule: T): T => ({
    ...rule, participants: mapNames(rule.participants), conditions: rule.conditions.map(mapCondition),
    condition: { ...rule.condition, participants: mapNames(rule.condition.participants) },
  });
  const profiles = draft.document.profiles.flatMap((profile) => {
    if (!profileNames.has(profile.name)) return [profile];
    const stillUsed = individuals.some((person) => person.profile === profile.name);
    const replacement = profileNames.get(profile.name);
    return [...(stillUsed ? [profile] : []), ...(replacement ? [{ ...profile, name: replacement }] : [])];
  }).filter((profile, index, all) => all.findIndex((other) => other.name === profile.name) === index);
  const editingIndex = draft.edits.individuals;
  const editedPerson = editingIndex === undefined ? undefined : draft.document.individuals[editingIndex];
  const edits = { ...draft.edits };
  if (editingIndex !== undefined && editedPerson) {
    if (editedPerson.teamParticipantId && !byId.has(editedPerson.teamParticipantId)) delete edits.individuals;
    else edits.individuals = draft.document.individuals.slice(0, editingIndex)
      .filter((person) => !person.teamParticipantId || byId.has(person.teamParticipantId)).length;
  }
  let individual = draft.individual;
  if (individual.teamParticipantId) {
    const option = byId.get(individual.teamParticipantId);
    individual = option ? { ...individual, name: option.value, profile: option.value } : emptyDraft.individual;
  }
  const next: GovernanceDraft = {
    ...draft, edits, individual,
    document: {
      ...draft.document, individuals, profiles,
      policies: draft.document.policies.map(mapRule),
      composedPolicies: draft.document.composedPolicies.map((policy) => ({ ...policy, phases: policy.phases.map(mapRule) })),
    },
    policy: mapInput(draft.policy),
    phase: mapInput(draft.phase),
    composed: { ...draft.composed, phases: draft.composed.phases.map(mapRule) },
  };
  return JSON.stringify(next) === JSON.stringify(draft) ? draft : next;
}
