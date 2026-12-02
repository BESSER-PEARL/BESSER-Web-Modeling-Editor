import { FC } from "react"
import { SVGComponentProps } from "@/types/SVG"
import { ClassNodeElement, UserModelAttributeRow } from "@/types"
import { LAYOUT } from "@/constants"
import { StyledRect } from "@/components/svgs/StyledElements"
import { SeparationLine } from "@/components/svgs/nodes/SeparationLine"
import { CustomText } from "@/components/svgs/nodes/CustomText"
import { RowBlockSection } from "@/components/svgs/nodes/RowBlockSection"
import { useDiagramStore } from "@/store"
import { useShallow } from "zustand/shallow"
import AssessmentIcon from "@/components/svgs/AssessmentIcon"
import { getCustomColorsFromData } from "@/utils"
import {
  getUserMetaModelClasses,
  type UserMetaModelClass,
} from "@/services/userMetaModel"
import { diagramBridge } from "@/services/diagramBridge"
import { IconImage } from "@/components/svgs/nodes/IconImage"
import {
  getAttributePaletteConfig,
  resolveUserModelChipIcon,
} from "@/services/userMetaModel/attribute-palette-config"
import { isHiddenUserModelContainer } from "@/services/userMetaModel/hidden-containers"
import { parseUserCriterion } from "@/utils/classifierMemberDisplay"

const ROOT_USER_CLASS_NAME = "User"
const USER_NAME_ATTRIBUTE = "name"

/**
 * Full v3-parity rewrite of the UserDiagram SVGs.
 *
 * This module owns three concerns:
 *
 *  1. `UserModelNameSVG` — the canvas-side SVG used by `UserModelName.tsx`.
 *     Renders a v3-`UMLUserModelName`-shaped node: underlined header
 *     showing the resolved linked-class name (see
 *     `resolveUserModelHeaderLabel`), then the attribute rows below.
 *     Visibility symbols are NOT rendered (unlike Class rows). The body
 *     follows the per-node `data.view` (see `resolveUserModelView`): the
 *     icon by default, the attribute table when the user picks it in the
 *     inspector. Not tied to the object-diagram "Show Icon View" setting.
 *
 *  2. `UserModelIconSVG` — small icon preview (legacy palette entry).
 *
 *  3. `getUserModelNamePaletteEntries()` — the v3
 *     `composeUserModelPreview` equivalent: walks the user-meta-model
 *     JSON and emits one drag-source per Personal_Information / Skill /
 *     Education / Disability class. Each preview pre-populates the
 *     dropped node's `attributes` rows so the user lands on a wired card.
 *
 * v3 sources of truth:
 *   - `v3 source: user-modeling/uml-user-model-name.ts`
 *   - `v3 source: user-modeling/user-model-preview.ts`
 *   - `v3 source: user-modeling/uml-user-model-icon/uml-user-model-icon.ts`
 */

interface UserModelNameSVGData {
  name: string
  className?: string
  classId?: string
  icon?: string
  fillColor?: string
  strokeColor?: string
  textColor?: string
  attributes: ClassNodeElement[]
  /** Per-node body: icon unless explicitly `"attributes"`. */
  view?: "icon" | "attributes"
  /** Header text of an attribute chip (e.g. `gender`). */
  displayLabel?: string
}

interface UserModelNameSVGProps extends SVGComponentProps {
  data: UserModelNameSVGData
}

