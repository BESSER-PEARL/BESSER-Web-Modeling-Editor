import { AgentComponentType, normalizeAgentComponents } from '@besser/wme';
import type { BesserEdge, UMLModel } from '@besser/wme';
import type { BESSERModel } from '../UMLModelingService';

const intentNames = (model: BESSERModel): Set<unknown> =>
  new Set(
    Object.values(normalizeAgentComponents(model as UMLModel).components ?? {})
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
 * Drop the transitions whose intent an assistant edit removed: they can no longer fire,
 * and the backend refuses a model that names an undefined intent. Compared over the whole
 * batch, so an intent removed and added again keeps its transitions.
 */
export function dropTransitionsOfRemovedIntents(
  before: BESSERModel,
  after: BESSERModel,
): { model: BESSERModel; dropped: string[] } {
  const known = intentNames(before);
  const left = intentNames(after);
  const usable = new Set(
    ((before as UMLModel).edges ?? []).filter((edge) => known.has(intentOf(edge))).map((edge) => edge.id),
  );
  const nameOf = (id: string) => (after as UMLModel).nodes.find((node) => node.id === id)?.data.name ?? id;
  const dropped: string[] = [];
  const edges = ((after as UMLModel).edges ?? []).filter((edge) => {
    const intent = intentOf(edge);
    if (!intent || left.has(intent) || !usable.has(edge.id)) return true;
    dropped.push(`${nameOf(edge.source)} → ${nameOf(edge.target)} (${intent})`);
    return false;
  });
  return { model: dropped.length ? ({ ...after, edges } as BESSERModel) : after, dropped };
}
