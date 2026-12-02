/**
 * Component Diagram Modifier (v4-native)
 * Handles incremental modify_model operations for ComponentDiagram.
 *
 * Actions: add_component, add_subsystem, add_dependency,
 *          modify_element, remove_element, remove_dependency.
 * Elements are referenced by node id or name; `changes.owner` names the
 * Subsystem a new element goes into.
 */

import {
  DEFAULT_COMPONENT_AGENT_ROLE,
  getCollaborationDirection,
  getComponentAgentRole,
  getComponentEdgeKind,
  isValidComponentRoleEdge,
} from '@besser/wme';
import type { BesserEdge, BesserNode, CollaborationDirection, InterfaceBinding } from '@besser/wme';
import { DiagramModifier, ModelModification, ModifierHelpers } from './base';
import { agentDependencyStereotype } from '../converters/ComponentDiagramConverter';
import { BESSERModel } from '../UMLModelingService';
import { buildV4Edge, buildV4Node } from '../shared/v4Builders';

const COMPONENT_TYPES = ['component', 'componentSubsystem'];
// Inner layout of a Subsystem (matches the converter).
const SUBSYSTEM_PADDING = 30;
const TOP_PADDING = 70;
const CHILD_GAP = 20;

type ComponentModification = ModelModification & {
  changes: {
    interfaceBinding?: InterfaceBinding | null;
    collaborationDirection?: CollaborationDirection;
  };
};

const stereotypeOf = (node?: BesserNode): string | undefined => {
  const value = node?.data?.stereotype;
  return typeof value === 'string' ? value : undefined;
};
const edgeStereotype = (edge: BesserEdge): string | undefined => {
  const value = (edge.data as { stereotype?: unknown } | undefined)?.stereotype;
  return typeof value === 'string' ? value : undefined;
};
const nodeName = (node?: BesserNode): string => String(node?.data?.name ?? '');

export class ComponentDiagramModifier implements DiagramModifier {
  getDiagramType() {
    return 'ComponentDiagram' as const;
  }

  canHandle(action: string): boolean {
    return [
      'add_component',
      'add_subsystem',
      'add_dependency',
      'modify_element',
      'remove_element',
      'remove_dependency',
    ].includes(action);
  }

  applyModification(model: BESSERModel, modification: ComponentModification): BESSERModel {
    const updated = ModifierHelpers.cloneModel(model);
    switch (modification.action) {
      case 'add_component':
        return this.addComponent(updated, modification);
      case 'add_subsystem':
        return this.addSubsystem(updated, modification);
      case 'add_dependency':
        return this.addDependency(updated, modification);
      case 'modify_element':
        return this.modifyElement(updated, modification);
      case 'remove_element':
        return this.removeElement(updated, modification);
      case 'remove_dependency':
        return this.removeDependency(updated, modification);
      default:
        throw new Error(`Unsupported action for ComponentDiagram: ${modification.action}`);
    }
  }

  /**
   * Top-level elements go right of the existing ones, near their vertical
   * mean; inside a Subsystem they stack below its children (Subsystem-relative).
   */
  private nextPosition(model: BESSERModel, parentId?: string): { x: number; y: number } {
    const siblings = ModifierHelpers.nodes(model).filter(
      (n) => COMPONENT_TYPES.includes(n.type) && n.parentId === parentId,
    );
    if (parentId) {
      const bottom = Math.max(TOP_PADDING - CHILD_GAP, ...siblings.map((n) => n.position.y + (n.height || 0)));
      return { x: SUBSYSTEM_PADDING, y: bottom + CHILD_GAP };
    }
    if (!siblings.length) return { x: 0, y: 0 };
    const maxRight = Math.max(...siblings.map((n) => n.position.x + (n.width || 0)));
    const meanY = siblings.reduce((sum, n) => sum + n.position.y, 0) / siblings.length;
    return { x: maxRight + 40, y: Math.round(meanY) };
  }

  private addChild(model: BESSERModel, node: BesserNode): void {
    ModifierHelpers.addNode(model, node);
    ModifierHelpers.growParentToFit(model, node, SUBSYSTEM_PADDING);
  }

  private requireElement(model: BESSERModel, m: ModelModification): BesserNode {
    const node =
      ModifierHelpers.resolveNodeRef(model, m.target.elementId, COMPONENT_TYPES) ??
      ModifierHelpers.resolveNodeRef(model, m.target.elementName, COMPONENT_TYPES);
    if (!node) {
      throw new Error(`Element '${m.target.elementName ?? m.target.elementId ?? ''}' not found in the model.`);
    }
    return node;
  }

