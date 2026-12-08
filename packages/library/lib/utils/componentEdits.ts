/**
 * Component-diagram edits as one step (develop #315 `component-edits.ts`, v4):
 * a topology edit that breaks an interface binding, or a role change that
 * invalidates a dependency, becomes a request the user confirms (or, for a
 * binding, rebinds); otherwise it applies at once, expanding shorthands.
 * Pure: `planX` returns the next nodes/edges or the request; the caller writes
 * them in one store transaction (one undo step).
 */
import type { Edge, Node } from "@xyflow/react"
import { getComponentEdgeKind } from "./agenticTokens"
import {
  bindingOf,
  bindingOwnership,
  canReconnectComponentEdge,
  componentInterfaceIds,
  duplicatesCollaboration,
  expandComponentShorthand,
  isComponentDependency,
  isComponentInterfaceLink,
  isComponentNode,
  normalizeComponentEdgeData,
  roleChangeConflicts,
  COMPONENT_PROVIDED,
  COMPONENT_REQUIRED,
} from "./componentProfile"
import { v4 as generateUUID } from "uuid"

export type ComponentEdit = {
  /** Nodes to replace (by id). */
  nodes?: Node[]
  /** Edges to add or replace (by id). */
  edges?: Edge[]
  /** Node or edge ids to remove; edges touching a removed node go too. */
  remove?: string[]
}

export type AffectedEdge = { id: string; label: string; alternatives: string[] }

export type ComponentEditRequest = {
  type: "role" | "binding"
  edit: ComponentEdit
  affected: AffectedEdge[]
}

export type ComponentEditPlan =
  | { kind: "apply"; nodes: Node[]; edges: Edge[] }
  | { kind: "request"; request: ComponentEditRequest }
  | { kind: "refused" }

type State = { nodes: Node[]; edges: Edge[] }

const nameOf = (nodes: readonly Node[], id: string) =>
  (nodes.find((n) => n.id === id)?.data?.name as string | undefined) || id

function label(nodes: readonly Node[], edge: Edge): string {
  const kind = getComponentEdgeKind(edge.data?.stereotype as string | undefined)
  const binding = bindingOf(edge)
  const source = nameOf(nodes, edge.source)
  const target = nameOf(nodes, edge.target)
  return binding
    ? `${source} · ${nameOf(nodes, binding.required)} → ${target} · ${nameOf(nodes, binding.provided)} (${kind})`
    : `${source} → ${target} (${kind})`
}

/** The state an edit leads to, before any shorthand expansion. */
function project({ nodes, edges }: State, edit: ComponentEdit): State {
  const remove = new Set(edit.remove ?? [])
  const nodeUpdates = new Map((edit.nodes ?? []).map((n) => [n.id, n]))
  const nextNodes = nodes
    .filter((n) => !remove.has(n.id))
    .map((n) => nodeUpdates.get(n.id) ?? n)
  const nodeIds = new Set(nextNodes.map((n) => n.id))
  const edgeUpdates = new Map((edit.edges ?? []).map((e) => [e.id, e]))
  const nextEdges = edges
    .filter((e) => !remove.has(e.id))
    .map((e) => edgeUpdates.get(e.id) ?? e)
  for (const e of edit.edges ?? []) {
    if (!edges.some((old) => old.id === e.id) && !remove.has(e.id)) nextEdges.push(e)
  }
  return {
    nodes: nextNodes,
    edges: nextEdges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target)),
  }
}

/** Applies an edit, binding shorthands at a provider's second provision. */
function apply(state: State, edit: ComponentEdit): ComponentEditPlan {
  const next = project(state, edit)
  const providers = (edit.edges ?? [])
    .filter((e) => e.type === COMPONENT_PROVIDED)
    .map((e) => e.source)
  const edges = providers.length
    ? expandComponentShorthand(next.nodes, state.edges, next.edges, providers, (agent, iface) => ({
        id: generateUUID(),
        type: COMPONENT_REQUIRED,
        source: agent,
        target: iface,
        sourceHandle: "bottom",
        targetHandle: "top",
        data: { points: [] },
      }))
    : next.edges
  return { kind: "apply", nodes: next.nodes, edges }
}

/** develop `editComponentTopology`: refuse a second collaboration, ask about broken bindings. */
export function planComponentEdit(state: State, edit: ComponentEdit): ComponentEditPlan {
  const next = project(state, edit)
  for (const edge of edit.edges ?? []) {
    if (isComponentDependency(edge) && duplicatesCollaboration(next.edges, edge)) {
      return { kind: "refused" }
    }
  }
  const affected: AffectedEdge[] = []
  for (const edge of state.edges) {
    if (!bindingOf(edge) || !isComponentDependency(edge)) continue
    const after = next.edges.find((e) => e.id === edge.id)
    if (!after) continue
    if (!bindingOwnership(state.nodes, state.edges, edge) || bindingOwnership(next.nodes, next.edges, after))
      continue
    const binding = bindingOf(edge)!
    const required = componentInterfaceIds(next.nodes, next.edges, after.source, "required")
    affected.push({
      id: edge.id,
      label: label(state.nodes, edge),
      alternatives: required.includes(binding.required)
        ? componentInterfaceIds(next.nodes, next.edges, after.target, "provided")
        : [],
    })
  }
  if (affected.length) return { kind: "request", request: { type: "binding", edit, affected } }
  return apply(state, edit)
}

