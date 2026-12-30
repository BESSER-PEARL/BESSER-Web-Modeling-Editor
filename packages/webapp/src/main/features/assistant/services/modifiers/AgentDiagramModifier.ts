/**
 * Agent Diagram Modifier (v4-native)
 *
 * Walks v4 `model.nodes[]` / `model.edges[]` for canvas items and the
 * top-level `model.components` map for off-canvas agent components (per
 * docs/source/migrations/uml-v4-shape.md → AgentDiagram):
 *   - `AgentState` has inline `data.bodies[]` / `data.fallbackBodies[]`
 *     action rows ({id, name, replyType, actionType, …}); built by the same
 *     `buildAgentStateBody` the converter uses.
 *   - Intents (+ `AgentIntentBody` training sentences), LLMs, RAG databases,
 *     tools, skills, workspaces and GUIs are flat `model.components`
 *     entries (no position). Older models that kept them on the canvas are
 *     migrated first by the library's `normalizeAgentComponents`.
 *   - `AgentStateTransition` edges carry the canonical
 *     `{transitionType, predefined | custom, params, points}` data.
 *   - The entry state is a `StateInitialNode` marker wired to the state by
 *     an `AgentStateTransitionInit` edge (one marker, one init edge).
 */
import { AgentComponentType, normalizeAgentComponents, resolveReplyType } from '@besser/wme';
import type { BesserEdge, BesserNode, UMLModel } from '@besser/wme';
import i18n from '../../../../shared/i18n';
import { DiagramModifier, ModelModification, ModifierHelpers } from './base';
import { BESSERModel } from '../UMLModelingService';
import { renameIntentInTransitions } from '../../../agent-components';
import { estimateAgentNodeWidth } from '../shared/v4Builders';
import {
  AgentBodyRow,
  AgentComponentEntry,
  agentStateHeight,
  buildAgentComponent,
  buildAgentStateBody,
  buildIntentComponents,
  buildTransitionConditionData,
} from '../converters/AgentDiagramConverter';

/** Agent actions carry type-specific fields not declared on the shared ModificationChanges. */
type AgentChanges = Record<string, any>;

const AGENT_STATE = 'AgentState';
const STATE_INITIAL = 'StateInitialNode';

function componentsOf(model: BESSERModel): Record<string, AgentComponentEntry> {
  const m = model as UMLModel;
  if (!m.components) m.components = {};
  return m.components as Record<string, AgentComponentEntry>;
}

/** Replies that send their own words: 'text' in a change can mean any of them, as the assistant is not told which. */
const WORDED = new Set(['text', 'ws_markdown', 'ws_html', 'ws_speech']);

const kindOf = (replyType: string) => (WORDED.has(replyType) ? 'text' : replyType);
const wordsOf = (reply: AgentChanges): string => String(reply.text || reply.name || reply.ws_message || reply.code || '').trim();
/** Without the fields the assistant left out (null). */
const given = (fields: AgentChanges): AgentChanges => Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null));

function unclear(name: unknown, texts: string[]): Error {
  return new Error(i18n.t('assistant.edit.unclearText', {
    defaultValue: "It is not clear which of these to change in '{{name}}': {{texts}}. Say what each of them should be.",
    name,
    texts: texts.join('; '),
    interpolation: { escapeValue: false },
  }));
}

/** `row` with what `reply` gives: its other settings stay, unless it becomes another kind of reply. */
function changedReply(row: AgentBodyRow, reply: AgentChanges): AgentBodyRow {
  const rowType = resolveReplyType(row);
  const words = reply.text || reply.ws_message;
  const asked = reply.replyType || 'text';
  const keepsType = asked === 'text' && (!words || WORDED.has(rowType) || wordsOf(reply) === wordsOf(row));
  const replyType = keepsType ? rowType : asked;
  const built = buildAgentStateBody({ ...reply, text: words, replyType }, row.id);
  if (replyType !== rowType) return built;
  const isGiven = (key: string) => (key in reply && key !== 'replyType') || (!!words && ['name', 'ws_message', 'code'].includes(key));
  return { ...row, ...Object.fromEntries(Object.entries(built).filter(([key]) => isGiven(key))) };
}

