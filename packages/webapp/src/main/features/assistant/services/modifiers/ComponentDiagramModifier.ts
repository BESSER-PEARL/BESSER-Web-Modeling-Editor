/**
 * Component Diagram Modifier
 * Handles incremental modify_model operations for ComponentDiagram.
 *
 * Actions: add_component, add_subsystem, add_dependency,
 *          modify_element, remove_element, remove_dependency.
 */

import {
  DEFAULT_COMPONENT_AGENT_ROLE,
  getCollaborationDirection,
  getComponentAgentRole,
  getComponentEdgeKind,
  isValidComponentRoleEdge,
} from '@besser/wme';
import type { CollaborationDirection, InterfaceBinding } from '@besser/wme';
import { DiagramModifier, ModelModification, ModifierHelpers } from './base';
import { agentDependencyStereotype } from '../converters/ComponentDiagramConverter';
import { BESSERModel } from '../UMLModelingService';

const COMPONENT_TYPES = ['Component', 'Subsystem'];

type ComponentModification = ModelModification & {
  changes: {
    interfaceBinding?: InterfaceBinding | null;
    collaborationDirection?: CollaborationDirection;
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
    if (!updated.relationships) updated.relationships = {};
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

  /** Place new elements to the right of existing content, near the vertical mean. */
  private nextPosition(model: BESSERModel): { x: number; y: number } {
    let maxRight = 0;
    let sumY = 0;
    let count = 0;
    for (const el of Object.values(model.elements)) {
      if (!COMPONENT_TYPES.includes(el.type)) continue;
      maxRight = Math.max(maxRight, el.bounds.x + el.bounds.width);
      sumY += el.bounds.y;
      count += 1;
    }
    return { x: count ? maxRight + 40 : 0, y: count ? Math.round(sumY / count) : 0 };
  }

  private requireElement(model: BESSERModel, m: ModelModification): string {
    const id =
      ModifierHelpers.resolveElementRef(model, m.target.elementId, COMPONENT_TYPES) ??
      ModifierHelpers.resolveElementRef(model, m.target.elementName, COMPONENT_TYPES);
    if (!id) {
      throw new Error(`Element '${m.target.elementName ?? m.target.elementId ?? ''}' not found in the model.`);
    }
    return id;
  }

  /** The Subsystem a new element goes into; a named Subsystem that does not exist is an error. */
  private ownerSubsystem(model: BESSERModel, ref?: string): string | null {
    if (!ref) return null;
    const id = ModifierHelpers.resolveElementRef(model, ref, ['Subsystem']);
    if (!id) throw new Error(`Subsystem '${ref}' not found in the model.`);
    return id;
  }

  private addComponent(model: BESSERModel, m: ModelModification): BESSERModel {
    const { x, y } = this.nextPosition(model);
    const id = ModifierHelpers.generateUniqueId('comp');
    model.elements[id] = {
      id,
      type: 'Component',
      name: m.target.elementName || m.changes.name || 'Component',
      owner: this.ownerSubsystem(model, m.changes.owner),
      stereotype: m.changes.stereotype || DEFAULT_COMPONENT_AGENT_ROLE,
      displayStereotype: true,
      bounds: { x, y, width: 160, height: 80 },
      realizes: [],
      processModelRefs: [],
    };
    return model;
  }

  private addSubsystem(model: BESSERModel, m: ModelModification): BESSERModel {
    const { x, y } = this.nextPosition(model);
    const id = ModifierHelpers.generateUniqueId('sub');
    model.elements[id] = {
      id,
      type: 'Subsystem',
      name: m.target.elementName || m.changes.name || 'Subsystem',
      owner: this.ownerSubsystem(model, m.changes.owner),
      stereotype: 'subsystem',
      displayStereotype: true,
      bounds: { x, y, width: 300, height: 160 },
    };
    return model;
  }

  private addDependency(model: BESSERModel, m: ComponentModification): BESSERModel {
    const srcId = ModifierHelpers.resolveElementRef(model, m.changes.source, COMPONENT_TYPES);
    const tgtId = ModifierHelpers.resolveElementRef(model, m.changes.target, COMPONENT_TYPES);
    if (!srcId || !tgtId) throw new Error('Could not locate source or target element for the dependency.');
    const { interfaceBinding, collaborationDirection } = m.changes;
    const dependencyStereotype = agentDependencyStereotype(
      m.changes.dependencyStereotype,
      model.elements[srcId]?.stereotype,
      model.elements[tgtId]?.stereotype,
      srcId !== tgtId,
    );
    const kind = getComponentEdgeKind(dependencyStereotype);
    if (
      !isValidComponentRoleEdge(
        kind,
        getComponentAgentRole(model.elements[srcId]?.stereotype),
        getComponentAgentRole(model.elements[tgtId]?.stereotype),
        srcId !== tgtId,
      )
    ) {
      throw new Error(
        `A ${kind?.toUpperCase()} dependency cannot connect the roles of '${model.elements[srcId].name}' and '${model.elements[tgtId].name}'.`,
      );
    }
    if (kind === 'collaborates') {
      // One collaboration per unordered pair, as the backend requires.
      const existing = Object.values(model.relationships).find(
        (rel) =>
          rel.type === 'ComponentDependency' &&
          getComponentEdgeKind(rel.stereotype) === 'collaborates' &&
          ((rel.source?.element === srcId && rel.target?.element === tgtId) ||
            (rel.source?.element === tgtId && rel.target?.element === srcId)),
      );
      if (existing?.source?.element === srcId) {
        throw new Error(`'${model.elements[srcId].name}' and '${model.elements[tgtId].name}' already collaborate.`);
      }
      if (existing) {
        existing.collaborationDirection = 'reciprocal';
        return model;
      }
    }
    if (interfaceBinding) {
      if (kind !== 'knows' && kind !== 'uses') {
        throw new Error('An interface binding requires a KNOWS or USES dependency.');
      }
      if (
        model.elements[interfaceBinding.required]?.type !== 'ComponentInterface' ||
        model.elements[interfaceBinding.provided]?.type !== 'ComponentInterface'
      ) {
        throw new Error('A Component dependency binding must reference two existing interfaces.');
      }
    }
    const id = ModifierHelpers.generateUniqueId('cdep');
    model.relationships[id] = {
      id,
      type: 'ComponentDependency',
      name: '',
      owner: null,
      bounds: { x: 0, y: 0, width: 100, height: 1 },
      path: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      source: { element: srcId, direction: 'Right' },
      target: { element: tgtId, direction: 'Left' },
      isManuallyLayouted: false,
      ...(dependencyStereotype ? { stereotype: dependencyStereotype } : {}),
      ...(interfaceBinding ? {
        interfaceBinding: { required: interfaceBinding.required, provided: interfaceBinding.provided },
      } : {}),
      ...(kind === 'collaborates' && collaborationDirection !== undefined && { collaborationDirection }),
    };
    return model;
  }

  private modifyElement(model: BESSERModel, m: ModelModification): BESSERModel {
    const id = this.requireElement(model, m);
    const el = model.elements[id];
    if (m.changes.stereotype && getComponentAgentRole(el.stereotype) !== getComponentAgentRole(m.changes.stereotype)) {
      const roleOf = (elementId: string) =>
        getComponentAgentRole(elementId === id ? m.changes.stereotype : model.elements[elementId]?.stereotype);
      const invalid = Object.values(model.relationships).filter((rel) => {
        if (rel.type !== 'ComponentDependency') return false;
        const source = rel.source?.element;
        const target = rel.target?.element;
        if (source !== id && target !== id) return false;
        return !isValidComponentRoleEdge(
          getComponentEdgeKind(rel.stereotype),
          roleOf(source),
          roleOf(target),
          source !== target,
        );
      });
      if (invalid.length) {
        const ids = invalid.map((relationship) => relationship.id);
        throw new Error(`Changing the role would invalidate ${ids.join(', ')}. Use the role picker to review these dependencies.`);
      }
    }
    if (m.changes.name) el.name = m.changes.name;
    if (m.changes.stereotype) el.stereotype = m.changes.stereotype;
    return model;
  }

  /** Removes the element, everything it owns and every dependency touching them. */
  private removeElement(model: BESSERModel, m: ModelModification): BESSERModel {
    return ModifierHelpers.removeElementWithChildren(model, this.requireElement(model, m));
  }

  private removeDependency(model: BESSERModel, m: ComponentModification): BESSERModel {
    const exactId = m.target.relationshipId;
    if (exactId) {
      if (model.relationships[exactId]?.type !== 'ComponentDependency') {
        throw new Error(`No Component dependency with id '${exactId}' found.`);
      }
      delete model.relationships[exactId];
      return model;
    }
    const srcId = ModifierHelpers.resolveElementRef(model, m.changes.source, COMPONENT_TYPES);
    const tgtId = ModifierHelpers.resolveElementRef(model, m.changes.target, COMPONENT_TYPES);
    const { dependencyStereotype, interfaceBinding } = m.changes;
    const matches = Object.entries(model.relationships).filter(([, rel]) => {
      if (rel.type !== 'ComponentDependency' || !srcId || !tgtId) return false;
      const kind = getComponentEdgeKind(rel.stereotype);
      if (dependencyStereotype && (kind ?? rel.stereotype) !== dependencyStereotype) return false;
      if (
        interfaceBinding &&
        (rel.interfaceBinding?.required !== interfaceBinding.required ||
          rel.interfaceBinding?.provided !== interfaceBinding.provided)
      ) return false;
      const from = rel.source?.element;
      const to = rel.target?.element;
      return (
        (from === srcId && to === tgtId) ||
        (getCollaborationDirection(rel) === 'reciprocal' && from === tgtId && to === srcId)
      );
    });
    if (matches.length === 0) {
      throw new Error(`No dependency from '${m.changes.source ?? ''}' to '${m.changes.target ?? ''}' found.`);
    }
    if (matches.length > 1) {
      throw new Error('Several Component dependencies match. Specify the dependencyStereotype, relationship id or interface binding.');
    }
    delete model.relationships[matches[0][0]];
    return model;
  }
}
