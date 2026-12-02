import { describe, expect, it } from 'vitest';
import type { BesserNode, UMLModel } from '@besser/wme';
import { listAgentLLMElements, remapComponentLlmReferences, resolveDefaultLlm } from '../agentLlmUtils';

/**
 * LLMs are listed from `model.components` (the v4 home, edited on the agent
 * Components page) plus legacy data-only `AgentLLM` canvas nodes. Develop
 * removed the Customization panel's LLMs card, and with it its add / update /
 * remove helpers; adding and renaming an LLM is the Components page's job.
 */

const agentModel = (overrides: Partial<UMLModel> = {}): UMLModel =>
  ({
    version: '4.0.0',
    id: 'm',
    title: '',
    type: 'AgentDiagram',
    nodes: [],
    edges: [],
    assessments: {},
    ...overrides,
  }) as UMLModel;

const llmComponent = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'AgentLLM',
  name,
  owner: null,
  provider: 'openai',
  parameters: {},
  num_previous_messages: 1,
  global_context: '',
  ...extra,
});

const legacyLlmNode = (id: string, name: string): BesserNode =>
  ({
    id,
    type: 'AgentLLM',
    position: { x: 0, y: 0 },
    data: { name, provider: 'openai', parameters: {} },
  }) as unknown as BesserNode;

describe('agent LLMs in model.components', () => {
  it('lists component LLMs, then legacy canvas-node LLMs', () => {
    const model = agentModel({
      components: { l1: llmComponent('l1', 'gpt-4o') },
      nodes: [legacyLlmNode('n1', 'legacy-llm')],
    });
    expect(listAgentLLMElements(model).map((l) => [l.id, l.name])).toEqual([
      ['l1', 'gpt-4o'],
      ['n1', 'legacy-llm'],
    ]);
  });

  it('falls back to the first LLM when the default no longer exists', () => {
    const model = agentModel({
      components: { l2: llmComponent('l2', 'mistral-small') },
    });
    expect(resolveDefaultLlm(model, 'gpt-4o')).toBe('mistral-small');
  });

  it('remapComponentLlmReferences only touches matching names', () => {
    const components = {
      a: { id: 'a', type: 'AgentRagElement', name: 'a', owner: null, llm_name: 'x' },
      b: { id: 'b', type: 'AgentRagElement', name: 'b', owner: null, llm_name: 'y' },
    };
    remapComponentLlmReferences(components, 'x', 'z');
    expect(components.a.llm_name).toBe('z');
    expect(components.b.llm_name).toBe('y');
  });
});
