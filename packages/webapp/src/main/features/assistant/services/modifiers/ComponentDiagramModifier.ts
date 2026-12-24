/**
 * Component Diagram Modifier (v4-native)
 * Handles incremental modify_model operations for ComponentDiagram.
 *
 * Actions: add_component, add_subsystem, add_dependency,
 *          modify_element, remove_element, remove_dependency.
 * Elements are referenced by node id or name; `changes.owner` names the
 * Subsystem a new element goes into.
 */

import type { BesserEdge, BesserNode, CollaborationDirection, InterfaceBinding } from '@besser/wme';
import {
  CAPABILITY_TOKENS,
  DEFAULT_COMPONENT_AGENT_ROLE,
  getCollaborationDirection,
  getComponentAgentRole,
  getComponentEdgeKind,
  isAgentStereotype,
  isValidComponentRoleEdge,
  stereotypeTokens,
} from '@besser/wme';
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
    collaborationDirection?: CollaborationDirection | null;
  };
};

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
    const srcId = source.id;
    const tgtId = target.id;
    const { interfaceBinding, collaborationDirection } = m.changes;
    const sourceStereotype = source.data?.stereotype as string | undefined;
    const targetStereotype = target.data?.stereotype as string | undefined;
    const dependencyStereotype = agentDependencyStereotype(
      m.changes.dependencyStereotype,
      sourceStereotype,
      targetStereotype,
      srcId !== tgtId,
    );
    const kind = getComponentEdgeKind(dependencyStereotype);
    if (
      !isValidComponentRoleEdge(
        kind,
        getComponentAgentRole(sourceStereotype),
        getComponentAgentRole(targetStereotype),
        srcId !== tgtId,
      )
    ) {
      throw new Error(
        `A ${kind?.toUpperCase()} dependency cannot connect the roles of '${source.data?.name}' and '${target.data?.name}'.`,
      );
    }
    if (kind === 'collaborates') {
      // One collaboration per unordered pair, as the backend requires.
      const existing = ModifierHelpers.edges(model).find(
        (edge) =>
          edge.type === 'ComponentDependency' &&
          getComponentEdgeKind(edge.data?.stereotype as string | undefined) === 'collaborates' &&
          ((edge.source === srcId && edge.target === tgtId) || (edge.source === tgtId && edge.target === srcId)),
      );
      if (existing?.source === srcId) {
        throw new Error(`'${source.data?.name}' and '${target.data?.name}' already collaborate.`);
      }
      if (existing) {
        existing.data.collaborationDirection = 'reciprocal';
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
        srcId,
        tgtId,
        { source: 'right', target: 'left' },
        {
          name: '',
          label: '',
          ...(dependencyStereotype ? { stereotype: dependencyStereotype } : {}),
          ...(interfaceBinding
            ? { interfaceBinding: { required: interfaceBinding.required, provided: interfaceBinding.provided } }
            : {}),
          ...(kind === 'collaborates' && collaborationDirection != null && { collaborationDirection }),
        },
      ),
    );
    return model;
  }

  private modifyElement(model: BESSERModel, m: ModelModification): BESSERModel {
    const node = this.requireElement(model, m);
    ModifierHelpers.refuseMove(model, node, m.changes.owner);
    const id = node.id;
    const data = node.data;
    if (m.changes.stereotype) this.refitDependencies(model, node, m.changes.stereotype);
    if (m.changes.name) data.name = m.changes.name;
    if (m.changes.stereotype) data.stereotype = m.changes.stereotype;
    return model;
  }

  /**
   * Fit the dependencies of an element to its new stereotype: `knows` leads to a skill and `uses` to
   * any other resource. Throws when the new stereotype leaves one of them without a valid kind.
   */
  private refitDependencies(model: BESSERModel, node: BesserNode, stereotype: string): void {
    const stereotypes = new Map(ModifierHelpers.nodes(model).map((n) => [n.id, n.data?.stereotype as string | undefined]));
    const before = (elementId: string) => stereotypes.get(elementId);
    const after = (elementId: string) => (elementId === node.id ? stereotype : before(elementId));
    const incident = ModifierHelpers.edges(model).filter(
      (edge) => edge.type === 'ComponentDependency' && (edge.source === node.id || edge.target === node.id),
    );

    const invalid = incident.filter((edge) => {
      const kind = getComponentEdgeKind(edge.data?.stereotype as string | undefined);
      if (kind === 'knows' || kind === 'uses') {
        const leadsToResource = (of: typeof before) => isAgentStereotype(of(edge.source)) && !isAgentStereotype(of(edge.target));
        return leadsToResource(before) && !leadsToResource(after);
      }
      return (
        getComponentAgentRole(before(node.id)) !== getComponentAgentRole(stereotype) &&
        !isValidComponentRoleEdge(
          kind,
          getComponentAgentRole(after(edge.source)),
          getComponentAgentRole(after(edge.target)),
          edge.source !== edge.target,
        )
      );
    });
    if (invalid.length) {
      const ids = invalid.map((edge) => edge.id);
      throw new Error(`Changing the role would invalidate ${ids.join(', ')}. Use the role picker to review these dependencies.`);
    }

    const capabilities: readonly string[] = CAPABILITY_TOKENS;
    const isSkill =
      node.type === 'component' && stereotypeTokens(stereotype).find((token) => capabilities.includes(token)) === 'skill';
    for (const edge of incident) {
      if (edge.target !== node.id || isAgentStereotype(stereotype)) continue;
      const [from, to] = isSkill ? ['uses', 'knows'] : ['knows', 'uses'];
      const current = edge.data?.stereotype as string | undefined;
      if (current && getComponentEdgeKind(current) === from) {
        edge.data.stereotype = current.replace(new RegExp(`\\b${from}\\b`, 'i'), to);
      }
    }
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
    const srcId = ModifierHelpers.resolveNodeRef(model, m.changes.source, COMPONENT_TYPES)?.id;
    const tgtId = ModifierHelpers.resolveNodeRef(model, m.changes.target, COMPONENT_TYPES)?.id;
    const { interfaceBinding } = m.changes;
    const requestedStereotype = m.changes.dependencyStereotype;
    // Normalise retired tokens exactly as add_dependency does, so a dependency
    // added with one can be removed with the same one.
    const dependencyStereotype = agentDependencyStereotype(
      requestedStereotype,
      ModifierHelpers.resolveNodeRef(model, m.changes.source, COMPONENT_TYPES)?.data?.stereotype as string | undefined,
      ModifierHelpers.resolveNodeRef(model, m.changes.target, COMPONENT_TYPES)?.data?.stereotype as string | undefined,
      srcId !== tgtId,
    );
    const matches = ModifierHelpers.edges(model).filter((edge) => {
      if (edge.type !== 'ComponentDependency' || !srcId || !tgtId) return false;
      const stereotype = edge.data?.stereotype as string | undefined;
      const binding = edge.data?.interfaceBinding as InterfaceBinding | undefined;
      const kind = getComponentEdgeKind(stereotype);
      if (dependencyStereotype && (kind ?? stereotype) !== dependencyStereotype) return false;
      // A retired token with no successor is stored as a plain dependency.
      if (requestedStereotype && !dependencyStereotype && kind) return false;
      if (
        interfaceBinding &&
        (binding?.required !== interfaceBinding.required || binding?.provided !== interfaceBinding.provided)
      ) return false;
      const direction = getCollaborationDirection({
        stereotype,
        collaborationDirection: edge.data?.collaborationDirection as CollaborationDirection | undefined,
      });
      return (
        (edge.source === srcId && edge.target === tgtId) ||
        (direction === 'reciprocal' && edge.source === tgtId && edge.target === srcId)
      );
    });
    if (matches.length === 0) {
      throw new Error(`No dependency from '${m.changes.source ?? ''}' to '${m.changes.target ?? ''}' found.`);
    }
    const doomed = ModifierHelpers.pickLink(matches, m.changes, null, (link) =>
      link.data?.stereotype ? [String(link.data.stereotype)] : ModifierHelpers.linkNames(link),
    );
    model.edges = ModifierHelpers.edges(model).filter((e: BesserEdge) => e.id !== doomed.id);
    return model;
  }
}
