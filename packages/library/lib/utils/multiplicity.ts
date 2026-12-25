import type { Edge } from "@xyflow/react"
import { supportsNavigability } from "./uml-association-navigability"

/**
 * Parse a UML multiplicity string into an explicit {min, max} pair.
 * Accepts the range form ("1..1", "0..*", "2..5") and the UML shorthands:
 * "1" == "1..1", "*" == "0..*". The "*" token is preserved in `max`; the
 * caller maps it to the target notation (UML `*` or ER `N`). Returns `null`
 * for unparseable input so the caller can fall back to the original text.
 */
export const parseMultiplicity = (value: string): { min: string; max: string } | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.includes('..')) {
    const parts = trimmed.split('..');
    if (parts.length !== 2) return null;
    const min = parts[0].trim();
    const max = parts[1].trim();
    if (!min || !max) return null;
    return { min, max };
  }
  if (trimmed === '*') return { min: '0', max: '*' };
  return { min: trimmed, max: trimmed };
};

/**
 * Transform a UML multiplicity into an ER/Chen-style "(min,max)" cardinality.
 * Both UML range form and shorthands map to the same ER pair, so that "1"
 * and "1..1" both become "(1,1)", and "*" and "0..*" both become "(0,N)".
 * Unparseable input is returned unchanged to preserve user intent.
 */
export const toERCardinality = (multiplicity: string | undefined): string => {
  if (!multiplicity) return '';
  const parsed = parseMultiplicity(multiplicity);
  if (!parsed) return multiplicity;
  const max = parsed.max === '*' ? 'N' : parsed.max;
  return `(${parsed.min},${max})`;
};

/**
 * Inverse of toERCardinality: normalize an ER-style "(min,max)" input to
 * the UML storage form. "(0,N)" -> "0..*", "(1,1)" -> "1..1", "(2,5)" ->
 * "2..5". "N"/"n" in the max position map to "*". Input that is not wrapped
 * in parentheses is assumed to already be UML form and returned unchanged —
 * the function is safe to call on every multiplicity value regardless of
 * which syntax the user typed.
 */
export const erCardinalityToUML = (value: string | undefined): string => {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) {
    return value;
  }
  const inner = trimmed.slice(1, -1);
  const parts = inner.split(',');
  if (parts.length !== 2) return value;
  const min = parts[0].trim();
  const rawMax = parts[1].trim();
  if (!min || !rawMax) return value;
  const max = /^n$/i.test(rawMax) ? '*' : rawMax;
  return `${min}..${max}`;
};

/** The multiplicities most relations have, offered by name in the properties of a relation. */
export const COMMON_MULTIPLICITIES = ["1", "0..1", "0..*", "1..*"] as const

/** How many a multiplicity allows, as a phrase of `popup.multiplicityWords.*` with its numbers. */
export interface MultiplicityWords {
  key: "any" | "exactly" | "optional" | "atLeast" | "between"
  min: string
  max: string
}

/** The words for a multiplicity in UML or ER form; null for an empty or unreadable one. */
export const multiplicityWords = (multiplicity: string | null | undefined): MultiplicityWords | null => {
  const parsed = parseMultiplicity(erCardinalityToUML(multiplicity ?? ""))
  if (!parsed || !/^\d+$/.test(parsed.min) || !/^(\d+|\*)$/.test(parsed.max)) return null
  const { min, max } = parsed
  const words = (key: MultiplicityWords["key"]) => ({ key, min, max })
  if (max === "*") return words(Number(min) === 0 ? "any" : "atLeast")
  if (Number(min) > Number(max)) return null
  if (min === max) return words("exactly")
  return words(min === "0" && max === "1" ? "optional" : "between")
}

type End = "source" | "target"
const otherEnd = (end: End): End => (end === "source" ? "target" : "source")

/**
 * The end that has the `1` of a relation whose multiplicities nobody edited:
 * the class it was drawn from, in a composition the whole (the diamond).
 */
const newRelationOneEnd = ({ type, data }: Edge): End | undefined => {
  const drawnFrom = data?.multiplicitiesAsDrawn
  if (drawnFrom !== "source" && drawnFrom !== "target") return undefined
  return type === "ClassComposition" || type === "ClassAggregation" ? "target" : drawnFrom
}

/**
 * Gives each relation whose multiplicities nobody edited
 * (`data.multiplicitiesAsDrawn`) `1` and `0..*`, or `0..1` and `0..*` when
 * - one of its classes takes part in a generalization, as parent or child, or
 * - it is part of a circle of relations in which each class needs the next one:
 *   none of them could get a first record.
 *
 * It reads only the relations as they are now, never the order they were drawn
 * in. The diagram store runs it after every change of the edges. Returns
 * `edges` itself when there is nothing to change.
 */
export const applyNewRelationMultiplicities = (edges: Edge[]): Edge[] => {
  if (!edges.some(newRelationOneEnd)) return edges

  const inherits = new Set(
    edges.flatMap((e) => (e.type === "ClassInheritance" ? [e.source, e.target] : []))
  )
  /** The classes of which a record of each class needs one. */
  const needs = new Map<string, Set<string>>()
  for (const edge of edges) {
    if (!supportsNavigability(edge.type)) continue
    const one = newRelationOneEnd(edge)
    for (const end of ["source", "target"] as const) {
      const isNeeded = one
        ? end === one && !inherits.has(edge.source) && !inherits.has(edge.target)
        : // No multiplicity is 1 to the backend.
          parseMultiplicity(String(edge.data?.[`${end}Multiplicity`] ?? ""))?.min !== "0"
      const other = edge[otherEnd(end)]
      if (isNeeded) needs.set(other, (needs.get(other) ?? new Set()).add(edge[end]))
    }
  }
  const leadsTo = (from: string, to: string) => {
    const seen = new Set([from])
    // A Set also visits what is added while it is being read.
    for (const id of seen) {
      if (id === to) return true
      needs.get(id)?.forEach((next) => seen.add(next))
    }
    return false
  }

  let changed = false
  const next = edges.map((edge) => {
    const one = newRelationOneEnd(edge)
    if (!one) return edge
    const { sourceMultiplicity, targetMultiplicity, multiplicitiesAsDrawn, ...rest } = edge.data!
    // A generalization has none, and starts over when it becomes an association.
    let data: Edge["data"] = rest
    if (supportsNavigability(edge.type)) {
      const isOptional =
        inherits.has(edge.source) ||
        inherits.has(edge.target) ||
        leadsTo(edge[one], edge[otherEnd(one)])
      const least = isOptional ? "0..1" : "1"
      const [source, target] = one === "source" ? [least, "0..*"] : ["0..*", least]
      if (sourceMultiplicity === source && targetMultiplicity === target) return edge
      data = { ...rest, sourceMultiplicity: source, targetMultiplicity: target, multiplicitiesAsDrawn }
    }
    changed = true
    return { ...edge, data }
  })
  return changed ? next : edges
}
