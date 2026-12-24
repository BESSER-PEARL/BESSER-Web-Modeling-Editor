import type { Edge, Node } from "@xyflow/react"
import { flipEdge } from "./edgeUtils"
import { nodeRects } from "./floatingEdges"
import { erCardinalityToUML, parseMultiplicity } from "./multiplicity"
import { normalizeEdgeNavigability, supportsNavigability } from "./uml-association-navigability"

/** How many of one class belong to a record of the other: a sentence of `relation.*` with its numbers. */
export interface RelationCount {
  key: "any" | "exactly" | "optional" | "atLeast" | "between"
  min: string
  max: string
}

/** The words for a multiplicity; null when it is none. */
export function relationCount(multiplicity: string | null | undefined): RelationCount | null {
  // No multiplicity is 1 to the backend.
  const parsed = parseMultiplicity(erCardinalityToUML(multiplicity ?? "").trim() || "1")
  if (!parsed || !/^\d+$/.test(parsed.min) || !/^(\d+|\*)$/.test(parsed.max)) return null
  const { min, max } = parsed
  const words = (key: RelationCount["key"]) => ({ key, min, max })
  if (max === "*") return words(Number(min) === 0 ? "any" : "atLeast")
  if (Number(min) > Number(max)) return null
  if (Number(min) === Number(max)) return words("exactly")
  return words(Number(min) === 0 && Number(max) === 1 ? "optional" : "between")
}

/** Whether a relation of this type says how many of each class belong together. */
export const hasRelationWords = (type: string | undefined): boolean => supportsNavigability(type)

/** What a relation says about one of its classes: a sentence of `relation.*` with its names and numbers. */
export interface RelationSentence extends RelationCount {
  id: string
  from: string
  to: string
  /** What the class belongs to instead of what it has. */
  isBelonging: boolean
}

/** What a relation between two classes says, in one sentence for each of them; null when that cannot be said. */
export function relationSentences(edge: Edge, nodes: Node[], unnamed: string): RelationSentence[] | null {
  const isSelf = edge.source === edge.target
  const end = (side: "source" | "target") => {
    const name = String(nodes.find(({ id }) => id === edge[side])?.data.name ?? "").trim() || unnamed
    // Only the role tells the two ends of a relation of a class with itself apart.
    const role = isSelf ? String(edge.data?.[`${side}Role`] ?? "").trim() : ""
    return {
      id: edge[side],
      name,
      role,
      asOther: role ? `${name} (${role})` : name,
      count: relationCount(edge.data?.[`${side}Multiplicity`] as string | undefined),
    }
  }
  const [source, target] = [end("source"), end("target")]
  if (!source.count || !target.count) return null

  // From left to right, or top down, so that turning the relation round changes the numbers only.
  // In a class linked to itself the whole, which is the target, comes before its parts.
  const rects = nodeRects(nodes)
  const [a, b] = [rects.get(source.id), rects.get(target.id)]
  const isTargetFirst = isSelf
    ? edge.type === "ClassComposition" || edge.type === "ClassAggregation"
    : !!a && !!b && (b.x - a.x || b.y - a.y) < 0
  const ends = isTargetFirst ? [target, source] : [source, target]
  // "Each Person has any number of Person" and "has 0 or 1 Person" would contradict each other.
  const isUnclear = isSelf && (!source.role || !target.role || source.role === target.role)
  return ends.map((from, i) => {
    const to = ends[1 - i]
    return { ...to.count!, id: from.id, from: from.name, to: to.asOther, isBelonging: isUnclear && i === 1 }
  })
}

/**
 * The relation as if it had been drawn from its other class: the classes change places, with their role names and
 * navigability, and the multiplicities stay. In a composition the other class becomes the whole.
 */
export const turnRelationRound = <E extends Edge>(edge: E): E =>
  normalizeEdgeNavigability(
    flipEdge(normalizeEdgeNavigability(edge), [
      ["sourceRole", "targetRole"],
      ["sourceNavigable", "targetNavigable"],
    ])
  )

/** Whether turning the relation round says something else. */
export function canTurnRelationRound(edge: Edge, nodes: Node[]): boolean {
  const said = (e: Edge) => relationSentences(e, nodes, "")?.map((sentence) => JSON.stringify(sentence)).sort().join()
  return said(edge) !== said(turnRelationRound(edge))
}
