import { conditionInput, isVotingPolicy, participantNames, policyReferenceLabel, ruleInput, scopeNames, splitList, taskActions } from './model';
import type {
  Agent,
  ComposedPolicy,
  Condition,
  ConditionInput,
  GovernanceDocument,
  Individual,
  PolicyRule,
  Profile,
  Repository,
  RepositoryInput,
  Role,
  RuleInput,
  TaskScope,
} from './model';

type ValidationError =
  | 'nameRequired'
  | 'invalidIdentifier'
  | 'duplicateName'
  | 'requiredProfileAttribute'
  | 'invalidVote'
  | 'invalidScore'
  | 'invalidRatio'
  | 'unknownProfile'
  | 'unknownRole'
  | 'unknownParent'
  | 'invalidTaskAction'
  | 'repositoryRequired'
  | 'invalidRepository'
  | 'duplicateRepository'
  | 'scopeRequired'
  | 'participantsRequired'
  | 'unknownParticipant'
  | 'decisionOptionsRequired'
  | 'unknownIndividual'
  | 'unknownPolicy'
  | 'phasesRequired'
  | 'conditionRequired'
  | 'duplicateCondition'
  | 'positiveInteger'
  | 'invalidDate'
  | 'offsetOrDate'
  | 'labelsRequired';

type Result<T> = { value: T; error?: never } | { value?: never; error: ValidationError };

// The grammar's keyword tokens take precedence over IDs with the same spelling.
const reservedIdentifiers = new Set([
  'Scopes',
  'Projects',
  'Activities',
  'Tasks',
  'Scope',
  'from',
  'GitHub',
  'GitLab',
  'Issue',
  'All',
  'MemberLifecycle',
  'Action',
  'Status',
  'Labels',
  'onboard',
  'remove',
  'completed',
  'accepted',
  'partial',
  'merge',
  'review',
  'release',
  'DecisionType',
  'as',
  'BooleanDecision',
  'StringList',
  'ElementList',
  'CommunicationChannel',
  'Participants',
  'Roles',
  'Individuals',
  'Profiles',
  'profile',
  'role',
  'gender',
  'race',
  'language',
  'ethnicity',
  'disability',
  'religion',
  'age',
  'Conditions',
  'Deadline',
  'MinDecisionTime',
  'ParticipantExclusion',
  'MinParticipants',
  'VetoRight',
  'AppealRight',
  'Appealers',
  'Policy',
  'CheckCiCd',
  'MinTime',
  'LabelCondition',
  'Activity',
  'InActivity',
  'of',
  'pre',
  'post',
  'concurrent',
  'include',
  'not',
  'days',
  'weeks',
  'months',
  'years',
  'Parameters',
  'ratio',
  'default',
  'fallback',
  'Order',
  'Execution',
  'RequireAll',
  'CarryOver',
  'sequential',
  'parallel',
  'true',
  'false',
  'Phases',
  'ComposedPolicy',
  'MajorityPolicy',
  'LeaderDrivenPolicy',
  'AbsoluteMajorityPolicy',
  'ConsensusPolicy',
  'LazyConsensusPolicy',
  'VotingPolicy',
  'confidence',
  'explainability',
]);

export const isIdentifier = (value: string) =>
  /^[a-zA-Z_][a-zA-Z0-9_/-]*$/.test(value) && !reservedIdentifiers.has(value);

export function validateName(value: string, existing: readonly string[]): ValidationError | undefined {
  const name = value.trim();
  if (!name) return 'nameRequired';
  if (!isIdentifier(name)) return 'invalidIdentifier';
  if (existing.includes(name)) return 'duplicateName';
}

export function validateProfile(profile: Profile, document: GovernanceDocument): ValidationError | undefined {
  const error = validateName(
    profile.name,
    document.profiles.map(({ name }) => name),
  );
  if (error) return error;
  if (!profile.gender && !profile.race && !profile.language) return 'requiredProfileAttribute';
  if (profile.language && !isIdentifier(profile.language)) return 'invalidIdentifier';
}

