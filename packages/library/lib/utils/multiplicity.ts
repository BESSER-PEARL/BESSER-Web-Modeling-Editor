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

export type NewRelationMultiplicities = {
  sourceMultiplicity: string
  targetMultiplicity: string
  multiplicitiesAsDrawn: true
}

/**
 * The multiplicities a new relation between two classes starts with: one to
 * many, read from the class the line was drawn from. In a composition the
 * whole (the target end, where the diamond sits) is the one. A class related
 * to itself gets `0..1` instead of `1`: with `1`, its first record would need
 * an earlier one. Other edge types have no multiplicities.
 *
 * `multiplicitiesAsDrawn` says that the editor chose them, see
 * `hasMultiplicitiesAsDrawn`.
 *
 * Only for relations being created. A stored relation without multiplicities
 * means 1 to 1 to the backend and must keep that meaning.
 */
export const newRelationMultiplicities = (edge: {
  type?: string
  source?: string
  target?: string
}): NewRelationMultiplicities | undefined => {
  const one = edge.source && edge.source === edge.target ? "0..1" : "1"
  switch (edge.type) {
    case "ClassBidirectional":
      return { sourceMultiplicity: one, targetMultiplicity: "0..*", multiplicitiesAsDrawn: true }
    case "ClassComposition":
      return { sourceMultiplicity: "0..*", targetMultiplicity: one, multiplicitiesAsDrawn: true }
    default:
      return undefined
  }
}

/**
 * Whether a relation still has the multiplicities it was drawn with, so they
 * may follow its type. The numbers alone cannot tell: 1 and 0..* is also what
 * people type and what saved and imported relations have most. Only a relation
 * marked when it was drawn counts, until its multiplicities are edited (the
 * panel removes the mark) or an end gets a role: a role says which class the
 * number beside it belongs to.
 */
export const hasMultiplicitiesAsDrawn = (edge: {
  type?: string
  source?: string
  target?: string
  data?: object | null
}): boolean => {
  const initial = newRelationMultiplicities(edge)
  const data = edge.data as Record<string, unknown> | null | undefined
  return (
    !!initial &&
    data?.multiplicitiesAsDrawn === true &&
    data.sourceMultiplicity === initial.sourceMultiplicity &&
    data.targetMultiplicity === initial.targetMultiplicity &&
    !data.sourceRole &&
    !data.targetRole
  )
}
