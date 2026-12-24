import { AgentComponentType, normalizeAgentComponents } from '@besser/wme';
import type { BesserEdge, UMLModel } from '@besser/wme';

const intentNames = (model: UMLModel): Set<unknown> =>
  new Set(
    Object.values(normalizeAgentComponents(model).components ?? {})
      .filter((component) => component.type === AgentComponentType.AgentIntent)
      .map((component) => component.name),
  );

/** The intent an agent transition waits for, in the current or a legacy flat shape. */
const intentOf = (edge: BesserEdge): string | undefined => {
  const data = (edge.data ?? {}) as Record<string, any>;
  if (data.predefined) {
    return data.predefined.predefinedType === 'when_intent_matched' ? data.predefined.intentName : undefined;
  }
  return data.intentName || (data.condition === 'when_intent_matched' ? data.conditionValue : undefined);
};

/**
 * Drop the transitions whose intent an edit removed: they can no longer fire, and the
 * backend refuses a model that names an undefined intent. Compared over the whole edit,
 * so an intent removed and added again keeps its transitions.
 */
export function dropTransitionsOfRemovedIntents<M>(before: M, after: M): { model: M; dropped: string[] } {
  const { edges: edgesBefore } = before as UMLModel;
  const { edges: edgesAfter, nodes } = after as UMLModel;
  const known = intentNames(before as UMLModel);
  const left = intentNames(after as UMLModel);
  const usable = new Set(
    (edgesBefore ?? []).filter((edge) => known.has(intentOf(edge))).map((edge) => edge.id),
  );
  const nameOf = (id: string) => nodes.find((node) => node.id === id)?.data.name ?? id;
  const dropped: string[] = [];
  const edges = (edgesAfter ?? []).filter((edge) => {
    const intent = intentOf(edge);
    if (!intent || left.has(intent) || !usable.has(edge.id)) return true;
    dropped.push(`${nameOf(edge.source)} → ${nameOf(edge.target)} (${intent})`);
    return false;
  });
  return { model: dropped.length ? { ...after, edges } : after, dropped };
}
