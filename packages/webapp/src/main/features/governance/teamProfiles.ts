import type { UMLModel } from '@besser/wme';
import { isIdentifier } from './validation';

export interface TeamProfileOption { id: string; value: string; label: string }

/** Read participants directly, including those not connected to a group. */
export function teamProfileOptions(model?: UMLModel): TeamProfileOption[] {
  if (!model) return [];
  const elements = model.elements ?? {};
  const used = new Set<string>();
  return Object.values(elements)
    .filter((node: any) => node.type === 'UserModelName' && node.className === 'Participant')
    .map((node: any) => {
      const labelAttribute = (node.attributes ?? [])
        .map((id: string) => (elements as Record<string, any>)[id]?.name)
        .find((name: unknown) => typeof name === 'string' && /^\s*label\s*(?:==|=)/.test(name));
      const label = (labelAttribute?.replace(/^\s*label\s*(?:==|=)\s*/, '') || node.name || '').trim();
      if (!label) return undefined;
      let base = label.replace(/[^a-zA-Z0-9_/-]+/g, '_');
      if (!/^[a-zA-Z_]/.test(base)) base = `_${base}`;
      if (!isIdentifier(base)) base = `Profile_${base}`;
      let value = base;
      for (let suffix = 2; used.has(value); suffix++) value = `${base}_${suffix}`;
      used.add(value);
      return { id: node.id, value, label };
    })
    .filter((option): option is TeamProfileOption => Boolean(option));
}
