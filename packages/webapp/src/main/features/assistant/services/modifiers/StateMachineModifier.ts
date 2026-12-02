/**
 * State Machine Modifier (v4-native)
 *
 * Walks v4 `model.nodes[]` / `model.edges[]` directly.
 *
 * v4 State diagram: State has `data.bodies[]` and `data.fallbackBodies[]` rows
 * (StateBody/StateFallbackBody collapse onto the parent state — they are NOT
 * separate nodes). Initial / Final / Code-Block nodes remain top-level.
 */

import type { BesserEdge, BesserNode } from '@besser/wme';
import { DiagramModifier, ModelModification, ModifierHelpers } from './base';
import { BESSERModel } from '../UMLModelingService';

type BodyRow = { id: string; name: string };

export class StateMachineModifier implements DiagramModifier {
  getDiagramType() {
    return 'StateMachineDiagram' as const;
  }

  canHandle(action: string): boolean {
    return [
      'add_state',
      'modify_state',
      'add_transition',
      'remove_element',
      'remove_transition',
      'add_code_block'
    ].includes(action);
  }

  applyModification(model: BESSERModel, modification: ModelModification): BESSERModel {
    const updatedModel = ModifierHelpers.cloneModel(model);

    switch (modification.action) {
      case 'add_state':         return this.addState(updatedModel, modification);
      case 'modify_state':      return this.modifyState(updatedModel, modification);
      case 'add_transition':    return this.addTransition(updatedModel, modification);
      case 'remove_transition': return this.removeTransition(updatedModel, modification);
      case 'add_code_block':    return this.addCodeBlock(updatedModel, modification);
      case 'remove_element':    return this.removeElement(updatedModel, modification);
      default:
        throw new Error(`Unsupported action for StateMachineDiagram: ${modification.action}`);
    }
  }

  /** Auto-position: below the lowest existing node. */
  private nextPosition(model: BESSERModel): { x: number; y: number } {
    let maxY = 0;
    for (const node of ModifierHelpers.nodes(model)) {
      const bottom = (node.position?.y || 0) + (node.height || 0);
      if (bottom > maxY) maxY = bottom;
    }
    return { x: 100, y: maxY + 40 };
  }

  private addState(model: BESSERModel, modification: ModelModification): BESSERModel {
    const changes = modification.changes;
    const stateType = (changes.stateType || changes.name || '').toLowerCase();
    const pos = this.nextPosition(model);
    const stateId = ModifierHelpers.generateUniqueId('state');

    // StateInitialNode and StateFinalNode are simple circles
    if (stateType === 'initial' || stateType === 'final') {
      const node: BesserNode = {
        id: stateId,
        type: (stateType === 'initial' ? 'StateInitialNode' : 'StateFinalNode') as any,
        position: pos,
        width: 45,
        height: 45,
        measured: { width: 45, height: 45 },
        data: { name: '' },
      };
      ModifierHelpers.addNode(model, node);
      return model;
    }

    // Regular State with body rows for entry/do/exit actions
    const bodies: BodyRow[] = [];
    const fallbackBodies: BodyRow[] = [];
    if (changes.entryAction) bodies.push({ id: ModifierHelpers.generateUniqueId('body'), name: `entry / ${changes.entryAction}` });
    if (changes.doActivity) bodies.push({ id: ModifierHelpers.generateUniqueId('body'), name: `do / ${changes.doActivity}` });
    if (changes.exitAction) bodies.push({ id: ModifierHelpers.generateUniqueId('body'), name: `exit / ${changes.exitAction}` });

    const totalHeight = Math.max(100, 41 + bodies.length * 30);
    const node: BesserNode = {
      id: stateId,
      type: 'State' as any,
      position: pos,
      width: 160,
      height: totalHeight,
      measured: { width: 160, height: totalHeight },
      data: {
        name: modification.target.stateName || changes.name || '',
        bodies,
        fallbackBodies,
      },
    };
    ModifierHelpers.addNode(model, node);
    return model;
  }

  /** A state, initial or final node by name (exact, then case-insensitive). */
  private findStateId(model: BESSERModel, name: string, types: string[]): string | undefined {
    for (const type of types) {
      const hit = ModifierHelpers.findNodeByName(model, name, type);
      if (hit) return hit.id;
    }
    return undefined;
  }

  private modifyState(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { stateId, stateName } = modification.target;
    const targetId = stateId || this.findStateId(model, stateName!, ['State', 'StateInitialNode', 'StateFinalNode']);
    const target = targetId ? ModifierHelpers.findNodeById(model, targetId) : undefined;

    if (target && modification.changes.name) {
      target.data.name = modification.changes.name;
    }

    return model;
  }

  private addTransition(model: BESSERModel, modification: ModelModification): BESSERModel {
    const sourceId = this.findStateId(model, modification.changes.source!, ['State', 'StateInitialNode', 'StateFinalNode']);
    const targetId = this.findStateId(model, modification.changes.target!, ['State', 'StateFinalNode', 'StateInitialNode']);

    if (!sourceId || !targetId) {
      throw new Error('Could not locate source or target state for transition.');
    }

    const name = modification.changes.label || modification.changes.name || '';
    const edge: BesserEdge = {
      id: ModifierHelpers.generateUniqueId('transition'),
      source: sourceId,
      target: targetId,
      type: 'StateTransition' as any,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: {
        label: name,
        ...(name && { name }),
        points: [],
        isManuallyLayouted: false,
      },
    };
    ModifierHelpers.addEdge(model, edge);
    return model;
  }

  private removeTransition(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { transitionId } = modification.target;

    if (transitionId && ModifierHelpers.findEdgeById(model, transitionId)) {
      (model as any).edges = ModifierHelpers.edges(model).filter((e) => e.id !== transitionId);
    }

    return model;
  }

  private addCodeBlock(model: BESSERModel, modification: ModelModification): BESSERModel {
    const changes = modification.changes;
    const pos = this.nextPosition(model);
    const codeBlockId = ModifierHelpers.generateUniqueId('codeblock');
    const node: BesserNode = {
      id: codeBlockId,
      type: 'StateCodeBlock' as any,
      position: pos,
      width: 200,
      height: 150,
      measured: { width: 200, height: 150 },
      data: {
        name: changes.name || modification.target.stateName || 'Code',
        code: changes.code || '',
        language: changes.language || 'python',
      },
    };
    ModifierHelpers.addNode(model, node);
    return model;
  }

  private removeElement(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { stateId, stateName } = modification.target;
    const targetId = stateId || this.findStateId(model, stateName!, ['State', 'StateInitialNode', 'StateFinalNode']);

    if (targetId) {
      return ModifierHelpers.removeNodeWithChildren(model, targetId);
    }

    return model;
  }
}
