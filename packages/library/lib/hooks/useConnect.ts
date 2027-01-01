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
  type XYPosition,
} from "@xyflow/react"
import { componentBindingFromInterfaces, componentSocketAt } from "@/utils/componentProfile"
import { useComponentEdits } from "./useComponentEdits"
import { useCallback, useEffect, useRef } from "react"
import {
  applyOclContextAutofill,
  findClosestHandle,
  generateUUID,
  getInitialEdgeData,
  orientEdgeEndpoints,
} from "@/utils"
import { DiagramEdgeType } from "@/typings"
import { DiagramNodeTypeRecord } from "@/nodes"
import {
  useDiagramStore,
  useDiagramStoreApi,
  useMetadataStore,
  usePopoverStore,
} from "@/store/context"
import { useIsFinger } from "@/store/pointerStore"
import { useShallow } from "zustand/shallow"
import { FLOATING_PORT_DIAGRAMS, nodeRects } from "@/utils/floatingEdges"
import { supportsNavigability } from "@/utils/uml-association-navigability"
import { distanceToBorder, facingHandleIds, sideTowards, type PortSide } from "@/utils/edgePorts"
import { connectedClassPosition, neighbourRects } from "@/utils/connectButtons"
import { createNewNodeDataWithNewIds } from "@/utils/copyPasteUtils"
import { withNumberedPaletteName } from "@/utils/elementNaming"
import { CANVAS, dropElementConfigs } from "@/constants"
import { NO_PORT_NODE_TYPES } from "@/utils/nodeShapes"
import { setConnectStart } from "@/edges/FloatingConnectionLine"
import {
  isConnectionAllowed,
  isInteriorPoint,
  LINK_EDGE_TYPES,
  pickBodyDropHandle,
  preselectLinkAssociation,
  refusalReason,
  resolveConnectionType,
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
 * Last adjustments to a new edge: BPMN sequence flows across pools become
 * message flows (null = refused), object / user-model links preselect their
 * only possible association and a relation between classes is marked as new, so
 * that the diagram store gives it its multiplicities.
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
  if (
    sourceNode?.type === "class" &&
    targetNode?.type === "class" &&
    supportsNavigability(flowType)
  ) {
    return { type: flowType, data: { ...data, multiplicitiesAsDrawn: "source" } }
  }
  return { type: flowType, ...(data ? { data } : {}) }
}

/**
 * Adds a class connected to `sourceId`: beside it (a click on a "+"), or where
 * a line drawn from it was dropped. One undo step. The new class is selected
 * and its name is ready to type.
 */
export const useAddConnectedClass = () => {
  const diagramStoreApi = useDiagramStoreApi()
  const setPopOverElementId = usePopoverStore((state) => state.setPopOverElementId)

  return useCallback(
    (sourceId: string, at: PortSide | XYPosition) => {
      const { nodes, edges, diagramLocked, setNodesAndEdges, setSelectedElementsId } =
        diagramStoreApi.getState()
      const rects = nodeRects(nodes)
      const from = rects.get(sourceId)
      const side = typeof at === "string" ? at : from && sideTowards(from, at)
      const palette = dropElementConfigs.ClassDiagram.find(({ type }) => type === "class")
      if (!from || !side || !palette || diagramLocked) return

      const { width, height } = palette
      const spot = connectedClassPosition(from, side, { width, height }, neighbourRects(nodes, sourceId), typeof at === "string" ? undefined : at)
      const snap = (v: number) => Math.round(v / CANVAS.SNAP_TO_GRID_PX) * CANVAS.SNAP_TO_GRID_PX
      const [x, y] = [snap(spot.x), snap(spot.y)]
      // A member of the package its source is in, if it lies inside.
      const parentId = nodes.find((n) => n.id === sourceId)?.parentId
      const frame = parentId && rects.get(parentId)
      const inside =
        frame && x >= frame.x && y >= frame.y && x + width <= frame.x + frame.width && y + height <= frame.y + frame.height
      const added = withNumberedPaletteName(
        {
          id: generateUUID(),
          type: "class",
          ...(inside ? { parentId, position: { x: x - frame.x, y: y - frame.y } } : { position: { x, y } }),
          width,
          height,
          measured: { width, height },
          selected: true,
          data: createNewNodeDataWithNewIds(structuredClone(palette.defaultData ?? {})),
        },
        nodes
      )
      const type = resolveConnectionType("ClassDiagram", "class", "class")
      const relation = finalizeNewEdge([...nodes, added], type, sourceId, added.id)
      if (!relation) return
      const deselect = <T extends Node | Edge>(element: T): T =>
        element.selected ? { ...element, selected: false } : element
      setNodesAndEdges(
        [...nodes.map(deselect), added],
        [
          ...edges.map(deselect),
          {
            id: generateUUID(),
            source: sourceId,
            target: added.id,
            ...facingHandleIds(from, { x, y, width, height }),
            type: relation.type,
            data: relation.data,
          },
        ]
      )
      setSelectedElementsId([added.id])
      setPopOverElementId(added.id)
    },
    [diagramStoreApi, setPopOverElementId]
  )
}

