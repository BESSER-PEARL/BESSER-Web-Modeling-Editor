import { CustomText } from "@/components"
import { LAYOUT } from "@/constants"
import { useDiagramStore } from "@/store"
import { useShallow } from "zustand/shallow"
import AssessmentIcon from "../../AssessmentIcon"
import { SVGComponentProps } from "@/types/SVG"
import { DefaultNodeProps } from "@/types"
import { getCustomColorsFromData } from "@/utils/layoutUtils"

interface Props extends SVGComponentProps {
  data: DefaultNodeProps
  /** Only required links reach it: their sockets draw it, so no ball. */
  socketOnly?: boolean
}
export const ComponentInterfaceNodeSVG: React.FC<Props> = ({
  id,
  width,
  height,
  data,
  svgAttributes,
  SIDEBAR_PREVIEW_SCALE,
  showAssessmentResults = false,
  socketOnly = false,
}) => {
  const { name } = data
  const assessments = useDiagramStore(useShallow((state) => state.assessments))
  const nodeScore = assessments[id]?.score
  const scaledWidth = width * (SIDEBAR_PREVIEW_SCALE ?? 1)
  const scaledHeight = height * (SIDEBAR_PREVIEW_SCALE ?? 1)

  const { fillColor, strokeColor, textColor } = getCustomColorsFromData(data)
  return (
    <svg
      width={scaledWidth}
      height={scaledHeight}
      viewBox={`0 0 ${width} ${height}`}
      overflow="visible"
      {...svgAttributes}
    >
      <g>
        <circle
          cx={width / 2}
          cy={height / 2}
          r={width / 2}
          strokeWidth={LAYOUT.LINE_WIDTH_EDGE}
          stroke={socketOnly ? "transparent" : strokeColor}
          fill={socketOnly ? "transparent" : fillColor}
          data-socket-only={socketOnly || undefined}
        />

        {/* Name text, centred under the ball: beside it, the name ran into the box the interface hangs on and
            over the connector leaving the ball sideways. */}
        <CustomText
          x={width / 2}
          y={height + 4}
          textAnchor="middle"
          fontWeight="bold"
          dominantBaseline="hanging"
          fill={textColor}
        >
          {name}
        </CustomText>
      </g>

      {showAssessmentResults && (
        <AssessmentIcon x={width - 15} y={-15} score={nodeScore} />
      )}
    </svg>
  )
}
