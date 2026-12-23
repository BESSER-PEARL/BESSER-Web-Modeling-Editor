/**
 * Pure decisions behind creating an edge by drag (`useConnect`) and moving an
 * end of one (`useReconnect`, `useFloatingEndpointDrag`): which handle a drop
 * on a node body lands on, the edge type, BPMN flows across pools, object
 * link associations and why a connection is refused.
 */
import {
  chooseFacingSidesForRects,
  getSideHandles,
  sidePoint,
  type LayoutPoint,
  type LayoutRect,
} from "@/utils/autoLayoutHandles"
import type { Edge } from "@xyflow/react"
import {
  getAllowedBpmnFlowEdgeTypes,
  getDefaultEdgeType,
  resolveAgentEdgeType,
  resolveBpmnEdgeType,
  resolveCommentEdgeType,
  resolveInterfaceEdgeType,
  resolveNNEdgeType,
} from "@/utils/edgeUtils"
import { canConnectEndpoints, isEnumerationClassNode } from "@/utils/bpmnConstraints"
import { defaultFlagAfterSourceChange } from "@/utils/bpmnDefaultFlow"
import { multiplicitiesAsDrawn, relationDrawnFrom } from "@/utils/multiplicity"
import { diagramBridge, type IAssociationInfo } from "@/services/diagramBridge"
import type { DiagramEdgeType, UMLDiagramType } from "@/typings"

interface MinimalNode {
  id: string
  type?: string
  parentId?: string
  data?: object | null
}

interface MinimalEdge {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

/** A drop this close to a node's border aims at that border's handle. */
export const BORDER_MARGIN = 12

export const isInteriorPoint = (
  point: LayoutPoint,
  rect: LayoutRect,
  margin = BORDER_MARGIN
) =>
  point.x > rect.x + margin &&
  point.x < rect.x + rect.width - margin &&
  point.y > rect.y + margin &&
  point.y < rect.y + rect.height - margin

/**
 * Target handle for a connection dropped inside a node's body: the side
 * facing the source, and on it the handle nearest the source that no other
 * edge end uses yet (so two edges from different nodes don't share a port).
 */
export const pickBodyDropHandle = ({
  nodeId,
  nodeType,
  rect,
  sourceRect,
  edges,
  centreOnly = false,
}: {
  nodeId: string
  nodeType?: string
  rect: LayoutRect
  sourceRect: LayoutRect
  edges: readonly MinimalEdge[]
  centreOnly?: boolean
}): string => {
  const { targetSide } = chooseFacingSidesForRects(sourceRect, rect)
  const all = getSideHandles(nodeType, targetSide)
  const handles = centreOnly ? all.filter((h) => h.id === targetSide) : all
  const candidates = handles.length > 0 ? handles : [{ id: targetSide, fraction: 0.5 }]
  const used = new Set<string>()
  for (const e of edges) {
    if (e.target === nodeId && e.targetHandle) used.add(e.targetHandle)
    if (e.source === nodeId && e.sourceHandle) used.add(e.sourceHandle)
  }
  const sourceCentre = {
    x: sourceRect.x + sourceRect.width / 2,
    y: sourceRect.y + sourceRect.height / 2,
  }
  const horizontalSide = targetSide === "top" || targetSide === "bottom"
  const offset = (fraction: number) => {
    const p = sidePoint(rect, targetSide, fraction)
    return horizontalSide
      ? Math.abs(p.x - sourceCentre.x)
      : Math.abs(p.y - sourceCentre.y)
  }
  const free = candidates.filter((h) => !used.has(h.id))
  const pool = free.length > 0 ? free : candidates
  return pool.reduce((best, h) =>
    offset(h.fraction) < offset(best.fraction) ? h : best
  ).id
}

/** The BPMN pool a node sits in (through lanes / sub-processes), if any. */
export const owningPoolId = (
  nodeId: string | null | undefined,
  nodes: readonly MinimalNode[]
): string | undefined => {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let current = nodeId ? byId.get(nodeId) : undefined
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.type === "bpmnPool") return current.id
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return undefined
}

const crossesPools = (
  nodes: readonly MinimalNode[],
  source: string | null | undefined,
  target: string | null | undefined
) => {
  const sourcePool = owningPoolId(source, nodes)
  const targetPool = owningPoolId(target, nodes)
  return !!sourcePool && !!targetPool && sourcePool !== targetPool
}

