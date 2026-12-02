/**
 * BPMN Diagram Modifier (v4-native)
 * Handles incremental modify_model operations for base BPMN process diagrams by
 * walking v4 `model.nodes[]` / `model.edges[]` directly.
 *
 * Supports base BPMN node/flow edits plus pools, lanes and the agentic
 * task / gateway / lane fields (on `node.data`, under their v3 names). New
 * nodes are placed to the right of existing content (BPMN reads
 * left-to-right); flows carry no route points, the editor routes them.
 */

import type { BesserEdge, BesserNode } from '@besser/wme';
import { DiagramModifier, ModelModification, ModifierHelpers } from './base';
import { BESSERModel } from '../UMLModelingService';

const BPMN_NODE_TYPES = [
  'bpmnTask',
  'bpmnStartEvent',
  'bpmnEndEvent',
  'bpmnIntermediateEvent',
  'bpmnGateway',
  'bpmnCallActivity',
  'bpmnSubprocess',
  'bpmnTransaction',
  'bpmnDataObject',
  'bpmnDataStore',
];
const DATA_NODE_TYPES = new Set(['bpmnDataObject', 'bpmnDataStore']);
const EVENT_NODE_TYPES = new Set(['bpmnStartEvent', 'bpmnEndEvent', 'bpmnIntermediateEvent']);
const TASK_TYPES = new Set(['default', 'user', 'service', 'send', 'receive', 'manual', 'business-rule', 'script']);
const GATEWAY_TYPES = new Set(['exclusive', 'parallel', 'inclusive', 'event-based', 'complex']);

const TASK_W = 140;
const TASK_H = 60;
const EVENT_SIZE = 40;
const DATA_W = 40;
const DATA_H = 60;
const POOL_HEADER_WIDTH = 40;
const LANE_HEIGHT = 150;

export class BPMNDiagramModifier implements DiagramModifier {
  getDiagramType() {
    return 'BPMN' as const;
  }

  canHandle(action: string): boolean {
    return [
      'add_task',
      'add_gateway',
      'add_event',
      'add_data_object',
      'add_flow',
      'modify_node',
      'remove_flow',
      'remove_element',
      'add_pool',
      'add_swimlane',
      'modify_swimlane',
      'remove_swimlane',
      'remove_pool',
    ].includes(action);
  }

  applyModification(model: BESSERModel, modification: ModelModification): BESSERModel {
    const updated = ModifierHelpers.cloneModel(model);

    switch (modification.action) {
      case 'add_task':
        return this.addTask(updated, modification);
      case 'add_gateway':
        return this.addGateway(updated, modification);
      case 'add_event':
        return this.addEvent(updated, modification);
      case 'add_data_object':
        return this.addDataObject(updated, modification);
      case 'add_flow':
        return this.addFlow(updated, modification);
      case 'modify_node':
        return this.modifyNode(updated, modification);
      case 'remove_flow':
        return this.removeFlow(updated, modification);
      case 'remove_element':
        return this.removeElement(updated, modification);
      case 'add_pool':
        return this.addPool(updated, modification);
      case 'add_swimlane':
        return this.addSwimlane(updated, modification);
      case 'modify_swimlane':
        return this.modifySwimlane(updated, modification);
      case 'remove_swimlane':
        return this.removeSwimlane(updated, modification);
      case 'remove_pool':
        return this.removePool(updated, modification);
      default:
        throw new Error(`Unsupported action for BPMN: ${modification.action}`);
    }
  }

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------

  /**
   * Place new nodes to the right of existing BPMN content, near the vertical
   * mean. Children of pools / lanes store positions relative to their parent,
   * so measure in canvas coordinates; the new node is top-level (absolute).
   */
  private nextPosition(model: BESSERModel): { x: number; y: number } {
    let maxRight = 0;
    let sumY = 0;
    let count = 0;
    for (const node of ModifierHelpers.nodes(model)) {
      if (!BPMN_NODE_TYPES.includes(node.type)) continue;
      const { x, y } = this.absolutePosition(model, node);
      maxRight = Math.max(maxRight, x + (node.width || 0));
      sumY += y;
      count += 1;
    }
    return { x: count ? maxRight + 60 : 0, y: count ? Math.round(sumY / count) : 0 };
  }

