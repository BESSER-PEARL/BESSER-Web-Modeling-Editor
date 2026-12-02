/**
 * Agent Diagram Converter (v4-native)
 *
 * Converts simplified agent system specifications straight into the
 * canonical v4 shape ({version: '4.0.0', nodes[], edges[], components}).
 * Shapes are identical to what the editor and the agent Components page
 * produce (per `docs/source/migrations/uml-v4-shape.md` → AgentDiagram):
 *   - canvas: `AgentState` nodes carry inline `data.bodies[]` /
 *     `data.fallbackBodies[]` action rows ({id, name, replyType, actionType,
 *     …type-specific fields}), plus the `StateInitialNode` marker and the
 *     `AgentStateTransition(Init)` edges with the canonical
 *     `{transitionType, predefined | custom}` data,
 *   - off-canvas: intents (+ their `AgentIntentBody` training sentences),
 *     LLMs, RAG databases, tools, skills, workspaces and GUIs are flat
 *     entries in the top-level `model.components` map (no position).
 */

import { AgentComponentType, REPLY_TYPE_TO_ACTION_TYPE } from '@besser/wme';
import type { BesserEdge, BesserNode } from '@besser/wme';
import { DiagramConverter, PositionGenerator, generateUniqueId } from './base';
import { createEmptyV4Model, directionToHandle, estimateAgentNodeWidth } from '../shared/v4Builders';
import { buildTransitionTrigger } from '../agentTransitionTrigger';

/** Text shown with option buttons when the reply names none: BAF's own default (personalization translates it). */
const DEFAULT_OPTIONS_LABEL = 'Choose an option';

/** One inline AgentState action row (v4 `data.bodies[]` / `data.fallbackBodies[]`). */
export type AgentBodyRow = { id: string; name: string; replyType: string; actionType: string; [field: string]: unknown };

/** An off-canvas agent component entry (v4 `model.components[id]`). */
export type AgentComponentEntry = { id: string; type: string; name: string; owner: string | null; [field: string]: unknown };

/**
 * Build one agent state action row from an assistant reply spec — a plain
 * string (text reply) or an object with `replyType` and the type-specific
 * fields. Shared by the converter and by AgentDiagramModifier (`add_state`
 * and `add_state_body`) so every path produces identical rows.
 */
export function buildAgentStateBody(raw: any, id: string): AgentBodyRow {
  const body = typeof raw === 'string' ? { text: raw, replyType: 'text' } : raw || {};
  const replyType: string = body.replyType || 'text';
  const actionType = REPLY_TYPE_TO_ACTION_TYPE[replyType] || 'TextReplyAction';

  const row: AgentBodyRow = {
    id,
    name: body.text || '',
    replyType,
    actionType,
    useSessionVars: false,
  };

  // LLM / LLMChat fields
  if (actionType === 'LLMReplyAction' || actionType === 'LLMChatAction') {
    row.system_message = body.system_message || '';
    row.llm_name = body.llm_name || '';
    row.systemPromptUseSessionVars = false;
    row.storeInSession = body.storeInSession || '';
    row.sendReply = body.sendReply !== false;
    row.inputPromptMode = body.inputPromptMode || 'last_user_message';
    row.customInputPrompt = body.customInputPrompt || '';
    row.customInputPromptUseSessionVars = false;
  }

  // RAG fields
  if (actionType === 'RAGReplyAction') {
    row.ragDatabaseName = body.ragDatabaseName || '';
    row.llm_name = body.llm_name || '';
    row.inputPromptMode = body.inputPromptMode || 'last_user_message';
    row.storeInSession = body.storeInSession || '';
    row.sendReply = body.sendReply !== false;
  }

  // DB fields
  if (actionType === 'DBAction') {
    row.dbSelectionType = body.dbSelectionType || 'default';
    row.dbCustomName = body.dbCustomName || '';
    row.dbQueryMode = body.dbQueryMode || 'llm_query';
    row.dbOperation = body.dbOperation || 'any';
    row.dbSqlQuery = body.dbSqlQuery || '';
    row.llm_name = body.llm_name || '';
    row.inputPromptMode = body.inputPromptMode || 'last_user_message';
    row.storeInSession = body.storeInSession || '';
    row.sendReply = body.sendReply !== false;
  }

  // WebCrawlLLM fields
  if (actionType === 'WebCrawlLLMAction') {
    row.initial_url = body.initial_url || '';
    row.llm_name = body.llm_name || '';
    row.storeInSession = body.storeInSession || '';
    row.sendReply = body.sendReply !== false;
  }

  // WebSocket message fields
  if (['WebSocketReplyMarkdownAction', 'WebSocketReplyHTMLAction', 'WebSocketReplySpeechAction'].includes(actionType)) {
    row.ws_message = body.ws_message || body.text || '';
  }
  if (actionType === 'WebSocketReplyOptionsAction') {
    row.ws_options = body.ws_options || '';
    row.ws_options_label = body.ws_options_label ?? DEFAULT_OPTIONS_LABEL;
  }
  if (actionType === 'WebSocketReplyLocationAction') {
    row.ws_latitude = body.ws_latitude ?? 0;
    row.ws_longitude = body.ws_longitude ?? 0;
  }

  // GUI reply field
  if (actionType === 'GUIReplyAction') {
    row.guiId = body.guiId || body.gui_id || '';
  }

  return row;
}

