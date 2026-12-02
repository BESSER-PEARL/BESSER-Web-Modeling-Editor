/**
 * Component Diagram Converter
 * Converts a simplified ComponentDiagram spec emitted by the modeling agent
 * into the Apollon ComponentDiagram model.
 *
 * Elements: Subsystem (container), Component, ComponentInterface.
 * Relationships: ComponentDependency and interface ownership links.
 * Layout: subsystems are placed in a grid left-to-right;
 *         components inside subsystems are placed below their subsystem label.
 */

import {
  DEFAULT_COMPONENT_AGENT_ROLE,
  getComponentAgentRole,
  getComponentEdgeKind,
  getRetiredEdgeKind,
  isValidComponentRoleEdge,
  retiredEdgeKindSuccessor,
} from '@besser/wme';
import type { CollaborationDirection, InterfaceBinding } from '@besser/wme';
import { DiagramConverter, centerElementsOnOrigin, generateUniqueId } from './base';
import type { BESSERModel, ModelUpdate } from '../UMLModelingService';

/** The modeling agent addresses generated interfaces and components by IDs local to the spec. */
interface ComponentInterfaceSpec {
  id: string;
  name: string;
  requiredBy?: string[];
  providedBy?: string[];
}

interface ComponentDependencySpec {
  source: string;
  target: string;
  stereotype?: string | null;
  interfaceBinding?: InterfaceBinding | null;
  collaborationDirection?: CollaborationDirection;
}

/** A serialized Component model already has canvas IDs for its bindings and ownership links. */
export function prepareComponentSnapshot(model: BESSERModel, message: string): ModelUpdate | undefined {
  if (model.type !== 'ComponentDiagram') return undefined;
  return {
    type: 'complete_system',
    replaceExisting: true,
    data: model,
    message: typeof message === 'string' && message.trim() ? message : 'Applied model modification',
  };
}

/** An older agent's retired kind becomes its successor where the roles fit, else a plain dependency. */
export function agentDependencyStereotype(
  stereotype: string | null | undefined,
  source: string | undefined,
  target: string | undefined,
  distinct: boolean,
): string | undefined {
  const retired = getRetiredEdgeKind(stereotype ?? undefined);
  return retired ? retiredEdgeKindSuccessor(retired, source, target, distinct) : stereotype ?? undefined;
}

const SUBSYSTEM_W = 300;
const SUBSYSTEM_H_MIN = 160;
const COMPONENT_W = 160;
const COMPONENT_H = 80;
const COMPONENT_GAP = 20;
const SUBSYSTEM_GAP_X = 60;
const SUBSYSTEM_PADDING = 30;
const TOP_PADDING = 40;

export class ComponentDiagramConverter implements DiagramConverter {
  getDiagramType() {
    return 'ComponentDiagram' as const;
  }

  convertSingleElement(spec: any) {
    const name = spec?.name || spec?.elementName || 'Component';
    return this.convertCompleteSystem({
      systemName: name,
      subsystems: [],
      components: [{ id: 'comp1', name, owner: null, stereotype: spec?.stereotype || DEFAULT_COMPONENT_AGENT_ROLE }],
      dependencies: [],
    });
  }

