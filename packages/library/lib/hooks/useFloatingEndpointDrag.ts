import { useCallback, useEffect, useRef } from "react"
import { useReactFlow, type InternalNode } from "@xyflow/react"
import { useDiagramStoreApi, useMetadataStore } from "@/store/context"
import type { IPoint } from "@/edges/Connection"
import type { FloatingEdgeLayout } from "@/utils/floatingEdges"
import type { LayoutRect } from "@/utils/autoLayoutHandles"
import {
  facingHandleIds,
  obstacleSet,
  routeBetweenPorts,
  sideHandleId,
  sideTowards,
  type PortSide,
  type PortSpec,
} from "@/utils/edgePorts"
import {
  distanceToOutline,
  internalNodeRect,
  NO_PORT_NODE_TYPES,
  nearestOutlinePort,
  portFrame,
  portOutlinePoint,
  ROUTE_TRANSPARENT_NODE_TYPES,
  type NodeShape,
} from "@/utils/nodeShapes"
import { simplifyOrthogonal } from "@/utils/orthogonalRouter"
import { planReconnect, REFUSAL_MESSAGES } from "@/edges/connectRules"
import { showConnectionNotice } from "@/edges/connectionNotice"
import { followGeneralizations } from "@/utils/multiplicity"
import { useTranslation } from "@/i18n"

/** Distance from a node outline within which a dropped endpoint is pinned. */
export const PORT_BAND = 12

const rectOf = (n: InternalNode): LayoutRect => internalNodeRect(n)

/** Point on the attachment box side straight out from an outline point. */
const onBoxSide = (box: LayoutRect, side: PortSide, p: IPoint): IPoint => {
  switch (side) {
    case "top":
      return { x: p.x, y: box.y }
    case "bottom":
      return { x: p.x, y: box.y + box.height }
    case "left":
      return { x: box.x, y: p.y }
    default:
      return { x: box.x + box.width, y: p.y }
  }
}

interface Hit {
  id: string
  /** Full bounding box. */
  rect: LayoutRect
  shape: NodeShape
  /** Attachment box (ports are on its sides). */
  box: LayoutRect
  onBorder: boolean
}

/**
 * Dragging a selected floating edge's endpoint: released on a node's outline
 * it pins there (`data.sourcePort` / `data.targetPort`); released on a node's
 * body it goes back to automatic; released on another node it reconnects.
 */
