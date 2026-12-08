import {
  type Edge,
  type Node,
  Connection,
  useReactFlow,
  OnConnectEnd,
  OnConnectStart,
  OnConnectStartParams,
  OnEdgesDelete,
  IsValidConnection,
} from "@xyflow/react"
import { componentBindingFromInterfaces, componentSocketAt } from "@/utils/componentProfile"
import { useComponentEdits } from "./useComponentEdits"
import { useCallback, useEffect, useRef } from "react"
import {
  applyOclContextAutofill,
  findClosestHandle,
  generateUUID,
  getDefaultEdgeType,
  getInitialEdgeData,
  orientEdgeEndpoints,
  resolveAgentEdgeType,
  resolveBpmnEdgeType,
  resolveCommentEdgeType,
  resolveInterfaceEdgeType,
  resolveNNEdgeType,
} from "@/utils"
import { canConnectEndpoints } from "@/utils/bpmnConstraints"
import { DiagramEdgeType } from "@/typings"
import { DiagramNodeTypeRecord } from "@/nodes"
import { useDiagramStore, useMetadataStore } from "@/store/context"
import { useShallow } from "zustand/shallow"
import { FLOATING_PORT_DIAGRAMS } from "@/utils/floatingEdges"
import { facingHandleIds } from "@/utils/edgePorts"
import { NO_PORT_NODE_TYPES } from "@/utils/nodeShapes"
import { setConnectStart } from "@/edges/FloatingConnectionLine"
import {
  isInteriorPoint,
  isRefusedCrossPoolFlow,
  isRefusedSamePoolMessageFlow,
  pickBodyDropHandle,
  preselectLinkAssociation,
  refusalReason,
  resolveCrossPoolFlowType,
  REFUSAL_MESSAGES,
} from "@/edges/connectRules"
import {
  clearConnectionNotice,
  markInvalidTarget,
  showConnectionNotice,
} from "@/edges/connectionNotice"
import { useTranslation } from "@/i18n"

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
 * Thin React Flow adapter over the pure
 * `canConnectEndpoints` predicate (in `@/utils/bpmnConstraints`).
 * Keeping the rule in a zero-dependency file lets the regression test
 * import it without dragging React Flow / zustand into the test
 * graph. `edges` feeds the topology-aware rules (NN Configuration
 * singleton in `services/connectionRules/nnDiagramRules`).
 */
const isConnectionAllowed = (
  nodes: Node[],
  edges: Edge[],
  source: string | null | undefined,
  target: string | null | undefined
): boolean =>
  canConnectEndpoints(nodes, source, target, (n) => n.id, edges) &&
  !isRefusedCrossPoolFlow(nodes, source, target) &&
  !isRefusedSamePoolMessageFlow(nodes, source, target)

const LINK_EDGE_TYPES = new Set(["ObjectLink", "UserModelLink"])

/**
 * Last adjustments to a new edge: BPMN sequence flows across pools become
 * message flows (null = refused) and object / user-model links preselect
 * their only possible association.
 */
export const finalizeNewEdge = (
  nodes: Node[],
  type: DiagramEdgeType,
  source: string,
  target: string,
  edges: Edge[] = [],
  handles: { sourceHandle?: string | null; targetHandle?: string | null } = {}
): {
  type: DiagramEdgeType
  data?: Record<string, unknown>
  /** Endpoints that replace the dragged ones (a socket-to-lollipop binding). */
  endpoints?: { source: string; target: string }
} | null => {
  const sourceNode = nodes.find((n) => n.id === source)
  const targetNode = nodes.find((n) => n.id === target)
  if (
    sourceNode?.type === "componentInterface" &&
    targetNode?.type === "componentInterface"
  ) {
    // Socket to lollipop: the bound dependency between their owners. The
    // socket at the dragged port picks the agent when an interface is shared.
    const fromSocket = componentSocketAt(edges, source, handles.sourceHandle) ?? source
    const toSocket = componentSocketAt(edges, target, handles.targetHandle) ?? target
    const binding =
      componentBindingFromInterfaces(nodes, edges, fromSocket, target) ??
      componentBindingFromInterfaces(nodes, edges, toSocket, source)
    if (!binding) return null
    return {
      type: "ComponentDependency",
      data: {
        ...getInitialEdgeData("ComponentDependency"),
        stereotype: binding.stereotype,
        interfaceBinding: binding.interfaceBinding,
      },
      endpoints: { source: binding.source, target: binding.target },
    }
  }
  const flowType = resolveCrossPoolFlowType(type, nodes, source, target)
  if (flowType === null) return null
  const data = getInitialEdgeData(flowType)
  if (LINK_EDGE_TYPES.has(flowType)) {
    const association = preselectLinkAssociation(
      nodes.find((n) => n.id === source),
      nodes.find((n) => n.id === target)
    )
    if (association) return { type: flowType, data: { ...data, ...association } }
  }
  return { type: flowType, ...(data ? { data } : {}) }
}