/**
 * `rows` as `replies` lists them. A reply with the words of a row is that row; each other one takes the
 * place of a row that is not listed, in their order, or is added. Fewer replies than such rows replace
 * the ones of their kind when that leaves no choice. No row is dropped: the assistant does not see them all.
 */
function changedReplies(state: unknown, rows: AgentBodyRow[], replies: AgentChanges[]): AgentBodyRow[] {
  const result = [...rows];
  const open = rows.map((_, index) => index);
  const change = (index: number, reply: AgentChanges) => {
    result[index] = changedReply(rows[index], reply);
    open.splice(open.indexOf(index), 1);
  };
  const fresh = replies.filter((reply) => {
    const same = open.find((index) => wordsOf(reply) && wordsOf(rows[index]) === wordsOf(reply));
    if (same === undefined) return true;
    change(same, reply);
    return false;
  });
  const fits = (index: number, reply: AgentChanges) =>
    reply.replyType
      ? kindOf(resolveReplyType(rows[index])) === kindOf(reply.replyType)
      : Object.keys(reply).some((key) => (key === 'text' ? WORDED.has(resolveReplyType(rows[index])) : key in rows[index]));
  const places = fresh.length < open.length ? open.filter((index) => fresh.some((reply) => fits(index, reply))) : [...open];
  if (fresh.length < open.length && places.length !== fresh.length) {
    throw unclear(state, rows.map((row) => wordsOf(row) || resolveReplyType(row)));
  }
  for (const reply of fresh) {
    const [index] = places.splice(Math.max(places.findIndex((place) => fits(place, reply)), 0), 1);
    if (index !== undefined) change(index, reply);
    else result.push(buildAgentStateBody(reply, ModifierHelpers.generateUniqueId('body')));
  }
  return result;
}

/** What tells a transition apart from another between the same states: its intent, condition or event. */
function transitionTriggers(edge: BesserEdge): string[] {
  const { predefined, custom, intentName, condition } = (edge.data ?? {}) as Record<string, any>;
  const intent = predefined?.intentName || intentName;
  if (intent) return [intent];
  const { variable, operator, targetValue } = predefined?.conditionValue ?? {};
  if (variable) return [`${variable} ${operator} ${targetValue}`];
  const kind = predefined?.predefinedType || condition || custom?.event;
  // "when_no_intent_matched" reads "no intent matched" in the message.
  return typeof kind === 'string' ? [kind.replace(/^when_/, '').replace(/_/g, ' '), kind] : ModifierHelpers.linkNames(edge);
}

export class AgentDiagramModifier implements DiagramModifier {
  getDiagramType() {
    return 'AgentDiagram' as const;
  }

  canHandle(action: string): boolean {
    return [
      'add_state',
      'add_intent',
      'modify_state',
      'modify_intent',
      'add_transition',
      'remove_element',
      'remove_transition',
      'add_state_body',
      'add_intent_training_phrase',
      'add_rag_element',
      'add_llm',
      'add_tool',
      'add_skill',
      'add_workspace',
      'add_gui',
    ].includes(action);
  }

  applyModification(model: BESSERModel, modification: ModelModification): BESSERModel {
    // Older models kept intents, LLMs, ... on the canvas (`nodes`); move them into
    // `components` first so every action below works on one format.
    const updatedModel = normalizeAgentComponents(ModifierHelpers.cloneModel(model) as UMLModel) as BESSERModel;
    const moved = JSON.stringify(updatedModel);
    const result = this.applyTo(updatedModel, modification);
    // The move alone is no change that was asked for.
    return JSON.stringify(result) === moved ? model : result;
  }

