export const platforms = ['GitHub', 'GitLab'] as const;
export const taskActions = {
  'Pull request': ['merge', 'review'],
  MemberLifecycle: ['onboard', 'remove'],
} as const;
export const genders = ['male', 'female', 'non-binary', 'other'] as const;
export const races = ['asian', 'black', 'hispanic', 'white', 'mixed', 'other'] as const;
export const languages = ['english', 'spanish', 'french', 'german', 'chinese', 'japanese', 'other'] as const;
export const votingPolicyTypes = ['MajorityPolicy', 'AbsoluteMajorityPolicy', 'VotingPolicy'] as const;
export const policyTypes = [
  ...votingPolicyTypes,
  'LeaderDrivenPolicy',
  'ConsensusPolicy',
  'LazyConsensusPolicy',
] as const;
export const decisionTypes = ['BooleanDecision', 'StringList', 'ElementList'] as const;
export const conditionTypes = [
  'Deadline',
  'MinDecisionTime',
  'ParticipantExclusion',
  'MinParticipants',
  'VetoRight',
  'CheckCiCd',
  'MinTime',
  'LabelCondition',
] as const;
export const timeUnits = ['days', 'weeks', 'months', 'years'] as const;
export const evaluationModes = ['pre', 'post', 'concurrent'] as const;
export const activityTypes = ['Activity', 'InActivity'] as const;
export const executionTypes = ['sequential', 'parallel'] as const;

type Platform = (typeof platforms)[number];
export type TaskKind = keyof typeof taskActions;
type PolicyType = (typeof policyTypes)[number];
type DecisionType = (typeof decisionTypes)[number];
type ConditionType = (typeof conditionTypes)[number];
type TimeUnit = (typeof timeUnits)[number];
type EvaluationMode = (typeof evaluationModes)[number];
type ActivityType = (typeof activityTypes)[number];
type ExecutionType = (typeof executionTypes)[number];

export interface Repository {
  platform: Platform;
  path: string;
}

export interface ProjectScope {
  name: string;
  repository?: Repository;
}

export interface ActivityScope {
  name: string;
  project?: string;
}

export interface TaskScope {
  name: string;
  activity?: string;
  kind?: TaskKind;
  action?: (typeof taskActions)[TaskKind][number];
}

export interface Profile {
  name: string;
  gender?: string;
  race?: string;
  language?: string;
}

export interface Role {
  name: string;
  voteValue?: number;
}

export interface Individual extends Role {
  profile?: string;
  role?: string;
  /** Local link to the Team Card element; omitted from governance DSL. */
  teamParticipantId?: string;
}

export interface Agent extends Role {
  confidence?: number;
  autonomy?: number;
  explainability?: number;
  role?: string;
}

export interface Offset {
  value: number;
  unit: TimeUnit;
}

export type Condition =
  | { type: 'Deadline' | 'MinDecisionTime'; offset?: Offset; date?: string }
  | { type: 'VetoRight' | 'ParticipantExclusion'; participants: string[] }
  | { type: 'MinParticipants'; count: number }
  | { type: 'CheckCiCd'; mode?: EvaluationMode; enabled: boolean }
  | { type: 'MinTime'; mode?: EvaluationMode; activity: ActivityType; offset: Offset }
  | { type: 'LabelCondition'; mode?: EvaluationMode; exclude: boolean; labels: string[] };

export interface PolicyRule {
  name: string;
  type: PolicyType;
  decision: DecisionType;
  options: string[];
  participants: string[];
  channel: string;
  ratio?: number;
  reference: string;
  conditions: Condition[];
}

export interface SinglePolicy extends PolicyRule {
  scope: string;
}

export interface ComposedPolicy {
  name: string;
  scope: string;
  execution: ExecutionType;
  requireAll: boolean;
  carryOver: boolean;
  phases: PolicyRule[];
}

export interface GovernanceDocument {
  projects: ProjectScope[];
  activities: ActivityScope[];
  tasks: TaskScope[];
  profiles: Profile[];
  roles: Role[];
  individuals: Individual[];
  agents: Agent[];
  policies: SinglePolicy[];
  composedPolicies: ComposedPolicy[];
}

export interface RepositoryInput {
  mode: 'none' | 'url' | 'manual';
  url: string;
  platform: Platform;
  owner: string;
  name: string;
}

export interface ConditionInput {
  type: ConditionType | '';
  participants: string[];
  value?: number;
  unit: TimeUnit;
  date: string;
  mode?: EvaluationMode;
  enabled: boolean;
  activity: ActivityType;
  exclude: boolean;
  labels: string;
}

