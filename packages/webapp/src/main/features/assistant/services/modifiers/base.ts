/**
 * Base Modifier Interface
 * Defines the contract for all diagram-specific modification handlers.
 *
 * Webapp internals are v4-native. Modifiers walk `model.nodes[]` /
 * `model.edges[]` directly — no v3 elements/relationships records anywhere.
 */

import type { BesserEdge, BesserNode } from '@besser/wme';
import i18n from '../../../../shared/i18n';
import { BESSERModel } from '../UMLModelingService';
import { DiagramType, generateUniqueId } from '../shared-types';

export type { DiagramType };

export interface ModificationTarget {
  classId?: string;
  displayLabel?: string;
  className?: string;
  attributeId?: string;
  attributeName?: string;
  methodId?: string;
  methodName?: string;
  relationshipId?: string;
  relationshipName?: string;
  /** remove_element of an OCL constraint: a ClassOCLConstraint box id, or the label of one block in it. */
  constraintId?: string;
  constraintName?: string;
  sourceClass?: string;
  targetClass?: string;
  stateId?: string;
  stateName?: string;
  // add_transition (agent): the backend's AgentModificationTarget emits these
  // instead of the generic sourceClass/targetClass/stateName above.
  sourceStateName?: string;
  targetStateName?: string;
  // StateMachineDiagram add/modify/remove transition endpoints.
  sourceState?: string;
  targetState?: string;
  intentId?: string;
  intentName?: string;
  // An existing transition by id, else by its name: the event of a state machine
  // transition, the intent or condition of an agent transition.
  transitionId?: string;
  transitionName?: string;
  objectId?: string;
  objectName?: string;
  // ObjectDiagram add_link endpoints.
  sourceObject?: string;
  targetObject?: string;
  // User-profile (UserDiagram) targets
  profileName?: string;
  sourceProfile?: string;
  targetProfile?: string;
  name?: string;
  // BPMN
  nodeId?: string;
  nodeName?: string;
  flowId?: string;
  // Component / Deployment elements and BPMN pools / lanes
  elementId?: string;
  elementName?: string;
  poolName?: string;
  swimlaneName?: string;
}

export interface ModificationChanges {
  name?: string;
  type?: string;
  visibility?: 'public' | 'private' | 'protected';
  parameters?: Array<{ name: string; type: string }>;
  returnType?: string;
  relationshipType?: string;
  sourceClass?: string;
  targetClass?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  roleName?: string;
  previousName?: string;
  text?: string;
  condition?: string;
  replyType?: string;
  source?: string;
  target?: string;
  label?: string;
  value?: string;
  // add_class / add_object fields
  className?: string;
  classId?: string;
  displayLabel?: string;
  // Class flags (add_class / modify_class)
  isAbstract?: boolean;
  isEnumeration?: boolean;
  isInterface?: boolean;
  // Attribute flags (add_attribute / modify_attribute)
  isDerived?: boolean;
  defaultValue?: string | null;
  isOptional?: boolean;
  isId?: boolean;
  isExternalId?: boolean;
  // Optional value range of an int / float attribute (`null`: not given, as for the flags)
  minValue?: number | null;
  maxValue?: number | null;
  // Optional maximum length of a str attribute (`null`: not given, 0 in modify_attribute: remove it)
  maxLength?: number | null;
  // Optional (precision, scale) of a float attribute (`null`: not given, 0 as the precision in modify_attribute: remove the pair)
  precision?: number | null;
  scale?: number | null;
  // User-profile: metamodel class icon SVG for add_object (renders a UserModelIcon child)
  icon?: string;
  // User-profile criterion operator ('<' | '<=' | '==' | '>=' | '>')
  operator?: string;
  profileName?: string;
  attributes?: Array<{
    name: string;
    type?: string;
    visibility?: string;
    value?: string;
    attributeId?: string;
    operator?: string;
    isDerived?: boolean;
    defaultValue?: string | null;
    isOptional?: boolean;
    isExternalId?: boolean;
    isId?: boolean;
    minValue?: number | null;
    maxValue?: number | null;
    maxLength?: number | null;
    precision?: number | null;
    scale?: number | null;
  }>;
  methods?: Array<{
    name: string;
    returnType?: string;
    visibility?: string;
    parameters?: Array<{ name: string; type: string }>;
  }>;
  // add_state fields
  stateType?: string;
  entryAction?: string;
  exitAction?: string;
  doActivity?: string;
  // StateMachineDiagram transition fields
  trigger?: string;
  guard?: string;
  effect?: string;
  // BPMN add_task / add_gateway / add_event / modify_node fields
  // (source / target / label / name reused from above for add_flow)
  taskType?: string;
  gatewayType?: string;
  eventKind?: string;
  eventType?: string;
  // Agentic BPMN task / gateway / lane fields
  isAgentic?: boolean;
  reflectionMode?: string;
  // reviewer lane (id or name) for reflectionMode 'cross'
  reflectionReviewerLaneId?: string;
  trustScore?: number;
  agentDiagramRef?: string;
  gatewayRole?: string;
  governanceDsl?: string;
  role?: string;
  multiplicity?: number;
  poolName?: string;
  // Component / Deployment fields (`owner` names the containing Subsystem,
  // Node or, for BPMN nodes, lane)
  stereotype?: string;
  dependencyStereotype?: string;
  owner?: string;
  // add_state (agent) / add_intent fields
  replies?: Array<{ text: string; replyType?: string; ragDatabaseName?: string }>;
  trainingPhrases?: string[];
  // add_intent_training_phrase: a single phrase to append (vs. the array above).
  trainingPhrase?: string;
  intentName?: string;
  objectName?: string;
  ragDatabaseName?: string;
  implementationType?: string;
  code?: string;
  language?: string;
  // add_ocl_constraint fields
  constraint?: string;
}