  private applyTo(updatedModel: BESSERModel, modification: ModelModification): BESSERModel {
    // add_llm/add_tool/add_skill/add_workspace/add_gui are agent-only actions, not in the shared union.
    const action: string = modification.action;

    switch (action) {
      case 'add_state':
        return this.addState(updatedModel, modification);
      case 'add_intent':
        return this.addIntent(updatedModel, modification);
      case 'modify_state':
        return this.modifyState(updatedModel, modification);
      case 'modify_intent':
        return this.modifyIntent(updatedModel, modification);
      case 'add_transition':
        return this.addTransition(updatedModel, modification);
      case 'remove_transition':
        return this.removeTransition(updatedModel, modification);
      case 'add_state_body':
        return this.addStateBody(updatedModel, modification);
      case 'add_intent_training_phrase':
        return this.addTrainingPhraseToIntent(updatedModel, modification);
      case 'add_rag_element':
        return this.addComponent(updatedModel, buildAgentComponent.rag(this.componentSpec(modification)));
      case 'add_llm':
        return this.addComponent(updatedModel, buildAgentComponent.llm(this.componentSpec(modification)));
      case 'add_tool':
        return this.addComponent(updatedModel, buildAgentComponent.tool(this.componentSpec(modification)));
      case 'add_skill':
        return this.addComponent(updatedModel, buildAgentComponent.skill(this.componentSpec(modification)));
      case 'add_workspace':
        return this.addComponent(updatedModel, buildAgentComponent.workspace(this.componentSpec(modification)));
      case 'add_gui':
        return this.addComponent(updatedModel, buildAgentComponent.gui(this.componentSpec(modification)));
      case 'remove_element':
        return this.removeElement(updatedModel, modification);
      default:
        throw new Error(`Unsupported action for AgentDiagram: ${action}`);
    }
  }

  // ─── Helpers ────────────────────────────────────────────────────────────

  private nextPosition(model: BESSERModel): { x: number; y: number } {
    let maxY = 0;
    for (const n of ModifierHelpers.nodes(model)) {
      const bottom = (n.position?.y ?? 0) + (n.height ?? 0);
      if (bottom > maxY) maxY = bottom;
    }
    return { x: 100, y: maxY + 40 };
  }

  private findStateNode(model: BESSERModel, name: string): BesserNode | undefined {
    return ModifierHelpers.findNodeByName(model, name, AGENT_STATE);
  }

  private findInitialNode(model: BESSERModel): BesserNode | undefined {
    return ModifierHelpers.findNodesByType(model, STATE_INITIAL)[0];
  }

  private findIntent(model: BESSERModel, intentId?: string, intentName?: string): AgentComponentEntry | undefined {
    const components = componentsOf(model);
    if (intentId && components[intentId]?.type === AgentComponentType.AgentIntent) return components[intentId];
    if (!intentName) return undefined;
    return Object.values(components).find(
      (component) => component.type === AgentComponentType.AgentIntent && component.name === intentName,
    );
  }

  /** The endpoint node a transition names: "initial" → the StateInitialNode, else an AgentState. */
  private findEndpoint(model: BESSERModel, name: string): BesserNode | undefined {
    return name.toLowerCase() === 'initial' ? this.findInitialNode(model) : this.findStateNode(model, name);
  }

  /** "initial → state": wire the marker (added left of the state if missing) to `target` only. */
  private setInitialState(model: BESSERModel, target: BesserNode): BESSERModel {
    let marker = this.findInitialNode(model);
    if (!marker) {
      const height = target.height ?? 100;
      marker = {
        id: ModifierHelpers.generateUniqueId('initial'),
        type: STATE_INITIAL as any,
        position: { x: target.position.x - 120, y: target.position.y + height / 2 - 22.5 },
        width: 45,
        height: 45,
        measured: { width: 45, height: 45 },
        data: { name: '' },
      };
      ModifierHelpers.addNode(model, marker);
    }
    const m = model as any;
    m.edges = (m.edges ?? []).filter((e: BesserEdge) => e.source !== marker!.id);
    ModifierHelpers.addEdge(model, {
      id: ModifierHelpers.generateUniqueId('transition'),
      source: marker.id,
      target: target.id,
      type: 'AgentStateTransitionInit' as any,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: { params: {}, points: [] } as any,
    });
    return model;
  }