  private absolutePosition(model: BESSERModel, node: BesserNode): { x: number; y: number } {
    let x = node.position?.x || 0;
    let y = node.position?.y || 0;
    let parent = node.parentId ? ModifierHelpers.findNodeById(model, node.parentId) : undefined;
    for (let depth = 0; parent && depth < 64; depth++) {
      x += parent.position?.x || 0;
      y += parent.position?.y || 0;
      parent = parent.parentId ? ModifierHelpers.findNodeById(model, parent.parentId) : undefined;
    }
    return { x, y };
  }

  private findBpmnNodeByName(model: BESSERModel, name?: string): BesserNode | undefined {
    if (!name) return undefined;
    for (const type of BPMN_NODE_TYPES) {
      const hit = ModifierHelpers.findNodeByName(model, name, type);
      if (hit) return hit;
    }
    return undefined;
  }

  /**
   * Resolve a node reference that may be a node id or a display name. A
   * direct id hit wins (the agent emits stable ids); the name match is the
   * fallback for user phrasing.
   */
  private resolveNode(model: BESSERModel, ref?: string): BesserNode | undefined {
    if (!ref) return undefined;
    const byId = ModifierHelpers.findNodeById(model, ref);
    if (byId && BPMN_NODE_TYPES.includes(byId.type)) return byId;
    return this.findBpmnNodeByName(model, ref);
  }

  /** Resolve the node addressed by a modification's target (id first, then name). */
  private resolveTargetNode(model: BESSERModel, m: ModelModification): BesserNode | undefined {
    return this.resolveNode(model, m.target.nodeId) ?? this.resolveNode(model, m.target.nodeName);
  }

  /**
   * Build a flow node at the next free position, right of the existing
   * content. In a lane its position is relative to the lane.
   */
  private buildNode(
    model: BESSERModel,
    type: string,
    name: string,
    data: Record<string, unknown>,
    proposedId?: string,
    lane?: BesserNode,
  ): BesserNode {
    const isSmall = EVENT_NODE_TYPES.has(type) || type === 'bpmnGateway';
    const isData = type === 'bpmnDataObject';
    const width = isData ? DATA_W : isSmall ? EVENT_SIZE : TASK_W;
    const height = isData ? DATA_H : isSmall ? EVENT_SIZE : TASK_H;
    const { x, y } = this.nextPosition(model);
    const node: BesserNode = {
      id: proposedId || ModifierHelpers.generateUniqueId('bpmn'),
      type: type as any,
      position: { x, y },
      width,
      height,
      measured: { width, height },
      data: { name, ...data },
    };
    if (lane) {
      const origin = this.absolutePosition(model, lane);
      node.parentId = lane.id;
      node.position = { x: x - origin.x, y: y - origin.y };
    }
    return node;
  }

  /** Add a node; one the agent gave an existing id replaces that node. */
  private putNode(model: BESSERModel, node: BesserNode): void {
    const m = model as any;
    m.nodes = ModifierHelpers.nodes(model).filter((n) => n.id !== node.id);
    ModifierHelpers.addNode(model, node);
  }

  /** The pool a node sits in (directly or through a lane), if any. */
  private owningPool(model: BESSERModel, node: BesserNode): BesserNode | undefined {
    let parent = node.parentId ? ModifierHelpers.findNodeById(model, node.parentId) : undefined;
    for (let depth = 0; parent && depth < 64; depth++) {
      if (parent.type === 'bpmnPool') return parent;
      parent = parent.parentId ? ModifierHelpers.findNodeById(model, parent.parentId) : undefined;
    }
    return undefined;
  }

  private findPool(model: BESSERModel, ref?: string): BesserNode | undefined {
    return ModifierHelpers.resolveNodeRef(model, ref, ['bpmnPool']);
  }

