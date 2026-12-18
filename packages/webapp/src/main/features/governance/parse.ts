import {
  activityTypes,
  conditionTypes,
  decisionTypes,
  evaluationModes,
  executionTypes,
  isVotingPolicy,
  participantNames,
  platforms,
  policyReferenceLabel,
  policyTypes,
  scopeNames,
  taskActions,
  timeUnits,
} from './model';
import type { Agent, Condition, GovernanceDocument, Individual, Offset, PolicyRule, Profile, Role } from './model';
import { isIdentifier, policyNames } from './validation';

interface Token {
  value: string;
  line: number;
}

class GovernanceParseError extends Error {}

function tokenize(source: string): Token[] {
  // Multiword keywords are single tokens in govdsl.g4. WME gateway skeletons also use // comments.
  const lexeme =
    /[^\S\n]+|\n|\/\/[^\n]*|#[^\n]*|(?:Participant list|Pull request|vote value|autonomy level)\b|\(Agent\)|[a-zA-Z_][a-zA-Z0-9_/-]*|-?\d+(?:\.\d+)?|[{},:/]/y;
  const tokens: Token[] = [];
  let line = 1;
  while (lexeme.lastIndex < source.length) {
    const match = lexeme.exec(source);
    if (!match) throw new GovernanceParseError(String(line));
    const value = match[0];
    if (value === '\n') line += 1;
    else if (value.trim() && !value.startsWith('//') && !value.startsWith('#')) tokens.push({ value, line });
  }
  tokens.push({ value: '', line });
  return tokens;
}

const taskKinds = ['Pull request', 'MemberLifecycle'] as const;

// Read the portion of govdsl.g4 represented by GovernanceDocument. A construct
// without a form field must stop the import before anything can be overwritten.
class GovernanceReader {
  private index = 0;
  private document: GovernanceDocument = {
    projects: [],
    activities: [],
    tasks: [],
    roles: [],
    profiles: [],
    individuals: [],
    agents: [],
    policies: [],
    composedPolicies: [],
  };
  private policyOrder: string[] = [];

  constructor(private readonly tokens: readonly Token[]) {}

  private peek() {
    return this.tokens[this.index].value;
  }

  private fail(): never {
    throw new GovernanceParseError(String(this.tokens[this.index].line));
  }

  private take(value: string) {
    if (this.peek() !== value) return false;
    this.index += 1;
    return true;
  }

  private expect(value: string) {
    if (!this.take(value)) this.fail();
  }

  private field(name: string) {
    this.expect(name);
    this.expect(':');
  }

  private optionalField(name: string) {
    if (!this.take(name)) return false;
    this.expect(':');
    return true;
  }

  private optionalChoice<T extends string>(choices: readonly T[]): T | undefined {
    const choice = choices.find((value) => value === this.peek());
    if (choice !== undefined) this.index += 1;
    return choice;
  }

  private choice<T extends string>(choices: readonly T[]): T {
    return this.optionalChoice(choices) ?? this.fail();
  }

  private identifier() {
    const value = this.peek();
    if (!isIdentifier(value)) this.fail();
    this.index += 1;
    return value;
  }

  private identifiers() {
    const values = [this.identifier()];
    while (this.take(',')) values.push(this.identifier());
    return values;
  }

  private numericToken(pattern: RegExp) {
    const value = this.peek();
    if (!pattern.test(value) || !Number.isFinite(Number(value))) this.fail();
    this.index += 1;
    return value;
  }

  private integerToken() {
    const value = this.numericToken(/^-?\d+$/);
    if (!Number.isSafeInteger(Number(value))) this.fail();
    return value;
  }

  private decimal() {
    return Number(this.numericToken(/^-?\d+\.\d+$/));
  }

  private boolean() {
    return this.choice(['true', 'false']) === 'true';
  }

  private projects() {
    do {
      const name = this.identifier();
      const repository = this.take('from') ? this.repository() : undefined;
      this.document.projects.push({ name, repository });
      if (this.take('{')) {
        this.field('Activities');
        this.activities(name);
        this.expect('}');
      }
    } while (isIdentifier(this.peek()));
  }