  /** `changes` + the target's `name` (the assistant may name a component on either). */
  private componentSpec(modification: ModelModification): AgentChanges {
    const changes = modification.changes as AgentChanges;
    const targetName = (modification.target as AgentChanges).name;
    return { ...changes, name: targetName || changes.name };
  }

  private addComponent(model: BESSERModel, component: AgentComponentEntry): BESSERModel {
    componentsOf(model)[component.id] = component;
    return model;
  }

  // ─── Action handlers ────────────────────────────────────────────────────

  private addState(model: BESSERModel, modification: ModelModification): BESSERModel {
    const changes = modification.changes as AgentChanges;
    const target = modification.target;
    const pos = this.nextPosition(model);

    const replies: any[] = changes.replies || [];
    const stateWidth = estimateAgentNodeWidth(
      replies.map((r) => (typeof r === 'string' ? r : r?.text)),
      210,
    );
    // Same builder as add_state_body and the converter.
    const bodies: AgentBodyRow[] = replies.map((reply) => buildAgentStateBody(reply, ModifierHelpers.generateUniqueId('body')));
    const totalHeight = agentStateHeight(bodies.length);

    const node: BesserNode = {
      id: ModifierHelpers.generateUniqueId('state'),
      type: AGENT_STATE as any,
      position: pos,
      width: stateWidth,
      height: totalHeight,
      measured: { width: stateWidth, height: totalHeight },
      data: {
        name: target.stateName || changes.name || '',
        stateType: 'standard',
        replyType: 'text',
        fallbackBodyEnabled: false,
        bodies,
        fallbackBodies: [] as AgentBodyRow[],
      },
    };

    ModifierHelpers.addNode(model, node);
    return model;
  }

  /** Add an intent (off-canvas component) with optional training phrases. */
  private addIntent(model: BESSERModel, modification: ModelModification): BESSERModel {
    const changes = modification.changes as AgentChanges;
    const target = modification.target;
    const { components } = buildIntentComponents({
      intentName: target.intentName || changes.intentName || changes.name || '',
      trainingPhrases: changes.trainingPhrases || [],
      intentDescription: changes.intentDescription || changes.intent_description || '',
    });
    Object.assign(componentsOf(model), components);
    return model;
  }

  private modifyState(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { stateId, stateName } = modification.target;
    const node = (stateId ? ModifierHelpers.findNodeById(model, stateId) : undefined) ||
      (stateName ? this.findStateNode(model, stateName) : undefined);
    if (!node) throw new Error(`State not found: ${stateName || stateId}`);
    const data = node.data as any;
    const { name, replies, ...reply } = given(modification.changes);
    const rows: AgentBodyRow[] = Array.isArray(data.bodies) ? data.bodies : [];
    const isReply = reply.text || reply.ws_message || reply.replyType || rows.some((row) => Object.keys(reply).some((key) => key in row));
    const wanted: AgentChanges[] = replies?.length
      ? replies.map((one: unknown) => (typeof one === 'string' ? { text: one } : given(one as AgentChanges)))
      : isReply ? [reply] : [];
    if (wanted.length > 0) {
      data.bodies = changedReplies(data.name, rows, wanted);
      if (data.bodies.length !== rows.length) {
        node.height = agentStateHeight(data.bodies.length + (data.fallbackBodies?.length ?? 0));
        node.measured = { width: node.width, height: node.height };
      }
    }
    if (name) data.name = name;
    return model;
  }