  private findLane(model: BESSERModel, ref?: string): BesserNode | undefined {
    return ModifierHelpers.resolveNodeRef(model, ref, ['bpmnSwimlane']);
  }

  /** The lane a new node goes into; a named lane that does not exist is an error. */
  private ownerLane(model: BESSERModel, ref?: string): BesserNode | undefined {
    if (!ref) return undefined;
    const lane = this.findLane(model, ref);
    if (!lane) throw new Error(`Lane '${ref}' not found in the model.`);
    return lane;
  }

  // ------------------------------------------------------------------
  // Action handlers
  // ------------------------------------------------------------------

  private addTask(model: BESSERModel, m: ModelModification): BESSERModel {
    const taskType = TASK_TYPES.has(String(m.changes.taskType)) ? m.changes.taskType : 'default';
    const name = m.target.nodeName || m.changes.name || 'Task';
    const lane = this.ownerLane(model, m.changes.owner);
    // A reviewer lane that does not resolve is dropped, not an error.
    const reviewerLaneId = this.findLane(model, m.changes.reflectionReviewerLaneId)?.id;
    const data = {
      taskType,
      marker: 'none',
      isAgentic: m.changes.isAgentic === true,
      reflectionMode: m.changes.reflectionMode || 'none',
      trustScore: typeof m.changes.trustScore === 'number' ? m.changes.trustScore : 0,
      ...(m.changes.agentDiagramRef ? { agentDiagramRef: m.changes.agentDiagramRef } : {}),
      ...(reviewerLaneId ? { reflectionReviewerLaneId: reviewerLaneId } : {}),
    };
    this.putNode(model, this.buildNode(model, 'bpmnTask', name, data, m.target.nodeId, lane));
    return model;
  }

  private addGateway(model: BESSERModel, m: ModelModification): BESSERModel {
    const gatewayType = GATEWAY_TYPES.has(String(m.changes.gatewayType)) ? m.changes.gatewayType : 'exclusive';
    const name = m.target.nodeName || m.changes.name || '';
    const lane = this.ownerLane(model, m.changes.owner);
    const data = {
      gatewayType,
      isAgentic: m.changes.isAgentic === true,
      gatewayRole: m.changes.gatewayRole || 'diverging',
      trustScore: typeof m.changes.trustScore === 'number' ? m.changes.trustScore : 0,
      ...(m.changes.governanceDsl?.trim() ? { governanceDsl: m.changes.governanceDsl } : {}),
    };
    this.putNode(model, this.buildNode(model, 'bpmnGateway', name, data, m.target.nodeId, lane));
    return model;
  }

  private addEvent(model: BESSERModel, m: ModelModification): BESSERModel {
    const kind = String(m.changes.eventKind || '').toLowerCase();
    const type =
      kind === 'start' ? 'bpmnStartEvent' : kind === 'intermediate' ? 'bpmnIntermediateEvent' : 'bpmnEndEvent';
    const eventType = typeof m.changes.eventType === 'string' && m.changes.eventType ? m.changes.eventType : 'default';
    const name = m.target.nodeName || m.changes.name || '';
    const lane = this.ownerLane(model, m.changes.owner);
    this.putNode(model, this.buildNode(model, type, name, { eventType }, m.target.nodeId, lane));
    return model;
  }

  private addDataObject(model: BESSERModel, m: ModelModification): BESSERModel {
    const name = m.target.nodeName || m.changes.name || '';
    const lane = this.ownerLane(model, m.changes.owner);
    this.putNode(model, this.buildNode(model, 'bpmnDataObject', name, {}, m.target.nodeId, lane));
    return model;
  }