export function validateParticipant(
  participant: Role | Individual | Agent,
  document: GovernanceDocument,
  existingNames = participantNames(document),
): ValidationError | undefined {
  const error = validateName(participant.name, existingNames);
  if (error) return error;
  if (participant.voteValue !== undefined && (!Number.isFinite(participant.voteValue) || participant.voteValue < 0)) {
    return 'invalidVote';
  }
  if ('role' in participant && participant.role && !document.roles.some(({ name }) => name === participant.role)) {
    return 'unknownRole';
  }
  if (
    'profile' in participant &&
    participant.profile &&
    !document.profiles.some(({ name }) => name === participant.profile)
  ) {
    return 'unknownProfile';
  }
  const scores = ['confidence', 'autonomy', 'explainability'] as const;
  if (
    scores.some((key) => {
      const score = (participant as Agent)[key];
      return score !== undefined && (!Number.isFinite(score) || score < 0 || score > 1);
    })
  )
    return 'invalidScore';
}

export function validateTask(task: TaskScope, document: GovernanceDocument): ValidationError | undefined {
  const error = validateName(task.name, scopeNames(document));
  if (error) return error;
  if (task.activity && !document.activities.some(({ name }) => name === task.activity)) return 'unknownParent';
  if (task.action && (!task.kind || !taskActions[task.kind].some((action) => action === task.action))) {
    return 'invalidTaskAction';
  }
}

