/**
 * The text of an OCL constraint box, read as far as the editor needs it to
 * keep a constraint on its class: the names in it, and the name of the
 * invariant. Strings and comments are left as they are.
 */

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** A string, a comment to the end of the line or a block comment. */
const QUOTED_OR_COMMENT = "'[^']*'|--[^\\n]*|/\\*[\\s\\S]*?\\*/"

/**
 * `text` with the classes in `names` renamed, in the header (`context Book`)
 * and in the body (`Book.allInstances()`). All names change in one pass, so
 * that a new name is not taken for the old name of another class. A name that
 * is not the class stays: a property after a dot (`self.Book`), a literal
 * after its enumeration (`Media::Book`) and the invariant (`inv Book:`).
 */
export const renameOclClasses = (text: string, names: ReadonlyMap<string, string>): string => {
  const known = [...names.keys()].filter(Boolean).map(escapeRegExp)
  if (known.length === 0) return text
  const name =
    `(?<![\\p{L}\\p{N}_]|(?:\\.|::)\\s*|(?<![\\p{L}\\p{N}_])inv\\s+)` +
    `(?:${known.join("|")})(?![\\p{L}\\p{N}_])`
  return text.replace(new RegExp(`${QUOTED_OR_COMMENT}|${name}`, "gu"), (part) => names.get(part) ?? part)
}

export const renameOclClass = (text: string, from: string, to: string): string =>
  renameOclClasses(text, new Map([[from, to]]))

/** `inv name:` in a constraint; the generators tell constraints apart by this name. */
const INVARIANT_NAME = /(\binv\s+)([\p{L}_][\p{L}\p{N}_]*)(\s*:)/u

export const oclInvariantName = (text: string): string | undefined =>
  INVARIANT_NAME.exec(text)?.[2]

export const withOclInvariantName = (text: string, name: string): string =>
  text.replace(INVARIANT_NAME, (...parts: string[]) => `${parts[1]}${name}${parts[3]}`)
