/**
 * Component-diagram profile semantics (develop #315, ported to v4 nodes/edges):
 * interface ownership, binding a capability dependency to a required/provided
 * interface pair, and the edits that keep bindings and agent roles consistent.
 *
 * Ownership is an edge from a component (or subsystem) to a `componentInterface`
 * node: `ComponentProvidedInterface` (lollipop) or `ComponentRequiredInterface`
 * (socket). A bound `ComponentDependency` carries `data.interfaceBinding =
 * { required, provided }`, two interface node ids its endpoints own.
 * Pure functions only: callers apply the result to the store.
 */
import {
  CAPABILITY_TOKENS,
  getCollaborationDirection,
  getComponentAgentRole,
  getComponentEdgeKind,
  isValidComponentRoleEdge,
  stereotypeTokens,
  type CollaborationDirection,
  type InterfaceBinding,
} from "./agenticTokens"

type MinimalNode = { id: string; type?: string; data?: Record<string, unknown> }
type MinimalEdge = {
  id: string
  type?: string
  source: string
  target: string
  data?: Record<string, unknown>
}

export const COMPONENT_DEPENDENCY = "ComponentDependency"
export const COMPONENT_PROVIDED = "ComponentProvidedInterface"
export const COMPONENT_REQUIRED = "ComponentRequiredInterface"
const INTERFACE_NODE = "componentInterface"

const stereotypeOf = (x?: { data?: Record<string, unknown> }) =>
  typeof x?.data?.stereotype === "string" ? (x.data.stereotype as string) : undefined

export const bindingOf = (edge?: MinimalEdge): InterfaceBinding | undefined => {
  const b = edge?.data?.interfaceBinding as InterfaceBinding | undefined
  return b && typeof b.required === "string" && typeof b.provided === "string" ? b : undefined
}

export const isComponentNode = (node?: MinimalNode): boolean =>
  node?.type === "component" || node?.type === "componentSubsystem"

/** Required links render as quarter / three-quarter sockets too. */
export const isRequiredLink = (edge?: MinimalEdge): boolean =>
  !!edge?.type?.startsWith("ComponentRequired")

export const isComponentInterfaceLink = (edge?: MinimalEdge): boolean =>
  edge?.type === COMPONENT_PROVIDED || isRequiredLink(edge)

export const isComponentDependency = (edge?: MinimalEdge): boolean =>
  edge?.type === COMPONENT_DEPENDENCY

/** KNOWS / USES dependencies reach a capability and may be bound to interfaces. */
export const isCapabilityDependency = (edge?: MinimalEdge): boolean => {
  const kind = getComponentEdgeKind(stereotypeOf(edge))
  return kind === "knows" || kind === "uses"
}

const linkMatches = (edge: MinimalEdge, kind: "provided" | "required") =>
  kind === "provided" ? edge.type === COMPONENT_PROVIDED : isRequiredLink(edge)

/** Ownership links of one kind from `componentId` to an interface node. */
export function componentInterfaceLinks(
  nodes: readonly MinimalNode[],
  edges: readonly MinimalEdge[],
  componentId: string,
  kind: "provided" | "required"
): MinimalEdge[] {
  const interfaces = new Set(nodes.filter((n) => n.type === INTERFACE_NODE).map((n) => n.id))
  return edges.filter(
    (edge) => linkMatches(edge, kind) && edge.source === componentId && interfaces.has(edge.target)
  )
}

export function componentInterfaceIds(
  nodes: readonly MinimalNode[],
  edges: readonly MinimalEdge[],
  componentId: string,
  kind: "provided" | "required"
): string[] {
  return [...new Set(componentInterfaceLinks(nodes, edges, componentId, kind).map((e) => e.target))]
}

/** The two ownership links a bound capability dependency rests on, or undefined. */
export function bindingOwnership(
  nodes: readonly MinimalNode[],
  edges: readonly MinimalEdge[],
  edge: MinimalEdge
): { required: MinimalEdge; provided: MinimalEdge } | undefined {
  const binding = bindingOf(edge)
  if (!binding || !isCapabilityDependency(edge)) return undefined
  const required = componentInterfaceLinks(nodes, edges, edge.source, "required").find(
    (l) => l.target === binding.required
  )
  const provided = componentInterfaceLinks(nodes, edges, edge.target, "provided").find(
    (l) => l.target === binding.provided
  )
  return required && provided ? { required, provided } : undefined
}

