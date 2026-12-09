import type { UMLModel } from '@besser/wme';
import type { TeamCard, TeamGroup, TeamParticipation } from '../../shared/types/project';

/** Translate the shared UserDiagram notation into the current team-only generator contract. */
export function teamCardFromModel(model: UMLModel): TeamCard {
  const elements: Record<string, any> = model.elements ?? {};
  const nodes = Object.values(elements).filter((e: any) => e.type === 'UserModelName');
  const byId = new Map(nodes.map((n: any) => [n.id, n]));
  const neighbours = new Map<string, Set<string>>();
  Object.values(model.relationships ?? {}).forEach((r: any) => {
    const source = r.source?.element, target = r.target?.element;
    if (!byId.has(source) || !byId.has(target)) return;
    if (!neighbours.has(source)) neighbours.set(source, new Set());
    if (!neighbours.has(target)) neighbours.set(target, new Set());
    neighbours.get(source)!.add(target); neighbours.get(target)!.add(source);
  });
  const attributes = (n: any): Record<string, string> => {
    const result: Record<string, string> = {};
    (n.attributes ?? []).forEach((id: string) => {
      const raw = elements[id]?.name;
      if (typeof raw !== 'string') return;
      const match = raw.match(/^\s*(.*?)\s*(<=|>=|==|=|<|>)\s*(.*?)\s*$/);
      if (match) result[match[1]] = match[2] === '=' || match[2] === '==' ? match[3] : `${match[2]} ${match[3]}`;
    });
    return result;
  };
  const participantFromNode = (node: any): TeamParticipation => {
    const id = node.id;
    const value = attributes(node);
        const details = Object.fromEntries(Object.entries(value).filter(([key, val]) => val && !['label', 'roles', 'startDate', 'endDate'].includes(key)));
        // An explicitly attached profile dimension describes the participant,
        // never the group. Stop at other people, teams, and organizations.
        const personSeen = new Set([id]);
        const personPending = [...(neighbours.get(id) ?? [])];
        while (personPending.length) {
          const personId = personPending.shift()!;
          if (personSeen.has(personId)) continue;
          const personNode: any = byId.get(personId);
          if (!personNode || ['Group', 'Organization', 'Participant', 'Group_Characteristic'].includes(personNode.className)) continue;
          personSeen.add(personId);
          for (const [key, val] of Object.entries(attributes(personNode))) {
            if (val) {
              const base = `${personNode.className}.${key}`;
              let label = base, index = 2;
              while (Object.prototype.hasOwnProperty.call(details, label)) label = `${base} [${index++}]`;
              details[label] = val;
            }
          }
          (neighbours.get(personId) ?? []).forEach(next => { if (!personSeen.has(next)) personPending.push(next); });
        }
    return { id, label: value.label || node.name || '', roles: value.roles || '', startDate: value.startDate || '', endDate: value.endDate || '', details };
  };
  const groups = nodes.filter((n: any) => n.className === 'Group' || n.className === 'Organization').map((root: any) => {
    const a = attributes(root);
    const groupDetails = Object.fromEntries(Object.entries(a).filter(([key, value]) => value && !['name', 'description', 'kind', 'size', 'startDate', 'endDate'].includes(key)));
    const organizationIds = root.className === 'Group' && a.kind !== 'organization'
      ? [...(neighbours.get(root.id) ?? [])].filter(id => {
          const neighbour: any = byId.get(id);
          return neighbour?.className === 'Organization' || (neighbour?.className === 'Group' && attributes(neighbour).kind === 'organization');
        })
      : [];
    const group: TeamGroup = { details: groupDetails, organizationIds, id: root.id, name: a.name || root.name || '', description: a.description || '', kind: root.className === 'Organization' ? 'organization' : a.kind || '', size: a.size || '', startDate: a.startDate || '', endDate: a.endDate || '', characteristics: [], participants: [] };
    const seen = new Set([root.id]); const pending = [...(neighbours.get(root.id) ?? [])];
    while (pending.length) {
      const id = pending.shift()!; if (seen.has(id)) continue;
      const node: any = byId.get(id); if (!node || node.className === 'Group' || node.className === 'Organization') continue;
      seen.add(id);
      const value = attributes(node);
      if (node.className === 'Participant') {
        group.participants.push(participantFromNode(node));
        continue;
      } else if (node.className === 'Gender_Distribution') {
        const gender = value.gender || '';
        const count = value.count || '';
        if (count && !/^\d+$/.test(count)) throw new Error('Gender distribution count must be a nonnegative integer.');
        if (gender || count) {
          group.characteristics.push({ id, dimension: 'gender', aggregation: 'countDistribution', values: `${gender}${count ? `${gender ? ' ' : ''}#${count}` : ''}`, populationNote: value.populationNote || '' });
        }
        // Preserve and export values from cards created with the earlier
        // percentage-based element, including when a new count is also set.
        const parts = [['femalePercentage', 'Female'], ['malePercentage', 'Male'], ['otherPercentage', 'Other']]
          .flatMap(([key, label]) => {
            const percentage = value[key];
            if (!percentage) return [];
            const numeric = Number(percentage);
            if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) throw new Error(`${label} percentage must be between 0 and 100.`);
            return [`${label}: ${percentage}%`];
          });
        if (parts.length) group.characteristics.push({ id: gender || count ? `${id}:percentages` : id, dimension: 'gender', aggregation: 'percentageDistribution', values: parts.join(', '), populationNote: value.populationNote || '' });
        continue;
      } else if (node.className === 'Group_Characteristic') {
        group.characteristics.push({ id, dimension: value.dimension || '', aggregation: value.aggregation || 'observedValues', values: value.values || '', populationNote: value.populationNote || '' });
      } else {
        const entries = Object.entries(value).filter(([, v]) => v);
        entries.forEach(([key, v]) => group.characteristics.push({ id: `${id}:${key}`, dimension: `${node.className}.${key}`, aggregation: 'observedValues', values: v, populationNote: '' }));
      }
      (neighbours.get(id) ?? []).forEach(next => { if (!seen.has(next)) pending.push(next); });
    }
    return group;
  });
  const included = new Set(groups.flatMap(group => group.participants.map(participant => participant.id)));
  const participants = nodes.filter((node: any) => node.className === 'Participant' && !included.has(node.id)).map(participantFromNode);
  return { groups, participants };
}