/** Build an intent component plus one `AgentIntentBody` component per training phrase. */
export function buildIntentComponents(spec: any): { intent: AgentComponentEntry; components: Record<string, AgentComponentEntry> } {
  const intentId = generateUniqueId('intent');
  const bodies: string[] = [];
  const components: Record<string, AgentComponentEntry> = {};

  (spec.trainingPhrases || spec.intentBodies || spec.bodies || []).forEach((phrase: any) => {
    const bodyId = generateUniqueId('intentBody');
    bodies.push(bodyId);
    components[bodyId] = {
      id: bodyId,
      name: typeof phrase === 'string' ? phrase : phrase.text,
      type: AgentComponentType.AgentIntentBody,
      owner: intentId,
    };
  });

  const intent: AgentComponentEntry = {
    id: intentId,
    name: spec.intentName || spec.name,
    type: AgentComponentType.AgentIntent,
    owner: null,
    intent_description: spec.intentDescription || spec.intent_description || '',
    bodies,
  };
  components[intentId] = intent;
  return { intent, components };
}

/** Inline AgentState row height (px) — matches the AgentState node renderer. */
export const agentStateHeight = (rowCount: number): number => Math.max(70, 41 + rowCount * 30);

export class AgentDiagramConverter implements DiagramConverter {
  private positionGenerator = new PositionGenerator();

  getDiagramType() {
    return 'AgentDiagram' as const;
  }

  /**
   * One spec → a merge fragment `{nodes, edges, components}`. An intent is
   * an off-canvas component, so its fragment carries no nodes.
   */
  convertSingleElement(
    spec: any,
    position?: { x: number; y: number },
  ): { nodes: BesserNode[]; edges: BesserEdge[]; components: Record<string, AgentComponentEntry> } {
    if (spec.type === 'intent' || spec.intentBodies) {
      return { nodes: [], edges: [], components: buildIntentComponents(spec).components };
    }
    const pos = position || this.positionGenerator.getNextPosition();
    if (spec.type === 'initial') {
      return { nodes: [this.createInitialNode(pos)], edges: [], components: {} };
    }
    return { nodes: [this.createStateNode(spec, pos)], edges: [], components: {} };
  }

  private createInitialNode(pos: { x: number; y: number }): BesserNode {
    return {
      id: generateUniqueId('initial'),
      type: 'StateInitialNode' as any,
      position: { x: pos.x, y: pos.y },
      width: 45,
      height: 45,
      measured: { width: 45, height: 45 },
      data: { name: '' },
    };
  }

  private createStateNode(spec: any, pos: { x: number; y: number }): BesserNode {
    const replies: any[] = spec.bodies || spec.replies || [];
    const fallbacks: any[] = spec.fallbackBodies || [];

    const allTexts: string[] = [];
    replies.forEach((b: any) => allTexts.push(typeof b === 'string' ? b : b?.text || ''));
    fallbacks.forEach((f: any) => allTexts.push(typeof f === 'string' ? f : f?.text || ''));
    const stateWidth = estimateAgentNodeWidth(allTexts, 210);

    const bodies = replies.map((body) => buildAgentStateBody(body, generateUniqueId('body')));
    const fallbackBodies = fallbacks.map((body) => buildAgentStateBody(body, generateUniqueId('fallback')));
    const totalHeight = agentStateHeight(bodies.length + fallbackBodies.length);

    return {
      id: generateUniqueId('state'),
      type: 'AgentState' as any,
      position: { x: pos.x, y: pos.y },
      width: stateWidth,
      height: totalHeight,
      measured: { width: stateWidth, height: totalHeight },
      data: {
        name: spec.stateName || spec.name,
        stateType: 'standard',
        replyType: 'text',
        fallbackBodyEnabled: fallbackBodies.length > 0,
        bodies,
        fallbackBodies,
      },
    };
  }

