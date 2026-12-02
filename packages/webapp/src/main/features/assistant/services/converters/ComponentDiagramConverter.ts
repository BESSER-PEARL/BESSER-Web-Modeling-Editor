/**
 * Component Diagram Converter (v4-native)
 * Converts a simplified ComponentDiagram spec emitted by the modeling agent
 * into a v4 ComponentDiagram model.
 *
 * Nodes: `componentSubsystem` (container), `component`, `componentInterface`.
 * Edges: `ComponentDependency` (`data.stereotype`, and for the agentic profile
 *        `data.interfaceBinding` / `data.collaborationDirection`), and the
 *        interface ownership links `ComponentProvidedInterface` /
 *        `ComponentRequiredInterface`.
 * Layout: subsystems are placed left-to-right; components inside a subsystem
 *         are stacked below its header (positions relative to the subsystem).
 */

import {
  DEFAULT_COMPONENT_AGENT_ROLE,
  getComponentAgentRole,
  getComponentEdgeKind,
  getRetiredEdgeKind,
  isValidComponentRoleEdge,
  retiredEdgeKindSuccessor,
} from '@besser/wme';
import type { BesserEdge, BesserNode, CollaborationDirection, InterfaceBinding } from '@besser/wme';
import { DiagramConverter, centerNodesOnOrigin, generateUniqueId } from './base';
import { buildV4Edge, buildV4Node, createEmptyV4Model } from '../shared/v4Builders';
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
  return retired ? retiredEdgeKindSuccessor(retired, source, target, distinct) : (stereotype ?? undefined);
}

const SUBSYSTEM_W = 300;
const SUBSYSTEM_H_MIN = 160;
const COMPONENT_W = 160;
const COMPONENT_H = 80;
const COMPONENT_GAP = 20;
const SUBSYSTEM_GAP_X = 60;
const SUBSYSTEM_PADDING = 30;
// Children start below the subsystem's «subsystem» stereotype and name.
const TOP_PADDING = 70;

export class ComponentDiagramConverter implements DiagramConverter {
  getDiagramType() {
    return 'ComponentDiagram' as const;
  }

  convertSingleElement(spec: any): { nodes: BesserNode[]; edges: BesserEdge[] } {
    const name = spec?.name || spec?.elementName || 'Component';
    const { nodes, edges } = this.convertCompleteSystem({
      systemName: name,
      subsystems: [],
      components: [{ id: 'comp1', name, owner: null, stereotype: spec?.stereotype || DEFAULT_COMPONENT_AGENT_ROLE }],
      dependencies: [],
    });
    return { nodes, edges };
  }