  /** The Subsystem a new element goes into; a named Subsystem that does not exist is an error. */
  private ownerSubsystem(model: BESSERModel, ref?: string): string | undefined {
    if (!ref) return undefined;
    const node = ModifierHelpers.resolveNodeRef(model, ref, ['componentSubsystem']);
    if (!node) throw new Error(`Subsystem '${ref}' not found in the model.`);
    return node.id;
  }

  private addComponent(model: BESSERModel, m: ModelModification): BESSERModel {
    const parentId = this.ownerSubsystem(model, m.changes.owner);
    this.addChild(
      model,
      buildV4Node(
        ModifierHelpers.generateUniqueId('comp'),
        'component',
        this.nextPosition(model, parentId),
        { width: 160, height: 80 },
        {
          name: m.target.elementName || m.changes.name || 'Component',
          stereotype: m.changes.stereotype || DEFAULT_COMPONENT_AGENT_ROLE,
          isComponentHeaderShown: true,
          realizes: [],
          processModelRefs: [],
        },
        parentId,
      ),
    );
    return model;
  }

  private addSubsystem(model: BESSERModel, m: ModelModification): BESSERModel {
    const parentId = this.ownerSubsystem(model, m.changes.owner);
    this.addChild(
      model,
      buildV4Node(
        ModifierHelpers.generateUniqueId('sub'),
        'componentSubsystem',
        this.nextPosition(model, parentId),
        { width: 300, height: 160 },
        {
          name: m.target.elementName || m.changes.name || 'Subsystem',
          stereotype: 'subsystem',
          isComponentSubsystemHeaderShown: true,
        },
        parentId,
      ),
    );
    return model;
  }

  private addDependency(model: BESSERModel, m: ComponentModification): BESSERModel {
    const source = ModifierHelpers.resolveNodeRef(model, m.changes.source, COMPONENT_TYPES);
    const target = ModifierHelpers.resolveNodeRef(model, m.changes.target, COMPONENT_TYPES);
    if (!source || !target) throw new Error('Could not locate source or target element for the dependency.');
    const { interfaceBinding, collaborationDirection } = m.changes;
    const distinct = source.id !== target.id;
    const dependencyStereotype = agentDependencyStereotype(
      m.changes.dependencyStereotype,
      stereotypeOf(source),
      stereotypeOf(target),
      distinct,
    );
    const kind = getComponentEdgeKind(dependencyStereotype);
    if (
      !isValidComponentRoleEdge(
        kind,
        getComponentAgentRole(stereotypeOf(source)),
        getComponentAgentRole(stereotypeOf(target)),
        distinct,
      )
    ) {
      throw new Error(
        `A ${kind?.toUpperCase()} dependency cannot connect the roles of '${nodeName(source)}' and '${nodeName(target)}'.`,
      );
    }
    if (kind === 'collaborates') {
      // One collaboration per unordered pair, as the backend requires.
      const existing = ModifierHelpers.edges(model).find(
        (edge) =>
          edge.type === 'ComponentDependency' &&
          getComponentEdgeKind(edgeStereotype(edge)) === 'collaborates' &&
          ((edge.source === source.id && edge.target === target.id) ||
            (edge.source === target.id && edge.target === source.id)),
      );
      if (existing?.source === source.id) {
        throw new Error(`'${nodeName(source)}' and '${nodeName(target)}' already collaborate.`);
      }
      if (existing) {
        existing.data = { ...existing.data, collaborationDirection: 'reciprocal' };
        return model;
      }
    }
    if (interfaceBinding) {
      if (kind !== 'knows' && kind !== 'uses') {
        throw new Error('An interface binding requires a KNOWS or USES dependency.');
      }
      const isInterface = (id: string) =>
        ModifierHelpers.nodes(model).some((n) => n.id === id && n.type === 'componentInterface');
      if (!isInterface(interfaceBinding.required) || !isInterface(interfaceBinding.provided)) {
        throw new Error('A Component dependency binding must reference two existing interfaces.');
      }
    }
    ModifierHelpers.addEdge(
      model,
      buildV4Edge(
        ModifierHelpers.generateUniqueId('cdep'),
        'ComponentDependency',
        source.id,
        target.id,
        { source: 'right', target: 'left' },
        {
          name: '',
          label: '',
          ...(dependencyStereotype ? { stereotype: dependencyStereotype } : {}),
          ...(interfaceBinding
            ? { interfaceBinding: { required: interfaceBinding.required, provided: interfaceBinding.provided } }
            : {}),
          ...(kind === 'collaborates' && collaborationDirection !== undefined ? { collaborationDirection } : {}),
        },
      ),
    );
    return model;
  }

