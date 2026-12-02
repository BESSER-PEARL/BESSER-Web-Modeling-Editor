/* The LLMs card: AgentLLM nodes/components on the agent model and their provider options. */
import { UMLModel, AGENT_LLM_PROVIDERS, AgentComponentType, canonicalizeAgentLLMProvider } from '@besser/wme';
import type { AgentLLMProviderType, BesserNode } from '@besser/wme';
import {
  applyAgentLLMComponentPatch,
  createAgentLLMComponent,
  isAgentLLMComponent,
  isAgentLLMNode,
  remapComponentLlmReferences,
  remapLlmReferences,
} from './agentLlmUtils';

const cloneModel = (model: UMLModel): UMLModel => JSON.parse(JSON.stringify(model)) as UMLModel;

/** Provider on a diagram AgentLLM node. Canonical keys only — see canonicalizeAgentLLMProvider. */
export type AgentLLMElementProvider = AgentLLMProviderType;

/**
 * Flat UI view of an `AgentLLM` definition — the shape the LLMs card edits.
 * Definitions live as off-canvas `AgentLLM` components in the v4
 * `model.components` map (shared with the agent Components page; develop
 * stored them in the v3 `model.elements` table). Legacy data-only
 * `AgentLLM` canvas nodes are still listed and edited in place.
 */
export type AgentLLMElement = {
  id: string;
  type: 'AgentLLM';
  name: string;
  provider: AgentLLMElementProvider;
  parameters: Record<string, unknown>;
  num_previous_messages: number;
  global_context: string | null;
};

// Display order is deliberately different from AGENT_LLM_PROVIDERS (hosted families
// first, local/self-hosted last). The Record type below is the completeness guard:
// adding a provider to the canonical list without a label here fails the build.
export const AGENT_LLM_PROVIDER_LABELS: Record<AgentLLMProviderType, string> = {
  openai: 'OpenAI',
  mistral: 'Mistral AI',
  deepseek: 'DeepSeek',
  google: 'Google (Gemini)',
  meta: 'Meta (Llama)',
  anthropic: 'Anthropic (Claude)',
  qwen: 'Alibaba Qwen',
  xai: 'xAI (Grok)',
  groq: 'Groq',
  together: 'Together AI',
  openrouter: 'OpenRouter',
  huggingface: 'Hugging Face (local)',
  huggingface_api: 'Hugging Face API',
  replicate: 'Replicate',
  ollama: 'Ollama (local)',
};

export const AGENT_LLM_PROVIDER_DISPLAY_ORDER: readonly AgentLLMProviderType[] = [
  'openai',
  'mistral',
  'deepseek',
  'google',
  'meta',
  'anthropic',
  'qwen',
  'xai',
  'groq',
  'together',
  'openrouter',
  'huggingface',
  'huggingface_api',
  'replicate',
  'ollama',
];

// Any canonical provider missing from the display order is appended so the
// dropdown can never silently drop a provider the library accepts.
export const AGENT_LLM_PROVIDER_OPTIONS: Array<{ value: AgentLLMElementProvider; label: string }> = [
  ...AGENT_LLM_PROVIDER_DISPLAY_ORDER,
  ...AGENT_LLM_PROVIDERS.filter((value) => !AGENT_LLM_PROVIDER_DISPLAY_ORDER.includes(value)),
].map((value) => ({ value, label: AGENT_LLM_PROVIDER_LABELS[value] }));

/**
 * Normalize an `AgentLLM` definition into the flat UI view, applying the
 * deserialize defaults (provider 'openai', parameters {}, 1 previous
 * message, empty global context). Accepts a v4 node (`{ id, type, data }`)
 * or a flat record carrying the properties inline (a legacy v3 element or
 * the node's `data` block itself).
 */
export const normalizeAgentLLMElement = (raw: any, fallbackId: string): AgentLLMElement => {
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : (raw ?? {});
  // Accepts legacy spellings and maps them onto the canonical key, so a config
  // saved before 'huggingface_api' existed is migrated rather than reset.
  const provider = canonicalizeAgentLLMProvider(typeof data.provider === 'string' ? data.provider : '');
  const parameters =
    data.parameters && typeof data.parameters === 'object' && !Array.isArray(data.parameters)
      ? (data.parameters as Record<string, unknown>)
      : {};
  const numPrev = typeof data.num_previous_messages === 'number' ? data.num_previous_messages : 1;
  const globalContext =
    data.global_context == null
      ? ''
      : typeof data.global_context === 'string'
        ? data.global_context
        : String(data.global_context);
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : fallbackId,
    type: 'AgentLLM',
    name: typeof data.name === 'string' ? data.name : '',
    provider,
    parameters,
    num_previous_messages: numPrev,
    global_context: globalContext,
  };
};

/**
 * All registered LLM definitions of the model: the off-canvas `AgentLLM`
 * components (v4 `model.components`, edited on the agent Components page),
 * then any legacy data-only `AgentLLM` canvas nodes not yet migrated.
 */
