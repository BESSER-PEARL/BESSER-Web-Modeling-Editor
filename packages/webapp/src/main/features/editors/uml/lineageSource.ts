import type { UMLModel } from '@besser/wme';

/** `bpmnSwimlane` → `BPMNSwimlane`, `component` → `Component`; edge types are already PascalCase. */
const elementTypeName = (type: string): string =>
  type.startsWith('bpmn') ? `BPMN${type.slice(4)}` : type.charAt(0).toUpperCase() + type.slice(1);

/** Name and type a lineage link shows for a source element (node or edge) of a v4 model. */
export function describeLineageSource(model: UMLModel | null, elementId: string): { name?: string; type?: string } {
  const element = model?.nodes.find((n) => n.id === elementId) ?? model?.edges.find((e) => e.id === elementId);
  if (!element) return {};
  const name = (element.data as { name?: unknown } | undefined)?.name;
  return { name: typeof name === 'string' ? name : undefined, type: elementTypeName(element.type) };
}
