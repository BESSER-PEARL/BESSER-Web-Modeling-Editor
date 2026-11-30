import { describe, expect, it } from 'vitest';
import { emptyCondition, emptyDocument, emptyRepository, emptyRule } from '../model';
import type { GovernanceDocument, PolicyRule } from '../model';
import { serializeGovernance } from '../serialize';
import { createFromTemplate, governanceTemplates } from '../templates';
import type { TemplateId } from '../templates';
import {
  parseRepositoryUrl,
  policyReferences,
  readCondition,
  readRepository,
  readRule,
  validateComposed,
  validateName,
  validateParticipant,
  validateProfile,
  validateTask,
} from '../validation';

const majority = createFromTemplate('majority');
const readyRule = { ...emptyRule, name: 'Decision', participants: ['Voter'] };

describe('native governance validation', () => {
  it('rejects missing, invalid, reserved, and duplicate identifiers', () => {
    expect(validateName('  ', [])).toBe('nameRequired');
    expect(validateName('Team Name', [])).toBe('invalidIdentifier');
    expect(validateName('Scope', [])).toBe('invalidIdentifier');
    expect(validateName(' RoleA ', ['RoleA'])).toBe('duplicateName');
    expect(validateName(' team/review-1 ', [])).toBeUndefined();
  });

  it('parses repository links and rejects duplicate or invalid repositories', () => {
    expect(parseRepositoryUrl('https://github.com/team/repo.git/tree/main')).toEqual({
      platform: 'GitHub',
      path: 'team/repo',
    });
    expect(parseRepositoryUrl('https://gitlab.com/group/subgroup/repo/-/tree/main')).toEqual({
      platform: 'GitLab',
      path: 'group/subgroup/repo',
    });
    expect(parseRepositoryUrl('https://github.com.example/team/repo')).toBeUndefined();
    const input = { ...emptyRepository, mode: 'manual' as const, owner: 'team', name: 'repo' };
    const document = createFromTemplate('majority', { platform: 'GitHub', path: 'team/repo' });
    expect(readRepository(input, document)).toEqual({ error: 'duplicateRepository' });
    expect(readRepository({ ...input, name: 'invalid repo' })).toEqual({ error: 'invalidRepository' });
    expect(readRepository({ ...input, owner: '' })).toEqual({ error: 'repositoryRequired' });
  });

  it('enforces scope and participant checks', () => {
    expect(validateTask({ name: 'ReviewChange', activity: 'Missing' }, majority)).toBe('unknownParent');
    expect(validateTask({ name: 'ReviewChange', kind: 'MemberLifecycle', action: 'merge' }, majority)).toBe(
      'invalidTaskAction',
    );
    expect(validateProfile({ name: 'ReviewerProfile' }, majority)).toBe('requiredProfileAttribute');
    expect(validateParticipant({ name: 'Voter', confidence: 0.8 }, majority)).toBe('duplicateName');
    expect(validateParticipant({ name: 'Reviewer', voteValue: -1 }, majority)).toBe('invalidVote');
    expect(validateParticipant({ name: 'Reviewer', autonomy: 1.1 }, majority)).toBe('invalidScore');
    expect(validateParticipant({ name: 'Reviewer', confidence: 0 }, majority)).toBeUndefined();
  });

  it('checks conditions for dates, offsets, selections and duplicates', () => {
    const deadline = { ...emptyCondition, type: 'Deadline' as const };
    const first = readCondition({ ...deadline, date: '29/02/2028', value: 2 }, [], []);
    expect(first.value).toEqual({ type: 'Deadline', date: '29/02/2028', offset: { value: 2, unit: 'days' } });
    expect(readCondition(deadline, [], []).error).toBe('offsetOrDate');
    expect(readCondition({ ...deadline, date: '31/02/2028' }, [], []).error).toBe('invalidDate');
    expect(readCondition({ ...deadline, value: 0 }, [], []).error).toBe('positiveInteger');
    expect(readCondition(deadline, [first.value!], []).error).toBe('duplicateCondition');
    expect(readCondition({ ...emptyCondition, type: 'VetoRight' }, [], []).error).toBe('participantsRequired');
    expect(readCondition({ ...emptyCondition, type: 'MinParticipants', value: 1.5 }, [], []).error).toBe(
      'positiveInteger',
    );
    expect(readCondition({ ...emptyCondition, type: 'MinTime' }, [], []).error).toBe('positiveInteger');
    const labels = { ...emptyCondition, type: 'LabelCondition' as const, labels: ' lgtm, approved ' };
    const firstLabel = readCondition(labels, [], []);
    expect(readCondition({ ...labels, exclude: true }, [firstLabel.value!], []).value).toEqual({
      type: 'LabelCondition',
      exclude: true,
      labels: ['lgtm', 'approved'],
    });
  });

  it('validates rule options and scoped fallback references', () => {
    expect(policyReferences(majority, 'OtherProject')).toEqual([]);
    expect(readRule({ ...readyRule, ratio: -0.1 }, majority, 'MyProject', []).error).toBe('invalidRatio');
    expect(readRule({ ...readyRule, decision: 'StringList' }, majority, 'MyProject', []).error).toBe(
      'decisionOptionsRequired',
    );
    expect(
      readRule({ ...readyRule, decision: 'ElementList', elementOptions: ['Voter'] }, majority, 'MyProject', []).error,
    ).toBe('unknownIndividual');
    const consensus = { ...readyRule, type: 'ConsensusPolicy' as const, reference: 'majority_policy' };
    expect(readRule(consensus, majority, 'OtherProject', []).error).toBe('unknownPolicy');
    expect(readRule(consensus, majority, 'MyProject', []).value?.reference).toBe('majority_policy');
    expect(
      validateComposed(
        {
          name: 'StagedDecision',
          scope: 'MyProject',
          execution: 'sequential',
          carryOver: true,
          requireAll: true,
          phases: [],
        },
        majority,
      ),
    ).toBe('phasesRequired');
  });
});

