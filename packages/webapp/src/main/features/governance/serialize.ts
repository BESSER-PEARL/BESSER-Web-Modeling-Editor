import { conditionTypes, isVotingPolicy, policyReferenceLabel } from './model';
import type { Condition, GovernanceDocument, Offset, PolicyRule } from './model';

const decimalFormatter = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 21 });

function decimal(value: number) {
  const text = decimalFormatter.format(value);
  return text.includes('.') ? text : `${text}.0`;
}

const indent = (lines: string[]) => lines.map((line) => `    ${line}`);

function block(header: string, lines: string[]) {
  return [`${header} {`, ...indent(lines), '}'];
}

function scopeLines(document: GovernanceDocument) {
  const projects = new Map(document.projects.map((project) => [project.name, project]));
  const activities = new Map(document.activities.map((activity) => [activity.name, activity]));
  // A cleared parent is still named in its surviving children, as in the old editor.
  for (const { project } of activities.values()) {
    if (project && !projects.has(project)) projects.set(project, { name: project });
  }
  for (const { activity } of document.tasks) {
    if (activity && !activities.has(activity)) activities.set(activity, { name: activity });
  }

  const tasksFor = (activity?: string) =>
    document.tasks
      .filter((task) => task.activity === activity)
      .flatMap(({ name, kind, action }) => {
        const header = kind ? `${name} : ${kind}` : name;
        return action ? block(header, [`Action : ${action}`]) : [header];
      });
  const activitiesFor = (project?: string) =>
    Array.from(activities.values())
      .filter((activity) => activity.project === project)
      .flatMap(({ name }) => {
        const tasks = tasksFor(name);
        return tasks.length ? block(name, ['Tasks :', ...indent(tasks)]) : [name];
      });

  const projectLines = Array.from(projects.values()).flatMap(({ name, repository }) => {
    const header = repository ? `${name} from ${repository.platform} : ${repository.path}` : name;
    const nested = activitiesFor(name);
    return nested.length ? block(header, ['Activities :', ...indent(nested)]) : [header];
  });
  return [
    ...section('Projects', projectLines),
    ...section('Activities', activitiesFor()),
    ...section('Tasks', tasksFor()),
  ];
}

function section(name: string, lines: string[]) {
  return lines.length ? [`${name}:`, ...indent(lines)] : [];
}

function participant(name: string, attributes: Array<[string, string | number | undefined]>) {
  const formatted = attributes
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key} : ${typeof value === 'number' ? decimal(value) : value}`);
  return formatted.length ? `${name} { ${formatted.join(', ')} }` : name;
}

function participantLines(document: GovernanceDocument) {
  const profiles = document.profiles.map(({ name, gender, race, language }) =>
    participant(name, [
      ['gender', gender],
      ['race', race],
      ['language', language],
    ]),
  );
  const roles = document.roles.map(({ name, voteValue }) => participant(name, [['vote value', voteValue]]));
  const individuals = document.individuals.map(({ name, voteValue, profile, role }) =>
    participant(name, [
      ['vote value', voteValue],
      ['profile', profile],
      ['role', role],
    ]),
  );
  const agents = document.agents.map(({ name, voteValue, confidence, autonomy, explainability, role }) =>
    participant(`(Agent) ${name}`, [
      ['vote value', voteValue],
      ['confidence', confidence],
      ['autonomy level', autonomy],
      ['explainability', explainability],
      ['role', role],
    ]),
  );

  return [
    ...section('Profiles', [profiles.join(', ')].filter(Boolean)),
    ...section('Roles', [roles.join(', ')].filter(Boolean)),
    ...section('Individuals', [[...individuals, ...agents].join(', ')].filter(Boolean)),
  ];
}

const offsetText = ({ value, unit }: Offset) => `${value} ${unit}`;

export function serializeCondition(condition: Condition): string {
  switch (condition.type) {
    case 'Deadline':
    case 'MinDecisionTime': {
      const values = [condition.offset && offsetText(condition.offset), condition.date].filter(Boolean);
      return `${condition.type}: ${values.join(', ')}`;
    }
    case 'VetoRight':
    case 'ParticipantExclusion':
      return `${condition.type}: ${condition.participants.join(', ')}`;
    case 'MinParticipants':
      return `MinParticipants: ${condition.count}`;
    case 'CheckCiCd':
      return `${['CheckCiCd', condition.mode].filter(Boolean).join(' ')}: ${condition.enabled}`;
    case 'MinTime':
      return `${['MinTime', condition.mode, 'of', condition.activity].filter(Boolean).join(' ')}: ${offsetText(condition.offset)}`;
    case 'LabelCondition':
      return `${['LabelCondition', condition.mode, condition.exclude && 'not'].filter(Boolean).join(' ')}: ${condition.labels.join(', ')}`;
  }
}

function policyLines(policy: PolicyRule, scope?: string) {
  const decisionOptions = policy.decision === 'BooleanDecision' ? '' : ` : ${policy.options.join(', ')}`;
  const conditions = conditionTypes.flatMap((type) =>
    policy.conditions.filter((condition) => condition.type === type).map(serializeCondition),
  );
  const reference = policyReferenceLabel(policy.type);
  const parameters: string[] = [];
  if (isVotingPolicy(policy.type) && policy.ratio !== undefined && policy.ratio !== 0.5) {
    parameters.push(`ratio : ${decimal(policy.ratio)}`);
  }
  if (reference && policy.reference) parameters.push(`${reference} : ${policy.reference}`);

  return block(`${policy.type} ${policy.name}`, [
    ...(scope ? [`Scope: ${scope}`] : []),
    `DecisionType as ${policy.decision}${decisionOptions}`,
    `Participant list : ${policy.participants.join(', ')}`,
    ...(policy.channel ? [`CommunicationChannel : ${policy.channel}`] : []),
    ...section('Conditions', conditions),
    ...section('Parameters', parameters),
  ]);
}

export function serializeGovernance(document: GovernanceDocument, policyOrder: readonly string[] = []): string {
  const policies = new Map(document.policies.map((policy) => [policy.name, policyLines(policy, policy.scope)]));
  for (const policy of document.composedPolicies) {
    policies.set(policy.name, block(`ComposedPolicy ${policy.name}`, [
      `Scope: ${policy.scope}`,
      ...section('Order', [
        `Execution : ${policy.execution}`,
        `RequireAll : ${policy.requireAll}`,
        `CarryOver : ${policy.carryOver}`,
      ]),
      ...block('Phases', policy.phases.flatMap((phase) => policyLines(phase))),
    ]));
  }
  const orderedNames = new Set([...policyOrder, ...policies.keys()]);

  return [
    ...section('Scopes', scopeLines(document)),
    ...section('Participants', participantLines(document)),
    ...Array.from(orderedNames).flatMap((name) => policies.get(name) ?? []),
  ].join('\n');
}