/**
 * Sequence flows stay inside one pool: across pools the flow becomes a
 * message flow, or is refused (`null`) when the pair can't exchange messages
 * (e.g. a gateway). A message flow is refused inside one pool.
 */
export const resolveCrossPoolFlowType = <T extends string>(
  resolvedType: T,
  nodes: readonly MinimalNode[],
  source: string,
  target: string
): T | "BPMNMessageFlow" | null => {
  if (resolvedType === "BPMNMessageFlow" && !crossesPools(nodes, source, target)) return null
  if (resolvedType !== "BPMNSequenceFlow") return resolvedType
  if (!crossesPools(nodes, source, target)) return resolvedType
  const sourceType = nodes.find((n) => n.id === source)?.type
  const targetType = nodes.find((n) => n.id === target)?.type
  return getAllowedBpmnFlowEdgeTypes(sourceType, targetType).includes("BPMNMessageFlow")
    ? "BPMNMessageFlow"
    : null
}

/** BPMN pair that can only be joined by a sequence flow, but sits in two pools. */
export const isRefusedCrossPoolFlow = (
  nodes: readonly MinimalNode[],
  source: string | null | undefined,
  target: string | null | undefined
): boolean => {
  if (!source || !target || !crossesPools(nodes, source, target)) return false
  const sourceType = nodes.find((n) => n.id === source)?.type
  const targetType = nodes.find((n) => n.id === target)?.type
  const allowed = getAllowedBpmnFlowEdgeTypes(sourceType, targetType)
  return allowed.length === 1 && allowed[0] === "BPMNSequenceFlow"
}

/**
 * BPMN pair only a message flow could join (a pool and a task inside it),
 * but not across two pools: `resolveCrossPoolFlowType` drops it, so
 * the drag must already show it as refused.
 */
export const isRefusedSamePoolMessageFlow = (
  nodes: readonly MinimalNode[],
  source: string | null | undefined,
  target: string | null | undefined
): boolean => {
  if (!source || !target || crossesPools(nodes, source, target)) return false
  const sourceType = nodes.find((n) => n.id === source)?.type
  const targetType = nodes.find((n) => n.id === target)?.type
  if (!sourceType?.startsWith("bpmn") || !targetType?.startsWith("bpmn")) return false
  const allowed = getAllowedBpmnFlowEdgeTypes(sourceType, targetType)
  return allowed.includes("BPMNMessageFlow") && !allowed.includes("BPMNSequenceFlow")
}

const classIdOf = (node: MinimalNode | undefined): string | undefined => {
  const raw = (node?.data as { classId?: unknown } | null | undefined)?.classId
  return typeof raw === "string" && raw ? raw : undefined
}

/**
 * Edge-type predicate. When the user drops a connection
 * between an OCL constraint node and any other node, auto-pick
 * `ClassOCLLink` (only meaningful for that endpoint pair). Otherwise
 * fall back to the diagram default. Mirrors v3's
 * `ClassOCLConstraint.supportedRelationships = [ClassOCLLink]`.
 */
const resolveClassEdgeType = (
  sourceType: string | undefined,
  targetType: string | undefined,
  defaultType: DiagramEdgeType
): DiagramEdgeType => {
  const isOcl = (t?: string) => t === "ClassOCLConstraint"
  const isClassEnd = (t?: string) =>
    t === "class" || t === "Enumeration" || t === "AbstractClass"
  const sourceIsOcl = isOcl(sourceType)
  const targetIsOcl = isOcl(targetType)
  // Only flip to ClassOCLLink when exactly one endpoint is OCL and the
  // other endpoint is a class. OCL→OCL and OCL→non-class connections
  // would otherwise silently flip and produce semantically meaningless
  // links (finding #3).
  if (sourceIsOcl !== targetIsOcl) {
    const otherType = sourceIsOcl ? targetType : sourceType
    if (isClassEnd(otherType)) return "ClassOCLLink"
  }
  return defaultType
}

/**
 * Type of a new edge between two node types. Comments sit in every diagram's
 * palette, so their dashed link comes before the rules of the diagram.
 */