  convertCompleteSystem(systemSpec: any) {
    const subsystems: any[] = Array.isArray(systemSpec?.subsystems) ? systemSpec.subsystems : [];
    const components: any[] = Array.isArray(systemSpec?.components) ? systemSpec.components : [];
    const interfaces: ComponentInterfaceSpec[] = Array.isArray(systemSpec?.interfaces) ? systemSpec.interfaces : [];
    const deps: ComponentDependencySpec[] = Array.isArray(systemSpec?.dependencies) ? systemSpec.dependencies : [];

    const elements: Record<string, any> = {};
    const relationships: Record<string, any> = {};
    // Map spec id → apollon id
    const idMap: Record<string, string> = {};

    // ── 1. Place subsystems left-to-right ──────────────────────────────
    // First compute how many components each subsystem has (for height)
    const subComps: Record<string, any[]> = {};
    subsystems.forEach((s) => { subComps[s.id] = []; });
    components.forEach((c) => {
      if (c.owner && subComps[c.owner] !== undefined) {
        subComps[c.owner].push(c);
      }
    });

    let curX = 0;
    const subBounds: Record<string, { x: number; y: number; width: number; height: number }> = {};

    subsystems.forEach((sub) => {
      const compCount = subComps[sub.id]?.length || 0;
      const height = Math.max(
        SUBSYSTEM_H_MIN,
        TOP_PADDING + compCount * (COMPONENT_H + COMPONENT_GAP) + SUBSYSTEM_PADDING,
      );
      const width = SUBSYSTEM_W;
      const apollonId = generateUniqueId('sub');
      idMap[sub.id] = apollonId;
      subBounds[sub.id] = { x: curX, y: 0, width, height };
      elements[apollonId] = {
        id: apollonId,
        name: typeof sub.name === 'string' ? sub.name : '',
        type: 'Subsystem',
        owner: sub.owner && idMap[sub.owner] ? idMap[sub.owner] : null,
        bounds: { x: curX, y: 0, width, height },
        stereotype: 'subsystem',
        displayStereotype: true,
      };
      curX += width + SUBSYSTEM_GAP_X;
    });

    // ── 2. Place components ────────────────────────────────────────────
    // Track how many components placed per subsystem for vertical stacking
    const subCompCursor: Record<string, number> = {};
    let floatingX = curX;  // for top-level components (no owner)

    components.forEach((comp) => {
      const apollonId = generateUniqueId('comp');
      idMap[comp.id] = apollonId;

      let x = 0, y = 0, owner: string | null = null;
      if (comp.owner && idMap[comp.owner]) {
        owner = idMap[comp.owner];
        const sb = subBounds[comp.owner];
        const idx = subCompCursor[comp.owner] || 0;
        x = (sb?.x || 0) + SUBSYSTEM_PADDING;
        y = (sb?.y || 0) + TOP_PADDING + idx * (COMPONENT_H + COMPONENT_GAP);
        subCompCursor[comp.owner] = idx + 1;
      } else {
        // No owner — place to the right of subsystems
        x = floatingX;
        y = 0;
        floatingX += COMPONENT_W + COMPONENT_GAP;
      }

      elements[apollonId] = {
        id: apollonId,
        name: typeof comp.name === 'string' ? comp.name : '',
        type: 'Component',
        owner,
        bounds: { x, y, width: COMPONENT_W, height: COMPONENT_H },
        stereotype: comp.stereotype || DEFAULT_COMPONENT_AGENT_ROLE,
        displayStereotype: true,
        realizes: [],
        processModelRefs: [],
      };
    });

    const interfaceIds = new Map<string, string>();
    const interfaceCountByOwner = new Map<string | undefined, number>();
    const buildRelationship = (
      type: 'ComponentDependency' | 'ComponentInterfaceProvided' | 'ComponentInterfaceRequired',
      source: string,
      target: string,
    ) => {
      const ownership = type !== 'ComponentDependency';
      const id = generateUniqueId(ownership ? 'cinterfacerel' : 'cdep');
      return {
        id,
        type,
        name: '',
        owner: null,
        bounds: { x: 0, y: 0, width: 100, height: 1 },
        path: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        source: { element: source, direction: ownership ? 'Down' : 'Right' },
        target: { element: target, direction: ownership ? 'Up' : 'Left' },
        isManuallyLayouted: false,
      };
    };
    const requireOwnerId = (ref: string) => {
      const id = idMap[ref];
      if (!elements[id]) throw new Error(`Unknown component '${ref}' in interface ownership.`);
      return id;
    };

    for (const iface of interfaces) {
      if (interfaceIds.has(iface.id) || idMap[iface.id]) {
        throw new Error(`Duplicate Component interface id '${iface.id}'.`);
      }
      const providers = (iface.providedBy ?? []).map(requireOwnerId);
      const users = (iface.requiredBy ?? []).map(requireOwnerId);
      const anchor = providers[0] ?? users[0];
      const anchorBounds = anchor ? elements[anchor].bounds : undefined;
      const index = interfaceCountByOwner.get(anchor) ?? 0;
      interfaceCountByOwner.set(anchor, index + 1);
      const id = generateUniqueId('cinterface');
      interfaceIds.set(iface.id, id);
      elements[id] = {
        id,
        name: iface.name,
        type: 'ComponentInterface',
        owner: null,
        bounds: {
          x: (anchorBounds?.x ?? floatingX) + 20,
          y: (anchorBounds?.y ?? 0) + (anchorBounds?.height ?? 0) + 35 + index * 35,
          width: 20,
          height: 20,
        },
      };
      for (const provider of new Set(providers)) {
        const link = buildRelationship('ComponentInterfaceProvided', provider, id);
        relationships[link.id] = link;
      }
      for (const user of new Set(users)) {
        const link = buildRelationship('ComponentInterfaceRequired', user, id);
        relationships[link.id] = link;
      }
    }

    deps.forEach((dep) => {
      const srcId = idMap[String(dep.source)];
      const tgtId = idMap[String(dep.target)];
      if (!srcId || !tgtId) return;
      const relationship = buildRelationship('ComponentDependency', srcId, tgtId);
      const stereotype = agentDependencyStereotype(
        dep.stereotype,
        elements[srcId].stereotype,
        elements[tgtId].stereotype,
        srcId !== tgtId,
      );
      const kind = getComponentEdgeKind(stereotype);
      if (
        !isValidComponentRoleEdge(
          kind,
          getComponentAgentRole(elements[srcId].stereotype),
          getComponentAgentRole(elements[tgtId].stereotype),
          srcId !== tgtId,
        )
      ) {
        throw new Error(
          `A ${kind?.toUpperCase()} dependency cannot connect the roles of '${elements[srcId].name}' and '${elements[tgtId].name}'.`,
        );
      }
      if (kind === 'collaborates') {
        // One collaboration per unordered pair, as in the BPMN derivation's EdgeDedup.
        const existing = Object.values(relationships).find(
          (rel) =>
            rel.type === 'ComponentDependency' &&
            getComponentEdgeKind(rel.stereotype) === 'collaborates' &&
            ((rel.source.element === srcId && rel.target.element === tgtId) ||
              (rel.source.element === tgtId && rel.target.element === srcId)),
        );
        if (existing) {
          if (existing.source.element === tgtId) existing.collaborationDirection = 'reciprocal';
          return;
        }
      }
      if (dep.interfaceBinding && kind !== 'knows' && kind !== 'uses') {
        throw new Error('An interface binding requires a KNOWS or USES dependency.');
      }
      const required = dep.interfaceBinding && interfaceIds.get(dep.interfaceBinding.required);
      const provided = dep.interfaceBinding && interfaceIds.get(dep.interfaceBinding.provided);
      if (dep.interfaceBinding && (!required || !provided)) {
        throw new Error('A Component dependency binding must reference two declared interfaces.');
      }
      relationships[relationship.id] = {
        ...relationship,
        ...(stereotype ? { stereotype } : {}),
        ...(required && provided ? { interfaceBinding: { required, provided } } : {}),
        ...(kind === 'collaborates' && dep.collaborationDirection !== undefined && {
          collaborationDirection: dep.collaborationDirection,
        }),
      };
    });

    // ── Centre on origin ───────────────────────────────────────────────
    const size = centerElementsOnOrigin(elements);
    const totalW = size?.width ?? 800;
    const totalH = size?.height ?? 400;

    return {
      version: '3.0.0',
      type: 'ComponentDiagram',
      size: { width: Math.max(600, totalW + 80), height: Math.max(300, totalH + 80) },
      interactive: { elements: {}, relationships: {} },
      elements,
      relationships,
      assessments: {},
    };
  }
}
