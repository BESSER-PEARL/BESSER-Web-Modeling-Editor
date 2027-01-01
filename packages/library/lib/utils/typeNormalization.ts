/**
 * Pure type-normalization helpers extracted from
 * `v3 source: common/uml-classifier/uml-classifier-member.ts`.
 *
 * No React, no Redux. Used by:
 * - the new lib's properties panel and inline class-row editor on commit,
 * - JSON round-trip migrators (TS + Python parity expected here).
 */

/**
 * Type alias mapping for normalizing types from various sources
 * (agent responses, imports, etc.)
 */
export const TYPE_ALIASES: Record<string, string> = {
  // String variants
  string: "str",
  String: "str",
  STRING: "str",
  // Integer variants
  integer: "int",
  Integer: "int",
  INTEGER: "int",
  long: "int",
  Long: "int",
  // Float/Double variants
  double: "float",
  Double: "float",
  DOUBLE: "float",
  Float: "float",
  FLOAT: "float",
  number: "float",
  Number: "float",
  decimal: "float",
  Decimal: "float",
  // Boolean variants
  boolean: "bool",
  Boolean: "bool",
  BOOLEAN: "bool",
  // Date variants
  Date: "date",
  DATE: "date",
  // DateTime variants
  DateTime: "datetime",
  DATETIME: "datetime",
  Timestamp: "datetime",
  timestamp: "datetime",
  // Time variants
  Time: "time",
  TIME: "time",
  // Any variants
  object: "any",
  Object: "any",
  void: "any",
  Void: "any",
}

/**
 * Normalize a type string to the canonical Python-style type.
 * Returns 'str' for empty input. Preserves unknown custom types verbatim.
 */
export const normalizeType = (type: string): string => {
  if (!type) return "str"
  const trimmed = type.trim()
  return TYPE_ALIASES[trimmed] || trimmed
}

/**
 * Primitive type catalogue, mirrored verbatim from the v3 fork
 * (`v3 source: uml-classifier-attribute-update.tsx`). Anything
 * outside this list is committed as a "custom" type after running
 * through `normalizeType()` so aliases (`String` → `str`) collapse
 * before reaching the round-trip layer.
 */
export const PRIMITIVE_TYPES: { value: string; label: string }[] = [
  { value: "str", label: "str (string)" },
  { value: "int", label: "int (integer)" },
  { value: "float", label: "float (double)" },
  { value: "bool", label: "bool (boolean)" },
  { value: "date", label: "date" },
  { value: "datetime", label: "datetime" },
  { value: "time", label: "time" },
  { value: "timedelta", label: "timedelta" },
  { value: "any", label: "any" },
]

/**
 * The words BESSER reads as a primitive type, in any capitals
 * (`VALID_PRIMITIVE_TYPES` in the backend's `constants.py`).
 */
const PRIMITIVE_WORDS = new Set([
  "str", "string", "text", "char",
  "int", "integer", "long", "short",
  "float", "double", "real", "number", "decimal",
  "bool", "boolean",
  "date", "localdate",
  "datetime", "localdatetime", "timestamp",
  "time", "localtime",
  "timedelta", "duration",
  "any",
])

/** Whether the generators read this type as a primitive one, also where the editor keeps it as written. */
export const isPrimitiveWord = (type: string): boolean =>
  PRIMITIVE_WORDS.has(type.trim().toLowerCase())

export const isPrimitiveType = (t: string | undefined): boolean =>
  !!t && PRIMITIVE_TYPES.some((p) => p.value === t)

/** Visibility values supported by UML classifier members. */
export type Visibility = "public" | "private" | "protected" | "package"

/** Visibility symbol mapping (the canonical UML form). */
export const VISIBILITY_SYMBOLS: Record<Visibility, string> = {
  public: "+",
  private: "-",
  protected: "#",
  package: "~",
}

/** Inverse of VISIBILITY_SYMBOLS, for legacy-format parsing. */
export const SYMBOL_TO_VISIBILITY: Record<string, Visibility> = {
  "+": "public",
  "-": "private",
  "#": "protected",
  "~": "package",
}
