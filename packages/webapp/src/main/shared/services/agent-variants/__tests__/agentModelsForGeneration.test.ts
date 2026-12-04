import { describe, it, expect, vi, beforeEach } from 'vitest';

const storage = vi.hoisted(() => ({ base: null as any }));
vi.mock('../../storage/local-storage-repository', () => ({
  LocalStorageRepository: { getAgentBaseModel: () => storage.base },
}));

import { resolveAgentModelsForGeneration, withSharedAgentComponents } from '../agent-variants-service';

const LLM = { id: 'llm1', type: 'AgentLLM', name: 'gpt-6-luna', provider: 'openai' };
const agentModel = (greeting: string, components: Record<string, any>) => ({
  version: '3.0.0',
  type: 'AgentDiagram',
  size: { width: 100, height: 100 },
  interactive: { elements: {}, relationships: {} },
  assessments: {},
  elements: { s1: { id: 's1', type: 'AgentState', name: greeting } },
  relationships: {},
  components,
}) as any;
const intent = (name: string) => ({ i1: { id: 'i1', type: 'AgentIntent', name } });

const variant = (id: string, profileName: string, model: any) => ({
  id, profileId: 'p', profileName, configurationId: id, configurationName: profileName,
  createdAt: '2026-12-04T13:20:00Z', model,
});

const llmNames = (model: any) => Object.values(model.components ?? {}).filter((c: any) => c.type === 'AgentLLM').map((c: any) => c.name);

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
    expect((resolved.variantModelByProfileName.get('kid') as any).elements.s1.name).toBe('kid-live');
    expect((resolved.base as any).elements.s1.name).toBe('base');
  });

  it('uses the live model as the base when the base is open', () => {
    const diagram = {
      id: 'agent',
      model: agentModel('base-live', { ...intent('greeting'), llm1: LLM }),
      config: { personalizedVariants: [] },
    } as any;

    const resolved = resolveAgentModelsForGeneration(diagram)!;

    expect((resolved.base as any).elements.s1.name).toBe('base-live');
    expect(llmNames(resolved.base)).toEqual(['gpt-6-luna']);
  });

  it('drops an LLM that was removed in the live model', () => {
    const target = agentModel('def', { ...intent('hello'), old: { id: 'old', type: 'AgentLLM', name: 'old-model' } });
    const result = withSharedAgentComponents(target, agentModel('live', { llm1: LLM }));

    expect(llmNames(result)).toEqual(['gpt-6-luna']);
    expect((result as any).components.i1.name).toBe('hello');
  });
});
