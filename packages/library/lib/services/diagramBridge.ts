/**
 * v4 diagram-bridge: same singleton + listener API as the v3 version,
 * rewritten to walk `{nodes, edges}` arrays instead of `{elements,
 * relationships}` dicts.
 *
 * Ported from `v3 services: diagram-bridge/diagram-bridge-service.ts`.
 * Singleton + readers (`getAvailableClasses`, `getRelatedClasses`,
 * `getAvailableAssociations`, `getClassHierarchy`) preserved verbatim in
 * shape — internals walk the v4 arrays.
 */
// Route non-fatal warnings through the editor's
// pub/sub so consumers attached via `subscribeToBesserErrors` see them.
// Storage failures, which have no consumer-facing error, go to the logger.
import { emitBesserError } from "@/services/errors"
import { log } from "@/logger"
import { isHiddenUserModelContainer } from "./userMetaModel/hidden-containers"

/**
 * Interface for class diagram data structure (v4 wire shape).
 * `nodes`/`edges` are the React-Flow arrays from `UMLModel`.
 */
export interface IClassDiagramData {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nodes: any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  edges: any[]
}

/**
 * Interface for class information extracted from diagram data
 */
export interface IClassInfo {
  id: string
  name: string
  icon: string
  attributes: IAttributeInfo[]
}

/**
 * Interface for attribute information
 */
export interface IAttributeInfo {
  id: string
  name: string
  type: string
  visibility: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  defaultValue?: any
}

/**
 * Interface for association information
 */
export interface IAssociationInfo {
  id: string
  name?: string
  source: {
    element: string
    role?: string
    multiplicity?: string
  }
  target: {
    element: string
    role?: string
    multiplicity?: string
  }
}

/**
 * Interface for diagram references (state machines, quantum circuits, etc.)
 * Used to reference diagrams from method implementations
 */
export interface IDiagramReference {
  id: string
  name: string
}

/** A GUI defined in the agent Components page (`AgentGUI` component). */
export interface AgentGUIInfo {
  name: string
  gui_id: string
  is_form: boolean
}

/** An intent defined in the agent Components page (`AgentIntent` component). */
export interface AgentIntentInfo {
  name: string
  id: string
}

/** An LLM defined in the agent Components page (`AgentLLM` component). */
export interface AgentLLMInfo {
  name: string
  provider: string
}

/** A RAG database defined in the agent Components page (`AgentRagElement` component). */
export interface AgentRAGInfo {
  name: string
}

/**
 * Service interface for bridging diagram data between different diagram types
 */
export interface IDiagramBridgeService {
  getClassDiagramData(): IClassDiagramData | null
  setClassDiagramData(data: IClassDiagramData): void
  getAvailableClasses(): IClassInfo[]
  getAvailableAssociations(
    sourceClassId: string,
    targetClassId: string,
    userProfile?: boolean
  ): IAssociationInfo[]
  clearDiagramData(): void
  hasClassDiagramData(): boolean
  getRelatedClasses(classId: string): IClassInfo[]
  getStateMachineDiagrams(): IDiagramReference[]
  setStateMachineDiagrams(diagrams: IDiagramReference[]): void
  getQuantumCircuitDiagrams(): IDiagramReference[]
  setQuantumCircuitDiagrams(diagrams: IDiagramReference[]): void
  getNeuralNetworkDiagrams(): IDiagramReference[]
  setNeuralNetworkDiagrams(diagrams: IDiagramReference[]): void
  getAgentPlatform(): string
  setAgentPlatform(platform: string): void
  // Agent components (populated by the webapp from the agent Components page)
  getAgentGUIs(): AgentGUIInfo[]
  setAgentGUIs(guis: AgentGUIInfo[]): void
  getAgentIntents(): AgentIntentInfo[]
  setAgentIntents(intents: AgentIntentInfo[]): void
  getAgentLLMs(): AgentLLMInfo[]
  setAgentLLMs(llms: AgentLLMInfo[]): void
  getAgentRAGs(): AgentRAGInfo[]
  setAgentRAGs(rags: AgentRAGInfo[]): void
}

const STEREOTYPE_INHERITANCE = "ClassInheritance"
const STEREOTYPE_REALIZATION = "ClassRealization"

/**
 * Instantiable classes only: plain and abstract classes, like develop's
 * `type === 'Class' || type === 'AbstractClass'` filter. Interfaces and
 * enumerations cannot be instantiated as objects.
 */
