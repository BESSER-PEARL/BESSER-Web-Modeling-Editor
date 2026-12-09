import { DiagramEdgeType, IPoint } from "./edges/types"
import { DiagramNodeType } from "./nodes/types"
import { UMLDiagramType } from "./types/DiagramType"
import { Styles } from "./styles/theme"
import { DeepPartial } from "./utils"
import type { UMLModelComponent } from "./utils/agentComponents"

export { UMLDiagramType, type DiagramNodeType, type DiagramEdgeType }
export { type Styles }
export type { UMLModelComponent }

export type Unsubscriber = () => void

export type Subscribers = {
  [key: number]: Unsubscriber
}

export type UMLModelElementType = DiagramNodeType | DiagramEdgeType

/**
 * UI languages the editor engine can be asked to render in. String values
 * equal the BCP-47 base code so the webapp's language selector can pass
 * its code straight through (`toEditorLocale`). Mirrors develop's
 * `services/editor/editor-types.ts` enum.
 */
export enum Locale {
  en = "en",
  lb = "lb",
  de = "de",
  fr = "fr",
  es = "es",
  ca = "ca",
}

export enum BesserMode {
  Modelling = "Modelling",
  Exporting = "Exporting",
  Assessment = "Assessment",
}

export type BesserNode = {
  id: string
  width: number
  height: number
  type: DiagramNodeType
  position: {
    x: number
    y: number
  }
  data: {
    [key: string]: unknown
  }
  parentId?: string
  measured: { width: number; height: number }
  /** Cannot be moved, resized, edited or deleted in the editor. */
  locked?: boolean
}

export type BesserEdge = {
  id: string
  source: string
  target: string
  type: DiagramEdgeType
  sourceHandle: string
  targetHandle: string
  data: {
    [key: string]: unknown
    points: IPoint[]
  }
  /** Cannot be reconnected, edited or deleted in the editor. */
  locked?: boolean
}

/** Pan and zoom of the canvas (`BesserEditor.canvasView`), to restore with `restoreView`. */
export type CanvasView = { x: number; y: number; zoom: number }

export type InteractiveElements = {
  elements: Record<string, boolean>
  relationships: Record<string, boolean>
}

export type UMLModel = {
  version: `4.${number}.${number}`
  id: string
  title: string
  type: UMLDiagramType
  nodes: BesserNode[]
  edges: BesserEdge[]
  assessments: { [id: string]: Assessment }
  interactive?: InteractiveElements
  /** The whole diagram is read-only in the editor. Editor state only: not B-UML. */
  locked?: boolean
  /**
   * AgentDiagram only: off-canvas agent components (LLMs, intents + intent
   * bodies, RAG databases, tools, skills, workspaces, GUIs), keyed by id.
   * Edited in the webapp's agent Components page; never rendered as nodes.
   * See `utils/agentComponents.ts` and the v4 spec (AgentDiagram → Components).
   */
  components?: { [id: string]: UMLModelComponent }
  /**
   * @deprecated Legacy location of the agent components. Folded into
   * `components` by `normalizeAgentComponents`; never written.
   */
  agentComponents?: { [id: string]: UMLModelComponent }
}

export enum BesserView {
  Modelling = "Modelling",
  Exporting = "Exporting",
  Highlight = "Highlight",
}

/**
 * SVG export post-processing modes.
 * - "web": keep CSS variables unresolved so the host page's current theme
 *   drives colors (best for in-browser preview / copy-to-clipboard).
 * - "compat": resolve CSS variables + inline attributes for non-browser
 *   renderers (PowerPoint, Inkscape, resvg).
 * - "standalone": resolve CSS variables to their current computed values and
 *   inline an `<style>` block at the top of the `<svg>` so the file is
 *   self-contained when downloaded (also adds an XML prolog). Default for
 *   downloaded exports —.
 */
export type SvgExportMode = "web" | "compat" | "standalone"

export type BesserOptions = {
  type?: UMLDiagramType
  mode?: BesserMode
  view?: BesserView
  availableViews?: BesserView[]
  readonly?: boolean
  enablePopups?: boolean
  model?: UMLModel
  theme?: DeepPartial<Styles>
  locale?: Locale
  copyPasteToClipboard?: boolean
  colorEnabled?: boolean
  scale?: number
  debug?: boolean
  collaborationEnabled?: boolean
  scrollLock?: boolean
  /** Shows the agentic BPMN controls in the inspectors. */
  agenticEnabled?: boolean
}

export type FeedbackCorrectionStatus = {
  description?: string
  status: "CORRECT" | "INCORRECT" | "NOT_VALIDATED"
}

export type Assessment = {
  modelElementId: string
  elementType: string
  score: number
  feedback?: string
  dropInfo?: unknown
  label?: string
  labelColor?: string
  correctionStatus?: FeedbackCorrectionStatus
}

export type ExportOptions = {
  margin?:
    | number
    | { top?: number; right?: number; bottom?: number; left?: number }
  keepOriginalSize?: boolean
  include?: string[]
  exclude?: string[]
  /**
   * Controls how SVG output is post-processed.
   * - "web": keep CSS variables for theme-adaptive rendering in browsers
   * - "compat": resolve CSS variables + inline attributes for PowerPoint/Inkscape
   * - "standalone": embed an inline `<style>` block with the current resolved
   *   palette and prepend an XML prolog so the SVG file is self-contained.
   */
  svgMode?: SvgExportMode
}

export type SVG = {
  svg: string
  clip: {
    x: number
    y: number
    width: number
    height: number
  }
}
