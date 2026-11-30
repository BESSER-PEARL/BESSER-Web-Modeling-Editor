import { emptyDocument } from './model';
import type { GovernanceDocument, Repository, SinglePolicy } from './model';

const policy = (
  name: string,
  type: SinglePolicy['type'],
  participant: string,
  parameters: Pick<Partial<SinglePolicy>, 'ratio' | 'reference'> = {},
): SinglePolicy => ({
  name,
  type,
  scope: 'MyProject',
  decision: 'BooleanDecision',
  participants: [participant],
  options: [],
  channel: '',
  reference: '',
  conditions: [],
  ...parameters,
});

export const governanceTemplates = {
  majority: [policy('majority_policy', 'MajorityPolicy', 'Voter', { ratio: 0.5 })],
  supermajority: [policy('supermajority_policy', 'MajorityPolicy', 'Voter', { ratio: 0.67 })],
  consensus: [policy('consensus_policy', 'ConsensusPolicy', 'Member')],
  lazyConsensus: [
    policy('fallback_vote', 'MajorityPolicy', 'Member', { ratio: 0.5 }),
    policy('lazy_consensus_policy', 'LazyConsensusPolicy', 'Member', { reference: 'fallback_vote' }),
  ],
  leader: [
    policy('default_vote', 'MajorityPolicy', 'Member', { ratio: 0.5 }),
    policy('leader_policy', 'LeaderDrivenPolicy', 'Leader', { reference: 'default_vote' }),
  ],
  absoluteMajority: [policy('absolute_majority_policy', 'AbsoluteMajorityPolicy', 'Voter', { ratio: 0.5 })],
} satisfies Record<string, SinglePolicy[]>;

export type TemplateId = keyof typeof governanceTemplates;

export function createFromTemplate(id: TemplateId, repository?: Repository): GovernanceDocument {
  const policies = governanceTemplates[id];
  const roles = [...new Set(policies.flatMap(({ participants }) => participants))].sort().map((name) => ({ name }));
  return { ...emptyDocument, projects: [{ name: 'MyProject', repository }], roles, policies };
}