const isClassNode = (node: {
  type?: string
  data?: { stereotype?: string | null }
}): boolean => {
  if (!node || typeof node !== "object") return false
  if (node.type === "class") {
    const stereotype = node.data?.stereotype
    return stereotype !== "Interface" && stereotype !== "Enumeration"
  }
  // tolerate v3 element types that may have leaked through
  return node.type === "Class" || node.type === "AbstractClass"
}

/**
 * Implementation of the diagram bridge service.
 *
 * Same listener / singleton API as the v3 version. The cached payload is
 * `{nodes, edges}` instead of `{elements, relationships}`, and all the
 * readers walk the v4 arrays.
 */
export class DiagramBridgeService implements IDiagramBridgeService {
  private classDiagramData: IClassDiagramData | null = null
  private readonly STORAGE_KEY = "besser-class-diagram-bridge-data"
  private stateMachineDiagrams: IDiagramReference[] = []
  private quantumCircuitDiagrams: IDiagramReference[] = []
  private neuralNetworkDiagrams: IDiagramReference[] = []
  private agentPlatform: string = "websocket"

  /**
   * Set class diagram data and persist it
   */
  setClassDiagramData(data: IClassDiagramData): void {
    this.classDiagramData = data
    // Persist to localStorage as backup
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data))
    } catch (error) {
      log.warn("Failed to persist class diagram data to localStorage:", error)
    }
  }

  /**
   * Get class diagram data with fallback to localStorage
   */
  getClassDiagramData(): IClassDiagramData | null {
    // Try memory first
    if (this.classDiagramData) {
      return this.classDiagramData
    }

    // Fallback to localStorage
    try {
      const stored = localStorage.getItem(this.STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        // Tolerate legacy v3 cache shapes
        if (parsed && (parsed.nodes || parsed.elements)) {
          this.classDiagramData = {
            nodes: Array.isArray(parsed.nodes)
              ? parsed.nodes
              : Object.values(parsed.elements ?? {}),
            edges: Array.isArray(parsed.edges)
              ? parsed.edges
              : Object.values(parsed.relationships ?? {}),
          }
          return this.classDiagramData
        }
      }
    } catch (error) {
      log.warn("Failed to load class diagram data from localStorage:", error)
    }

    return null
  }

  /**
   * Get all classes that are related to the given class (excluding inheritance)
   */
  getRelatedClasses(classId: string): IClassInfo[] {
    const data = this.getClassDiagramData()
    if (!data) {
      return []
    }
    const relatedClassIds = this.relatedClassIds(classId, data, new Set())
    return this.getAvailableClasses().filter((cls) =>
      relatedClassIds.has(cls.id)
    )
  }

  /** `getRelatedClasses` by id; `visited` stops an inheritance cycle. */
  private relatedClassIds(
    classId: string,
    data: IClassDiagramData,
    visited: Set<string>
  ): Set<string> {
    visited.add(classId)
    // Only consider relationships that are not inheritance
    const relatedClassIds = new Set<string>()
    for (const rel of data.edges || []) {
      if (rel?.type !== STEREOTYPE_INHERITANCE && rel?.source && rel?.target) {
        if (rel.source === classId) {
          relatedClassIds.add(rel.target)
        }
        if (rel.target === classId) {
          relatedClassIds.add(rel.source)
        }
      }
    }

    // For each related class, check for inheritance relationships where the related class is the parent (target)
    const additionalRelatedClassIds = new Set<string>()
    relatedClassIds.forEach((relatedId) => {
      for (const rel of data.edges || []) {
        if (
          rel?.type === STEREOTYPE_INHERITANCE &&
          rel.target === relatedId &&
          rel.source
        ) {
          additionalRelatedClassIds.add(rel.source)
        }
      }
    })
    additionalRelatedClassIds.forEach((id) => relatedClassIds.add(id))

    // Check for inheritance relationships where classId is the source (child)
    for (const rel of data.edges || []) {
      if (
        rel?.type === STEREOTYPE_INHERITANCE &&
        rel.source === classId &&
        rel.target &&
        !visited.has(rel.target)
      ) {
        this.relatedClassIds(rel.target, data, visited).forEach((id) =>
          relatedClassIds.add(id)
        )
      }
    }
    return relatedClassIds
  }

  /**
   * Extract available classes from the class diagram data
   */
  getAvailableClasses(): IClassInfo[] {
    const data = this.getClassDiagramData()
    if (!data) {
      return []
    }

    try {
      return (data.nodes || [])
        .filter((node) => isClassNode(node))
        .map((node) => {
          const allAttributes = this.getAllAttributesWithInheritance(
            node.id,
            data
          )
          const nodeData = (node.data ?? {}) as { name?: string; icon?: string }
          return {
            id: node.id as string,
            name: nodeData.name ?? "",
            icon: nodeData.icon ?? "",
            attributes: allAttributes,
          }
        })
    } catch (error) {
      emitBesserError({
        kind: "diagramBridge.extractClasses",
        message: "Malformed class-diagram payload — failed to extract classes",
        cause: error,
      })
      return []
    }
  }

  /**
   * Get all attributes for a class including inherited attributes
   */
  private getAllAttributesWithInheritance(
    classId: string,
    data: IClassDiagramData
  ): IAttributeInfo[] {
    const attributes: IAttributeInfo[] = []
    const visited = new Set<string>()

    const findNode = (id: string) =>
      (data.nodes || []).find((n) => n?.id === id)

    const collectAttributes = (
      currentClassId: string,
      isInherited: boolean = false
    ) => {
      if (visited.has(currentClassId)) {
        return // Prevent infinite loops in case of circular inheritance
      }
      visited.add(currentClassId)

      const currentClass = findNode(currentClassId)
      if (!currentClass || !isClassNode(currentClass)) {
        return
      }

      // v4: attributes is an array of {id, name, attributeType, visibility, defaultValue}
      const memberRows = (currentClass.data?.attributes ?? []) as Array<{
        id: string
        name: string
        attributeType?: string
        visibility?: string
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        defaultValue?: any
      }>
      const classAttributes = memberRows.map((attr) => ({
        id: attr.id,
        name: attr.name,
        type: attr.attributeType || "str",
        visibility: attr.visibility || "public",
        defaultValue: attr.defaultValue,
        sourceClass: currentClass.data?.name ?? "",
        isInherited,
      }))

      // Add to beginning for proper inheritance order (parent first)
      attributes.unshift(...classAttributes)

      // Find parent classes through inheritance relationships
      // In inheritance: source = child class, target = parent class
      const inheritanceRelationships = (data.edges || []).filter(
        (rel) =>
          rel?.type === STEREOTYPE_INHERITANCE && rel.source === currentClassId
      )

      inheritanceRelationships.forEach((rel) => {
        if (rel?.target) {
          collectAttributes(rel.target, true)
        }
      })
    }

    collectAttributes(classId)

    // Remove duplicates and return clean attribute info
    const uniqueAttributes = new Map<string, IAttributeInfo>()
    attributes.forEach((attr) => {
      if (!uniqueAttributes.has(attr.id)) {
        uniqueAttributes.set(attr.id, {
          id: attr.id,
          name: attr.name,
          type: attr.type,
          visibility: attr.visibility,
          defaultValue: attr.defaultValue,
        })
      }
    })

    return Array.from(uniqueAttributes.values())
  }

  /**
   * Get associations between two specific classes, including inherited associations
   */
  /**
   * Associations between two classes, including inherited ones. For two
   * user-profile boxes (`userProfile`), also the associations that route through
   * a hidden grouping container (`services/userMetaModel/hidden-containers.ts`):
   * the profile canvas hides `Accessibility` / `Competence` and attaches their
   * children (`Disability`, `Skill`, …) directly under `User`, though the
   * metamodel has no direct `User → Disability` association. For every hidden
   * container with a direct association to both classes, a `source → target`
   * association is offered under a synthetic `bridge:` id.
   */
  getAvailableAssociations(
    sourceClassId: string,
    targetClassId: string,
    userProfile = false
  ): IAssociationInfo[] {
    const direct = this.getDirectAssociations(sourceClassId, targetClassId)
    if (!userProfile) return direct
    const merged = [...direct]
    const seen = new Set(direct.map((association) => association.id))
    for (const association of this.getBridgedAssociations(
      sourceClassId,
      targetClassId
    )) {
      if (seen.has(association.id)) continue
      seen.add(association.id)
      merged.push(association)
    }
    return merged
  }

  /** Associations through a hidden grouping container, presented as direct `source → target` ones. */
  private getBridgedAssociations(
    sourceClassId: string,
    targetClassId: string
  ): IAssociationInfo[] {
    if (sourceClassId === targetClassId) return []
    const bridged: IAssociationInfo[] = []
    for (const container of this.getAvailableClasses()) {
      if (!isHiddenUserModelContainer(container.name)) continue
      if (container.id === sourceClassId || container.id === targetClassId)
        continue
      if (this.getDirectAssociations(sourceClassId, container.id).length === 0)
        continue
      for (const association of this.getDirectAssociations(
        container.id,
        targetClassId
      )) {
        bridged.push({
          id: `bridge:${sourceClassId}:${association.id}`,
          name: association.name,
          source: { element: sourceClassId },
          target: {
            element: targetClassId,
            role: association.target?.role,
            multiplicity: association.target?.multiplicity,
          },
        })
      }
    }
    return bridged
  }

  /** Associations declared directly between two classes (or their hierarchies), in either direction. */
  private getDirectAssociations(
    sourceClassId: string,
    targetClassId: string
  ): IAssociationInfo[] {
    const data = this.getClassDiagramData()
    if (!data?.edges) {
      return []
    }

    try {
      const sourceClassIds = this.getAllClassesInHierarchy(sourceClassId)
      const targetClassIds = this.getAllClassesInHierarchy(targetClassId)

      const associations: IAssociationInfo[] = []
      const seenAssociationIds = new Set<string>()

      sourceClassIds.forEach((srcId) => {
        targetClassIds.forEach((tgtId) => {
          for (const edge of data.edges) {
            const isAssociationType =
              edge?.type !== STEREOTYPE_INHERITANCE &&
              edge?.type !== STEREOTYPE_REALIZATION
            if (!isAssociationType) continue

            const matches =
              (edge.source === srcId && edge.target === tgtId) ||
              (edge.source === tgtId && edge.target === srcId)
            if (!matches) continue

            if (!seenAssociationIds.has(edge.id)) {
              seenAssociationIds.add(edge.id)
              const ed = (edge.data ?? {}) as {
                name?: string
                sourceRole?: string
                sourceMultiplicity?: string
                targetRole?: string
                targetMultiplicity?: string
              }
              associations.push({
                id: edge.id,
                name: ed.name,
                source: {
                  element: edge.source ?? "",
                  role: ed.sourceRole,
                  multiplicity: ed.sourceMultiplicity,
                },
                target: {
                  element: edge.target ?? "",
                  role: ed.targetRole,
                  multiplicity: ed.targetMultiplicity,
                },
              })
            }
          }
        })
      })

      return associations
    } catch (error) {
      emitBesserError({
        kind: "diagramBridge.extractAssociations",
        message:
          "Malformed class-diagram payload — failed to extract associations",
        cause: error,
      })
      return []
    }
  }

  /**
   * Get all classes in the inheritance hierarchy for a given class (including the class itself)
   */
  private getAllClassesInHierarchy(classId: string): string[] {
    const data = this.getClassDiagramData()
    if (!data) {
      return [classId]
    }

    const allClasses = new Set<string>()
    const visited = new Set<string>()

    const findNode = (id: string) =>
      (data.nodes || []).find((n) => n?.id === id)

    const collectHierarchy = (currentClassId: string) => {
      if (visited.has(currentClassId)) {
        return
      }
      visited.add(currentClassId)

      const currentClass = findNode(currentClassId)
      if (!currentClass || !isClassNode(currentClass)) {
        return
      }

      allClasses.add(currentClassId)

      // Parents
      const parents = (data.edges || []).filter(
        (rel) =>
          rel?.type === STEREOTYPE_INHERITANCE && rel.source === currentClassId
      )
      parents.forEach((rel) => {
        if (rel?.target) collectHierarchy(rel.target)
      })

      // Children
      const children = (data.edges || []).filter(
        (rel) =>
          rel?.type === STEREOTYPE_INHERITANCE && rel.target === currentClassId
      )
      children.forEach((rel) => {
        if (rel?.source) collectHierarchy(rel.source)
      })
    }

    collectHierarchy(classId)
    return Array.from(allClasses)
  }

  /**
   * Clear all stored diagram data
   */
  clearDiagramData(): void {
    this.classDiagramData = null
    try {
      localStorage.removeItem(this.STORAGE_KEY)
    } catch (error) {
      log.warn("Failed to clear class diagram data from localStorage:", error)
    }
  }

  /**
   * Check if class diagram data is available
   */
  hasClassDiagramData(): boolean {
    return this.getClassDiagramData() !== null
  }

  /**
   * Name for an object link whose association has no explicit name. The link
   * becomes a B-UML named element, so the result holds no spaces or hyphens.
   */
  getRelationshipDisplayName(
    relationship: IAssociationInfo,
    sourceObjectName?: string,
    targetObjectName?: string
  ): string {
    if (relationship.name && relationship.name.trim()) {
      return relationship.name
    }

    const toName = (s: string) => s.trim().replace(/[^\p{L}\p{N}_]+/gu, "_")
    const sourceRole = relationship.source?.role?.trim()
    const targetRole = relationship.target?.role?.trim()
    if (sourceRole && targetRole) {
      return `${toName(sourceRole)}_${toName(targetRole)}`
    }

    // Multiplicities ("1", "0..*") are not names, so they are not used.
    if (sourceObjectName?.trim() && targetObjectName?.trim()) {
      return `${toName(sourceObjectName)}_${toName(targetObjectName)}`
    }

    return `Association_${toName(relationship.id.substring(0, 8))}`
  }

  /**
   * Get class by ID for verification purposes
   */
  getClassById(classId: string): IClassInfo | null {
    const availableClasses = this.getAvailableClasses()
    return availableClasses.find((cls) => cls.id === classId) || null
  }

  /**
   * Get inheritance hierarchy for a class (for debugging/display purposes)
   */
  getClassHierarchy(classId: string): string[] {
    const data = this.getClassDiagramData()
    if (!data) {
      return []
    }

    const hierarchy: string[] = []
    const visited = new Set<string>()

    const findNode = (id: string) =>
      (data.nodes || []).find((n) => n?.id === id)

    const collectHierarchy = (currentClassId: string) => {
      if (visited.has(currentClassId)) {
        return
      }
      visited.add(currentClassId)

      const currentClass = findNode(currentClassId)
      if (!currentClass || !isClassNode(currentClass)) {
        return
      }
      hierarchy.push((currentClass.data?.name as string) ?? "")

      const inheritanceRelationships = (data.edges || []).filter(
        (rel) =>
          rel?.type === STEREOTYPE_INHERITANCE && rel.source === currentClassId
      )

      inheritanceRelationships.forEach((rel) => {
        if (rel?.target) collectHierarchy(rel.target)
      })
    }

    collectHierarchy(classId)
    return hierarchy
  }

  /**
   * Get available state machine diagram references
   */
  getStateMachineDiagrams(): IDiagramReference[] {
    return this.stateMachineDiagrams
  }

  /**
   * Set available state machine diagram references
   */
  setStateMachineDiagrams(diagrams: IDiagramReference[]): void {
    this.stateMachineDiagrams = diagrams
  }

  /**
   * Get available quantum circuit diagram references
   */
  getQuantumCircuitDiagrams(): IDiagramReference[] {
    return this.quantumCircuitDiagrams
  }

  /**
   * Set available quantum circuit diagram references
   */
  setQuantumCircuitDiagrams(diagrams: IDiagramReference[]): void {
    this.quantumCircuitDiagrams = diagrams
  }

  /**
   * Get available neural network (NNDiagram) references — the targets a
   * method with `implementationType: 'neural_network'` can point at.
   */
  getNeuralNetworkDiagrams(): IDiagramReference[] {
    return this.neuralNetworkDiagrams
  }

  /**
   * Set available neural network (NNDiagram) references
   */
  setNeuralNetworkDiagrams(diagrams: IDiagramReference[]): void {
    this.neuralNetworkDiagrams = diagrams
  }

  /**
   * Get the currently configured agent platform (e.g. 'websocket',
   * 'telegram'). Set by the webapp whenever the active diagram's platform
   * config changes; the AgentState inspector reads it to gate the
   * WebSocket-only reply types.
   */
  getAgentPlatform(): string {
    return this.agentPlatform
  }

  /**
   * Set the active agent platform so editor components can react to it.
   * Empty / falsy input falls back to the default `websocket`.
   */
  setAgentPlatform(platform: string): void {
    this.agentPlatform = platform || "websocket"
  }

  // ── Agent components ─────────────────────────────────────────────────
  // Intents, LLMs, RAG databases and GUIs live off-canvas in the agent
  // diagram's `model.components` (agent Components page). The webapp is
  // the single writer of these lists; agent inspectors read them to offer
  // intent / LLM / RAG / GUI dropdowns.

  private agentGUIs: AgentGUIInfo[] = []
  private agentIntents: AgentIntentInfo[] = []
  private agentLLMs: AgentLLMInfo[] = []
  private agentRAGs: AgentRAGInfo[] = []

  getAgentGUIs(): AgentGUIInfo[] {
    return this.agentGUIs
  }

  setAgentGUIs(guis: AgentGUIInfo[]): void {
    this.agentGUIs = guis || []
  }

  getAgentIntents(): AgentIntentInfo[] {
    return this.agentIntents
  }

  setAgentIntents(intents: AgentIntentInfo[]): void {
    this.agentIntents = intents || []
  }

  getAgentLLMs(): AgentLLMInfo[] {
    return this.agentLLMs
  }

  setAgentLLMs(llms: AgentLLMInfo[]): void {
    this.agentLLMs = llms || []
  }

  getAgentRAGs(): AgentRAGInfo[] {
    return this.agentRAGs
  }

  setAgentRAGs(rags: AgentRAGInfo[]): void {
    this.agentRAGs = rags || []
  }
}

/**
 * Singleton instance of the diagram bridge service
 */
export const diagramBridge = new DiagramBridgeService()
