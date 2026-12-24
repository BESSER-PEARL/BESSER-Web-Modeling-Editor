import { useCallback } from "react"
import { useReactFlow, useStoreApi } from "@xyflow/react"
import { useMetadataStore } from "@/store/context"
import { classPaddingRight, fittedViewport } from "@/utils/fitViewport"

/**
 * "Fit view" of the toolbar, the keyboard and auto-layout. In a class diagram
 * no class ends up under the controls bar; other diagrams use React Flow's fit.
 */
export const useFitView = () => {
  const { fitView, getNodes, getNodesBounds, setViewport } = useReactFlow()
  const flowStoreApi = useStoreApi()
  const isClassDiagram = useMetadataStore((state) => state.diagramType === "ClassDiagram")

  return useCallback(
    (duration: number) => {
      const nodes = getNodes().filter((node) => !node.hidden)
      if (!isClassDiagram || nodes.length === 0) return fitView({ padding: 0.1, duration })
      const { width, height, minZoom, maxZoom } = flowStoreApi.getState()
      const viewport = fittedViewport(getNodesBounds(nodes), width, height, {
        minZoom,
        maxZoom,
        right: classPaddingRight(),
      })
      return setViewport(viewport, { duration })
    },
    [fitView, flowStoreApi, getNodes, getNodesBounds, isClassDiagram, setViewport]
  )
}