/** Person glyph (v3 user-metamodel `User` icon) used when nothing else resolves. */
export const FALLBACK_PERSON_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 20 20"><g fill="none"><path fill="url(#fluentColorPerson200)" d="M5.009 11A2 2 0 0 0 3 13c0 1.691.833 2.966 2.135 3.797C6.417 17.614 8.145 18 10 18s3.583-.386 4.865-1.203C16.167 15.967 17 14.69 17 13a2 2 0 0 0-2-2z" /><path fill="url(#fluentColorPerson201)" d="M5.009 11A2 2 0 0 0 3 13c0 1.691.833 2.966 2.135 3.797C6.417 17.614 8.145 18 10 18s3.583-.386 4.865-1.203C16.167 15.967 17 14.69 17 13a2 2 0 0 0-2-2z" /><path fill="url(#fluentColorPerson202)" d="M10 2a4 4 0 1 0 0 8a4 4 0 0 0 0-8" /><defs><linearGradient id="fluentColorPerson200" x1="6.329" x2="8.591" y1="11.931" y2="19.153" gradientUnits="userSpaceOnUse"><stop offset=".125" stop-color="#5baad0" /><stop offset="1" stop-color="#282233" /></linearGradient><linearGradient id="fluentColorPerson201" x1="10" x2="13.167" y1="10.167" y2="22" gradientUnits="userSpaceOnUse"><stop stop-color="#537fff" stop-opacity="0" /><stop offset="1" stop-color="#e362f8" /></linearGradient><linearGradient id="fluentColorPerson202" x1="7.902" x2="11.979" y1="3.063" y2="9.574" gradientUnits="userSpaceOnUse"><stop offset=".125" stop-color="#5baad0" /><stop offset="1" stop-color="#282233" /></linearGradient></defs></g></svg>`

/**
 * Resolve the SVG body for icon view: the node's own `data.icon`, else the
 * linked meta-class's icon, else the person glyph, so icon view never
 * collapses to an empty box.
 */
export function resolveUserModelIconBody(data: {
  icon?: string
  className?: string
}): string {
  if (typeof data.icon === "string" && data.icon.trim() !== "") return data.icon
  if (data.className) {
    const match = getUserMetaModelClasses().find(
      (c) => c.name === data.className
    )
    if (match?.icon && match.icon.trim() !== "") return match.icon
  }
  return FALLBACK_PERSON_ICON_SVG
}

/** Icon view unless the node explicitly asks for the attribute table. */
export function resolveUserModelView(data: {
  view?: string
}): "icon" | "attributes" {
  return data.view === "attributes" ? "attributes" : "icon"
}

/**
 * Resolve the canvas header label for a `UserModelName` node — v3
 * parity with `uml-object-name-component.tsx`'s `isUserModelElement`
 * branch: `className || element.className || element.name`.
 *
 * Unlike `resolveObjectHeaderLabel` (plain ObjectName instances render
 * `alice : Person`), a UserModelName header shows ONLY the resolved
 * class label — the instance name is the last-resort fallback, not a
 * prefix. The class name resolves live from the diagram bridge (so a
 * class rename in the sibling ClassDiagram is reflected on next
 * render), falling back to the cached `data.className`, then `data.name`.
 */
export function resolveUserModelHeaderLabel(data: {
  name: string
  classId?: string
  className?: string
  displayLabel?: string
  attributes?: { name: string; value?: unknown }[]
}): string {
  // An attribute chip shows its attribute ("gender"); a named root User box its profile name.
  if (data.displayLabel) return data.displayLabel
  const profileName = resolveUserProfileName(data)
  if (profileName) return profileName
  let resolvedClassName: string | undefined
  if (data.classId) {
    try {
      resolvedClassName = diagramBridge.getClassById(data.classId)?.name
    } catch {
      resolvedClassName = undefined
    }
  }
  return resolvedClassName || data.className || data.name
}

/** The root `User` box's profile name: the value of its `name` criterion; '' otherwise. */
export function resolveUserProfileName(data: {
  className?: string
  attributes?: { name: string; value?: unknown }[]
}): string {
  if (data.className !== ROOT_USER_CLASS_NAME) return ""
  for (const row of data.attributes ?? []) {
    const criterion = parseUserCriterion(row.name ?? "")
    if ((criterion?.name ?? row.name?.trim()) !== USER_NAME_ATTRIBUTE) continue
    const value =
      row.value !== undefined && row.value !== null && row.value !== ""
        ? String(row.value)
        : (criterion?.value ?? "")
    return value.trim()
  }
  return ""
}

/**
 * The canvas-side SVG. Built from primitives directly (no ObjectNameSVG
 * coupling) so the user-model visual is owned by this module.
 */
export const UserModelNameSVG: FC<UserModelNameSVGProps> = ({
  id,
  width,
  height,
  data,
  SIDEBAR_PREVIEW_SCALE,
  svgAttributes,
  showAssessmentResults = false,
}) => {
  const { attributes } = data
  const headerHeight = LAYOUT.DEFAULT_HEADER_HEIGHT
  const attributeHeight = LAYOUT.DEFAULT_ATTRIBUTE_HEIGHT
  const padding = LAYOUT.DEFAULT_PADDING

  const assessments = useDiagramStore(useShallow((state) => state.assessments))

  const processedAttributes = attributes.map((el) => {
    const score = (assessments as Record<string, { score?: number }>)[el.id]
      ?.score
    return { ...el, score }
  })
  const nodeScore = (assessments as Record<string, { score?: number }>)[id]
    ?.score

  const scaledWidth = width * (SIDEBAR_PREVIEW_SCALE ?? 1)
  const scaledHeight = height * (SIDEBAR_PREVIEW_SCALE ?? 1)
  const { fillColor, strokeColor, textColor } = getCustomColorsFromData(data)

  const iconViewActive = resolveUserModelView(data) === "icon"
  const classIcon = iconViewActive ? resolveUserModelIconBody(data) : ""
  // An attribute chip's glyph follows its value (gender ♀ / ♂), and an open value
  // (age, nationality, a language code) is drawn under the glyph.
  const iconBody = iconViewActive
    ? (resolveUserModelChipIcon({
        className: data.className,
        displayLabel: data.displayLabel,
        fallbackIcon: classIcon,
        attributeNames: attributes.map((row) => row.name),
      }) ?? classIcon)
    : ""
  // v3 parity: header shows the resolved class name, not the instance
  // name — see `resolveUserModelHeaderLabel`.
  const headerLabel = resolveUserModelHeaderLabel(data)

  return (
    <svg
      width={scaledWidth}
      height={scaledHeight}
      viewBox={`0 0 ${width} ${height}`}
      overflow="visible"
      {...svgAttributes}
    >
      <g>
        {/* Outer rectangle. */}
        <StyledRect
          x={0}
          y={0}
          width={width}
          height={height}
          stroke={strokeColor}
        />

        {/* Header band (white fill, underlined resolved class name — see
            `resolveUserModelHeaderLabel`). */}
        <rect
          x={LAYOUT.LINE_WIDTH / 2}
          y={LAYOUT.LINE_WIDTH / 2}
          width={width - LAYOUT.LINE_WIDTH}
          height={headerHeight - LAYOUT.LINE_WIDTH / 2}
          fill={fillColor}
        />
        <CustomText
          x={width / 2}
          y={headerHeight / 2}
          dominantBaseline="middle"
          textAnchor="middle"
          fontWeight="bold"
          textDecoration="underline"
          fill={textColor}
        >
          <tspan x={width / 2} dy="0" textDecoration="underline">
            {headerLabel}
          </tspan>
        </CustomText>

        {/* Icon view: the glyph from `resolveUserModelIconBody`. */}
        {iconViewActive && (
          <IconImage
            icon={iconBody}
            x={0}
            y={headerHeight + 4}
            width={width}
            height={Math.max(40, height - headerHeight - 8)}
            color={textColor}
          />
        )}

        {!iconViewActive && attributes.length > 0 && (
          <>
            <SeparationLine
              y={headerHeight}
              width={width}
              strokeColor={strokeColor}
            />
            <RowBlockSection
              items={processedAttributes}
              padding={padding}
              itemHeight={attributeHeight}
              width={width}
              offsetFromTop={headerHeight}
              showAssessmentResults={showAssessmentResults}
              itemElementType="attribute"
            />
          </>
        )}

        {showAssessmentResults && (
          <AssessmentIcon score={nodeScore} x={width - 15} y={-15} />
        )}
      </g>
    </svg>
  )
}

/**
 * Static palette preview (kept for backward compat with code paths that
 * import `UserModelNameSVG` directly). The dynamic palette entries below
 * are the primary path; this is the fallback "Alice : User" card.
 */
export const UserModelStaticPreviewSVG: FC<SVGComponentProps> = ({
  width,
  height,
  SIDEBAR_PREVIEW_SCALE,
  svgAttributes,
}) => (
  <UserModelNameSVG
    id="__preview__"
    width={width}
    height={height}
    SIDEBAR_PREVIEW_SCALE={SIDEBAR_PREVIEW_SCALE}
    svgAttributes={svgAttributes}
    data={{
      name: "Alice",
      className: "User",
      attributes: [],
    }}
  />
)

/** Small circle icon preview (palette `UserModelIcon`). */
export const UserModelIconSVG: FC<SVGComponentProps> = ({
  width,
  height,
  SIDEBAR_PREVIEW_SCALE,
  svgAttributes,
}) => {
  const sw = width * (SIDEBAR_PREVIEW_SCALE ?? 1)
  const sh = height * (SIDEBAR_PREVIEW_SCALE ?? 1)
  return (
    <svg
      width={sw}
      height={sh}
      viewBox={`0 0 ${width} ${height}`}
      overflow="visible"
      {...svgAttributes}
    >
      <circle
        cx={width / 2}
        cy={height / 2}
        r={Math.min(width, height) / 2 - 2}
        fill="var(--besser-background, white)"
        stroke="var(--besser-primary-contrast, #000)"
      />
      <text
        x={width / 2}
        y={height / 2 + 4}
        textAnchor="middle"
        fontSize={12}
        fill="var(--besser-primary-contrast, #000)"
      >
        ico
      </text>
    </svg>
  )
}

/**
 * Build a per-class palette preview SVG. v3's
 * `composeUserModelPreview` rendered ONE drag-source per meta-model
 * class — we replicate that by stamping a `UserModelNameSVG` with the
 * class's attributes pre-populated as the row labels.
 */
function makeUserModelPaletteSVG(
  className: string,
  attrNames: string[],
  displayLabel?: string
): FC<SVGComponentProps> {
  const Component: FC<SVGComponentProps> = ({
    width,
    height,
    SIDEBAR_PREVIEW_SCALE,
    svgAttributes,
  }) => (
    <UserModelNameSVG
      id={`__preview_${className}__`}
      width={width}
      height={height}
      SIDEBAR_PREVIEW_SCALE={SIDEBAR_PREVIEW_SCALE}
      svgAttributes={svgAttributes}
      data={{
        name: `${className.charAt(0).toLowerCase() + className.slice(1)}_1`,
        className,
        displayLabel,
        attributes: attrNames.map((n, i) => ({
          id: `__preview_${className}_${i}__`,
          name: `${n} =`,
        })),
      }}
    />
  )
  Component.displayName = `UserModelName_${className}_${displayLabel ?? ""}_SVG`
  return Component
}

/**
 * Palette entry descriptor returned by `getUserModelNamePaletteEntries`.
 */
export interface UserModelPaletteEntry {
  type: "UserModelName"
  /**
   * Meta-model class node id (stable — baked into `usermetamodel.json`).
   * Dropped nodes carry it as `data.classId` so
   * `diagramBridge.getAvailableAssociations(classId)` resolves — v3's
   * per-metaclass palette instances carried the same binding.
   */
  classId: string
  className: string
  /** Set on an attribute chip (e.g. `gender`): the header text of the dropped box. */
  displayLabel?: string
  /** The chip's glyph, while its attribute has no value yet. */
  icon?: string
  attributes: { id: string; name: string; attributeType: string }[]
  svg: FC<SVGComponentProps>
}

/**
 * Walk the user meta-model JSON via `getUserMetaModelClasses` and produce
 * one palette entry per meta-model class. Mirrors v3
 * `composeUserModelPreview` exactly (`Personal_Information`, `Skill`,
 * `Education`, `Disability`, ...).
 */
export function getUserModelNamePaletteEntries(): UserModelPaletteEntry[] {
  const classes: UserMetaModelClass[] = getUserMetaModelClasses()
  return (
    classes
      // Grouping containers (Competence, Accessibility) carry no attributes and
      // are not drawn; their children attach directly under User.
      .filter((c) => !isHiddenUserModelContainer(c.name))
      .flatMap((c): UserModelPaletteEntry[] => {
        // A class with configured attributes (Personal_Information) is offered as one
        // chip per attribute (gender, age, nationality): a box of that class with the
        // one attribute, headed by the attribute's name.
        const chips = c.attributes.filter((a) =>
          getAttributePaletteConfig(c.name, a.name)
        )
        if (chips.length > 0) {
          return chips.map((a) => {
            const config = getAttributePaletteConfig(c.name, a.name)!
            return {
              type: "UserModelName" as const,
              classId: c.id,
              className: c.name,
              displayLabel: config.label,
              icon: config.icons.default,
              attributes: [a],
              svg: makeUserModelPaletteSVG(c.name, [a.name], config.label),
            }
          })
        }
        return [
          {
            type: "UserModelName" as const,
            classId: c.id,
            className: c.name,
            attributes: c.attributes,
            svg: makeUserModelPaletteSVG(
              c.name,
              c.attributes.map((a) => a.name)
            ),
          },
        ]
      })
  )
}

// Touch the type alias so TypeScript's noUnusedLocals doesn't flag it
// when this module is imported only for its side-effect helpers.
export type { UserModelAttributeRow }
