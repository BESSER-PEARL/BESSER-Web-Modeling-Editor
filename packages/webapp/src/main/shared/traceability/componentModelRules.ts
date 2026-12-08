import { getComponentAgentRole, getComponentEdgeKind, stereotypeTokens } from '@besser/wme';
import type { UmlTable } from './diagramModelDiff';
import type { FeatureValue } from './modelDiff';

/** Matches the Component subtypes built by the backend converter. */
const COMPONENT_SUBTYPES: Record<string, string> = {
  skill: 'Skill',
  tool: 'Tool',
  llm: 'LLM',
  db: 'Database',
  rag: 'RAG',
};

function componentMetaclass({ stereotype: raw }: Record<string, unknown>): string {
  const stereotype = typeof raw === 'string' ? raw : undefined;
  const tokens = stereotypeTokens(stereotype);
  const subtype = tokens.find((token) => Object.prototype.hasOwnProperty.call(COMPONENT_SUBTYPES, token));
  if (subtype) return COMPONENT_SUBTYPES[subtype];
  return getComponentAgentRole(stereotype) ? 'AgenticComponent' : 'Component';
}

/** Component diagram (`component_diagram_processor.py`), v4 node and edge types. */
export const COMPONENT_TRACE_RULES: UmlTable = {
  nodes: {
    component: { metaclass: componentMetaclass },
    componentSubsystem: { metaclass: 'Subsystem' },
    componentInterface: { metaclass: 'Interface' },
  },
  edges: {
    ComponentProvidedInterface: 'InterfaceProvided',
    ComponentRequiredInterface: 'InterfaceRequired',
    ComponentRequiredQuarterInterface: 'InterfaceRequired',
    ComponentRequiredThreeQuarterInterface: 'InterfaceRequired',
    ComponentDependency: ({ data }) =>
      typeof data?.stereotype === 'string' && getComponentEdgeKind(data.stereotype)
        ? 'AgenticEdge'
        : 'ComponentDependency',
  },
  edgeFeatures: {
    ComponentDependency({ data }, metaclass, referenceId) {
      const interfaceBinding = data?.interfaceBinding;
      const features: Record<string, FeatureValue> = {};
      if (metaclass !== 'AgenticEdge' || !interfaceBinding || typeof interfaceBinding !== 'object') return features;
      const binding = interfaceBinding as Record<string, unknown>;
      for (const endpoint of ['required', 'provided'] as const) {
        const id = binding[endpoint];
        if (typeof id === 'string') features[`interfaceBinding.${endpoint}`] = referenceId(id);
      }
      return features;
    },
  },
};