  convertCompleteSystem(systemSpec: any) {
    const subsystems: any[] = Array.isArray(systemSpec?.subsystems) ? systemSpec.subsystems : [];
    const components: any[] = Array.isArray(systemSpec?.components) ? systemSpec.components : [];
    const interfaces: ComponentInterfaceSpec[] = Array.isArray(systemSpec?.interfaces) ? systemSpec.interfaces : [];
    const deps: ComponentDependencySpec[] = Array.isArray(systemSpec?.dependencies) ? systemSpec.dependencies : [];

    const model = createEmptyV4Model('ComponentDiagram', systemSpec?.systemName || '');
    const nodes: BesserNode[] = model.nodes;
    const edges: BesserEdge[] = model.edges;
    // spec id -> node id
    const idMap: Record<string, string> = {};
    // subsystem node id -> absolute position, to nest subsystems relative to their owner
    const absPos: Record<string, { x: number; y: number }> = {};

    // 1. Subsystems left-to-right, tall enough for their components.
    const compCount: Record<string, number> = {};
    subsystems.forEach((s) => {
      compCount[s.id] = 0;
    });
    components.forEach((c) => {
      if (c.owner && compCount[c.owner] !== undefined) compCount[c.owner] += 1;
    });

    let curX = 0;
    subsystems.forEach((sub) => {
      const height = Math.max(
        SUBSYSTEM_H_MIN,
        TOP_PADDING + (compCount[sub.id] || 0) * (COMPONENT_H + COMPONENT_GAP) + SUBSYSTEM_PADDING,
      );
      const id = generateUniqueId('sub');
      const parentId = sub.owner ? idMap[sub.owner] : undefined;
      const parentPos = (parentId && absPos[parentId]) || { x: 0, y: 0 };
      idMap[sub.id] = id;
      absPos[id] = { x: curX, y: 0 };
      nodes.push(
        buildV4Node(
          id,
          'componentSubsystem',
          { x: curX - parentPos.x, y: -parentPos.y },
          { width: SUBSYSTEM_W, height },
          {
            name: typeof sub.name === 'string' ? sub.name : '',
            stereotype: 'subsystem',
            isComponentSubsystemHeaderShown: true,
          },
          parentId,
        ),
      );
      curX += SUBSYSTEM_W + SUBSYSTEM_GAP_X;
    });

    // 2. Components: stacked inside their owner, else to the right of the subsystems.
    const ownerCursor: Record<string, number> = {};
    let floatingX = curX;
    components.forEach((comp) => {
      const id = generateUniqueId('comp');
      idMap[comp.id] = id;
      const parentId = comp.owner ? idMap[comp.owner] : undefined;
      let position: { x: number; y: number };
      if (parentId) {
        const idx = ownerCursor[comp.owner] || 0;
        position = { x: SUBSYSTEM_PADDING, y: TOP_PADDING + idx * (COMPONENT_H + COMPONENT_GAP) };
        ownerCursor[comp.owner] = idx + 1;
      } else {
        position = { x: floatingX, y: 0 };
        floatingX += COMPONENT_W + COMPONENT_GAP;
      }
      nodes.push(
        buildV4Node(
          id,
          'component',
          position,
          { width: COMPONENT_W, height: COMPONENT_H },
          {
            name: typeof comp.name === 'string' ? comp.name : '',
            stereotype: comp.stereotype || DEFAULT_COMPONENT_AGENT_ROLE,
            isComponentHeaderShown: true,
            realizes: [],
            processModelRefs: [],
          },
          parentId,
        ),
      );
    });

    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const stereotypeOf = (id: string): string | undefined => {
      const value = nodeById.get(id)?.data?.stereotype;
      return typeof value === 'string' ? value : undefined;
    };
    const nameOf = (id: string): string => String(nodeById.get(id)?.data?.name ?? '');
    // A node's absolute position (children of a subsystem are stored relative to it).
    const absolute = (id: string): { x: number; y: number } => {
      const node = nodeById.get(id);
      if (!node) return { x: 0, y: 0 };
      const parent = node.parentId ? absolute(node.parentId) : { x: 0, y: 0 };
      return { x: parent.x + node.position.x, y: parent.y + node.position.y };
    };

    // 3. Interfaces, each placed below the component that provides (else requires) it, with its ownership links.
    const interfaceIds = new Map<string, string>();
    const interfaceCountByOwner = new Map<string | undefined, number>();
    const requireOwnerId = (ref: string) => {
      const id = idMap[ref];
      if (!id || !nodeById.has(id)) throw new Error(`Unknown component '${ref}' in interface ownership.`);
      return id;
    };
    const ownershipEdge = (
      type: 'ComponentProvidedInterface' | 'ComponentRequiredInterface',
      source: string,
      target: string,
    ) =>
      buildV4Edge(
        generateUniqueId('cinterfacerel'),
        type,
        source,
        target,
        { source: 'bottom', target: 'top' },
        {
          name: '',
          label: '',
        },
      );
    for (const iface of interfaces) {
      if (interfaceIds.has(iface.id) || idMap[iface.id]) {
        throw new Error(`Duplicate Component interface id '${iface.id}'.`);
      }
      const providers = (iface.providedBy ?? []).map(requireOwnerId);
      const users = (iface.requiredBy ?? []).map(requireOwnerId);
      const anchor = providers[0] ?? users[0];
      const anchorNode = anchor ? nodeById.get(anchor) : undefined;
      const anchorPos = anchor ? absolute(anchor) : { x: floatingX, y: 0 };
      const index = interfaceCountByOwner.get(anchor) ?? 0;
      interfaceCountByOwner.set(anchor, index + 1);
      const id = generateUniqueId('cinterface');
      interfaceIds.set(iface.id, id);
      const node = buildV4Node(
        id,
        'componentInterface',
        { x: anchorPos.x + 20, y: anchorPos.y + (anchorNode?.height ?? 0) + 35 + index * 35 },
        { width: 20, height: 20 },
        { name: typeof iface.name === 'string' ? iface.name : '' },
      );
      nodes.push(node);
      nodeById.set(id, node);
      for (const provider of new Set(providers)) edges.push(ownershipEdge('ComponentProvidedInterface', provider, id));
      for (const user of new Set(users)) edges.push(ownershipEdge('ComponentRequiredInterface', user, id));
    }

    // 4. Dependencies, checked against the agentic profile's role rules.
    deps.forEach((dep) => {
      const source = idMap[String(dep.source)];
      const target = idMap[String(dep.target)];
      if (!source || !target) return;
      const distinct = source !== target;
      const stereotype = agentDependencyStereotype(
        dep.stereotype,
        stereotypeOf(source),
        stereotypeOf(target),
        distinct,
      );
      const kind = getComponentEdgeKind(stereotype);
      if (
        !isValidComponentRoleEdge(
          kind,
          getComponentAgentRole(stereotypeOf(source)),
          getComponentAgentRole(stereotypeOf(target)),
          distinct,
        )
      ) {
        throw new Error(
          `A ${kind?.toUpperCase()} dependency cannot connect the roles of '${nameOf(source)}' and '${nameOf(target)}'.`,
        );
      }
      if (kind === 'collaborates') {
        // One collaboration per unordered pair, as in the BPMN derivation's EdgeDedup.
        const existing = edges.find(
          (edge) =>
            edge.type === 'ComponentDependency' &&
            getComponentEdgeKind((edge.data as { stereotype?: string }).stereotype) === 'collaborates' &&
            ((edge.source === source && edge.target === target) || (edge.source === target && edge.target === source)),
        );
        if (existing) {
          if (existing.source === target) existing.data = { ...existing.data, collaborationDirection: 'reciprocal' };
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
      edges.push(
        buildV4Edge(
          generateUniqueId('cdep'),
          'ComponentDependency',
          source,
          target,
          { source: 'right', target: 'left' },
          {
            name: '',
            label: '',
            ...(stereotype ? { stereotype } : {}),
            ...(required && provided ? { interfaceBinding: { required, provided } } : {}),
            ...(kind === 'collaborates' && dep.collaborationDirection !== undefined
              ? { collaborationDirection: dep.collaborationDirection }
              : {}),
          },
        ),
      );
    });

    centerNodesOnOrigin(model);
    return model;
  }
}