  convertCompleteSystem(systemSpec: any) {
    this.positionGenerator.reset();
    const model = createEmptyV4Model('AgentDiagram');
    const nodes: BesserNode[] = model.nodes;
    const edges: BesserEdge[] = model.edges;
    const components: Record<string, AgentComponentEntry> = {};
    const nodeIdByName: Record<string, string> = {};
    const nodeById: Record<string, BesserNode> = {};

    const pushNode = (node: BesserNode) => {
      nodes.push(node);
      nodeById[node.id] = node;
    };

    // Initial node (canvas)
    if (systemSpec.hasInitialNode !== false) {
      const initialPos = systemSpec.initialNode?.position || systemSpec.initialPosition || { x: -470, y: -30 };
      const initial = this.createInitialNode(initialPos);
      pushNode(initial);
      nodeIdByName['initial'] = initial.id;
    }

    // Intents → components (off-canvas)
    (systemSpec.intents || []).forEach((intentSpec: any) => {
      Object.assign(components, buildIntentComponents(intentSpec).components);
    });

    // States → canvas nodes
    (systemSpec.states || []).forEach((stateSpec: any) => {
      const position = stateSpec.position || this.positionGenerator.getNextPosition();
      const stateNode = this.createStateNode(stateSpec, position);
      nodeIdByName[stateSpec.stateName || stateSpec.name] = stateNode.id;
      pushNode(stateNode);
    });

    // Transitions — only between canvas nodes. An intent-sourced transition
    // (legacy spec, intents were canvas nodes) has no canvas source: skip it.
    (systemSpec.transitions || []).forEach((transition: any) => {
      const sourceId = nodeIdByName[transition.source];
      const targetId = nodeIdByName[transition.target];
      if (!sourceId || !targetId) return;

      const sourceNode = nodeById[sourceId];
      const isInitialTransition = (sourceNode?.type as string) === 'StateInitialNode';
      const label = transition.label || '';

      edges.push({
        id: generateUniqueId('transition'),
        source: sourceId,
        target: targetId,
        type: (isInitialTransition ? 'AgentStateTransitionInit' : 'AgentStateTransition') as any,
        sourceHandle: directionToHandle(transition.sourceDirection, 'Right'),
        targetHandle: directionToHandle(transition.targetDirection, 'Left'),
        data: {
          label,
          ...(label && { name: label }),
          isManuallyLayouted: false,
          points: [],
          // Init edges carry no condition; a transition without one reads as
          // when_intent_matched (as develop's editor read an unset type).
          ...(isInitialTransition
            ? {}
            : transition.condition
              ? buildTransitionTrigger(transition)
              : { transitionType: 'predefined', predefined: { predefinedType: 'when_intent_matched', intentName: '' } }),
        },
      });
    });

    // Remaining agent components (off-canvas)
    for (const ragSpec of (systemSpec.ragElements || [])) {
      const ragId = generateUniqueId('rag');
      components[ragId] = {
        id: ragId,
        type: AgentComponentType.AgentRagElement,
        name: ragSpec.name || 'RAG DB',
        owner: null,
        llm_name: ragSpec.llm_name || '',
        llm_prompt: ragSpec.llm_prompt || '',
        k: ragSpec.k ?? 4,
        embedding_provider: ragSpec.embedding_provider || 'openai',
      };
    }

    for (const llmSpec of (systemSpec.llms || [])) {
      const llmId = generateUniqueId('llm');
      components[llmId] = {
        id: llmId,
        type: AgentComponentType.AgentLLM,
        name: llmSpec.name,
        owner: null,
        provider: llmSpec.provider || 'openai',
        num_previous_messages: llmSpec.num_previous_messages ?? 1,
        global_context: llmSpec.global_context || '',
      };
    }

    for (const toolSpec of (systemSpec.tools || [])) {
      const toolId = generateUniqueId('tool');
      components[toolId] = {
        id: toolId,
        type: AgentComponentType.AgentTool,
        name: toolSpec.name,
        owner: null,
        description: toolSpec.description || '',
        code: toolSpec.code || '',
      };
    }

    for (const skillSpec of (systemSpec.skills || [])) {
      const skillId = generateUniqueId('skill');
      components[skillId] = {
        id: skillId,
        type: AgentComponentType.AgentSkill,
        name: skillSpec.name,
        owner: null,
        content: skillSpec.content || '',
        description: skillSpec.description || '',
      };
    }

    for (const wsSpec of (systemSpec.workspaces || [])) {
      const wsId = generateUniqueId('workspace');
      components[wsId] = {
        id: wsId,
        type: AgentComponentType.AgentWorkspace,
        name: wsSpec.name,
        owner: null,
        path: wsSpec.path || '',
        description: wsSpec.description || '',
        writable: wsSpec.writable !== false,
        max_read_bytes: wsSpec.max_read_bytes ?? 200000,
      };
    }

    for (const guiSpec of (systemSpec.guis || [])) {
      const guiId = generateUniqueId('gui');
      components[guiId] = {
        id: guiId,
        type: AgentComponentType.AgentGUI,
        name: guiSpec.gui_id || guiSpec.name || '',
        owner: null,
        gui_id: guiSpec.gui_id || '',
        persist: guiSpec.persist !== false,
        is_form: guiSpec.is_form === true,
        width: guiSpec.width || '',
      };
    }

    model.components = components;
    return model;
  }
}