export interface ModelModification {
  action:
    | 'add_class'
    | 'modify_class'
    | 'add_attribute'
    | 'modify_attribute'
    | 'add_method'
    | 'modify_method'
    | 'add_relationship'
    | 'modify_relationship'
    | 'remove_element'
    | 'modify_state'
    | 'modify_intent'
    | 'add_transition'
    | 'modify_transition'
    | 'remove_transition'
    | 'add_state_body'
    | 'modify_object'
    | 'modify_attribute_value'
    | 'add_link'
    | 'add_state'
    | 'add_object'
    | 'add_intent'
    | 'add_intent_training_phrase'
    | 'extract_class'
    | 'split_class'
    | 'merge_classes'
    | 'promote_attribute'
    | 'add_enum'
    | 'add_code_block'
    | 'add_rag_element'
    | 'add_ocl_constraint'
    | 'add_task'
    | 'add_gateway'
    | 'add_event'
    | 'add_data_object'
    | 'add_flow'
    | 'modify_node'
    | 'remove_flow'
    // BPMN pools / lanes
    | 'add_pool'
    | 'add_swimlane'
    | 'modify_swimlane'
    | 'remove_swimlane'
    | 'remove_pool'
    // Component diagram
    | 'add_component'
    | 'add_subsystem'
    | 'add_dependency'
    | 'modify_element'
    | 'remove_dependency'
    // Deployment diagram
    | 'add_node'
    | 'add_artifact';
  target: ModificationTarget;
  changes: ModificationChanges;
  message?: string;

  // Refactoring action fields (used by extract_class, split_class, merge_classes, promote_attribute, add_enum)
  sourceClass?: string;
  newClass?: string;
  attributes?: string[];
  relationshipType?: string;
  newClasses?: Array<{
    name: string;
    attributes: Array<{ name: string; type: string; visibility?: string }>;
    methods?: Array<{
      name: string;
      returnType: string;
      visibility?: string;
      parameters?: Array<{ name: string; type: string }>;
    }>;
  }>;
  inheritFrom?: string;
  classes?: string[];
  targetName?: string;
  attribute?: string;
  newAttributes?: Array<{ name: string; type: string; visibility?: string }>;
  enumName?: string;
  values?: string[];
  usedBy?: Array<{ className: string; attributeName: string }>;
}

/**
 * Base interface that all diagram modifiers must implement
 */
export interface DiagramModifier {
  /**
   * Get the diagram type this modifier handles
   */
  getDiagramType(): DiagramType;

