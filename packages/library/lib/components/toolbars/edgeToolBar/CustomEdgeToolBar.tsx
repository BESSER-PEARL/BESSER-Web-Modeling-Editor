import { DeleteIcon, EditIcon, LockIcon } from "@/components/Icon"
import { ZINDEX } from "@/constants"
import { IPoint } from "@/edges"
import {
  useDiagramModifiable,
  useElementLock,
} from "@/hooks/useDiagramModifiable"
import { useIsOnlyThisElementSelected } from "@/hooks/useIsOnlyThisElementSelected"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "@/i18n"
import { placeEdgeToolbar } from "@/utils/edgeUtils"
import type { LayoutRect } from "@/utils/autoLayoutHandles"
import { LockToggleButton } from "../LockToggleButton"
import { ToolbarButton } from "../ToolbarButton"
import { RelationWords, TurnRelationRoundButton } from "./RelationWords"

/** Default offset from the midpoint (below-right) before any placement. */
const TOOLBAR_GAP = 16

/** What the toolbar keeps clear of: the edge's route, the node boxes and the ends' labels. */
export interface EdgeToolbarSurroundings {
  points: readonly IPoint[]
  rects: readonly LayoutRect[]
  /** The canvas as far as it can be seen, the part of it that nothing floats over, and how large it is drawn. */
  canvas: LayoutRect
  view: LayoutRect
  zoom: number
}

/** Widest toolbar with the words of a relation, and what it leaves free of a narrow canvas, in screen pixels. */
const WORDS_WIDTH = 300
const WORDS_MARGIN = 8

/**
 * Tiny class-rect glyph for the "Add association class" toolbar
 * action. Inline SVG (matches the rest of `@/components/Icon`) so we
 * don't need a new icon-pack dependency.
 */
const AssociationClassGlyph: React.FC = () => (
  <svg width={16} height={16} viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
    <rect
      x={2.5}
      y={2.5}
      width={11}
      height={11}
      rx={1}
      fill="none"
      stroke="currentColor"
    />
    <line x1={2.5} y1={6.5} x2={13.5} y2={6.5} stroke="currentColor" />
  </svg>
)

interface CustomEdgeToolbarProps {
  edgeId: string
  position: IPoint
  onEditClick: (event: React.MouseEvent<HTMLElement>) => void
  onDeleteClick: (event: React.MouseEvent<HTMLElement>) => void
  anchorRef: React.Ref<SVGForeignObjectElement>
  /**
   * Callers pass `showEdit={false}` while the inspector already shows this
   * edge — the pencil would be duplicate UI.
   */
  showEdit?: boolean
  /**
   * Association-class authoring entry point. When
   * provided (only by `ClassDiagramEdge` on association types without
   * an existing link) a third action renders that creates the
   * association class.
   */
  onAttachAssociationClass?: () => void
  /** Says in words what the relation means, and turns it round. */
  showWords?: boolean
  /** Route and nodes around the selected edge; without them, below-right. */
  surroundings?: EdgeToolbarSurroundings
}