  private modifyNode(model: BESSERModel, m: ModelModification): BESSERModel {
    const target = this.resolveTargetNode(model, m);
    if (!target) return model;

    const data = target.data;
    const c = m.changes;
    if (c.name) data.name = c.name;
    if (c.taskType && target.type === 'bpmnTask' && TASK_TYPES.has(c.taskType)) {
      data.taskType = c.taskType;
    }
    if (c.gatewayType && target.type === 'bpmnGateway' && GATEWAY_TYPES.has(c.gatewayType)) {
      data.gatewayType = c.gatewayType;
    }
    if (c.eventType && EVENT_NODE_TYPES.has(target.type)) {
      data.eventType = c.eventType;
    }
    if (target.type === 'bpmnTask') {
      if (typeof c.isAgentic === 'boolean') data.isAgentic = c.isAgentic;
      if (typeof c.reflectionMode === 'string') data.reflectionMode = c.reflectionMode;
      if (typeof c.trustScore === 'number') data.trustScore = c.trustScore;
      if (typeof c.agentDiagramRef === 'string') data.agentDiagramRef = c.agentDiagramRef;
      const reviewerLane = this.findLane(model, c.reflectionReviewerLaneId);
      if (reviewerLane) data.reflectionReviewerLaneId = reviewerLane.id;
    }
    if (target.type === 'bpmnGateway') {
      if (typeof c.isAgentic === 'boolean') data.isAgentic = c.isAgentic;
      if (typeof c.gatewayRole === 'string') data.gatewayRole = c.gatewayRole;
      if (typeof c.trustScore === 'number') data.trustScore = c.trustScore;
      if (typeof c.governanceDsl === 'string') data.governanceDsl = c.governanceDsl;
    }
    return model;
  }

  private addFlow(model: BESSERModel, m: ModelModification): BESSERModel {
    const source = this.resolveNode(model, m.changes.source);
    const target = this.resolveNode(model, m.changes.target);
    if (!source || !target) {
      throw new Error('Could not locate source or target node for the BPMN flow.');
    }
    // The model agent never provides a flow kind. A data object or store at
    // either end makes it a data association; otherwise a flow across pools
    // is a message flow.
    const isDataAssociation = DATA_NODE_TYPES.has(source.type) || DATA_NODE_TYPES.has(target.type);
    const sourcePool = this.owningPool(model, source);
    const targetPool = this.owningPool(model, target);
    const crossPool = !isDataAssociation && !!sourcePool && !!targetPool && sourcePool.id !== targetPool.id;
    const downward = crossPool && (sourcePool.position?.y || 0) <= (targetPool.position?.y || 0);
    const name = m.changes.label || m.changes.name || '';
    const edge: BesserEdge = {
      id: ModifierHelpers.generateUniqueId('flow'),
      source: source.id,
      target: target.id,
      type: isDataAssociation ? 'BPMNDataAssociationFlow' : crossPool ? 'BPMNMessageFlow' : 'BPMNSequenceFlow',
      sourceHandle: crossPool ? (downward ? 'bottom' : 'top') : 'right',
      targetHandle: crossPool ? (downward ? 'top' : 'bottom') : 'left',
      data: {
        label: name,
        name,
        isDefault: false,
        isManuallyLayouted: false,
        points: [],
      },
    };
    ModifierHelpers.addEdge(model, edge);
    return model;
  }

  private removeFlow(model: BESSERModel, m: ModelModification): BESSERModel {
    const mm = model as any;
    const flowId = m.target.flowId;
    if (flowId && ModifierHelpers.findEdgeById(model, flowId)) {
      mm.edges = (mm.edges ?? []).filter((e: BesserEdge) => e.id !== flowId);
      return model;
    }
    const source = this.resolveNode(model, m.changes.source);
    const target = this.resolveNode(model, m.changes.target);
    if (source && target) {
      let removed = false;
      mm.edges = (mm.edges ?? []).filter((e: BesserEdge) => {
        if (!removed && e.source === source.id && e.target === target.id) {
          removed = true;
          return false;
        }
        return true;
      });
    }
    return model;
  }

  private removeElement(model: BESSERModel, m: ModelModification): BESSERModel {
    const target = this.resolveTargetNode(model, m);
    if (!target) {
      throw new Error(`Could not find a node matching "${m.target.nodeName ?? m.target.nodeId ?? ''}" to remove.`);
    }
    return ModifierHelpers.removeNodeWithChildren(model, target.id);
  }