  /**
   * Check if this modifier can handle the given modification action
   */
  canHandle(action: string): boolean;

  /**
   * Apply modification to the model
   */
  applyModification(model: BESSERModel, modification: ModelModification): BESSERModel;
}

/**
 * Helper functions shared across modifiers (v4-native).
 */
export class ModifierHelpers {
  /**
   * Generate unique ID
   */
  static generateUniqueId(prefix: string = 'id'): string {
    return generateUniqueId(prefix);
  }

  /**
   * Deep clone model
   */
  static cloneModel(model: BESSERModel): BESSERModel {
    return structuredClone(model);
  }

  /** Read-only convenience accessor for `model.nodes`. */
  static nodes(model: BESSERModel): BesserNode[] {
    return ((model as any).nodes ?? []) as BesserNode[];
  }

  /** Read-only convenience accessor for `model.edges`. */
  static edges(model: BESSERModel): BesserEdge[] {
    return ((model as any).edges ?? []) as BesserEdge[];
  }

  /** Find a node by id. */
  static findNodeById(model: BESSERModel, id: string): BesserNode | undefined {
    return ModifierHelpers.nodes(model).find((n) => n.id === id);
  }

  /** Find an edge by id. */
  static findEdgeById(model: BESSERModel, id: string): BesserEdge | undefined {
    return ModifierHelpers.edges(model).find((e) => e.id === id);
  }

  /**
   * Push a new node onto the model.
   */
  static addNode(model: BESSERModel, node: BesserNode): void {
    const m = model as any;
    if (!Array.isArray(m.nodes)) m.nodes = [];
    m.nodes.push(node);
  }

  /**
   * Push a new edge onto the model.
   */
  static addEdge(model: BESSERModel, edge: BesserEdge): void {
    const m = model as any;
    if (!Array.isArray(m.edges)) m.edges = [];
    m.edges.push(edge);
  }

