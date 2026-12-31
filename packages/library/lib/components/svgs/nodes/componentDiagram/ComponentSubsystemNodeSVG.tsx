import { StereotypeAndName, StyledRect } from "@/components"
import { LAYOUT } from "@/constants"
import { useDiagramStore } from "@/store"
import { useShallow } from "zustand/shallow"
import AssessmentIcon from "../../AssessmentIcon"
import { SVGComponentProps } from "@/types/SVG"
import { ComponentSubsystemNodeProps } from "@/types"
import { getCustomColorsFromData } from "@/utils/layoutUtils"
import { DEFAULT_SUBSYSTEM_STEREOTYPE } from "@/nodes/componentDiagram/stereotypeDefaults"
import { TaggedValues } from "./TaggedValues"

interface Props extends SVGComponentProps {
  data: ComponentSubsystemNodeProps
}

// Component-icon variant reserves ~32 px on the right for the icon; add the
// usual left/right padding so the wrapped name doesn't crowd either side.
const SUBSYSTEM_SIDE_RESERVE = 48
// Develop's subsystem header line (y = 25) keeps the name above children
// laid out from the top of the body.
const SUBSYSTEM_HEADER_Y = 25
// The tagged-values compartment starts under the header (stereotype line + name).
const SUBSYSTEM_TAGS_TOP = 52

export const ComponentSubsystemNodeSVG: React.FC<Props> = ({
  id,
  width,
  height,
  svgAttributes,
  SIDEBAR_PREVIEW_SCALE,
  showAssessmentResults = false,
  data,
}) => {
  const { name, isComponentSubsystemHeaderShown } = data
  const stereotype = data.stereotype ?? DEFAULT_SUBSYSTEM_STEREOTYPE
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
        <StyledRect
          x={0}
          y={0}
          width={width}
          height={height}
          fill={fillColor}
          stroke={strokeColor}
        />

        {/* right top book */}
        <g transform={`translate(${width - 32}, 8)`}>
          <path
            d="M 4.8 0 L 24 0 L 24 24 L 4.8 24 L 4.8 19.2 L 0 19.2 L 0 14.4 L 4.8 14.4 L 4.8 9.6 L 0 9.6 L 0 4.8 L 4.8 4.8 Z"
            strokeWidth={LAYOUT.ICON_LINE_WIDTH}
            strokeMiterlimit="10"
            stroke={strokeColor}
            fill="none"
          ></path>
          <path
            d="M 4.8 4.8 L 9.6 4.8 L 9.6 9.6 L 4.8 9.6 M 4.8 14.4 L 9.6 14.4 L 9.6 19.2 L 4.8 19.2"
            strokeWidth={LAYOUT.ICON_LINE_WIDTH}
            strokeMiterlimit="10"
            stroke={strokeColor}
            fill="none"
          ></path>
        </g>

        <StereotypeAndName
          name={name}
          stereotype={stereotype}
          showStereotype={!!isComponentSubsystemHeaderShown && !!stereotype}
          width={width}
          height={height}
          sideReserve={SUBSYSTEM_SIDE_RESERVE}
          verticalAnchor="top"
          topAnchorY={SUBSYSTEM_HEADER_Y}
          fill={textColor}
        />

        <TaggedValues
          tags={data.tags}
          shownTags={data.shownTags}
          width={width}
          top={SUBSYSTEM_TAGS_TOP}
          color={textColor}
        />
      </g>

      {showAssessmentResults && (
        <AssessmentIcon x={width - 15} y={-15} score={nodeScore} />
      )}
    </svg>
  )
}
