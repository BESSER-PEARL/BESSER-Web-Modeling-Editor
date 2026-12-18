import type { TeamCard } from '../../shared/types/project';

const escapeCell = (value: string) => value.replace(/([\\`*_{}\[\]<>#!|])/g, '\\$1').replace(/[\r\n]+/g, ' ');

// Only name attributes identify these elements. Other attributes stay in the
// detailed sections and do not become group-wide claims in the summary.
const namedColumns = [
  { dimension: 'Disability.name', label: 'Disabilities', always: true },
  { dimension: 'Culture.name', label: 'Culture', always: true },
  { dimension: 'Skill.name', label: 'Skills' },
  { dimension: 'Goal.name', label: 'Goals' },
  { dimension: 'Language.name', label: 'Languages' },
  { dimension: 'Education.name', label: 'Education' },
];

export function includeTeamSummaryDetails(markdown: string, card: TeamCard): string {
  const lines = markdown.split('\n');
  const heading = lines.findIndex((line) => line.trim() === '## Teams summary');
  const table = heading < 0 ? -1 : lines.findIndex((line, index) => index > heading && line.trim().startsWith('|'));
  if (table < 0 || !lines[table + 1]?.trim().startsWith('|')) return markdown;

  const columns = namedColumns.filter((column) => column.always || card.groups.some((group) =>
    group.characteristics.some((item) => item.dimension === column.dimension && item.values)));
  const append = (line: string, cells: string[]) => line.replace(/\s*\|\s*$/, '') + ` | ${cells.join(' | ')} |`;
  lines[table] = append(lines[table], columns.map(({ label }) => label));
  lines[table + 1] = append(lines[table + 1], columns.map(() => '---'));
  card.groups.forEach((group, index) => {
    const row = table + 2 + index;
    if (!lines[row]?.trim().startsWith('|')) return;
    const cells = columns.map(({ dimension }) => {
      const values = group.characteristics.filter((item) => item.dimension === dimension && item.values)
        .map((item) => escapeCell(item.values));
      return values.length ? values.join(', ') : '-';
    });
    lines[row] = append(lines[row], cells);
  });
  return lines.join('\n');
}