export const listAgentLLMElements = (
  model: Pick<UMLModel, 'nodes' | 'components'> | null | undefined,
): AgentLLMElement[] => {
  if (!model) return [];
  const fromComponents = Object.values(model.components ?? {})
    .filter((component) => component?.type === AgentComponentType.AgentLLM)
    .map((component) => normalizeAgentLLMElement(component, component.id));
  const seen = new Set(fromComponents.map((llm) => llm.id));
  const fromNodes = Array.isArray(model.nodes)
    ? model.nodes
        .filter((node) => isAgentLLMNode(node) && !seen.has(node.id))
        .map((node) => normalizeAgentLLMElement(node, node.id))
    : [];
  return [...fromComponents, ...fromNodes];
};

/** Merge an LLMs-card patch into the node's `data` (id/type pinned). */
export const applyAgentLLMElementPatch = (node: BesserNode, patch: Partial<AgentLLMElement>): BesserNode => {
  const dataPatch: Record<string, unknown> = { ...patch };
  delete dataPatch.id;
  delete dataPatch.type;
  return {
    ...node,
    type: 'AgentLLM' as BesserNode['type'],
    data: { ...(node.data ?? {}), ...dataPatch },
  };
};

/**
 * Locate an LLM definition by id: an `AgentLLM` component first (the v4
 * home), then a legacy data-only canvas node.
 */
export const findAgentLLMEntry = (
  model: Pick<UMLModel, 'nodes' | 'components'> | null | undefined,
  id: string,
): { where: 'component' | 'node'; element: AgentLLMElement } | null => {
  if (!model) return null;
  const component = model.components?.[id];
  if (isAgentLLMComponent(component)) {
    return { where: 'component', element: normalizeAgentLLMElement(component, id) };
  }
  const node = (model.nodes ?? []).find((n) => n.id === id);
  if (node && isAgentLLMNode(node)) {
    return { where: 'node', element: normalizeAgentLLMElement(node, id) };
  }
  return null;
};

/** Rewrite `llm_name` references on canvas nodes and off-canvas components. */
export const remapAllLlmReferences = (model: UMLModel, fromName: string, toName: string): void => {
  remapLlmReferences(model.nodes, fromName, toName);
  remapComponentLlmReferences(model.components, fromName, toName);
};

/**
 * LLMs-card "Add": a new off-canvas `AgentLLM` component in
 * `model.components` — exactly what the agent Components page writes, never
 * a canvas node. Pure: returns a new model.
 */
export const addAgentLLMToModel = (model: UMLModel): { nextModel: UMLModel; id: string } => {
  const nextModel = cloneModel(model);
  const component = createAgentLLMComponent();
  nextModel.components = { ...(nextModel.components ?? {}), [component.id]: component };
  return { nextModel, id: component.id };
};

/**
 * LLMs-card edit: patch the LLM wherever it lives (component, else legacy
 * canvas node) and, on a rename, rewrite every `llm_name` reference.
 * Returns null when `id` is not a registered LLM. Pure.
 */
export const updateAgentLLMInModel = (
  model: UMLModel,
  id: string,
  patch: Partial<AgentLLMElement>,
): { nextModel: UMLModel; previousName: string; newName: string; isRename: boolean } | null => {
  const entry = findAgentLLMEntry(model, id);
  if (!entry) return null;
  const previousName = entry.element.name;
  const nextModel = cloneModel(model);
  if (entry.where === 'component' && nextModel.components?.[id]) {
    nextModel.components = {
      ...nextModel.components,
      [id]: applyAgentLLMComponentPatch(nextModel.components[id], patch),
    };
  } else {
    nextModel.nodes = (nextModel.nodes ?? []).map((n) => (n.id === id ? applyAgentLLMElementPatch(n, patch) : n));
  }
  const isRename = typeof patch.name === 'string' && patch.name !== previousName;
  const newName = isRename ? (patch.name as string) : previousName;
  if (isRename && previousName) {
    remapAllLlmReferences(nextModel, previousName, newName);
  }
  return { nextModel, previousName, newName, isRename };
};

/**
 * LLMs-card remove: drop the LLM (component, else legacy canvas node) and
 * reset references to it to "(use default)". Returns null when `id` is not
 * a registered LLM. Pure.
 */
export const removeAgentLLMFromModel = (
  model: UMLModel,
  id: string,
): { nextModel: UMLModel; removedName: string } | null => {
  const entry = findAgentLLMEntry(model, id);
  if (!entry) return null;
  const removedName = entry.element.name;
  const nextModel = cloneModel(model);
  if (entry.where === 'component') {
    const nextComponents = { ...(nextModel.components ?? {}) };
    delete nextComponents[id];
    nextModel.components = nextComponents;
  } else {
    nextModel.nodes = (nextModel.nodes ?? []).filter((n) => n.id !== id);
  }
  if (removedName) {
    // Empty llm_name means "use default".
    remapAllLlmReferences(nextModel, removedName, '');
  }
  return { nextModel, removedName };
};