  private repository() {
    const platform = this.choice(platforms);
    this.expect(':');
    return { platform, path: this.identifier() };
  }

  private activities(project?: string) {
    do {
      const name = this.identifier();
      this.document.activities.push({ name, project });
      if (this.take('{')) {
        this.field('Tasks');
        this.tasks(name);
        this.expect('}');
      }
    } while (isIdentifier(this.peek()));
  }

  private tasks(activity?: string) {
    do {
      const name = this.identifier();
      this.take(':');
      const kind = this.optionalChoice(taskKinds);
      const action = kind && this.take('{') ? this.taskAction(kind) : undefined;
      this.document.tasks.push({ name, activity, kind, action });
    } while (isIdentifier(this.peek()));
  }

  private taskAction(kind: keyof typeof taskActions) {
    this.field('Action');
    const action = this.choice(taskActions[kind]);
    this.expect('}');
    return action;
  }

  private roles() {
    do {
      const role: Role = { name: this.identifier() };
      if (this.take('{')) {
        if (this.optionalField('vote value')) role.voteValue = this.decimal();
        this.expect('}');
      }
      this.document.roles.push(role);
    } while (this.take(','));
  }

  private individuals() {
    do {
      const agent = this.take('(Agent)');
      const name = this.identifier();
      const individual: Individual = { name };
      const bot: Agent = { name };
      const entry = agent ? bot : individual;
      if (this.take('{')) {
        if (this.optionalField('vote value')) entry.voteValue = this.decimal();
        this.take(',');
        if (agent) {
          if (this.optionalField('confidence')) bot.confidence = this.decimal();
          this.take(',');
          if (this.optionalField('autonomy level')) bot.autonomy = this.decimal();
          this.take(',');
          if (this.optionalField('explainability')) bot.explainability = this.decimal();
        } else if (this.optionalField('profile')) {
          individual.profile = this.identifier();
        }
        this.take(',');
        if (this.optionalField('role')) entry.role = this.identifier();
        this.expect('}');
      }
      if (agent) this.document.agents.push(bot);
      else this.document.individuals.push(individual);
    } while (this.take(',') || this.peek() === '(Agent)' || isIdentifier(this.peek()));
  }

  private profiles() {
    do {
      const profile: Profile = { name: this.identifier() };
      this.expect('{');
      do {
        const attribute = this.choice(['gender', 'race', 'language'] as const);
        if (profile[attribute] !== undefined) this.fail();
        this.expect(':');
        profile[attribute] = this.identifier();
      } while (this.take(',') || this.peek() !== '}');
      this.expect('}');
      this.document.profiles.push(profile);
    } while (this.take(',') || isIdentifier(this.peek()));
  }

  private offset(value = this.integerToken()): Offset {
    return { value: Number(value), unit: this.choice(timeUnits) };
  }

  private date(day = this.integerToken()) {
    this.expect('/');
    const month = this.integerToken();
    this.expect('/');
    return `${day}/${month}/${this.integerToken()}`;
  }

  private timing(type: 'Deadline' | 'MinDecisionTime'): Condition {
    this.expect(':');
    const first = this.integerToken();
    if (this.peek() === '/') return { type, date: this.date(first) };
    const offset = this.offset(first);
    return { type, offset, date: this.take(',') ? this.date() : undefined };
  }

  private conditions(): Condition[] {
    const conditions: Condition[] = [];
    if (!this.optionalField('Conditions')) return conditions;
    for (const type of conditionTypes) {
      if (!this.take(type)) continue;
      switch (type) {
        case 'Deadline':
        case 'MinDecisionTime':
          conditions.push(this.timing(type));
          break;
        case 'ParticipantExclusion':
        case 'VetoRight':
          this.expect(':');
          conditions.push({ type, participants: this.identifiers() });
          break;
        case 'MinParticipants':
          this.expect(':');
          conditions.push({ type, count: Number(this.integerToken()) });
          break;
        case 'CheckCiCd': {
          const mode = this.optionalChoice(evaluationModes);
          this.expect(':');
          conditions.push({ type, mode, enabled: this.boolean() });
          break;
        }
        case 'MinTime': {
          const mode = this.optionalChoice(evaluationModes);
          this.expect('of');
          const activity = this.choice(activityTypes);
          this.expect(':');
          conditions.push({ type, mode, activity, offset: this.offset() });
          break;
        }
        case 'LabelCondition':
          do {
            const mode = this.optionalChoice(evaluationModes);
            const exclude = this.optionalChoice(['include', 'not']) === 'not';
            this.expect(':');
            conditions.push({ type, mode, exclude, labels: this.identifiers() });
          } while (this.take(type));
          break;
      }
    }
    return conditions;
  }