  /** Remove a node by id (and any of its children by parentId), plus incident edges. */
  static removeNodeWithChildren(model: BESSERModel, nodeId: string): BESSERModel {
    const m = model as any;
    const target = ModifierHelpers.findNodeById(model, nodeId);
    if (!target) return model;

    // Collect ids of nodes to remove: the target plus any descendants via parentId.
    const toRemove = new Set<string>([nodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of ModifierHelpers.nodes(model)) {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id);
          changed = true;
        }
      }
    }

    m.nodes = (m.nodes ?? []).filter((n: BesserNode) => !toRemove.has(n.id));
    m.edges = (m.edges ?? []).filter((e: BesserEdge) => !toRemove.has(e.source) && !toRemove.has(e.target));
    return model;
  }

  /**
   * Find a node by `data.name` matching the given name; optionally filtered by `node.type`.
   * In v4, attributes/methods/bodies are inline rows on the parent node and are NOT
   * separate nodes — so this only matches top-level UML element node types.
   */
  static findNodeByName(
    model: BESSERModel,
    name: string,
    type?: string,
  ): BesserNode | undefined {
    const normalizedName = (name || '').trim().toLowerCase();
    const candidates = ModifierHelpers.nodes(model).filter((n) =>
      type ? n.type === type : true,
    );
    // Exact match first
    for (const n of candidates) {
      const data: any = n.data || {};
      if (data.name === name) return n;
    }
    // Case-insensitive fallback
    for (const n of candidates) {
      const data: any = n.data || {};
      if (typeof data.name === 'string' && data.name.trim().toLowerCase() === normalizedName) return n;
    }
    return undefined;
  }

  /**
   * Resolve a node reference that may be a node id or a display name, among
   * nodes of the given types. An id hit wins over a name match.
   */
  static resolveNodeRef(model: BESSERModel, ref: string | undefined, types: string[]): BesserNode | undefined {
    if (!ref) return undefined;
    const byId = ModifierHelpers.findNodeById(model, ref);
    if (byId && types.includes(byId.type)) return byId;
    for (const type of types) {
      const hit = ModifierHelpers.findNodeByName(model, ref, type);
      if (hit) return hit;
    }
    return undefined;
  }

  /** What a link is called: its name. */
  static linkNames(link: BesserEdge): string[] {
    const name = String(link.data?.name || link.data?.label || '').trim();
    return [name || i18n.t('assistant.edit.unnamedLink', { defaultValue: '(no name)' })];
  }

  /** The link a change gives by its id. One that is gone is never replaced by another between the same elements. */
  static linkById(model: BESSERModel, id: string): BesserEdge {
    const link = ModifierHelpers.findEdgeById(model, id);
    if (!link) throw new Error(i18n.t('assistant.edit.linkGone', { defaultValue: 'That connection is no longer in the diagram.' }));
    return link;
  }

  /**
   * The one of `links` (not empty) that a change means: the one named `wanted`, or the only
   * one there is. Otherwise it throws a message that lists them.
   * `namesOf` gives the names a link goes by; the first one is shown. The closest spelling wins:
   * the shown name, then the same in another case, then the other names.
   */
  static pickLink(
    links: BesserEdge[],
    ends: { source?: unknown; target?: unknown },
    wanted?: string | null,
    namesOf: (link: BesserEdge) => string[] = ModifierHelpers.linkNames,
  ): BesserEdge {
    const key = (name = '') => name.trim().toLowerCase();
    let matches = links;
    if (wanted) {
      const spellings = [
        (names: string[]) => names[0] === wanted.trim(),
        (names: string[]) => key(names[0]) === key(wanted),
        (names: string[]) => names.some((name) => key(name) === key(wanted)),
      ];
      matches = spellings.map((fits) => links.filter((link) => fits(namesOf(link)))).find((found) => found.length > 0) ?? [];
    }
    if (matches.length === 1) return matches[0];
    const shown = (matches.length ? matches : links).map((link) => namesOf(link)[0]);
    const values = {
      source: String(ends.source ?? ''),
      target: String(ends.target ?? ''),
      wanted,
      name: shown[0],
      names: shown.join(', '),
      interpolation: { escapeValue: false },
    };
    if (matches.length === 0) {
      throw new Error(i18n.t('assistant.edit.linkNotFound', {
        defaultValue: "There is no '{{wanted}}' between '{{source}}' and '{{target}}', only: {{names}}.",
        ...values,
      }));
    }
    if (new Set(shown).size === 1) {
      throw new Error(i18n.t('assistant.edit.sameNameLinks', {
        defaultValue: 'Several connections fit and look the same: {{name}}. Change the one you mean on the canvas.',
        ...values,
      }));
    }
    throw new Error(i18n.t('assistant.edit.severalLinks', {
      defaultValue: 'More than one connection fits: {{names}}. Say which one you mean.',
      ...values,
    }));
  }

  /** `pickLink` by a label. For the only link, a word like "association" is no label, and none counts when it has no name. */
  static pickLabelled(links: BesserEdge[], source: BesserNode, target: BesserNode, label?: string | null): BesserEdge {
    const ends = { source: source.data.name, target: target.data.name };
    const only = links.length === 1 ? links[0].data : undefined;
    const anyLink = /^(link|association|relationship|connection)$/i.test(label?.trim() ?? '');
    return ModifierHelpers.pickLink(links, ends, only && (anyLink || !(only.name || only.label)) ? null : label);
  }

  /**
   * Remove the link between two boxes, whichever way it was drawn; `label` picks one of several.
   * Without both boxes nothing changes; `applyChange` tells whether an earlier change removed the link.
   */
  static removeLinkBetween(
    model: BESSERModel,
    source: BesserNode | undefined,
    target: BesserNode | undefined,
    label?: string | null,
  ): BESSERModel {
    if (!source || !target) return model;
    const nameOf = (item: { data?: unknown }) => String((item.data as any)?.name ?? '');
    const links = ModifierHelpers.edges(model).filter(
      (e) => (e.source === source.id && e.target === target.id) || (e.source === target.id && e.target === source.id),
    );
    if (links.length === 0) throw new Error(`No link between '${nameOf(source)}' and '${nameOf(target)}'.`);
    const link = ModifierHelpers.pickLabelled(links, source, target, label);
    model.edges = ModifierHelpers.edges(model).filter((e) => e !== link);
    return model;
  }

  /** Moving an element into another container is not supported; naming the one it is in is fine. */
  static refuseMove(model: BESSERModel, node: BesserNode, owner: string | null | undefined): void {
    if (!owner) return;
    const wanted = owner.trim().toLowerCase();
    let parent = node.parentId ? ModifierHelpers.findNodeById(model, node.parentId) : undefined;
    for (let depth = 0; parent && depth < 64; depth++) {
      if (parent.id === owner || String(parent.data?.name ?? '').trim().toLowerCase() === wanted) return;
      parent = parent.parentId ? ModifierHelpers.findNodeById(model, parent.parentId) : undefined;
    }
    throw new Error(`'${node.data?.name}' cannot be moved into '${owner}' from the chat; drag it there on the canvas.`);
  }

  /** Grow a child's parent node so the child, plus `padding`, stays inside it. */
  static growParentToFit(model: BESSERModel, child: BesserNode, padding: number): void {
    const parent = child.parentId ? ModifierHelpers.findNodeById(model, child.parentId) : undefined;
    if (!parent) return;
    parent.width = Math.max(parent.width || 0, child.position.x + (child.width || 0) + padding);
    parent.height = Math.max(parent.height || 0, child.position.y + (child.height || 0) + padding);
    parent.measured = { width: parent.width, height: parent.height };
  }

  /** Find all nodes whose `type` matches. */
  static findNodesByType(model: BESSERModel, type: string): BesserNode[] {
    return ModifierHelpers.nodes(model).filter((n) => n.type === type);
  }
}