export const resolveConnectionType = (
  diagramType: UMLDiagramType,
  sourceType: string | undefined,
  targetType: string | undefined
): DiagramEdgeType => {
  const fallback = getDefaultEdgeType(diagramType)
  const comment = resolveCommentEdgeType(sourceType, targetType)
  if (comment) return comment
  switch (diagramType) {
    case "ClassDiagram":
      return resolveClassEdgeType(sourceType, targetType, fallback)
    case "NNDiagram":
      return resolveNNEdgeType(sourceType, targetType, fallback)
    case "AgentDiagram":
      return resolveAgentEdgeType(sourceType, targetType, fallback)
    case "BPMNDiagram":
      return resolveBpmnEdgeType(sourceType, targetType, fallback)
    case "ComponentDiagram":
    case "DeploymentDiagram":
      return resolveInterfaceEdgeType(sourceType, targetType, fallback)
    default:
      return fallback
  }
}

/** Whether a new edge may join two nodes, in either editor gesture. */
export const isConnectionAllowed = (
  nodes: readonly MinimalNode[],
  edges: readonly MinimalEdge[],
  source: string | null | undefined,
  target: string | null | undefined
): boolean =>
  canConnectEndpoints(nodes, source, target, undefined, edges) &&
  !isRefusedCrossPoolFlow(nodes, source, target) &&
  !isRefusedSamePoolMessageFlow(nodes, source, target)

export const LINK_EDGE_TYPES: ReadonlySet<string | undefined> = new Set([
  "ObjectLink",
  "UserModelLink",
])

/** Associations that join the classes of two instances. */
const linkAssociations = (
  sourceNode: MinimalNode | undefined,
  targetNode: MinimalNode | undefined
): IAssociationInfo[] => {
  const sourceClassId = classIdOf(sourceNode)
  const targetClassId = classIdOf(targetNode)
  if (!sourceClassId || !targetClassId) return []
  try {
    return diagramBridge.getAvailableAssociations(
      sourceClassId,
      targetClassId,
      sourceNode?.type === "UserModelName" && targetNode?.type === "UserModelName"
    )
  } catch {
    return []
  }
}

/** Association data of a link, named like the link panel names it. */
const associationData = (
  association: IAssociationInfo,
  sourceNode: MinimalNode | undefined,
  targetNode: MinimalNode | undefined
): { associationId: string; name: string } => {
  const nameOf = (n: MinimalNode | undefined) =>
    ((n?.data as { name?: string } | undefined)?.name || "Object")
  return {
    associationId: association.id,
    name: diagramBridge.getRelationshipDisplayName(
      association,
      nameOf(sourceNode),
      nameOf(targetNode)
    ),
  }
}

/**
 * Initial data for a new object / user-model link: when exactly one
 * association joins the two instances' classes it is preselected.
 */
export const preselectLinkAssociation = (
  sourceNode: MinimalNode | undefined,
  targetNode: MinimalNode | undefined
): { associationId: string; name: string } | undefined => {
  const associations = linkAssociations(sourceNode, targetNode)
  return associations.length === 1
    ? associationData(associations[0], sourceNode, targetNode)
    : undefined
}

/**
 * Data of an existing edge whose end moves to another node, or why it can't.
 * The edge keeps its type, so it is refused where a new edge would get another
 * type - unless its old ends had that type too (a composition between classes,
 * whose default is an association). Bends are dropped with the old route.
 */