  /**
   * The training phrases as `phrases` lists them: a listed one stays, each new one takes the place of one
   * that is not listed, or is added. Several phrases that are all new are the whole list.
   */
  private changePhrases(model: BESSERModel, intent: AgentComponentEntry, phrases: string[]): void {
    const components = componentsOf(model);
    const wanted = [...new Set(phrases.map((phrase) => String(phrase ?? '').trim()).filter(Boolean))];
    const bodies = (Array.isArray(intent.bodies) ? (intent.bodies as string[]) : []).filter((id) => components[id]);
    const names = bodies.map((id) => components[id].name.trim());
    const fresh = wanted.filter((phrase) => !names.includes(phrase));
    const open = bodies.filter((_, i) => !wanted.includes(names[i]));
    if (fresh.length === 0) return;
    if (fresh.length < open.length && (fresh.length === 1 || fresh.length < wanted.length)) throw unclear(intent.name, names);
    fresh.forEach((phrase, i) => {
      if (open[i]) components[open[i]].name = phrase;
      else this.addIntentTrainingPhrase(model, intent, phrase);
    });
    const dropped = open.slice(fresh.length);
    dropped.forEach((id) => delete components[id]);
    intent.bodies = (intent.bodies as string[]).filter((id) => !dropped.includes(id));
  }

  /** Rename an intent, change its description or training phrases, and/or append a phrase (`changes.text`). */
  private modifyIntent(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { intentId, intentName } = modification.target;
    const intent = this.findIntent(model, intentId, intentName);
    if (!intent) throw new Error(`Intent not found: ${intentName || intentId}`);

    const oldName = intent.name;
    const newName = modification.changes.name;
    if (newName) intent.name = newName;
    const { trainingPhrases, intentDescription } = modification.changes as AgentChanges;
    if (Array.isArray(trainingPhrases)) this.changePhrases(model, intent, trainingPhrases);
    if (intentDescription) intent.intent_description = intentDescription;
    if (modification.changes.text) this.addIntentTrainingPhrase(model, intent, modification.changes.text);
    // Transitions name their intent. Another intent may still answer to the old name: leave them then.
    return newName && !this.findIntent(model, undefined, oldName)
      ? renameIntentInTransitions(model, oldName, newName)
      : model;
  }

  /** add_intent_training_phrase: add one example phrase (changes.trainingPhrase) to an existing intent. */
  private addTrainingPhraseToIntent(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { intentId, intentName } = modification.target;
    const intent = this.findIntent(model, intentId, intentName);
    if (!intent) {
      throw new Error(`Intent not found: ${intentName || intentId}`);
    }
    const changes = modification.changes as AgentChanges;
    const phrase = changes.trainingPhrase || changes.text;
    if (!phrase) {
      throw new Error('add_intent_training_phrase requires changes.trainingPhrase');
    }
    this.addIntentTrainingPhrase(model, intent, phrase);
    return model;
  }

  private addIntentTrainingPhrase(model: BESSERModel, intent: AgentComponentEntry, phrase: string): void {
    const bodyId = ModifierHelpers.generateUniqueId('intentBody');
    componentsOf(model)[bodyId] = {
      id: bodyId,
      name: phrase,
      type: AgentComponentType.AgentIntentBody,
      owner: intent.id,
    };
    const bodies = Array.isArray(intent.bodies) ? (intent.bodies as string[]) : [];
    intent.bodies = [...bodies, bodyId];
  }

  /** Add an action row (reply) to a state. */
  private addStateBody(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { stateId, stateName } = modification.target;
    const node = (stateId ? ModifierHelpers.findNodeById(model, stateId) : undefined) ||
      (stateName ? this.findStateNode(model, stateName) : undefined);

    if (!node) {
      throw new Error(`State not found: ${stateName || stateId}`);
    }
    if ((node.type as string) !== AGENT_STATE) {
      throw new Error('Target is not an AgentState');
    }

    const data = node.data as any;
    const bodies: AgentBodyRow[] = Array.isArray(data.bodies) ? data.bodies : [];
    const fallbackCount = Array.isArray(data.fallbackBodies) ? data.fallbackBodies.length : 0;
    const newBody = buildAgentStateBody(modification.changes, ModifierHelpers.generateUniqueId('body'));
    if (!newBody.name) newBody.name = 'New reply';
    bodies.push(newBody);
    data.bodies = bodies;

    node.height = agentStateHeight(bodies.length + fallbackCount);
    node.measured = { width: node.width, height: node.height };
    return model;
  }