export interface RuleInput extends Omit<PolicyRule, 'options'> {
  stringOptions: string;
  elementOptions: string[];
  condition: ConditionInput;
  conditionIndex?: number;
}

export type EntrySection = keyof Omit<GovernanceDocument, 'policies'> | 'singlePolicies' | 'phases';

export interface GovernanceDraft {
  tab: 'templates' | 'scopes' | 'participants' | 'policies';
  document: GovernanceDocument;
  edits: Partial<Record<EntrySection, number>>;
  template: string;
  templateRepository: RepositoryInput;
  project: { name: string; repository: RepositoryInput };
  activity: ActivityScope;
  task: TaskScope;
  profile: Profile;
  role: Role;
  individual: Individual;
  agent: Agent;
  policy: RuleInput & { scope: string };
  composed: ComposedPolicy;
  phase: RuleInput;
}

export interface DraftFieldsProps {
  draft: GovernanceDraft;
  updateDraft: (changes: Partial<GovernanceDraft>) => void;
  allowEntryEdits?: boolean;
  teamProfiles?: Array<{ id: string; value: string; label: string }>;
}

export const emptyDocument: GovernanceDocument = {
  projects: [],
  activities: [],
  tasks: [],
  profiles: [],
  roles: [],
  individuals: [],
  agents: [],
  policies: [],
  composedPolicies: [],
};
export const emptyRepository: RepositoryInput = { mode: 'none', url: '', platform: 'GitHub', owner: '', name: '' };
export const emptyCondition: ConditionInput = {
  type: '',
  participants: [],
  unit: 'days',
  date: '',
  enabled: true,
  activity: 'Activity',
  exclude: false,
  labels: '',
};
export const emptyRule: RuleInput = {
  name: '',
  type: 'MajorityPolicy',
  decision: 'BooleanDecision',
  participants: [],
  ratio: 0.5,
  channel: '',
  reference: '',
  stringOptions: '',
  elementOptions: [],
  conditions: [],
  condition: emptyCondition,
};
export const emptyComposed: ComposedPolicy = {
  name: '',
  scope: '',
  execution: 'sequential',
  requireAll: true,
  carryOver: true,
  phases: [],
};
export const emptyParticipant: Role = { name: '', voteValue: 1 };
export const emptyDraft: GovernanceDraft = {
  tab: 'templates',
  document: emptyDocument,
  edits: {},
  template: '',
  templateRepository: emptyRepository,
  project: { name: '', repository: emptyRepository },
  activity: { name: '' },
  task: { name: '' },
  profile: { name: '' },
  role: emptyParticipant,
  individual: emptyParticipant,
  agent: emptyParticipant,
  policy: { ...emptyRule, scope: '' },
  composed: emptyComposed,
  phase: emptyRule,
};

export function ruleInput({ options, ...rule }: PolicyRule): RuleInput {
  return {
    ...rule,
    elementOptions: rule.decision === 'ElementList' ? options : [],
    stringOptions: rule.decision === 'StringList' ? options.join(', ') : '',
    condition: emptyCondition,
  };
}

export function conditionInput(condition: Condition): ConditionInput {
  const input = { ...emptyCondition, type: condition.type };
  switch (condition.type) {
    case 'Deadline':
    case 'MinDecisionTime':
      return { ...input, date: condition.date ?? '', value: condition.offset?.value, unit: condition.offset?.unit ?? input.unit };
    case 'ParticipantExclusion':
    case 'VetoRight':
      return { ...input, participants: condition.participants };
    case 'MinParticipants':
      return { ...input, value: condition.count };
    case 'CheckCiCd':
      return { ...input, mode: condition.mode, enabled: condition.enabled };
    case 'MinTime':
      return { ...input, mode: condition.mode, activity: condition.activity, value: condition.offset.value, unit: condition.offset.unit };
    case 'LabelCondition':
      return { ...input, mode: condition.mode, exclude: condition.exclude, labels: condition.labels.join(', ') };
  }
}

export const scopeNames = (document: GovernanceDocument) =>
  [...document.projects, ...document.activities, ...document.tasks].map(({ name }) => name).sort();

export const participantNames = (document: GovernanceDocument) =>
  [...document.roles, ...document.individuals, ...document.agents].map(({ name }) => name).sort();

export const splitList = (value: string) =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

export const isVotingPolicy = (type: PolicyType) => votingPolicyTypes.some((votingType) => votingType === type);

export function policyReferenceLabel(type: PolicyType) {
  switch (type) {
    case 'LeaderDrivenPolicy':
      return 'default';
    case 'ConsensusPolicy':
    case 'LazyConsensusPolicy':
      return 'fallback';
  }
}
