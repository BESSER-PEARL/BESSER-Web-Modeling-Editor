import type { BesserNode } from '@besser/wme';
import { CLASS_NODE_TYPE } from './v4Builders';

/** The type parts of a member label, a quoted default value or anything else: `: T` runs up to `,`, `=` or `)`. */
const QUOTED_OR_TYPE = /'[^']*'|"[^"]*"|:(?:\[[^\]]*\]|[^,=)'"[])*/g;

/**
 * Point every attribute, parameter and return type at `newName` after the classifier
 * `oldName` was renamed or replaced, list forms included. Mutates `nodes`. Does nothing
 * while another classifier still has the old name: the members may mean that one.
 */
export function renameTypeReferences(nodes: BesserNode[], oldName: string, newName: string): void {
  if (!oldName || oldName === newName) return;
  const classes = nodes.filter((node) => node.type === CLASS_NODE_TYPE).map((node) => node.data as any);
  if (classes.some((data) => data.name === oldName)) return;

  const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wholeName = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu');
  const retype = (type: string) => type.replace(wholeName, () => newName);
  const retypeField = (row: any, key: string) => {
    if (typeof row[key] === 'string') row[key] = retype(row[key]);
  };

  for (const data of classes) {
    for (const row of [...(data.attributes ?? []), ...(data.methods ?? [])]) {
      retypeField(row, 'attributeType');
      retypeField(row, 'returnType');
      for (const parameter of Array.isArray(row.parameters) ? row.parameters : []) retypeField(parameter, 'parameterType');
      if (typeof row.name === 'string') {
        row.name = row.name.replace(QUOTED_OR_TYPE, (part: string) => (part.startsWith(':') ? retype(part) : part));
      }
    }
  }
}