export const CustomEdgeToolbar: React.FC<CustomEdgeToolbarProps> = ({
  edgeId,
  position,
  onEditClick,
  onDeleteClick,
  anchorRef,
  showEdit = true,
  onAttachAssociationClass,
  showWords = false,
  surroundings,
}) => {
  const { t } = useTranslation()
  const isDiagramModifiable = useDiagramModifiable()
  const selected = useIsOnlyThisElementSelected(edgeId)
  const { locked } = useElementLock(edgeId)
  const attachAssociationClass = locked ? undefined : onAttachAssociationClass

  const showToolbar = useMemo(() => {
    return selected && isDiagramModifiable
  }, [selected, isDiagramModifiable])

  // In screen pixels, as it is drawn: buttons are larger for a finger, and words take what they need.
  const boxRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 66, height: 36 })
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box?.offsetWidth) return
    const { offsetWidth: width, offsetHeight: height } = box
    if (width !== size.width || height !== size.height) setSize({ width, height })
  })
  // The toolbar keeps its size on the screen at every zoom, like the one of a node.
  const zoom = surroundings?.zoom ?? 1
  const toolbarWidth = size.width / zoom
  const toolbarHeight = size.height / zoom

  // Beside the midpoint, off the route and off node boxes (below-right when
  // clear).
  const lastPlacement = useRef<IPoint | null>(null)
  const toolbarPosition = useMemo(() => {
    if (!showToolbar || !surroundings) {
      // Keep the anchor where it was (an open popover stays put).
      return lastPlacement.current ?? { x: position.x + TOOLBAR_GAP, y: position.y + TOOLBAR_GAP }
    }
    const { points, rects, view, canvas } = surroundings
    const placed = placeEdgeToolbar(position, toolbarWidth, toolbarHeight, points, rects, view, canvas)
    lastPlacement.current = placed
    return placed
  }, [showToolbar, surroundings, position, toolbarWidth, toolbarHeight])

  return (
    <foreignObject
      ref={anchorRef}
      width={toolbarWidth}
      height={toolbarHeight}
      x={toolbarPosition.x}
      y={toolbarPosition.y}
      // The foreignObject is ALWAYS present (it anchors the popover) and sits
      // offset from the edge line, so if it captured the pointer it would
      // select the edge -- or swallow a click meant for a node -- from an
      // empty region well away from the visible line (upstream Apollon
      // #801). Keep the box transparent to the pointer; the toolbar buttons
      // re-enable themselves below. Anchoring is geometric, so unaffected.
      // Visible overflow so the toolbar's shadow is not clipped.
      style={{ pointerEvents: "none", overflow: "visible" }}
    >
      {showToolbar && (
        <div
          ref={boxRef}
          className={`besser-canvas-toolbar ${showWords ? "besser-relation-toolbar nodrag nopan" : "besser-edge-toolbar"}`}
          style={{
            // Only the buttons capture, not the box body, unless it is there to be read.
            pointerEvents: showWords ? "auto" : "none",
            width: "max-content",
            maxWidth: showWords && surroundings
              ? Math.min(WORDS_WIDTH, surroundings.view.width * zoom - 2 * WORDS_MARGIN)
              : undefined,
            transform: `translateZ(0) scale(${1 / zoom})`,
            transformOrigin: "0 0",
            position: "relative",
            zIndex: ZINDEX.TOOLTIP,
          }}
          onDoubleClick={showWords ? (e) => e.stopPropagation() : undefined}
        >
          {showWords && <RelationWords edgeId={edgeId} />}
          {showWords && <TurnRelationRoundButton edgeId={edgeId} />}
          {showEdit && (
            <ToolbarButton
              label={t("actions.edit", "Edit")}
              onClick={(e) => {
                e.stopPropagation()
                onEditClick(e)
              }}
            >
              <EditIcon />
            </ToolbarButton>
          )}
          {attachAssociationClass && (
            <ToolbarButton
              label={t("toolbar.addAssociationClass", "Add association class")}
              onClick={(e) => {
                e.stopPropagation()
                attachAssociationClass()
              }}
            >
              <AssociationClassGlyph />
            </ToolbarButton>
          )}
          <LockToggleButton elementId={edgeId} />
          {!locked && (
            <ToolbarButton
              label={t("actions.delete", "Delete")}
              danger
              onClick={(e) => {
                e.stopPropagation()
                onDeleteClick(e)
              }}
            >
              <DeleteIcon />
            </ToolbarButton>
          )}
        </div>
      )}
      {locked && !showToolbar && (
        <span
          className="besser-lock-badge"
          role="img"
          aria-label={t("lock.locked", "Locked")}
          title={t("lock.locked", "Locked")}
        >
          <LockIcon width={12} height={12} aria-hidden="true" />
        </span>
      )}
    </foreignObject>
  )
}
