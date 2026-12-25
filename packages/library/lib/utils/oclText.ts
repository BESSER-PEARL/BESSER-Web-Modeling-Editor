/**
 * The text of an OCL constraint box, read as far as the editor needs it to
 * keep a constraint on its class: the names in it, and the name of the
 * invariant. Strings and comments are left as they are.
 */

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** A string, a comment to the end of the line or a block comment. */
const QUOTED_OR_COMMENT = "'[^']*'|--[^\\n]*|/\\*[\\s\\S]*?\\*/"

/**
 * `text` with the class `from` named `to`, in the header (`context Book`) and
 * in the body (`Book.allInstances()`). A property of that name after a dot
 * (`self.Book`) is not the class and stays.
 */
export const renameOclClass = (text: string, from: string, to: string): string => {
  if (!from || from === to) return text
  const name = `(?<![\\p{L}\\p{N}_.])${escapeRegExp(from)}(?![\\p{L}\\p{N}_])`
  return text.replace(new RegExp(`${QUOTED_OR_COMMENT}|${name}`, "gu"), (part) =>
    part === from ? to : part
  )
}

/** `inv name:` in a constraint; the generators tell constraints apart by this name. */
const INVARIANT_NAME = /(\binv\s+)([\p{L}_][\p{L}\p{N}_]*)(\s*:)/u

export const oclInvariantName = (text: string): string | undefined =>
  INVARIANT_NAME.exec(text)?.[2]

export const withOclInvariantName = (text: string, name: string): string =>
  text.replace(INVARIANT_NAME, (...parts: string[]) => `${parts[1]}${name}${parts[3]}`)
