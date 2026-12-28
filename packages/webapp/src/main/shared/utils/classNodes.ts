/**
 * Whether a node is a class or an abstract class: neither an interface nor an enumeration.
 *
 * `node.type === 'class'` covers Class | AbstractClass | Interface | Enumeration; the `data.stereotype` tells them
 * apart.
 */
export function isPlainOrAbstractClassNode(node: any): boolean {
  if (!node) return false;
  if (node.type === 'class') {
    // ClassType casing ('Abstract'); older data may be lowercase.
    const stereo = node?.data?.stereotype;
    return !stereo || String(stereo).toLowerCase() === 'abstract';
  }
  return node.type === 'Class' || node.type === 'AbstractClass';
}
