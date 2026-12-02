import { BaseEdge, useInternalNode } from "@xyflow/react"
import { usePopoverAnchor } from "@/hooks/usePopoverAnchor"
import {
  BaseEdgeProps,
  EdgeEndpointMarkers,
  CommonEdgeElements,
} from "../GenericEdge"
import { useDiagramStore, usePopoverStore } from "@/store/context"
import { useShallow } from "zustand/shallow"
import { useEdgeConfig } from "@/hooks/useEdgeConfig"
import { useStepPathEdge } from "@/hooks/useStepPathEdge"
import { useToolbar } from "@/hooks"
import { EDGES } from "@/constants"
import { FeedbackDropzone } from "@/components/wrapper/FeedbackDropzone"
import { AssessmentSelectableWrapper } from "@/components"
import { getCustomColorsFromDataForEdge } from "@/utils/layoutUtils"
import { EdgeInlineMarkers } from "@/components/svgs/edges/InlineMarker"
import { resolveRequiredInterfaceEdgeType } from "@/utils"
import { EdgeMiddleLabels } from "../labelTypes/EdgeMiddleLabels"
import { getCollaborationDirection, type CollaborationDirection } from "@/utils/agenticTokens"
import {
  bindingOf,
  isCapabilityDependency,
  isRequiredLink,
  COMPONENT_PROVIDED,
} from "@/utils/componentProfile"

const COMPONENT_REQUIRED_INTERFACE_TYPES = [
  "ComponentRequiredInterface",
  "ComponentRequiredQuarterInterface",
  "ComponentRequiredThreeQuarterInterface",
] as const