/** develop `deleteComponentElements`: removing elements takes every edge touching them. */
export function planComponentDeletion(state: State, ids: string[]): ComponentEditPlan {
  const remove = new Set(ids)
  let size: number
  do {
    size = remove.size
    for (const edge of state.edges) {
      if (remove.has(edge.source) || remove.has(edge.target)) remove.add(edge.id)
    }
  } while (remove.size > size)
  return planComponentEdit(state, { remove: [...remove] })
}

/** develop `changeComponentStereotype`: a role change that invalidates dependencies asks first. */
export function planComponentStereotype(state: State, id: string, stereotype: string): ComponentEditPlan {
  const node = state.nodes.find((n) => n.id === id)
  if (!node || !isComponentNode(node) || node.data?.stereotype === stereotype) return { kind: "refused" }
  const value = { ...node, data: { ...node.data, stereotype } }
  const conflicts = roleChangeConflicts(state.nodes, state.edges, id, stereotype)
  const edit: ComponentEdit = { nodes: [value], remove: conflicts.map((e) => e.id) }
  if (conflicts.length) {
    return {
      kind: "request",
      request: {
        type: "role",
        edit,
        affected: conflicts.map((e) => ({ id: e.id, label: label(state.nodes, e as Edge), alternatives: [] })),
      },
    }
  }
  return apply(state, edit)
}

/**
 * develop `changeComponentRelationship`: a binding only on KNOWS/USES, a
 * direction only on a collaboration; an interface link must run from a
 * component to an interface.
 */
export function planComponentRelationship(
  state: State,
  id: string,
  changes: {
    type?: string
    source?: string
    target?: string
    sourceHandle?: string | null
    targetHandle?: string | null
    data?: Record<string, unknown>
  }
): ComponentEditPlan {
  const current = state.edges.find((e) => e.id === id)
  if (!current) return { kind: "refused" }
  const type = changes.type ?? current.type
  const edge: Edge = {
    ...current,
    ...(changes.type ? { type: changes.type } : {}),
    ...(changes.source ? { source: changes.source } : {}),
    ...(changes.target ? { target: changes.target } : {}),
    ...(changes.sourceHandle !== undefined ? { sourceHandle: changes.sourceHandle } : {}),
    ...(changes.targetHandle !== undefined ? { targetHandle: changes.targetHandle } : {}),
    data: normalizeComponentEdgeData(type, { ...current.data, ...changes.data }) as Edge["data"],
  }
  if (isComponentInterfaceLink(edge)) {
    const component = state.nodes.find((n) => n.id === edge.source)
    const iface = state.nodes.find((n) => n.id === edge.target)
    if (!isComponentNode(component) || iface?.type !== "componentInterface") return { kind: "refused" }
  }
  return planComponentEdit(state, { edges: [edge] })
}

/**
 * develop `componentReconnections`: undefined for an edge that is not a
 * Component relationship. A bound dependency keeps its ends; a reconnected end
 * must leave a component and reach a component (dependency) or an interface.
 */
export function planComponentReconnection(
  state: State,
  id: string,
  connection: { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }
): ComponentEditPlan | undefined {
  const current = state.edges.find((e) => e.id === id)
  if (!current || !(isComponentDependency(current) || isComponentInterfaceLink(current))) return undefined
  if (!canReconnectComponentEdge(current)) return { kind: "refused" }
  const source = state.nodes.find((n) => n.id === connection.source)
  const target = state.nodes.find((n) => n.id === connection.target)
  if (!isComponentNode(source)) return { kind: "refused" }
  if (isComponentDependency(current) ? !isComponentNode(target) : target?.type !== "componentInterface") {
    return { kind: "refused" }
  }
  const edge: Edge = {
    ...current,
    source: connection.source,
    target: connection.target,
    sourceHandle: connection.sourceHandle ?? current.sourceHandle,
    targetHandle: connection.targetHandle ?? current.targetHandle,
    data: { ...current.data, points: [] },
  }
  return planComponentEdit(state, { edges: [edge] })
}

/** develop `resolveComponentEdit`: rebind where chosen, else remove the connector. */
export function resolveComponentEditRequest(
  state: State,
  request: ComponentEditRequest,
  choices: Record<string, string | null>
): ComponentEditPlan {
  const edges = [...(request.edit.edges ?? [])]
  const remove = new Set(request.edit.remove ?? [])
  if (request.type === "binding") {
    for (const { id, alternatives } of request.affected) {
      const edge = state.edges.find((e) => e.id === id)
      const binding = bindingOf(edge)
      if (!edge || !binding) continue
      // Every connector with alternatives needs a choice: an interface, or null to remove it.
      const provided = alternatives.length ? choices[id] : null
      if (provided === null) {
        remove.add(id)
      } else {
        if (provided === undefined || !alternatives.includes(provided)) return { kind: "refused" }
        edges.push({ ...edge, data: { ...edge.data, interfaceBinding: { ...binding, provided } } })
      }
    }
  }
  return apply(state, { ...request.edit, edges, remove: [...remove] })
}