/**
 * The socket a connection starts or ends at: the one required link that meets
 * `interfaceId` at `handle` (develop starts a binding from a socket's port).
 */
export function componentSocketAt(
  edges: readonly (MinimalEdge & { targetHandle?: string | null })[],
  interfaceId: string,
  handle?: string | null
): string | undefined {
  if (!handle) return undefined
  const sockets = edges.filter((e) => isRequiredLink(e) && e.target === interfaceId && e.targetHandle === handle)
  return sockets.length === 1 ? sockets[0].id : undefined
}

/**
 * A drag from a required interface (socket) to a provided one (lollipop):
 * the dependency between the one agent requiring it and the one non-agent
 * providing it, bound to the pair. `socketOrInterface` is the interface node,
 * or one required link (a socket) to pick that agent when several share the
 * interface. Undefined when either side is ambiguous.
 */
export function componentBindingFromInterfaces(
  nodes: readonly MinimalNode[],
  edges: readonly MinimalEdge[],
  socketOrInterface: string,
  providedId: string
):
  | { source: string; target: string; stereotype: "knows" | "uses"; interfaceBinding: InterfaceBinding }
  | undefined {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const socket = edges.find((e) => e.id === socketOrInterface && isRequiredLink(e))
  const requiredId = socket?.target ?? socketOrInterface
  const agents = new Set(
    edges
      .filter((e) => isRequiredLink(e) && e.target === requiredId && (!socket || socket.id === e.id))
      .map((e) => e.source)
      .filter((id) => {
        const node = byId.get(id)
        return node?.type === "component" && !!getComponentAgentRole(stereotypeOf(node))
      })
  )
  const providers = new Set(
    edges
      .filter((e) => e.type === COMPONENT_PROVIDED && e.target === providedId)
      .map((e) => e.source)
      .filter((id) => {
        const node = byId.get(id)
        return (
          node?.type === "componentSubsystem" ||
          (node?.type === "component" && !getComponentAgentRole(stereotypeOf(node)))
        )
      })
  )
  if (agents.size !== 1 || providers.size !== 1) return undefined
  const [source] = agents
  const [target] = providers
  const provider = byId.get(target)
  const capabilities: readonly string[] = CAPABILITY_TOKENS
  const skill =
    provider?.type === "component" &&
    stereotypeTokens(stereotypeOf(provider)).find((t) => capabilities.includes(t)) === "skill"
  return {
    source,
    target,
    stereotype: skill ? "knows" : "uses",
    interfaceBinding: { required: requiredId, provided: providedId },
  }
}

/**
 * Develop's shorthand expansion: when a provider that had exactly one
 * provided interface gains a second, every unbound capability dependency to
 * it is bound to the original interface (adding the agent's required link to
 * it when missing), so it keeps pointing at the same provision.
 */
export function expandComponentShorthand<E extends MinimalEdge>(
  nodes: readonly MinimalNode[],
  before: readonly E[],
  after: readonly E[],
  providers: Iterable<string>,
  makeRequiredLink: (agentId: string, interfaceId: string) => E
): E[] {
  const next = [...after]
  for (const provider of new Set(providers)) {
    const previous = componentInterfaceIds(nodes, before, provider, "provided")
    const current = componentInterfaceIds(nodes, next, provider, "provided")
    if (previous.length !== 1 || current.length < 2 || !current.includes(previous[0])) continue
    const provided = previous[0]
    for (let i = 0; i < next.length; i++) {
      const edge = next[i]
      if (
        !isComponentDependency(edge) ||
        edge.target !== provider ||
        edge.data?.interfaceBinding !== undefined ||
        !isCapabilityDependency(edge)
      )
        continue
      if (!componentInterfaceIds(nodes, next, edge.source, "required").includes(provided)) {
        next.push(makeRequiredLink(edge.source, provided))
      }
      next[i] = { ...edge, data: { ...edge.data, interfaceBinding: { required: provided, provided } } }
    }
  }
  return next
}