  private addPool(model: BESSERModel, m: ModelModification): BESSERModel {
    const width = 750;
    const height = 200;
    ModifierHelpers.addNode(model, {
      id: ModifierHelpers.generateUniqueId('pool'),
      type: 'bpmnPool',
      position: { x: 0, y: 0 },
      width,
      height,
      measured: { width, height },
      data: { name: m.target.nodeName || m.changes.name || 'Pool' },
    });
    return model;
  }

  private addSwimlane(model: BESSERModel, m: ModelModification): BESSERModel {
    const pool = this.findPool(model, m.changes.poolName);
    if (m.changes.poolName && !pool) {
      throw new Error(`Pool '${m.changes.poolName}' not found in the model.`);
    }
    // Stack below the pool's existing lanes (positions are pool-relative).
    let laneY = 0;
    if (pool) {
      for (const n of ModifierHelpers.nodes(model)) {
        if (n.type === 'bpmnSwimlane' && n.parentId === pool.id) {
          laneY = Math.max(laneY, (n.position?.y || 0) + (n.height || 0));
        }
      }
    }
    const width = (pool?.width ?? 750) - POOL_HEADER_WIDTH;
    const agentDiagramRef = m.changes.agentDiagramRef?.trim();
    const lane: BesserNode = {
      id: ModifierHelpers.generateUniqueId('lane'),
      type: 'bpmnSwimlane',
      position: { x: POOL_HEADER_WIDTH, y: laneY },
      width,
      height: LANE_HEIGHT,
      measured: { width, height: LANE_HEIGHT },
      data: {
        name: m.target.nodeName || m.changes.name || 'Lane',
        isAgentic: m.changes.isAgentic === true,
        role: m.changes.role || 'solution',
        trustScore: m.changes.trustScore ?? 0,
        multiplicity: m.changes.multiplicity ?? 1,
        ...(agentDiagramRef ? { agentDiagramRef } : {}),
      },
    };
    if (pool) {
      lane.parentId = pool.id;
      pool.height = Math.max(pool.height || 0, laneY + LANE_HEIGHT);
      pool.measured = { width: pool.width, height: pool.height };
    }
    ModifierHelpers.addNode(model, lane);
    return model;
  }

  private requireLane(model: BESSERModel, m: ModelModification): BesserNode {
    const lane = this.findLane(model, m.target.swimlaneName) ?? this.findLane(model, m.target.nodeName);
    if (!lane) {
      throw new Error(`Lane '${m.target.swimlaneName ?? m.target.nodeName ?? ''}' not found in the model.`);
    }
    return lane;
  }

  private modifySwimlane(model: BESSERModel, m: ModelModification): BESSERModel {
    const data = this.requireLane(model, m).data;
    const c = m.changes;
    if (c.name) data.name = c.name;
    if (c.role) data.role = c.role;
    if (typeof c.trustScore === 'number') data.trustScore = c.trustScore;
    if (typeof c.multiplicity === 'number') data.multiplicity = c.multiplicity;
    if (typeof c.isAgentic === 'boolean') data.isAgentic = c.isAgentic;
    if (typeof c.agentDiagramRef === 'string') data.agentDiagramRef = c.agentDiagramRef.trim();
    return model;
  }

  /** Removes the lane with everything it contains and every flow touching it. */
  private removeSwimlane(model: BESSERModel, m: ModelModification): BESSERModel {
    return ModifierHelpers.removeNodeWithChildren(model, this.requireLane(model, m).id);
  }

  /** Removes the pool with its lanes, their contents and every flow touching them. */
  private removePool(model: BESSERModel, m: ModelModification): BESSERModel {
    const pool = this.findPool(model, m.target.poolName) ?? this.findPool(model, m.target.nodeName);
    if (!pool) {
      throw new Error(`Pool '${m.target.poolName ?? m.target.nodeName ?? ''}' not found in the model.`);
    }
    return ModifierHelpers.removeNodeWithChildren(model, pool.id);
  }
}
