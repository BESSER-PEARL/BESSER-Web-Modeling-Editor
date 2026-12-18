import { expect, it } from 'vitest';
import { includeTeamSummaryDetails } from '../team-card-summary';
import type { TeamCard } from '../../../shared/types/project';

it('adds named characteristic columns without adding other attributes or changing age', () => {
  const characteristic = (dimension: string, values: string) => ({ id: dimension, dimension, values, aggregation: 'observedValues', populationNote: '' });
  const card = { groups: [{ name: 'Team', characteristics: [
    characteristic('Disability.name', 'Hearing | vision'), characteristic('Disability.affects', 'hearing'),
    characteristic('Culture.name', 'Example culture'), characteristic('Culture.religion', 'Private'),
    characteristic('Skill.name', 'Design'), characteristic('Skill.score', '4'), characteristic('Age_Range.minimum', '25'),
  ] }] } as unknown as TeamCard;
  const result = includeTeamSummaryDetails('## Teams summary\n\n| Name | Age range |\n| --- | --- |\n| Team | 25–30 |\n\n## Teams and stakeholder groups', card);
  expect(result).toContain('| Name | Age range | Disabilities | Culture | Skills |');
  expect(result).toContain('| Team | 25–30 | Hearing \\| vision | Example culture | Design |');
  expect(result).not.toContain('Private');
  expect(result).not.toContain('hearing');
  expect(result).not.toContain('Additional details');
});