/** Dependencies a component's role change would make invalid (develop's role prompt lists them). */
export function roleChangeConflicts(
  nodes: readonly MinimalNode[],
  edges: readonly MinimalEdge[],
  nodeId: string,
  stereotype: string
): MinimalEdge[] {
  const node = nodes.find((n) => n.id === nodeId)
  if (!isComponentNode(node)) return []
  const role = getComponentAgentRole(stereotype)
  if (role === getComponentAgentRole(stereotypeOf(node))) return []
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const previousRole = (id: string) => getComponentAgentRole(stereotypeOf(byId.get(id)))
  const proposedRole = (id: string) => (id === nodeId ? role : previousRole(id))
  return edges.filter((edge) => {
    if (!isComponentDependency(edge) || (edge.source !== nodeId && edge.target !== nodeId)) return false
    const kind = getComponentEdgeKind(stereotypeOf(edge))
    const distinct = edge.source !== edge.target
    return (
      isValidComponentRoleEdge(kind, previousRole(edge.source), previousRole(edge.target), distinct) &&
      !isValidComponentRoleEdge(kind, proposedRole(edge.source), proposedRole(edge.target), distinct)
    )
  })
}

/**
 * A dependency's data after an inspector change: a binding only on KNOWS/USES,
 * a direction only on a collaboration. Interface links carry neither.
 */
export function normalizeComponentEdgeData(
  type: string | undefined,
  data: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...data }
  const edge = { id: "", source: "", target: "", type, data: next }
  if (type !== COMPONENT_DEPENDENCY || !isCapabilityDependency(edge)) delete next.interfaceBinding
  if (type !== COMPONENT_DEPENDENCY || getComponentEdgeKind(stereotypeOf(edge)) !== "collaborates")
    delete next.collaborationDirection
  if (type !== COMPONENT_DEPENDENCY) delete next.stereotype
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key]
  return next
}

/** A second collaboration between the same two components (either way) is refused. */
export function duplicatesCollaboration(edges: readonly MinimalEdge[], edge: MinimalEdge): boolean {
  if (getComponentEdgeKind(stereotypeOf(edge)) !== "collaborates") return false
  if (edge.source === edge.target) return true
  return edges.some(
    (other) =>
      other.id !== edge.id &&
      isComponentDependency(other) &&
      getComponentEdgeKind(stereotypeOf(other)) === "collaborates" &&
      ((other.source === edge.source && other.target === edge.target) ||
        (other.source === edge.target && other.target === edge.source))
  )
}

/** Reversing a dependency turns SUPERVISES into SUBMITS and back; other kinds keep their token. */
export function flippedDependencyStereotype(stereotype?: string): string | undefined {
  const kind = getComponentEdgeKind(stereotype)
  const flipped = kind === "supervises" ? "submits" : kind === "submits" ? "supervises" : undefined
  return flipped && stereotype
    ? stereotype.replace(
        /(^|[,\s])([«»"']*)(supervises|submits)([«»"']*)(?=[,\s]|$)/i,
        `$1$2${flipped}$4`
      )
    : stereotype
}

/** Whether the inspector offers to reverse this dependency (not a capability or a reciprocal collaboration). */
export function canFlipDependency(edge: MinimalEdge): boolean {
  if (!isComponentDependency(edge)) return true
  const direction = getCollaborationDirection({
    stereotype: stereotypeOf(edge),
    collaborationDirection: edge.data?.collaborationDirection as CollaborationDirection | undefined,
  })
  return !isCapabilityDependency(edge) && direction !== "reciprocal"
}

/** A bound dependency keeps its endpoints: reconnecting would break the binding. */
export const canReconnectComponentEdge = (edge?: MinimalEdge): boolean =>
  !isComponentDependency(edge) || !bindingOf(edge)

/**
 * Pasted bound dependencies point at the pasted interfaces; one whose
 * interfaces or ownership links were not copied is dropped.
 */
export function remapComponentBindings<N extends MinimalNode, E extends MinimalEdge>(
  nodes: readonly N[],
  edges: readonly E[],
  nodeIdMap: ReadonlyMap<string, string>
): E[] {
  const remapped = edges.flatMap((edge): E[] => {
    const binding = bindingOf(edge)
    if (!isComponentDependency(edge) || !binding) return [edge]
    const required = nodeIdMap.get(binding.required)
    const provided = nodeIdMap.get(binding.provided)
    if (!required || !provided) return []
    return [{ ...edge, data: { ...edge.data, interfaceBinding: { required, provided } } }]
  })
  return remapped.filter(
    (edge) => !isComponentDependency(edge) || !bindingOf(edge) || bindingOwnership(nodes, remapped, edge)
  )
}