  private modifyElement(model: BESSERModel, m: ModelModification): BESSERModel {
    const node = this.requireElement(model, m);
    const data = node.data;
    const nextStereotype = typeof m.changes.stereotype === 'string' ? m.changes.stereotype : undefined;
    if (nextStereotype && getComponentAgentRole(stereotypeOf(node)) !== getComponentAgentRole(nextStereotype)) {
      const nodesById = new Map(ModifierHelpers.nodes(model).map((n) => [n.id, n]));
      const roleOf = (id: string) =>
        getComponentAgentRole(id === node.id ? nextStereotype : stereotypeOf(nodesById.get(id)));
      const invalid = ModifierHelpers.edges(model).filter(
        (edge) =>
          edge.type === 'ComponentDependency' &&
          (edge.source === node.id || edge.target === node.id) &&
          !isValidComponentRoleEdge(
            getComponentEdgeKind(edgeStereotype(edge)),
            roleOf(edge.source),
            roleOf(edge.target),
            edge.source !== edge.target,
          ),
      );
      if (invalid.length) {
        throw new Error(
          `Changing the role would invalidate ${invalid.map((edge) => edge.id).join(', ')}. Use the role picker to review these dependencies.`,
        );
      }
    }
    if (m.changes.name) data.name = m.changes.name;
    if (nextStereotype) data.stereotype = nextStereotype;
    return model;
  }

  /** Removes the element, everything it contains and every dependency touching them. */
  private removeElement(model: BESSERModel, m: ModelModification): BESSERModel {
    return ModifierHelpers.removeNodeWithChildren(model, this.requireElement(model, m).id);
  }

  private removeDependency(model: BESSERModel, m: ComponentModification): BESSERModel {
    const exactId = m.target.relationshipId;
    if (exactId) {
      if (!ModifierHelpers.edges(model).some((e) => e.id === exactId && e.type === 'ComponentDependency')) {
        throw new Error(`No Component dependency with id '${exactId}' found.`);
      }
      model.edges = ModifierHelpers.edges(model).filter((e: BesserEdge) => e.id !== exactId);
      return model;
    }
    const source = ModifierHelpers.resolveNodeRef(model, m.changes.source, COMPONENT_TYPES);
    const target = ModifierHelpers.resolveNodeRef(model, m.changes.target, COMPONENT_TYPES);
    const { dependencyStereotype, interfaceBinding } = m.changes;
    const matches = ModifierHelpers.edges(model).filter((edge) => {
      if (edge.type !== 'ComponentDependency' || !source || !target) return false;
      const data = (edge.data ?? {}) as {
        interfaceBinding?: InterfaceBinding;
        collaborationDirection?: CollaborationDirection;
      };
      const stereotype = edgeStereotype(edge);
      const kind = getComponentEdgeKind(stereotype);
      if (dependencyStereotype && (kind ?? stereotype) !== dependencyStereotype) return false;
      if (
        interfaceBinding &&
        (data.interfaceBinding?.required !== interfaceBinding.required ||
          data.interfaceBinding?.provided !== interfaceBinding.provided)
      )
        return false;
      return (
        (edge.source === source.id && edge.target === target.id) ||
        (getCollaborationDirection({ stereotype, collaborationDirection: data.collaborationDirection }) ===
          'reciprocal' &&
          edge.source === target.id &&
          edge.target === source.id)
      );
    });
    if (matches.length === 0) {
      throw new Error(`No dependency from '${m.changes.source ?? ''}' to '${m.changes.target ?? ''}' found.`);
    }
    if (matches.length > 1) {
      throw new Error(
        'Several Component dependencies match. Specify the dependencyStereotype, relationship id or interface binding.',
      );
    }
    model.edges = ModifierHelpers.edges(model).filter((e: BesserEdge) => e.id !== matches[0].id);
    return model;
  }
}