/** Selects a relation that was just drawn between two classes: its toolbar says what it means. */
const useSelectNewRelation = () => {
  const diagramStoreApi = useDiagramStoreApi()
  return useCallback(
    ({ id, data }: Edge) => {
      if (!data?.multiplicitiesAsDrawn) return
      // After the click that follows the release, which clears the selection.
      setTimeout(() => {
        const { nodes, edges, onNodesChange, onEdgesChange, setSelectedElementsId } = diagramStoreApi.getState()
        if (!edges.some((e) => e.id === id)) return
        const deselect = (elements: (Node | Edge)[]) =>
          elements.filter((e) => e.selected).map((e) => ({ type: "select" as const, id: e.id, selected: false }))
        onNodesChange(deselect(nodes))
        onEdgesChange([...deselect(edges), { type: "select", id, selected: true }])
        setSelectedElementsId([id])
      })
    },
    [diagramStoreApi]
  )
}

/** A line dropped this close to a class was meant for it; at least as many screen pixels. */
const NEAR_MISS = 20
/** Screen pixels a pointer may move during a click (as in `PortBand`). */
const CLICK_SLOP = 4
/** The same for a finger, which slips further. */
const FINGER_SLOP = 10

const clientPoint = (event: MouseEvent | TouchEvent) => {
  const { clientX, clientY } = "changedTouches" in event ? event.changedTouches[0] : event
  return { x: clientX, y: clientY }
}

