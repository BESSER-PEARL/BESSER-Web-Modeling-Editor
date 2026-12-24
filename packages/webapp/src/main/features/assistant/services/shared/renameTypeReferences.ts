import { renameTypeReferences as renamed, type BesserNode } from '@besser/wme';

/**
 * Point every attribute, parameter and return type at `newName` after the classifier
 * `oldName` was renamed or replaced. Mutates `nodes`, like the modifiers do. Does nothing
 * while another classifier still has the old name: the members may mean that one.
 */
export function renameTypeReferences(nodes: BesserNode[], oldName: string, newName: string): void {
  // No node is exempt from that check: the classifier has its new name, or is gone.
  renamed(nodes, '', oldName, newName).forEach((node, i) => Object.assign(nodes[i].data as object, node.data));
}
