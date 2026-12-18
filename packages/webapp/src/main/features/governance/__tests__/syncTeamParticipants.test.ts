import { describe, expect, it } from 'vitest';
import { emptyDraft, emptyRule } from '../model';
import { syncTeamParticipants } from '../syncTeamParticipants';

it('renames and removes linked people from policies, phases and unsaved selections', () => {
  const condition = { type: 'VetoRight' as const, participants: ['Alice', 'Other'] };
  const rule = { ...emptyRule, scope: 'Project', options: [], participants: ['Alice', 'Other'], conditions: [condition] };
  const draft = {
    ...emptyDraft,
    document: { ...emptyDraft.document,
      profiles: [{ name: 'Alice' }],
      individuals: [{ name: 'Alice', profile: 'Alice', teamParticipantId: 'p1' }, { name: 'Legacy' }],
      policies: [rule],
      composedPolicies: [{ ...emptyDraft.composed, phases: [rule] }],
    },
    policy: { ...emptyDraft.policy, participants: ['Alice'], condition: { ...emptyDraft.policy.condition, participants: ['Alice'] } },
  };
  const renamed = syncTeamParticipants(draft, [{ id: 'p1', value: 'Alicia', label: 'Alicia' }]);
  expect(renamed.document.individuals).toEqual([{ name: 'Alicia', profile: 'Alicia', teamParticipantId: 'p1' }, { name: 'Legacy' }]);
  expect(renamed.document.profiles).toEqual([{ name: 'Alicia' }]);
  expect(renamed.document.policies[0].conditions[0]).toEqual({ type: 'VetoRight', participants: ['Alicia', 'Other'] });
  expect(renamed.document.composedPolicies[0].phases[0].participants).toEqual(['Alicia', 'Other']);
  expect(renamed.policy.condition.participants).toEqual(['Alicia']);
  const removed = syncTeamParticipants(renamed, []);
  expect(removed.document.individuals).toEqual([{ name: 'Legacy' }]);
  expect(removed.document.profiles).toEqual([]);
  expect(removed.document.policies[0].participants).toEqual(['Other']);
  expect(removed.document.composedPolicies[0].phases[0].conditions[0]).toEqual({ type: 'VetoRight', participants: ['Other'] });
  expect(removed.policy.condition.participants).toEqual([]);
});