export const planReconnect = (
  diagramType: UMLDiagramType,
  nodes: readonly MinimalNode[],
  edges: readonly (MinimalEdge & { id: string })[],
  edge: Edge,
  source: string,
  target: string
): { data: Record<string, unknown> } | { refused: RefusalReason } => {
  const data: Record<string, unknown> = { ...edge.data, points: [] }
  if (source === edge.source && target === edge.target) return { data }

  const others = edges.filter((e) => e.id !== edge.id)
  if (!isConnectionAllowed(nodes, others, source, target)) {
    return { refused: refusalReason(nodes, source, target) }
  }
  const nodeOf = (id: string) => nodes.find((n) => n.id === id)
  const newTypeBetween = (from: string, to: string) =>
    resolveCrossPoolFlowType(
      resolveConnectionType(diagramType, nodeOf(from)?.type, nodeOf(to)?.type),
      nodes,
      from,
      to
    )
  const type = newTypeBetween(source, target)
  if (type !== edge.type && type !== newTypeBetween(edge.source, edge.target)) {
    return {
      refused:
        edge.type === "BPMNMessageFlow" && !crossesPools(nodes, source, target)
          ? "bpmnMessageSamePool"
          : "edgeTypeMismatch",
    }
  }

  // A default flow moved onto a source that cannot carry one loses the flag.
  if (data.isDefault && !defaultFlagAfterSourceChange(edge, nodeOf(source))) {
    data.isDefault = false
  }
  // A relation still as drawn starts over between its new ends: moved back
  // onto its own class, the 1 becomes 0..1.
  const drawnFrom = relationDrawnFrom(edge)
  if (drawnFrom) {
    Object.assign(data, multiplicitiesAsDrawn({ type: edge.type, source, target }, others, drawnFrom))
  }
  if (LINK_EDGE_TYPES.has(edge.type)) {
    const fitting = linkAssociations(nodeOf(source), nodeOf(target))
    if (!fitting.some((a) => a.id === data.associationId)) {
      if (data.associationId) {
        delete data.associationId
        delete data.name
      }
      if (fitting.length === 1) {
        Object.assign(data, associationData(fitting[0], nodeOf(source), nodeOf(target)))
      }
    }
  }
  return { data }
}

export type RefusalReason =
  | "enumeration"
  | "objectNoAssociation"
  | "nnEndpoint"
  | "nnConfigurationTaken"
  | "bpmnCrossPool"
  | "bpmnIllegalFlow"
  | "bpmnMessageSamePool"
  | "stateCodeBlock"
  | "stateFinalOutgoing"
  | "stateInitialIncoming"
  | "edgeTypeMismatch"
  | "generic"

const isNNSpecial = (t?: string) =>
  t === "TrainingDataset" ||
  t === "TestDataset" ||
  t === "Configuration" ||
  t === "NNContainer"

/** Why a connection the rules vetoed was refused (for the user-facing notice). */
export const refusalReason = (
  nodes: readonly MinimalNode[],
  source: string | null | undefined,
  target: string | null | undefined
): RefusalReason => {
  const sourceNode = nodes.find((n) => n.id === source)
  const targetNode = nodes.find((n) => n.id === target)
  const s = sourceNode?.type
  const t = targetNode?.type
  if (isEnumerationClassNode(sourceNode) || isEnumerationClassNode(targetNode)) {
    return "enumeration"
  }
  if (t === "objectName" || t === "UserModelName") return "objectNoAssociation"
  if (isNNSpecial(s) || isNNSpecial(t)) {
    const configToContainer =
      (s === "Configuration" && t === "NNContainer") ||
      (t === "Configuration" && s === "NNContainer")
    return configToContainer ? "nnConfigurationTaken" : "nnEndpoint"
  }
  if (s?.startsWith("bpmn") && t?.startsWith("bpmn")) {
    if (isRefusedCrossPoolFlow(nodes, source, target)) return "bpmnCrossPool"
    return isRefusedSamePoolMessageFlow(nodes, source, target)
      ? "bpmnMessageSamePool"
      : "bpmnIllegalFlow"
  }
  if (s === "StateCodeBlock" || t === "StateCodeBlock") return "stateCodeBlock"
  if (s === "StateFinalNode") return "stateFinalOutgoing"
  if (t === "StateInitialNode") return "stateInitialIncoming"
  return "generic"
}

export const REFUSAL_MESSAGES: Record<RefusalReason, string> = {
  enumeration:
    "Enumerations can't be connected; use them as attribute types instead.",
  objectNoAssociation:
    "These objects' classes have no association in the class diagram.",
  nnEndpoint:
    "Datasets and configurations connect only to an NN container.",
  nnConfigurationTaken: "This NN container already has a configuration.",
  bpmnCrossPool:
    "Sequence flows can't cross pools, and this element can't send message flows.",
  bpmnIllegalFlow: "BPMN doesn't allow a flow between these elements.",
  bpmnMessageSamePool: "Message flows only connect different pools.",
  stateCodeBlock:
    "Code blocks aren't connected; reference them by name from a state body or a transition.",
  stateFinalOutgoing: "A final state ends the state machine; no transition leaves it.",
  stateInitialIncoming:
    "The initial state only starts the state machine; no transition enters it.",
  edgeTypeMismatch:
    "This connection can't join these elements. Draw a new one between them instead.",
  generic: "These elements can't be connected.",
}