  private rule(type: PolicyRule['type'], name: string): PolicyRule {
    this.expect('DecisionType');
    this.expect('as');
    const decision = this.choice(decisionTypes);
    let options: string[] = [];
    if (decision !== 'BooleanDecision') {
      this.expect(':');
      options = this.identifiers();
    }
    this.field('Participant list');
    const participants = this.identifiers();
    const channel = this.optionalField('CommunicationChannel') ? this.identifier() : '';
    const conditions = this.conditions();
    let ratio: number | undefined;
    let reference = '';
    if (this.optionalField('Parameters')) {
      if (isVotingPolicy(type)) {
        this.field('ratio');
        ratio = this.decimal();
      } else {
        this.field(policyReferenceLabel(type) ?? this.fail());
        reference = this.identifier();
      }
    }
    this.expect('}');
    return { name, type, decision, options, participants, channel, conditions, ratio, reference };
  }

  private composed(name: string, scope: string) {
    this.field('Order');
    this.field('Execution');
    const execution = this.choice(executionTypes);
    this.field('RequireAll');
    const requireAll = this.boolean();
    const carryOver = this.optionalField('CarryOver') && this.boolean();
    this.expect('Phases');
    this.expect('{');
    const phases: PolicyRule[] = [];
    do {
      const type = this.choice(policyTypes);
      const phaseName = this.identifier();
      if (phases.some((phase) => phase.name === phaseName)) this.fail();
      this.expect('{');
      phases.push(this.rule(type, phaseName));
    } while (this.peek() !== '}');
    this.expect('}');
    this.expect('}');
    this.document.composedPolicies.push({ name, scope, execution, requireAll, carryOver, phases });
  }

  read() {
    this.field('Scopes');
    do {
      switch (this.choice(['Projects', 'Activities', 'Tasks'])) {
        case 'Projects':
          this.expect(':');
          this.projects();
          break;
        case 'Activities':
          this.expect(':');
          this.activities();
          break;
        case 'Tasks':
          this.expect(':');
          this.tasks();
          break;
      }
    } while (this.peek() !== 'Participants');

    this.field('Participants');
    do {
      switch (this.choice(['Roles', 'Individuals', 'Profiles'])) {
        case 'Roles':
          this.expect(':');
          this.roles();
          break;
        case 'Individuals':
          this.expect(':');
          this.individuals();
          break;
        case 'Profiles':
          this.expect(':');
          this.profiles();
          break;
      }
    } while (['Roles', 'Individuals', 'Profiles'].includes(this.peek()));

    do {
      const type = this.choice([...policyTypes, 'ComposedPolicy'] as const);
      const name = this.identifier();
      this.expect('{');
      this.field('Scope');
      const scope = this.identifier();
      this.policyOrder.push(name);
      if (type === 'ComposedPolicy') this.composed(name, scope);
      else this.document.policies.push({ ...this.rule(type, name), scope });
    } while (this.peek());

    const groups = [
      scopeNames(this.document),
      participantNames(this.document),
      policyNames(this.document),
      this.document.profiles.map(({ name }) => name),
    ];
    if (groups.some((names) => new Set(names).size !== names.length)) this.fail();
    return { document: this.document, policyOrder: this.policyOrder };
  }
}

export function parseGovernance(
  source: string,
):
  | { document: GovernanceDocument; policyOrder: string[]; line?: never }
  | { document?: never; policyOrder?: never; line: number } {
  try {
    return new GovernanceReader(tokenize(source)).read();
  } catch (error) {
    if (error instanceof GovernanceParseError) return { line: Number(error.message) };
    throw error;
  }
}