export const useFloatingEndpointDrag = ({
  id,
  source,
  target,
  floating,
  isReconnectingRef,
  setTempReconnectPoints,
}: {
  id: string
  source: string
  target: string
  floating?: FloatingEdgeLayout
  isReconnectingRef: React.MutableRefObject<boolean>
  setTempReconnectPoints: (points: IPoint[] | null) => void
}) => {
  const { screenToFlowPosition, getNodes, getInternalNode } = useReactFlow()
  const storeApi = useDiagramStoreApi()
  const diagramType = useMetadataStore((state) => state.diagramType)
  const { t } = useTranslation()
  /** Ends the drag in progress without committing it (unmount / cancel). */
  const abortRef = useRef<(() => void) | null>(null)
  useEffect(() => () => abortRef.current?.(), [])

  /**
   * Node under `p`: the one whose outline is nearest when `p` is on an
   * outline band (two close nodes: the one aimed at), otherwise the smallest
   * node whose body contains it (a class over the package containing it).
   */
  const nodeAt = useCallback(
    (p: IPoint): Hit | null => {
      let hit: (Hit & { area: number; dist: number }) | null = null
      for (const node of getNodes()) {
        // Member rows are part of their parent (which contains the point too).
        if (node.hidden || NO_PORT_NODE_TYPES.has(node.type ?? "")) continue
        const internal = getInternalNode(node.id)
        if (!internal) continue
        const rect = rectOf(internal)
        const { shape, box } = portFrame(node.type, rect)
        const inside =
          p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
        const dist = distanceToOutline(shape, box, p)
        const nearBorder = dist <= PORT_BAND
        if (!inside && !nearBorder) continue
        const area = rect.width * rect.height
        const better =
          !hit ||
          (nearBorder && !hit.onBorder) ||
          (nearBorder && hit.onBorder && (dist < hit.dist - 0.5 || (Math.abs(dist - hit.dist) <= 0.5 && area <= hit.area))) ||
          (!nearBorder && !hit.onBorder && area <= hit.area)
        if (better) hit = { id: node.id, rect, shape, box, onBorder: nearBorder, area, dist }
      }
      return hit
    },
    [getNodes, getInternalNode]
  )

  return useCallback(
    (e: React.PointerEvent, endType: "source" | "target") => {
      if (!floating) return
      e.stopPropagation()
      e.preventDefault()
      const fixedEnd = endType === "source" ? floating.target : floating.source
      const fixedNodeId = endType === "source" ? target : source
      const fixedInternal = getInternalNode(fixedNodeId)
      if (!fixedInternal) return
      const fixedRect = rectOf(fixedInternal)
      const fixedBox = portFrame(fixedInternal.type, fixedRect).box
      const fixedPoint = { x: fixedEnd.x, y: fixedEnd.y }
      isReconnectingRef.current = true
      let drop: (Hit & { port?: PortSpec }) | null = null

      // Nodes do not move during the drag: one obstacle index for all frames.
      let obstacles: ReturnType<typeof obstacleSet> | undefined
      const obstaclesNow = () =>
        (obstacles ??= obstacleSet(
          getNodes()
            .filter((n) => !ROUTE_TRANSPARENT_NODE_TYPES.has(n.type ?? ""))
            .map((n) => getInternalNode(n.id))
            .filter((n): n is InternalNode => !!n && !n.hidden)
            .map(rectOf)
        ))

      const update = (client: { x: number; y: number }) => {
        const p = screenToFlowPosition(client)
        const hit = nodeAt(p)
        drop = hit ? { ...hit, port: hit.onBorder ? nearestOutlinePort(hit.shape, hit.box, p) : undefined } : null
        let pts: IPoint[]
        if (hit) {
          const port: PortSpec = drop?.port ?? { side: sideTowards(hit.box, fixedPoint) ?? "top", t: 0.5 }
          const endPoint = portOutlinePoint(hit.shape, hit.box, port)
          const endOnBox = onBoxSide(hit.box, port.side, endPoint)
          const fixedOnBox = onBoxSide(fixedBox, fixedEnd.side, fixedPoint)
          const route =
            endType === "source"
              ? routeBetweenPorts(endOnBox, port.side, fixedOnBox, fixedEnd.side, hit.box, fixedBox, obstaclesNow())
              : routeBetweenPorts(fixedOnBox, fixedEnd.side, endOnBox, port.side, fixedBox, hit.box, obstaclesNow())
          pts =
            endType === "source"
              ? simplifyOrthogonal([endPoint, ...route, fixedPoint])
              : simplifyOrthogonal([fixedPoint, ...route, endPoint])
        } else {
          const corner =
            fixedEnd.side === "left" || fixedEnd.side === "right"
              ? { x: p.x, y: fixedPoint.y }
              : { x: fixedPoint.x, y: p.y }
          pts = endType === "source" ? [p, corner, fixedPoint] : [fixedPoint, corner, p]
        }
        setTempReconnectPoints(pts)
      }

      // One hit test + route per animation frame, on the latest pointer.
      let pending: { x: number; y: number } | null = null
      let frame = 0
      const flush = () => {
        frame = 0
        if (pending) update(pending)
        pending = null
      }
      const onMove = (ev: PointerEvent) => {
        pending = { x: ev.clientX, y: ev.clientY }
        if (!frame) frame = requestAnimationFrame(flush)
      }
      const cleanup = () => {
        if (frame) cancelAnimationFrame(frame)
        frame = 0
        document.removeEventListener("pointermove", onMove, { capture: true })
        document.removeEventListener("pointerup", onUp, { capture: true })
        document.removeEventListener("pointercancel", abort, { capture: true })
        isReconnectingRef.current = false
        setTempReconnectPoints(null)
        if (abortRef.current === abort) abortRef.current = null
      }
      const abort = () => {
        drop = null
        cleanup()
      }

      const onUp = (ev: PointerEvent) => {
        // The drop is where the pointer is released, even mid-frame.
        update({ x: ev.clientX, y: ev.clientY })
        cleanup()
        const d = drop as (Hit & { port?: PortSpec }) | null
        if (!d) return
        const { nodes, edges, setEdges } = storeApi.getState()
        const currentNodeId = endType === "source" ? source : target
        const reconnecting = d.id !== currentNodeId
        const newSource = endType === "source" ? d.id : source
        const newTarget = endType === "target" ? d.id : target
        const moved = edges.find((edge) => edge.id === id)
        if (!moved) return
        const plan = reconnecting
          ? planReconnect(diagramType, nodes, edges, moved, newSource, newTarget)
          : { data: { ...moved.data } as Record<string, unknown> }
        if ("refused" in plan) {
          showConnectionNotice(
            t(`connection.refused.${plan.refused}`, REFUSAL_MESSAGES[plan.refused]),
            { x: ev.clientX, y: ev.clientY },
            ev.target
          )
          return
        }
        const portKey = endType === "source" ? "sourcePort" : "targetPort"
        const handleKey = endType === "source" ? "sourceHandle" : "targetHandle"
        setEdges((eds) => {
          const next = eds.map((edge) => {
            if (edge.id !== id) return edge
            const data = { ...plan.data }
            if (d.port) data[portKey] = d.port
            else delete data[portKey]
            const handle = d.port
              ? sideHandleId(d.port.side)
              : endType === "source"
                ? facingHandleIds(d.box, fixedBox).sourceHandle
                : facingHandleIds(fixedBox, d.box).targetHandle
            return {
              ...edge,
              source: newSource,
              target: newTarget,
              [handleKey]: handle,
              data,
            }
          })
          return followGeneralizations(eds, next)
        })
      }

      abortRef.current?.()
      abortRef.current = abort
      document.addEventListener("pointermove", onMove, { capture: true })
      document.addEventListener("pointerup", onUp, { capture: true })
      document.addEventListener("pointercancel", abort, { capture: true })
    },
    [
      floating,
      id,
      source,
      target,
      getInternalNode,
      getNodes,
      screenToFlowPosition,
      nodeAt,
      isReconnectingRef,
      setTempReconnectPoints,
      storeApi,
      diagramType,
      t,
    ]
  )
}