export const useConnect = () => {
  const connectionStartParams = useRef<OnConnectStartParams | null>(null)
  /** Whether the pointer left the source node during the current drag. */
  const leftSourceRef = useRef(false)
  const stopTrackingRef = useRef<(() => void) | null>(null)
  const { screenToFlowPosition, getIntersectingNodes, getInternalNode } =
    useReactFlow()
  const { setEdges, addEdge, edges, nodes, setNodes } = useDiagramStore(
    useShallow((state) => ({
      setEdges: state.setEdges,
      addEdge: state.addEdge,
      edges: state.edges,
      nodes: state.nodes,
      setNodes: state.setNodes,
    }))
  )

  const diagramType = useMetadataStore(useShallow((state) => state.diagramType))
  const { t } = useTranslation()

  /** Tells the user why the connection they just dropped was refused. */
  const noticeRefusal = useCallback(
    (
      event: MouseEvent | TouchEvent,
      source: string | null | undefined,
      target: string | null | undefined
    ) => {
      const reason = refusalReason(nodes, source, target)
      const point = "changedTouches" in event ? event.changedTouches[0] : event
      showConnectionNotice(
        t(`connection.refused.${reason}`, REFUSAL_MESSAGES[reason]),
        { x: point.clientX, y: point.clientY },
        event.target
      )
    },
    [nodes, t]
  )

  const defaultEdgeType = getDefaultEdgeType(diagramType)
  const floatingPorts = FLOATING_PORT_DIAGRAMS.has(diagramType)
  const componentEdits = useComponentEdits()

  /** Absolute rect of a rendered node. */
  const rectOf = useCallback(
    (id: string) => {
      const n = getInternalNode(id)
      if (!n) return undefined
      return {
        x: n.internals.positionAbsolute.x,
        y: n.internals.positionAbsolute.y,
        width: n.measured.width ?? n.width ?? 0,
        height: n.measured.height ?? n.height ?? 0,
      }
    },
    [getInternalNode]
  )

  /**
   * Continuous ports: the stored handle ids are the facing sides (valid ids
   * every node renders); where the ends attach is computed at render time.
   */
  const facingHandles = useCallback(
    (sourceId: string, targetId: string) => {
      const s = rectOf(sourceId)
      const t = rectOf(targetId)
      if (!s || !t) return { sourceHandle: "right", targetHandle: "left" }
      return sourceId === targetId
        ? facingHandleIds(s, s)
        : facingHandleIds(s, t)
    },
    [rectOf]
  )

  const isFourHandleNode = useCallback(
    (nodeType?: string) =>
      nodeType === DiagramNodeTypeRecord.componentInterface ||
      nodeType === DiagramNodeTypeRecord.petriNetPlace ||
      nodeType === DiagramNodeTypeRecord.petriNetTransition ||
      nodeType === DiagramNodeTypeRecord.sfcTransitionBranch,
    []
  )
  const getDropPosition = useCallback(
    (event: MouseEvent | TouchEvent) => {
      const { clientX, clientY } =
        "changedTouches" in event ? event.changedTouches[0] : event
      return screenToFlowPosition(
        { x: clientX, y: clientY },
        { snapToGrid: false }
      )
    },
    [screenToFlowPosition]
  )

  // Dragging from a handle always creates a NEW edge. (It used to grab an
  // existing edge on that handle and move it — reconnecting is done from a
  // selected edge's endpoint instead.)
  const onConnectStart: OnConnectStart = (_event, params) => {
    connectionStartParams.current = params
    leftSourceRef.current = false
    stopTrackingRef.current?.()
    clearConnectionNotice()
    const sourceRect = params.nodeId ? rectOf(params.nodeId) : undefined
    if (!sourceRect) return
    // A self-loop needs the pointer to leave the node and come back, so a
    // click or tiny drag on a port never creates one by accident.
    const fromId = params.nodeId
    const onMove = (e: PointerEvent) => {
      // Outline a node the edge can't attach to while hovering it.
      const overEl = document
        .elementsFromPoint(e.clientX, e.clientY)
        .map((el) => el.closest<HTMLElement>(".react-flow__node"))
        .find((el) => el && el.dataset.id !== fromId)
      const overId = overEl?.dataset.id ?? null
      markInvalidTarget(
        overId && !isConnectionAllowed(nodes, edges, fromId, overId)
          ? overId
          : null
      )
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const pad = 12
      if (
        p.x < sourceRect.x - pad ||
        p.y < sourceRect.y - pad ||
        p.x > sourceRect.x + sourceRect.width + pad ||
        p.y > sourceRect.y + sourceRect.height + pad
      ) {
        leftSourceRef.current = true
      }
    }
    // A cancelled pointer (touch interrupted, window lost) ends no connection.
    const onCancel = () => {
      stopTrackingRef.current?.()
      stopTrackingRef.current = null
    }
    document.addEventListener("pointermove", onMove, true)
    document.addEventListener("pointercancel", onCancel, true)
    stopTrackingRef.current = () => {
      document.removeEventListener("pointermove", onMove, true)
      document.removeEventListener("pointercancel", onCancel, true)
      markInvalidTarget(null)
    }
  }

  // Unmounted mid-drag (diagram switch): drop the document listeners.
  useEffect(
    () => () => {
      stopTrackingRef.current?.()
      stopTrackingRef.current = null
    },
    []
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      // Defensive guard — even though React
      // Flow runs `isValidConnection` first, callers may invoke
      // `onConnect` directly (programmatic edge creation). Reject any
      // connection touching an Enumeration class node.
      if (
        !isConnectionAllowed(nodes, edges, connection.source, connection.target)
      ) {
        return
      }
      // Comment tethering first, then per-diagram auto-detect.
      // Comments sit in EVERY diagram's palette, so the comment check
      // runs before the per-diagram switch (StateMachine / Agent /
      // Object / User / … included, not just ClassDiagram) — and a
      // comment endpoint can never be an OCL / association-class
      // endpoint, so the ordering is unambiguous. Uniform rule: any
      // non-Enumeration node can be tethered (see
      // `resolveCommentEdgeType` for the develop-parity rationale);
      // Enumerations stay blocked upstream by `isValidConnection`.
      //
      // ClassDiagram auto-detect: if either endpoint
      // is an OCL constraint node, force `ClassOCLLink`; otherwise use
      // the diagram default edge type. NNDiagram auto-detect:
      // Configuration ↔ NNContainer is a composition, Dataset ↔
      // NNContainer is an association; everything else uses NNNext.
      // AgentDiagram auto-detect: initial node ↔ AgentState is the
      // `AgentStateTransitionInit` marker edge.
      if (
        floatingPorts &&
        connection.source === connection.target &&
        !leftSourceRef.current
      ) {
        return
      }
      if (floatingPorts) {
        connection = {
          ...connection,
          ...facingHandles(connection.source, connection.target),
        }
      }
      const sourceType = nodes.find((n) => n.id === connection.source)?.type
      const targetType = nodes.find((n) => n.id === connection.target)?.type
      const commentEdgeType = resolveCommentEdgeType(sourceType, targetType)
      let resolvedType: typeof defaultEdgeType
      if (commentEdgeType) {
        resolvedType = commentEdgeType
      } else if (diagramType === "ClassDiagram") {
        resolvedType = resolveClassEdgeType(
          sourceType,
          targetType,
          defaultEdgeType
        )
      } else if (diagramType === "NNDiagram") {
        resolvedType = resolveNNEdgeType(
          sourceType,
          targetType,
          defaultEdgeType
        )
      } else if (diagramType === "AgentDiagram") {
        resolvedType = resolveAgentEdgeType(
          sourceType,
          targetType,
          defaultEdgeType
        )
      } else if (diagramType === "BPMNDiagram") {
        resolvedType = resolveBpmnEdgeType(
          sourceType,
          targetType,
          defaultEdgeType
        )
      } else if (
        diagramType === "ComponentDiagram" ||
        diagramType === "DeploymentDiagram"
      ) {
        resolvedType = resolveInterfaceEdgeType(
          sourceType,
          targetType,
          defaultEdgeType
        )
      } else {
        resolvedType = defaultEdgeType
      }
      const finalized = finalizeNewEdge(
        nodes,
        resolvedType,
        connection.source,
        connection.target,
        edges,
        connection
      )
      if (!finalized) return
      if (finalized.endpoints) {
        connection = {
          ...connection,
          ...finalized.endpoints,
          ...facingHandles(finalized.endpoints.source, finalized.endpoints.target),
        }
      }
      resolvedType = finalized.type
      const initialData = finalized.data
      // Endpoints in the direction the type requires (the NNContainer at a
      // composition's target end, the initial marker at an entry edge's
      // source), whichever way the user dragged.
      const normalizedConnection = orientEdgeEndpoints(
        resolvedType,
        connection,
        sourceType,
        targetType
      )
      const newEdge: Edge = {
        ...normalizedConnection,
        id: generateUUID(),
        type: resolvedType,
        selected: false,
        ...(initialData ? { data: initialData } : {}),
      }

      // Component edges go through the planner (shorthand bindings, one collaboration per pair).
      if (diagramType === "ComponentDiagram") componentEdits.applyEdit({ edges: [newEdge] })
      else addEdge(newEdge)
      clearConnectionNotice()

      // OCL context auto-fill (v3 parity): linking a
      // constraint to a class rewrites the constraint's context clause
      // to reference the connected class.
      if (resolvedType === "ClassOCLLink") {
        setNodes(
          (all) =>
            applyOclContextAutofill(
              all,
              connection.source,
              connection.target
            ) ?? all
        )
      }
    },
    [
      addEdge,
      componentEdits,
      defaultEdgeType,
      diagramType,
      nodes,
      setNodes,
      edges,
      floatingPorts,
      facingHandles,
    ]
  )

  const onConnectEnd: OnConnectEnd = useCallback(
    (event, connectionState) => {
      stopTrackingRef.current?.()
      stopTrackingRef.current = null
      setConnectStart(null)
      if (!connectionState.isValid) {
        const dropPosition = getDropPosition(event)
        // Member rows (state bodies, user-model attributes) stand for their
        // parent node, which the drop point is inside of as well.
        const intersectingNodes = getIntersectingNodes({
          x: dropPosition.x - 5,
          y: dropPosition.y - 5,
          width: 10,
          height: 10,
        }).filter((n) => !NO_PORT_NODE_TYPES.has(n.type ?? ""))

        if (intersectingNodes.length === 0) return

        const fromNodeId = connectionState.fromNode?.id
        // A press that never left the source is a click on its port, not a
        // connection to the container (pool, lane, ...) around it.
        if (
          floatingPorts &&
          !leftSourceRef.current &&
          intersectingNodes.some((node) => node.id === fromNodeId)
        ) {
          connectionStartParams.current = null
          return
        }
        const nodeOnTop =
          intersectingNodes.findLast((node) => node.id !== fromNodeId) ??
          intersectingNodes[intersectingNodes.length - 1]

        const internalNodeData = getInternalNode(nodeOnTop.id)

        if (
          !internalNodeData ||
          nodeOnTop.width == null ||
          nodeOnTop.height == null
        )
          return

        const sourceNodeId = connectionState.fromNode!.id
        // Continuous ports: the end goes on the side facing the source, no
        // matter where on the target it was dropped.
        const floatingHandles = floatingPorts
          ? facingHandles(sourceNodeId, nodeOnTop.id)
          : null
        const targetRect = {
          x: internalNodeData.internals.positionAbsolute.x,
          y: internalNodeData.internals.positionAbsolute.y,
          width: nodeOnTop.width,
          height: nodeOnTop.height,
        }
        const sourceRect = rectOf(sourceNodeId)
        // Fixed handles: a drop inside the body takes the side facing the
        // source (the handle closest to the pointer wraps the route around
        // the node); a drop on the border keeps the handle there.
        const targetHandle =
          floatingHandles?.targetHandle ??
          (sourceRect &&
          nodeOnTop.id !== sourceNodeId &&
          isInteriorPoint(dropPosition, targetRect)
            ? pickBodyDropHandle({
                nodeId: nodeOnTop.id,
                nodeType: nodeOnTop.type,
                rect: targetRect,
                sourceRect,
                edges,
                centreOnly: isFourHandleNode(nodeOnTop.type),
              })
            : findClosestHandle({
                point: dropPosition,
                rect: targetRect,
                useFourHandles: isFourHandleNode(nodeOnTop.type),
              }))

        if (!targetHandle) return

        if (floatingPorts && sourceNodeId === nodeOnTop.id && !leftSourceRef.current) {
          connectionStartParams.current = null
          return
        }

        {
          const sourceHandleId =
            floatingHandles?.sourceHandle ?? connectionState.fromHandle?.id

          // Disallow loop from a handle to itself, but allow loops to other handles.
          if (
            sourceNodeId === nodeOnTop.id &&
            sourceHandleId === targetHandle
          ) {
            connectionStartParams.current = null
            return
          }

          // Refuse to create a new edge whose
          // source or target is an Enumeration class node.
          if (!isConnectionAllowed(nodes, edges, sourceNodeId, nodeOnTop.id)) {
            noticeRefusal(event, sourceNodeId, nodeOnTop.id)
            connectionStartParams.current = null
            return
          }

          // Same auto-detect logic as `onConnect` —
          // comment tethering first (diagram-agnostic), then the
          // per-diagram switch.
          const sourceTypeOnEnd = nodes.find((n) => n.id === sourceNodeId)?.type
          const targetTypeOnEnd = nodeOnTop.type
          const commentEdgeTypeOnEnd = resolveCommentEdgeType(
            sourceTypeOnEnd,
            targetTypeOnEnd
          )
          let resolvedTypeOnEnd: typeof defaultEdgeType
          if (commentEdgeTypeOnEnd) {
            resolvedTypeOnEnd = commentEdgeTypeOnEnd
          } else if (diagramType === "ClassDiagram") {
            resolvedTypeOnEnd = resolveClassEdgeType(
              sourceTypeOnEnd,
              targetTypeOnEnd,
              defaultEdgeType
            )
          } else if (diagramType === "NNDiagram") {
            resolvedTypeOnEnd = resolveNNEdgeType(
              sourceTypeOnEnd,
              targetTypeOnEnd,
              defaultEdgeType
            )
          } else if (diagramType === "AgentDiagram") {
            resolvedTypeOnEnd = resolveAgentEdgeType(
              sourceTypeOnEnd,
              targetTypeOnEnd,
              defaultEdgeType
            )
          } else if (diagramType === "BPMNDiagram") {
            resolvedTypeOnEnd = resolveBpmnEdgeType(
              sourceTypeOnEnd,
              targetTypeOnEnd,
              defaultEdgeType
            )
          } else if (
            diagramType === "ComponentDiagram" ||
            diagramType === "DeploymentDiagram"
          ) {
            resolvedTypeOnEnd = resolveInterfaceEdgeType(
              sourceTypeOnEnd,
              targetTypeOnEnd,
              defaultEdgeType
            )
          } else {
            resolvedTypeOnEnd = defaultEdgeType
          }
          const finalizedOnEnd = finalizeNewEdge(
            nodes,
            resolvedTypeOnEnd,
            sourceNodeId,
            nodeOnTop.id,
            edges,
            { sourceHandle: sourceHandleId, targetHandle }
          )
          if (!finalizedOnEnd) {
            noticeRefusal(event, sourceNodeId, nodeOnTop.id)
            connectionStartParams.current = null
            return
          }
          resolvedTypeOnEnd = finalizedOnEnd.type
          const initialDataOnEnd = finalizedOnEnd.data
          const bound = finalizedOnEnd.endpoints
          // Same endpoint orientation as `onConnect`.
          const endpointsOnEnd = bound
            ? { ...bound, ...facingHandles(bound.source, bound.target) }
            : orientEdgeEndpoints(
                resolvedTypeOnEnd,
                {
                  source: sourceNodeId,
                  target: nodeOnTop.id,
                  sourceHandle: sourceHandleId,
                  targetHandle,
                },
                sourceTypeOnEnd,
                targetTypeOnEnd
              )
          const edgeOnEnd: Edge = {
            id: generateUUID(),
            ...endpointsOnEnd,
            type: resolvedTypeOnEnd,
            ...(initialDataOnEnd ? { data: initialDataOnEnd } : {}),
          }
          if (diagramType === "ComponentDiagram") componentEdits.applyEdit({ edges: [edgeOnEnd] })
          else setEdges((eds) => eds.concat(edgeOnEnd))
          clearConnectionNotice()

          // Same OCL context auto-fill as `onConnect`.
          if (resolvedTypeOnEnd === "ClassOCLLink") {
            setNodes(
              (all) =>
                applyOclContextAutofill(all, sourceNodeId, nodeOnTop.id) ?? all
            )
          }
        }
      }
      connectionStartParams.current = null
    },
    [
      defaultEdgeType,
      diagramType,
      edges,
      floatingPorts,
      facingHandles,
      getDropPosition,
      getInternalNode,
      getIntersectingNodes,
      isFourHandleNode,
      nodes,
      noticeRefusal,
      rectOf,
      setEdges,
      componentEdits,
      setNodes,
    ]
  )

  const onEdgesDelete: OnEdgesDelete = useCallback(() => {
    connectionStartParams.current = null
  }, [])

  /**
   * React Flow consults this *before* firing
   * `onConnect`. Returning `false` aborts the drag so the user gets the
   * "invalid" cursor. Enumeration class nodes never participate in
   * edges — they're referenced by attribute type instead.
   */
  const isValidConnection: IsValidConnection = useCallback(
    (connection) =>
      isConnectionAllowed(nodes, edges, connection.source, connection.target),
    [nodes, edges]
  )

  return {
    onConnect,
    onConnectEnd,
    onConnectStart,
    onEdgesDelete,
    isValidConnection,
  }
}
