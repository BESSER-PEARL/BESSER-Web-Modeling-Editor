import { useCallback, useContext } from "react"
import { useDiagramStore } from "@/store"
import {
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { planComponentReconnection } from "@/utils/componentEdits"
import { Edge, Connection } from "@xyflow/react"
import { planReconnect, REFUSAL_MESSAGES } from "@/edges/connectRules"
import { showConnectionNoticeAtNode } from "@/edges/connectionNotice"
import { followGeneralizations } from "@/utils/multiplicity"
import { useTranslation } from "@/i18n"

export const useReconnect = () => {
  const setEdges = useDiagramStore((state) => state.setEdges)
  // Read nodes at reconnect time (no subscription: every edge mounts this hook).
  const diagramStore = useContext(DiagramStoreContext)
  const metadataStore = useContext(MetadataStoreContext)
  const popoverStore = useContext(PopoverStoreContext)
  const { t } = useTranslation()
  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      // Component relationships go through the planner (develop #315 reconnect checks).
      const state = diagramStore?.getState()
      const componentPlan =
        state &&
        planComponentReconnection(
          { nodes: state.nodes, edges: state.edges },
          oldEdge.id,
          newConnection
        )
      if (componentPlan) {
        if (componentPlan.kind === "apply") {
          state.setNodesAndEdges(componentPlan.nodes, componentPlan.edges)
        } else if (componentPlan.kind === "request") {
          popoverStore?.getState().setComponentEditRequest(componentPlan.request)
        }
        return
      }
      if (!state || !metadataStore) return
      const plan = planReconnect(
        metadataStore.getState().diagramType,
        state.nodes,
        state.edges,
        oldEdge,
        newConnection.source,
        newConnection.target
      )
      if ("refused" in plan) {
        showConnectionNoticeAtNode(
          t(`connection.refused.${plan.refused}`, REFUSAL_MESSAGES[plan.refused]),
          newConnection.source === oldEdge.source
            ? newConnection.target
            : newConnection.source
        )
        return
      }
      const updatedEdge = {
        ...oldEdge,
        source: newConnection.source,
        target: newConnection.target,
        sourceHandle: newConnection.sourceHandle || oldEdge.sourceHandle,
        targetHandle: newConnection.targetHandle || oldEdge.targetHandle,
        data: plan.data,
      }

      setEdges((edges) =>
        followGeneralizations(
          edges,
          edges.map((edge) => (edge.id === oldEdge.id ? updatedEdge : edge))
        )
      )
    },
    [diagramStore, metadataStore, popoverStore, setEdges, t]
  )
  return onReconnect
}