export const useConnect = () => {
  const connectionStartParams = useRef<OnConnectStartParams | null>(null)
  /** Whether the pointer left the source node during the current drag. */
  const leftSourceRef = useRef(false)
  /** Where the drag started, the "+" it started on, where the pointer is and how far from the start it got. Null in other diagrams. */
  const pressRef = useRef<
    { start: XYPosition; at: XYPosition; reach: number; finger: boolean; button?: Element | null } | null
  >(null)
  const stopTrackingRef = useRef<(() => void) | null>(null)
  const { screenToFlowPosition, getIntersectingNodes, getInternalNode, getZoom } =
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
  const addConnectedClass = useAddConnectedClass()
  const selectNewRelation = useSelectNewRelation()

  /** Tells the user why the connection they just dropped was refused. */
  const noticeRefusal = useCallback(
    (
      event: MouseEvent | TouchEvent,
      source: string | null | undefined,
      target: string | null | undefined
    ) => {
      const reason = refusalReason(nodes, source, target)
      showConnectionNotice(
        t(`connection.refused.${reason}`, REFUSAL_MESSAGES[reason]),
        clientPoint(event),
        event.target
      )
    },
    [nodes, t]
  )

  const trackPress = (at: XYPosition) => {
    const press = pressRef.current
    if (!press) return
    press.at = at
    press.reach = Math.max(press.reach, Math.hypot(at.x - press.start.x, at.y - press.start.y))
  }

  /**
   * Whether the pointer was released where it was pressed: a click, which draws
   * no line to whatever lies near. The click itself selects, or adds a class. A
   * finger that went further and came back draws a relation to the class itself.
   */
  const isClick = () => {
    const press = pressRef.current
    if (!press) return false
    const { start, at, button } = press
    if (press.finger) return Math.round(press.reach) <= FINGER_SLOP
    return button
      ? button.contains(document.elementFromPoint(at.x, at.y))
      : Math.hypot(at.x - start.x, at.y - start.y) <= CLICK_SLOP
  }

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
    (event: MouseEvent | TouchEvent) =>
      screenToFlowPosition(clientPoint(event), { snapToGrid: false }),
    [screenToFlowPosition]
  )

  // Dragging from a handle always creates a NEW edge. (It used to grab an
  // existing edge on that handle and move it — reconnecting is done from a
  // selected edge's endpoint instead.)
  const onConnectStart: OnConnectStart = (event, params) => {
    connectionStartParams.current = params
    leftSourceRef.current = false
    stopTrackingRef.current?.()
    clearConnectionNotice()
    // A "+" lies outside the class: leaving starts past it.
    const onButton = (event.target as Element | null)?.closest?.(".besser-connect-button")
    const start = clientPoint(event)
    pressRef.current =
      diagramType === "ClassDiagram"
        ? { start, at: start, reach: 0, finger: useIsFinger.getState(), button: onButton }
        : null
    const sourceRect = params.nodeId ? rectOf(params.nodeId) : undefined
    if (!sourceRect) return
    // A self-loop needs the pointer to leave the node and come back, so a
    // click or tiny drag on a port never creates one by accident.
    const fromId = params.nodeId
    const pad = onButton ? 12 + distanceToBorder(sourceRect, getDropPosition(event)) : 12
    const onMove = (e: PointerEvent) => {
      trackPress({ x: e.clientX, y: e.clientY })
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
        ((connection.source === connection.target && !leftSourceRef.current) || isClick())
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
      let resolvedType = resolveConnectionType(
        diagramType,
        sourceType,
        targetType
      )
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
      selectNewRelation(newEdge)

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
      diagramType,
      nodes,
      setNodes,
      edges,
      floatingPorts,
      facingHandles,
      selectNewRelation,
    ]
  )

  const onConnectEnd: OnConnectEnd = useCallback(
    (event, connectionState) => {
      stopTrackingRef.current?.()
      stopTrackingRef.current = null
      setConnectStart(null)
      const press = pressRef.current
      trackPress(clientPoint(event))
      const clicked = isClick()
      pressRef.current = null
      if (!connectionState.isValid && !clicked) {
        const dropPosition = getDropPosition(event)
        // Member rows (state bodies, user-model attributes) stand for their
        // parent node, which the drop point is inside of as well.
        const nodesWithin = (reach: number) =>
          getIntersectingNodes({
            x: dropPosition.x - reach,
            y: dropPosition.y - reach,
            width: 2 * reach,
            height: 2 * reach,
          }).filter((n) => !NO_PORT_NODE_TYPES.has(n.type ?? ""))
        const fromNodeId = connectionState.fromNode?.id
        let intersectingNodes = nodesWithin(5)

        if (
          press &&
          !press.finger &&
          intersectingNodes.length === 0 &&
          fromNodeId &&
          connectionState.fromNode?.type === "class" &&
          isConnectionAllowed(nodes, edges, fromNodeId, fromNodeId)
        ) {
          const under = document.elementFromPoint(press.at.x, press.at.y)
          // Off the canvas nothing is added, nor on another "+" of the class.
          if (!under?.closest(".react-flow__pane") || under.closest(".besser-connect-button")) return
          intersectingNodes = nodesWithin(NEAR_MISS / Math.min(1, getZoom()))
          // Still beside its own class: a press that slipped, not a line.
          if (intersectingNodes.some((n) => n.id === fromNodeId)) return
          // After the click that follows the release, which clears the selection.
          if (intersectingNodes.length === 0) setTimeout(() => addConnectedClass(fromNodeId, dropPosition))
        }
        if (intersectingNodes.length === 0) return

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
          let resolvedTypeOnEnd = resolveConnectionType(
            diagramType,
            sourceTypeOnEnd,
            targetTypeOnEnd
          )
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
          selectNewRelation(edgeOnEnd)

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
      addConnectedClass,
      diagramType,
      edges,
      floatingPorts,
      facingHandles,
      getDropPosition,
      getInternalNode,
      getZoom,
      getIntersectingNodes,
      isFourHandleNode,
      nodes,
      noticeRefusal,
      rectOf,
      selectNewRelation,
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