/** What a batch of modifications actually did to the model. */
export interface ModelDiff {
  removedClasses: string[];
  addedClasses: string[];
  removedRelationships: number;
  addedRelationships: number;
}

/**
 * Compare two models structurally.
 *
 * The change summary the user sees is written by the agent from what it
 * INTENDED, so a modification that does something else entirely is still
 * reported as a success: "remove book copy" deleted three classes and nine
 * relationships and announced "Applied 4 changes". Diffing the
 * real before/after is the only description that cannot lie.
 */
export function summarizeModelDiff(before: any, after: any): ModelDiff {
  // Every classifier is a `class` node, relationships are edges. A v3 model
  // never gets here: the assistant refuses to modify an unmigrated diagram.
  const classNames = (model: any): Map<string, string> => {
    const out = new Map<string, string>();
    for (const node of Array.isArray(model?.nodes) ? model.nodes : []) {
      if (node?.type === 'class') out.set(node.id, node.data?.name ?? node.id);
    }
    return out;
  };
  const relationshipIds = (model: any): Set<string> =>
    new Set((Array.isArray(model?.edges) ? model.edges : []).map((e: any) => e?.id).filter(Boolean));

  const b = classNames(before);
  const a = classNames(after);
  const br = relationshipIds(before);
  const ar = relationshipIds(after);

  return {
    removedClasses: [...b.entries()].filter(([id]) => !a.has(id)).map(([, name]) => name),
    addedClasses: [...a.entries()].filter(([id]) => !b.has(id)).map(([, name]) => name),
    removedRelationships: [...br].filter((id) => !ar.has(id)).length,
    addedRelationships: [...ar].filter((id) => !br.has(id)).length,
  };
}

/**
 * Class names a batch of modifications explicitly asked to remove.
 *
 * Anything deleted beyond this set is collateral, and the caller should say so
 * rather than let it pass as an intended change.
 */
export function classesNamedForRemoval(modifications: any[]): Set<string> {
  const named = new Set<string>();
  for (const mod of modifications ?? []) {
    if (mod?.action !== 'remove_element') continue;
    const target = mod.target ?? {};
    // A relationship removal names endpoints, never a class to delete.
    if (target.sourceClass || target.targetClass) continue;
    if (target.attributeName || target.attributeId) continue;
    if (target.methodName || target.methodId) continue;
    // A constraint removal's className is the constraint's context.
    if (target.constraintName || target.constraintId) continue;
    if (typeof target.className === 'string' && target.className.trim()) {
      named.add(target.className.trim());
    }
  }
  return named;
}
