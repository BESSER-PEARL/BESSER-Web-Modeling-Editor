import { describe, it, expect, vi, beforeEach } from 'vitest';

const storage = vi.hoisted(() => ({ base: null as any }));
vi.mock('../../storage/local-storage-repository', () => ({
  LocalStorageRepository: { getAgentBaseModel: () => storage.base },
}));

import { resolveAgentModelsForGeneration, withSharedAgentComponents } from '../agent-variants-service';

const LLM = { id: 'llm1', type: 'AgentLLM', name: 'gpt-6-luna', provider: 'openai' };
const agentModel = (greeting: string, components: Record<string, any>) =>
  ({
    version: '4.0.0',
    type: 'AgentDiagram',
    nodes: [
      { id: 's1', type: 'AgentState', position: { x: 0, y: 0 }, width: 160, height: 80, data: { name: greeting } },
    ],
    edges: [],
    components,
  }) as any;
/** The same agent as the old (v3) editor stored it, e.g. a base model saved before the upgrade. */
const agentModelV3 = (greeting: string, components: Record<string, any>) =>
  ({
    version: '3.0.0',
    type: 'AgentDiagram',
    size: { width: 100, height: 100 },
    interactive: { elements: {}, relationships: {} },
    assessments: {},
    elements: {
      s1: { id: 's1', type: 'AgentState', name: greeting, owner: null, bounds: { x: 0, y: 0, width: 160, height: 80 } },
    },
    relationships: {},
    components,
  }) as any;
const stateName = (model: any) => model.nodes.find((n: any) => n.id === 's1').data.name;
const intent = (name: string) => ({ i1: { id: 'i1', type: 'AgentIntent', name } });

const variant = (id: string, profileName: string, model: any) => ({
  id,
  profileId: 'p',
  profileName,
  configurationId: id,
  configurationName: profileName,
  createdAt: '2026-12-04T13:20:00Z',
  model,
});

const llmNames = (model: any) =>
  Object.values(model.components ?? {})
    .filter((c: any) => c.type === 'AgentLLM')
    .map((c: any) => c.name);

describe('agent models for generation', () => {
  beforeEach(() => {
    storage.base = agentModel('base', intent('greeting'));
  });

  it('copies the live LLM into every variant and the base, keeping their own intents', () => {
    // The user personalized for "def" and "kid", then added an LLM while "kid" was open.
    const diagram = {
      id: 'agent',
      model: agentModel('kid-live', { ...intent('salut'), llm1: LLM }),
      config: {
        activePersonalizedVariantId: 'v-kid',
        personalizedVariants: [
          variant('v-def', 'def', agentModel('def', intent('hello'))),
          variant('v-kid', 'kid', agentModel('kid-stale', intent('salut'))),
        ],
      },
    } as any;

    const resolved = resolveAgentModelsForGeneration(diagram)!;

    expect(llmNames(resolved.base)).toEqual(['gpt-6-luna']);
    expect(llmNames(resolved.variantModelByProfileName.get('def'))).toEqual(['gpt-6-luna']);
    expect((resolved.variantModelByProfileName.get('def') as any).components.i1.name).toBe('hello');
    // the open variant is the live model, with its unsaved edits
    expect(stateName(resolved.variantModelByProfileName.get('kid'))).toBe('kid-live');
    expect(stateName(resolved.base)).toBe('base');
  });

  it('uses the live model as the base when the base is open', () => {
    const diagram = {
      id: 'agent',
      model: agentModel('base-live', { ...intent('greeting'), llm1: LLM }),
      config: { personalizedVariants: [] },
    } as any;

    const resolved = resolveAgentModelsForGeneration(diagram)!;

    expect(stateName(resolved.base)).toBe('base-live');
    expect(llmNames(resolved.base)).toEqual(['gpt-6-luna']);
  });

  it('drops an LLM that was removed in the live model', () => {
    const target = agentModel('def', { ...intent('hello'), old: { id: 'old', type: 'AgentLLM', name: 'old-model' } });
    const result = withSharedAgentComponents(target, agentModel('live', { llm1: LLM }));

    expect(llmNames(result)).toEqual(['gpt-6-luna']);
    expect((result as any).components.i1.name).toBe('hello');
  });

  it('lifts a base model the old editor stored in v3 before using it', () => {
    storage.base = agentModelV3('base', intent('greeting'));
    const diagram = {
      id: 'agent',
      model: agentModel('kid-live', { ...intent('salut'), llm1: LLM }),
      config: {
        activePersonalizedVariantId: 'v-kid',
        personalizedVariants: [variant('v-def', 'def', agentModel('def', intent('hello')))],
      },
    } as any;

    const resolved = resolveAgentModelsForGeneration(diagram)!;

    expect(stateName(resolved.base)).toBe('base');
    expect(stateName(resolved.variantModelByProfileName.get('def'))).toBe('def');
    expect(llmNames(resolved.variantModelByProfileName.get('def'))).toEqual(['gpt-6-luna']);
  });
});