export function parseRepositoryUrl(raw: string): Repository | undefined {
  if (!raw.trim()) return;
  try {
    const url = new URL(raw.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return;
    const parts = url.pathname.split('/').filter(Boolean);
    if (url.hostname === 'github.com' && parts.length >= 2) {
      return { platform: 'GitHub', path: `${parts[0]}/${parts[1].replace(/\.git$/, '')}` };
    }
    if (url.hostname === 'gitlab.com' && parts.length >= 2) {
      const suffix = parts.indexOf('-');
      const repo = parts.slice(0, suffix === -1 ? parts.length : suffix);
      if (repo.length >= 2) return { platform: 'GitLab', path: repo.join('/').replace(/\.git$/, '') };
    }
  } catch {
    return;
  }
}

export function readRepository(input: RepositoryInput, document?: GovernanceDocument): Result<Repository | undefined> {
  if (input.mode === 'none') return { value: undefined };
  const owner = input.owner.trim();
  const name = input.name.trim();
  if (input.mode === 'url' ? !input.url.trim() : !owner || !name) return { error: 'repositoryRequired' };
  const repository =
    input.mode === 'url' ? parseRepositoryUrl(input.url) : { platform: input.platform, path: `${owner}/${name}` };
  if (!repository || !isIdentifier(repository.path) || repository.path.split('/').some((part) => !part)) {
    return { error: 'invalidRepository' };
  }
  if (
    document?.projects.some(
      (project) => project.repository?.platform === repository.platform && project.repository.path === repository.path,
    )
  ) {
    return { error: 'duplicateRepository' };
  }
  return { value: repository };
}

const isPositiveInteger = (value?: number): value is number =>
  value !== undefined && Number.isSafeInteger(value) && value >= 1;

function isCalendarDate(value: string) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (!match) return false;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function readCondition(
  input: ConditionInput,
  existing: readonly Condition[],
  participants: readonly string[],
): Result<Condition> {
  const { type, value, unit, mode } = input;
  if (!type) return { error: 'conditionRequired' };
  if (type !== 'LabelCondition' && existing.some((condition) => condition.type === type)) {
    return { error: 'duplicateCondition' };
  }
  switch (type) {
    case 'Deadline':
    case 'MinDecisionTime': {
      const date = input.date.trim();
      if (date && !isCalendarDate(date)) return { error: 'invalidDate' };
      if (value !== undefined && !isPositiveInteger(value)) return { error: 'positiveInteger' };
      if (!date && value === undefined) return { error: 'offsetOrDate' };
      return {
        value: {
          type,
          date: date || undefined,
          offset: value === undefined ? undefined : { value, unit },
        },
      };
    }
    case 'VetoRight':
    case 'ParticipantExclusion':
      if (!input.participants.length) return { error: 'participantsRequired' };
      if (input.participants.some((name) => !participants.includes(name))) return { error: 'unknownParticipant' };
      return { value: { type, participants: input.participants } };
    case 'MinParticipants':
      if (!isPositiveInteger(value)) return { error: 'positiveInteger' };
      return { value: { type, count: value } };
    case 'CheckCiCd':
      return { value: { type, mode, enabled: input.enabled } };
    case 'MinTime':
      if (!isPositiveInteger(value)) return { error: 'positiveInteger' };
      return { value: { type, mode, activity: input.activity, offset: { value, unit } } };
    case 'LabelCondition': {
      const labels = splitList(input.labels);
      if (!labels.length) return { error: 'labelsRequired' };
      if (labels.some((label) => !isIdentifier(label))) return { error: 'invalidIdentifier' };
      return { value: { type, mode, exclude: input.exclude, labels } };
    }
  }
}

export function policyReferences(document: GovernanceDocument, scope: string) {
  return document.policies.filter((policy) => policy.scope === scope).map(({ name }) => name);
}

export function readRule(
  input: RuleInput,
  document: GovernanceDocument,
  scope: string,
  existing: readonly string[],
): Result<PolicyRule> {
  const nameError = validateName(input.name, existing);
  if (nameError) return { error: nameError };
  const { name, type, decision, participants, ratio, conditions } = input;
  const knownParticipants = participantNames(document);
  if (!participants.length) return { error: 'participantsRequired' };
  if (participants.some((participant) => !knownParticipants.includes(participant)))
    return { error: 'unknownParticipant' };
  if (
    conditions.some(
      (condition) =>
        'participants' in condition &&
        condition.participants.some((participant) => !knownParticipants.includes(participant)),
    )
  ) {
    return { error: 'unknownParticipant' };
  }

  const options =
    decision === 'StringList' ? splitList(input.stringOptions) : decision === 'ElementList' ? input.elementOptions : [];
  if (decision !== 'BooleanDecision' && !options.length) return { error: 'decisionOptionsRequired' };
  if (options.some((option) => !isIdentifier(option))) return { error: 'invalidIdentifier' };
  if (
    decision === 'ElementList' &&
    options.some((option) => !document.individuals.some((individual) => individual.name === option))
  )
    return { error: 'unknownIndividual' };
  if (isVotingPolicy(type) && ratio !== undefined && (!Number.isFinite(ratio) || ratio < 0 || ratio > 1)) {
    return { error: 'invalidRatio' };
  }
  const reference = policyReferenceLabel(type) ? input.reference : '';
  if (reference && !policyReferences(document, scope).includes(reference)) return { error: 'unknownPolicy' };
  const channel = input.channel.trim();
  if (channel && !isIdentifier(channel)) return { error: 'invalidIdentifier' };

  return { value: { name: name.trim(), type, decision, participants, options, channel, ratio, reference, conditions } };
}

export const policyNames = (document: GovernanceDocument) =>
  [...document.policies, ...document.composedPolicies].map(({ name }) => name);

export function validateComposed(policy: ComposedPolicy, document: GovernanceDocument): ValidationError | undefined {
  const nameError = validateName(policy.name, policyNames(document));
  if (nameError) return nameError;
  if (!scopeNames(document).includes(policy.scope)) return 'scopeRequired';
  if (!policy.phases.length) return 'phasesRequired';
  const participants = participantNames(document);
  for (const phase of policy.phases) {
    if (
      phase.participants.some((name) => !participants.includes(name)) ||
      phase.conditions.some(
        (condition) =>
          'participants' in condition && condition.participants.some((name) => !participants.includes(name)),
      )
    )
      return 'unknownParticipant';
    if (
      phase.decision === 'ElementList' &&
      phase.options.some((name) => !document.individuals.some((individual) => individual.name === name))
    )
      return 'unknownIndividual';
    if (phase.reference && !policyReferences(document, policy.scope).includes(phase.reference)) return 'unknownPolicy';
  }
}

export function validateGatewayDocument(document: GovernanceDocument): ValidationError | undefined {
  const scopes = scopeNames(document);
  const participants = participantNames(document);
  for (const entry of [...document.roles, ...document.individuals, ...document.agents]) {
    const error = validateParticipant(entry, document, []);
    if (error) return error;
  }
  function validateRule(rule: PolicyRule, scope: string, documentForRule: GovernanceDocument) {
    const result = readRule(ruleInput(rule), documentForRule, scope, []);
    if (result.error) return result.error;
    for (const condition of rule.conditions) {
      const { error } = readCondition(conditionInput(condition), [], participants);
      if (error) return error;
    }
  }
  for (const policy of document.policies) {
    if (!scopes.includes(policy.scope)) return 'scopeRequired';
    const error = validateRule(policy, policy.scope, {
      ...document,
      policies: document.policies.filter((other) => other.name !== policy.name),
    });
    if (error) return error;
  }
  for (const policy of document.composedPolicies) {
    if (!scopes.includes(policy.scope)) return 'scopeRequired';
    for (const phase of policy.phases) {
      const error = validateRule(phase, policy.scope, document);
      if (error) return error;
    }
  }
}
