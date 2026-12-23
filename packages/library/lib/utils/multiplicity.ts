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

/** Relations between classes whose ends have a multiplicity. */
export const ASSOCIATION_TYPES: ReadonlyArray<string> = [
  "ClassBidirectional",
  "ClassUnidirectional",
  "ClassComposition",
  "ClassAggregation",
]

export type RelationEnd = "source" | "target"

/** Any v4 edge-shaped value; the data fields are read loosely. */
type RelationLike = {
  id?: string
  type?: string
  source?: string
  target?: string
  data?: object | null
}

const dataOf = (edge: RelationLike) => (edge.data ?? {}) as Record<string, unknown>

/** The end that has the `1`: the whole, where the diamond sits, else the class the line was drawn from. */
const oneEndOf = (type: string | undefined, drawnFrom: RelationEnd): RelationEnd =>
  type === "ClassComposition" || type === "ClassAggregation" ? "target" : drawnFrom

export const otherEnd = (end: RelationEnd): RelationEnd => (end === "source" ? "target" : "source")

/** Whether an end may stay empty. Without a multiplicity it is `1` to the backend. */
const isOptional = (multiplicity: unknown): boolean =>
  typeof multiplicity === "string" && parseMultiplicity(multiplicity)?.min === "0"

const isGeneralization = ({ type }: RelationLike): boolean => type === "ClassInheritance"

/**
 * Whether the first record of `classId` needs one of `otherId`, directly or
 * through further classes. It needs what its parents need too, and what a
 * parent needs is needed by every class below it. The backend's "mandatory
 * creation cycle" check follows the same ends but no generalizations, so it
 * does not warn about a circle that one of them closes.
 */
const needsFirst = (classId: string, otherId: string, edges: readonly RelationLike[]): boolean => {
  const needed = new Set([classId])
  // A Set also visits what is added while it is being read.
  for (const id of needed) {
    if (id === otherId) return true
    for (const edge of edges) {
      const { type, source, target } = edge
      if (!source || !target) continue
      if (isGeneralization(edge) && source === id) needed.add(target)
      if (!ASSOCIATION_TYPES.includes(type ?? "")) continue
      const { sourceMultiplicity, targetMultiplicity } = dataOf(edge)
      if (source === id && !isOptional(targetMultiplicity)) needed.add(target)
      if (target === id && !isOptional(sourceMultiplicity)) needed.add(source)
    }
  }
  return false
}

/**
 * Whether a `1` at the `one` end leaves no class to start with. Also when the
 * other end inherits from it: an abstract parent has no records of its own, so
 * the first one may have to be of the very class that needs it.
 */
const closesLoop = (edge: RelationLike, one: RelationEnd, edges: readonly RelationLike[]): boolean => {
  const [oneId, manyId] = [edge[one] ?? "", edge[otherEnd(one)] ?? ""]
  const others = edges.filter((other) => other.id !== edge.id)
  return (
    needsFirst(oneId, manyId, others) || needsFirst(manyId, oneId, others.filter(isGeneralization))
  )
}

/**
 * The multiplicities of a relation nobody edited: one to many, read from the
 * class the line was drawn from. In a composition the whole is the one. It is
 * `0..1` instead of `1` where a `1` would leave no class to start with: on a
 * class related to itself, between a class and one it inherits from, or when
 * the other relations (`edges`) already make the one side need the many side.
 * A generalization has no multiplicities.
 *
 * `multiplicitiesAsDrawn` keeps the end the line was drawn from, so the numbers
 * come back to the same classes after any type change or flip, see
 * `relationDrawnFrom`.
 *
 * Only for relations being created and those still marked. A stored relation
 * without multiplicities means 1 to 1 to the backend and must keep that meaning.
 */
export const multiplicitiesAsDrawn = (
  edge: RelationLike,
  edges: readonly RelationLike[] = [],
  drawnFrom: RelationEnd = "source"
): Record<string, string> => {
  const mark = { multiplicitiesAsDrawn: drawnFrom }
  if (!ASSOCIATION_TYPES.includes(edge.type ?? "")) return mark
  const one = oneEndOf(edge.type, drawnFrom)
  const many = otherEnd(one)
  return {
    [`${one}Multiplicity`]: closesLoop(edge, one, edges) ? "0..1" : "1",
    [`${many}Multiplicity`]: "0..*",
    ...mark,
  }
}

/**
 * The end an unedited relation was drawn from, or `undefined` when its
 * multiplicities were given. The numbers alone cannot tell: 1 and 0..* is also
 * what people type and what saved and imported relations have most. Only a
 * relation marked when it was drawn counts, until its multiplicities are edited
 * (which removes the mark) or an end gets a role: a role says which class the
 * number beside it belongs to.
 */
export const relationDrawnFrom = (edge: RelationLike): RelationEnd | undefined => {
  const data = dataOf(edge)
  const drawnFrom = data.multiplicitiesAsDrawn
  if (drawnFrom !== "source" && drawnFrom !== "target") return undefined
  if (data.sourceRole || data.targetRole) return undefined
  const one = oneEndOf(edge.type, drawnFrom)
  const numbers = [data[`${one}Multiplicity`], data[`${otherEnd(one)}Multiplicity`]]
  const unedited = ASSOCIATION_TYPES.includes(edge.type ?? "")
    ? (numbers[0] === "1" || numbers[0] === "0..1") && numbers[1] === "0..*"
    : !numbers[0] && !numbers[1]
  return unedited ? drawnFrom : undefined
}

/**
 * `1` or `0..1` for a relation whose multiplicities nobody edited, at the end
 * that has it now; nothing for any other. A role does not matter here: the
 * number stays at its class.
 */
export const oneEndAsDrawn = (
  edge: RelationLike,
  edges: readonly RelationLike[]
): Record<string, string> => {
  const data = dataOf(edge)
  if (!data.multiplicitiesAsDrawn || !ASSOCIATION_TYPES.includes(edge.type ?? "")) return {}
  const one: RelationEnd = data.sourceMultiplicity === "0..*" ? "target" : "source"
  const numbers = [data[`${one}Multiplicity`], data[`${otherEnd(one)}Multiplicity`]]
  if ((numbers[0] !== "1" && numbers[0] !== "0..1") || numbers[1] !== "0..*") return {}
  return { [`${one}Multiplicity`]: closesLoop(edge, one, edges) ? "0..1" : "1" }
}

/**
 * The relations after a change to the diagram's generalizations. One that closes
 * a loop has no multiplicity of its own to give way, so a relation still as
 * drawn does, the newest first: the result is the one of drawing the
 * generalization before them. Only what this change decides is written, and
 * nothing when the generalizations are the same, so other edits never touch
 * another relation.
 */
export const followGeneralizations = <E extends RelationLike>(before: readonly E[], after: E[]): E[] => {
  const generalizations = (edges: readonly E[]) =>
    edges.filter(isGeneralization).map(({ source, target }) => `${source} ${target}`).sort().join()
  if (generalizations(before) === generalizations(after)) return after
  const settled = [...after]
  for (let i = settled.length - 1; i >= 0; i--) {
    const edge = settled[i]
    const earlier = before.find(({ id }) => id === edge.id)
    const was = Object.values(earlier ? oneEndAsDrawn(earlier, before) : {})[0]
    const [end, now] = Object.entries(oneEndAsDrawn(edge, settled))[0] ?? []
    if (end && now !== was) settled[i] = { ...edge, data: { ...edge.data, [end]: now } }
  }
  return settled
}
