import { useCallback, useContext, useMemo } from "react"
import { useStore } from "zustand"
import { PopoverStoreContext, useDiagramStoreApi } from "@/store/context"
import { createPopoverStore } from "@/store/popoverStore"
import {
  planComponentDeletion,
  planComponentEdit,
  planComponentRelationship,
  planComponentStereotype,
  resolveComponentEditRequest,
  type ComponentEdit,
  type ComponentEditPlan,
} from "@/utils/componentEdits"

// Hosts that mount a toolbar without the popover store (tests) get a private one.
let fallbackPopoverStore: ReturnType<typeof createPopoverStore> | undefined

/**
 * Component-diagram edits through the planner: applied in one store write
 * (one undo step), or parked as a request the edit dialog asks about.
 */
export const useComponentEdits = () => {
  const storeApi = useDiagramStoreApi()
  const popoverStore =
    useContext(PopoverStoreContext) ?? (fallbackPopoverStore ??= createPopoverStore())
  const request = useStore(popoverStore, (state) => state.componentEditRequest)
  const setRequest = useStore(popoverStore, (state) => state.setComponentEditRequest)

  const run = useCallback(
    (plan: ComponentEditPlan) => {
      if (plan.kind === "apply") storeApi.getState().setNodesAndEdges(plan.nodes, plan.edges)
      else if (plan.kind === "request") setRequest(plan.request)
      return plan.kind
    },
    [storeApi, setRequest]
  )
  const current = useCallback(() => {
    const { nodes, edges } = storeApi.getState()
    return { nodes, edges }
  }, [storeApi])

  return useMemo(
    () => ({
      request,
      applyEdit: (edit: ComponentEdit) => run(planComponentEdit(current(), edit)),
      deleteElements: (ids: string[]) => run(planComponentDeletion(current(), ids)),
      changeStereotype: (id: string, stereotype: string) =>
        run(planComponentStereotype(current(), id, stereotype)),
      changeRelationship: (id: string, changes: Parameters<typeof planComponentRelationship>[2]) =>
        run(planComponentRelationship(current(), id, changes)),
      resolve: (choices: Record<string, string | null>) => {
        if (!request) return "refused" as const
        const plan = resolveComponentEditRequest(current(), request, choices)
        if (plan.kind === "refused") return plan.kind
        setRequest(null)
        return run(plan)
      },
      cancel: () => setRequest(null),
    }),
    [request, run, current, setRequest]
  )
}