  /**
   * Add a transition between two states (or from the initial node). The
   * modeling assistant names both endpoints on the target
   * (`target.sourceStateName` / `target.targetStateName`; "initial" is the
   * entry node); `changes.source` / `changes.target` are accepted too.
   */
  private addTransition(model: BESSERModel, modification: ModelModification): BESSERModel {
    const changes = modification.changes as AgentChanges;
    const target = modification.target;
    const sourceName: string | undefined = target.sourceStateName || changes.source;
    const targetName: string | undefined = target.targetStateName || changes.target;

    if (!sourceName || !targetName) {
      throw new Error('Transition requires target.sourceStateName and target.targetStateName.');
    }

    const sourceNode = this.findEndpoint(model, sourceName);
    const targetNode = this.findStateNode(model, targetName);
    if (targetNode && (sourceName.toLowerCase() === 'initial' || (sourceNode?.type as string) === STATE_INITIAL)) {
      return this.setInitialState(model, targetNode);
    }
    if (!sourceNode || !targetNode) {
      throw new Error(`Could not locate source (${sourceName}) or target (${targetName}) for transition.`);
    }

    const transitionData: Record<string, unknown> = {
      name: changes.label || changes.name || '',
      params: {} as Record<string, string>,
      points: [],
      isManuallyLayouted: false,
    };

    // A transition that does not say what triggers it continues unconditionally, like a new arrow in the
    // editor (an intent-matched one with no intent is an error at generation time).
    Object.assign(
      transitionData,
      buildTransitionConditionData({
        ...changes,
        condition: changes.condition || 'auto',
        intentName: changes.intentName || changes.conditionValue || target.intentName || changes.name,
      }),
    );

    const edge: BesserEdge = {
      id: ModifierHelpers.generateUniqueId('transition'),
      source: sourceNode.id,
      target: targetNode.id,
      type: 'AgentStateTransition' as any,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: transitionData as any,
    };

    ModifierHelpers.addEdge(model, edge);
    return model;
  }

  private removeTransition(model: BESSERModel, modification: ModelModification): BESSERModel {
    const m = model as any;
    const edges: BesserEdge[] = m.edges ?? [];
    const { transitionId, transitionName } = modification.target;

    if (transitionId) {
      if (!edges.some((e) => e.id === transitionId)) {
        throw new Error(`Transition not found: ${transitionId}`);
      }
      m.edges = edges.filter((e) => e.id !== transitionId);
      return model;
    }

    const sourceName: string | undefined = modification.target?.sourceStateName || modification.changes?.source;
    const targetName: string | undefined = modification.target?.targetStateName || modification.changes?.target;
    if (!sourceName || !targetName) {
      throw new Error(
        'remove_transition requires target.transitionId, or target.sourceStateName and target.targetStateName.',
      );
    }
    const src = this.findEndpoint(model, sourceName);
    const tgt = this.findStateNode(model, targetName);
    const links = src && tgt ? edges.filter((e) => e.source === src.id && e.target === tgt.id) : [];
    if (links.length === 0) {
      throw new Error(`No transition from ${sourceName} to ${targetName}.`);
    }
    const doomed = ModifierHelpers.pickLink(
      links, { source: sourceName, target: targetName }, transitionName, transitionTriggers,
    );
    m.edges = edges.filter((e) => e !== doomed);
    return model;
  }

  /** Remove a state (canvas node) or an intent (component, with its training phrases). */
  private removeElement(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { stateId, stateName, intentId, intentName } = modification.target;

    if (stateId || stateName) {
      const node = (stateId ? ModifierHelpers.findNodeById(model, stateId) : undefined) ||
        (stateName ? this.findStateNode(model, stateName) : undefined);
      if (node) return ModifierHelpers.removeNodeWithChildren(model, node.id);
    }

    if (intentId || intentName) {
      const intent = this.findIntent(model, intentId, intentName);
      if (intent) {
        const components = componentsOf(model);
        for (const [id, component] of Object.entries(components)) {
          if (id === intent.id || component.owner === intent.id) delete components[id];
        }
        return model;
      }
    }

    throw new Error(`No state or intent matches '${stateName ?? stateId ?? intentName ?? intentId ?? ''}'.`);
  }
}
