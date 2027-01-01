import { useCallback } from "react"
import { useReactFlow, useStoreApi } from "@xyflow/react"
import { useMetadataStore } from "@/store/context"
import { useIsFinger } from "@/store/pointerStore"
import { CLASS_PADDING_RIGHT, fittedViewport } from "@/utils/fitViewport"

/**
 * "Fit view" of the toolbar, the keyboard and auto-layout. With a mouse or a pen
 * a class diagram that fits beside the controls bar has no class under it;
 * everything else uses React Flow's fit.
 */
export const useFitView = () => {
  const { fitView, getNodes, getNodesBounds, setViewport } = useReactFlow()
  const flowStoreApi = useStoreApi()
  const isClassDiagram = useMetadataStore((state) => state.diagramType === "ClassDiagram")

  return useCallback(
    (duration: number) => {
      const nodes = getNodes().filter((node) => !node.hidden)
      const { width, height, minZoom, maxZoom } = flowStoreApi.getState()
      if (isClassDiagram && nodes.length > 0 && !useIsFinger.getState()) {
        const { fits, ...viewport } = fittedViewport(getNodesBounds(nodes), width, height, {
          minZoom,
          maxZoom,
          right: CLASS_PADDING_RIGHT,
        })
        if (fits) return setViewport(viewport, { duration })
      }
      return fitView({ padding: 0.1, duration })
    },
    [fitView, flowStoreApi, getNodes, getNodesBounds, isClassDiagram, setViewport]
  )
}