export const ComponentDiagramEdge = ({
  id,
  type,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  targetHandleId,
  data,
  selected,
}: BaseEdgeProps) => {
  const [anchorEl, anchorRef] =
    usePopoverAnchor<SVGForeignObjectElement>()
  const { handleDelete } = useToolbar({ id })

  const config = useEdgeConfig(
    type as
      | "ComponentDependency"
      | "ComponentProvidedInterface"
      | "ComponentRequiredInterface"
      | "ComponentRequiredThreeQuarterInterface"
      | "ComponentRequiredQuarterInterface"
  )

  // For component edges, config has allowMidpointDragging
  const allowMidpointDragging =
    "allowMidpointDragging" in config ? config.allowMidpointDragging : true

  const { edges, assessments } = useDiagramStore(
    useShallow((state) => ({
      edges: state.edges,
      assessments: state.assessments,
    }))
  )

  const setPopOverElementId = usePopoverStore(
    useShallow((state) => state.setPopOverElementId)
  )

  // A bound capability dependency is an assembly connector: socket to lollipop.
  const binding =
    type === "ComponentDependency"
      ? bindingOf({ id, source, target, data: data as Record<string, unknown> })
      : undefined
  const requiredNode = useInternalNode(binding?.required ?? "")
  const providedNode = useInternalNode(binding?.provided ?? "")
  const assembly =
    !!binding &&
    isCapabilityDependency({ id, source, target, data: data as Record<string, unknown> }) &&
    requiredNode?.type === "componentInterface" &&
    providedNode?.type === "componentInterface" &&
    edges.some((e) => isRequiredLink(e) && e.source === source && e.target === binding.required) &&
    edges.some((e) => e.type === COMPONENT_PROVIDED && e.source === target && e.target === binding.provided)
  const reciprocal =
    type === "ComponentDependency" &&
    getCollaborationDirection({
      stereotype: data?.stereotype as string | undefined,
      collaborationDirection: data?.collaborationDirection as CollaborationDirection | undefined,
    }) === "reciprocal"

  const dynamicEdgeType = resolveRequiredInterfaceEdgeType({
    type,
    id,
    target,
    targetHandleId,
    edges,
    requiredTypes: COMPONENT_REQUIRED_INTERFACE_TYPES,
    defaultType: "ComponentRequiredInterface",
    reducedType: "ComponentRequiredQuarterInterface",
  })

  const {
    pathRef,
    edgeData,
    currentPath,
    overlayPath,
    midpoints,
    hasInitialCalculation,
    isReconnectingRef,
    markerEnd,
    markerStart,
    strokeDashArray,
    handlePointerDown,
    handleEndpointPointerDown,
    sourcePoint,
    targetPoint,
    isDiagramModifiable,
  } = useStepPathEdge({
    id,
    type: dynamicEdgeType,
    source,
    target,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    sourceHandleId,
    targetHandleId,
    data,
    allowMidpointDragging: allowMidpointDragging && !assembly,
    enableReconnection: !binding,
    enableStraightPath: false,
  })

  const { strokeColor, textColor } = getCustomColorsFromDataForEdge(data)
  // Only a dependency owns a stereotype; one left over after a type switch stays hidden.
  // An assembly connector shows no stereotype.
  const stereotype =
    type === "ComponentDependency" && !assembly ? data?.stereotype : undefined
  const centerOf = (node: typeof requiredNode) =>
    node
      ? {
          x: node.internals.positionAbsolute.x + (node.measured?.width ?? node.width ?? 0) / 2,
          y: node.internals.positionAbsolute.y + (node.measured?.height ?? node.height ?? 0) / 2,
        }
      : undefined
  const assemblyFrom = assembly ? centerOf(requiredNode) : undefined
  const assemblyTo = assembly ? centerOf(providedNode) : undefined
  const assemblyPath =
    assemblyFrom && assemblyTo
      ? `M ${assemblyFrom.x} ${assemblyFrom.y} L ${assemblyTo.x} ${assemblyTo.y}`
      : undefined
  const path = assemblyPath ?? currentPath
  // An assembly is a plain line; a reciprocal collaboration has no arrowhead.
  const shownMarkerEnd = assemblyPath || reciprocal ? undefined : markerEnd
  const shownMarkerStart = assemblyPath || reciprocal ? undefined : markerStart
  const middle =
    assemblyFrom && assemblyTo
      ? { x: (assemblyFrom.x + assemblyTo.x) / 2, y: (assemblyFrom.y + assemblyTo.y) / 2 }
      : edgeData.pathMiddlePosition
  const markerKey = `${id}-${shownMarkerStart ?? "none"}-${shownMarkerEnd ?? "none"}`

  return (
    <AssessmentSelectableWrapper elementId={id} asElement="g">
      <FeedbackDropzone elementId={id} asElement="path" elementType={type}>
        <g className="edge-container">
          <BaseEdge
            key={markerKey}
            id={id}
            path={path}
            pointerEvents="none"
            data-testid={assemblyPath ? "component-assembly" : undefined}
            style={{
              stroke: strokeColor,
              strokeDasharray:
                isReconnectingRef.current || assemblyPath
                  ? "none"
                  : strokeDashArray,
              transition: hasInitialCalculation
                ? "opacity 0.1s ease-in"
                : "none",
              opacity: 1,
            }}
          />

          {!isReconnectingRef.current && (
            <EdgeInlineMarkers
              pathD={path}
              markerEnd={shownMarkerEnd}
              markerStart={shownMarkerStart}
              strokeColor={strokeColor}
            />
          )}

          <path
            ref={pathRef}
            className="edge-overlay"
            d={assemblyPath ?? overlayPath}
            fill="none"
            strokeWidth={EDGES.EDGE_HIGHLIGHT_STROKE_WIDTH}
            pointerEvents="stroke"
            style={{
              opacity: isReconnectingRef.current ? 0 : 0.4,
            }}
          />

          {!assemblyPath && <EdgeEndpointMarkers
            sourcePoint={sourcePoint}
            targetPoint={targetPoint}
            isDiagramModifiable={isDiagramModifiable}
            selected={selected}
            diagramType="step"
            pathType="step"
            onSourcePointerDown={(e) => handleEndpointPointerDown(e, "source")}
            onTargetPointerDown={(e) => handleEndpointPointerDown(e, "target")}
          />}

          {isDiagramModifiable &&
            !isReconnectingRef.current &&
            allowMidpointDragging &&
            !assemblyPath &&
            midpoints.map((point, midPointIndex) => (
              <circle
                className="edge-circle"
                pointerEvents="all"
                key={`${id}-midpoint-${midPointIndex}`}
                cx={point.x}
                cy={point.y}
                r={10}
                fill="var(--besser-gray-variant, #adb5bd)"
                stroke="none"
                style={{ cursor: "grab", zIndex: 9999 }}
                onPointerDown={(e) => handlePointerDown(e, midPointIndex)}
              />
            ))}
        </g>

        <EdgeMiddleLabels
          pathMiddlePosition={middle}
          isMiddlePathHorizontal={edgeData.isMiddlePathHorizontal}
          textColor={textColor}
          stereotype={stereotype}
        />

        <CommonEdgeElements
          id={id}
          pathMiddlePosition={middle}
          isDiagramModifiable={isDiagramModifiable}
          assessments={assessments}
          anchorRef={anchorRef}
          anchorEl={anchorEl}
          handleDelete={handleDelete}
          setPopOverElementId={setPopOverElementId}
          type={dynamicEdgeType}
        />
      </FeedbackDropzone>
    </AssessmentSelectableWrapper>
  )
}
