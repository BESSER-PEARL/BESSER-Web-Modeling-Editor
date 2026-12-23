import type { CollaborationDirection, InterfaceBinding } from "@/utils/agenticTokens"
import { Edge, EdgeProps } from "@xyflow/react"
import { IPoint } from "./Connection"

// Define message structure with direction
export interface MessageData {
  id: string
  text: string
  direction: "target" | "source" // target = source to target, source = target to source
}

export type CustomEdgeProps = {
  sourceRole: string | null
  sourceMultiplicity: string | null
  targetRole: string | null
  targetMultiplicity: string | null
  /**
   * Relations between classes only: the editor chose the multiplicities when
   * the relation was drawn and nobody has edited them. The value is the end the
   * line was drawn from. Missing means that they were given, see
   * `relationDrawnFrom` in `utils/multiplicity`.
   */
  multiplicitiesAsDrawn?: "source" | "target"
  /**
   * Class-diagram associations only (ClassBidirectional / Composition /
   * Aggregation): whether each end can be navigated to. The editor always
   * writes explicit booleans; when missing (legacy data) see
   * `resolveAssociationNavigability` in `utils/uml-association-navigability`.
   */
  sourceNavigable?: boolean
  targetNavigable?: boolean
  points: IPoint[]
  label?: string | null
  messages?: MessageData[] // For communication diagram edges with direction-aware messages
  strokeColor?: string
  textColor?: string
  /**
   * ObjectLink-only field. Pins the link to a specific
   * ClassDiagram association so generators can resolve which
   * association the v3 relationship corresponds to. Other edge types
   * never set this.
   */
  associationId?: string
  /**
   * BPMNSequenceFlow-only field. Marks a sequence flow as the source
   * node's default outgoing flow (BPMN 2.0.2 §8.3.13 — rendered as a
   * short diagonal slash near the start of the connector). Other edge
   * types never set this.
   */
  isDefault?: boolean
  /**
   * ComponentDependency / DeploymentAssociation only: edge stereotype
   * (agentic edge kind such as `knows` or `supervises`).
   */
  stereotype?: string
  /** ComponentDependency KNOWS/USES only: the required/provided interface pair it is bound to. */
  interfaceBinding?: InterfaceBinding
  /** ComponentDependency `collaborates` only; absent means reciprocal. */
  collaborationDirection?: CollaborationDirection
}

export type ExtendedEdgeProps = EdgeProps<Edge<CustomEdgeProps>> & {
  markerEnd?: string
  markerPadding?: number
  strokeDashArray?: string
  type: string
}
