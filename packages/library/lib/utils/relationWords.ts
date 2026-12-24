import type { Edge } from "@xyflow/react"
import { flipEdge } from "./edgeUtils"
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

/** Whether turning the relation round says something else. */
export function canTurnRelationRound({ data }: Edge): boolean {
  const [source, target] = [data?.sourceMultiplicity, data?.targetMultiplicity].map((multiplicity) =>
    JSON.stringify(relationCount(multiplicity as string | undefined))
  )
  return source !== target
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