describe('native governance serialization', () => {
  it.each(Object.keys(governanceTemplates) as TemplateId[])('renders the %s template', (id) => {
    const dsl = serializeGovernance(createFromTemplate(id, { platform: 'GitHub', path: 'team/repo' }));
    expect(dsl).toContain('MyProject from GitHub : team/repo');
    expect(dsl).toContain('Participant list :');
    for (const policy of governanceTemplates[id]) {
      expect(dsl).toContain(`${policy.type} ${policy.name}`);
      if (policy.reference) expect(dsl).toContain(` : ${policy.reference}`);
    }
  });

  it('renders nested scopes, zero-valued attributes, and conditions in grammar order', () => {
    const phase: PolicyRule = {
      name: 'review_phase',
      type: 'MajorityPolicy',
      decision: 'ElementList',
      options: ['Author'],
      participants: ['Reviewer'],
      channel: 'review_room',
      ratio: 0,
      reference: '',
      conditions: [
        { type: 'LabelCondition', mode: 'post', labels: ['lgtm'], exclude: false },
        { type: 'VetoRight', participants: ['Reviewer'] },
        { type: 'Deadline', offset: { value: 1, unit: 'weeks' }, date: '03/06/2027' },
        { type: 'CheckCiCd', mode: 'pre', enabled: true },
      ],
    };
    const document: GovernanceDocument = {
      ...emptyDocument,
      projects: [{ name: 'Project' }],
      activities: [{ name: 'Review', project: 'Project' }],
      tasks: [{ name: 'MergeChange', activity: 'Review', kind: 'Pull request', action: 'merge' }],
      roles: [{ name: 'Reviewer', voteValue: 1 }],
      profiles: [{ name: 'AuthorProfile', language: 'english' }],
      individuals: [{ name: 'Author', profile: 'AuthorProfile' }],
      agents: [{ name: 'ReviewAgent', confidence: 0, autonomy: 0.0000001, role: 'Reviewer' }],
      composedPolicies: [
        {
          name: 'StagedReview',
          scope: 'MergeChange',
          execution: 'sequential',
          requireAll: true,
          carryOver: false,
          phases: [phase],
        },
      ],
    };
    const dsl = serializeGovernance(document);
    expect(dsl).toMatch(/MergeChange : Pull request \{\n +Action : merge/);
    expect(dsl).toContain('(Agent) ReviewAgent { confidence : 0.0, autonomy level : 0.0000001, role : Reviewer }');
    expect(dsl).toContain('DecisionType as ElementList : Author');
    expect(dsl).toContain('ratio : 0.0');
    expect(dsl.match(/(?:Deadline|VetoRight|CheckCiCd|LabelCondition)[^\n]+/g)).toEqual([
      'Deadline: 1 weeks, 03/06/2027',
      'VetoRight: Reviewer',
      'CheckCiCd pre: true',
      'LabelCondition post: lgtm',
    ]);
  });
});
