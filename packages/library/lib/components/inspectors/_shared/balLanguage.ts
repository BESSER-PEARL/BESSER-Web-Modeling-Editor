import { StreamLanguage, type StreamParser } from "@codemirror/language"

// Keywords of BESSERActionLanguage.g4.
const BAL_KEYWORDS = new Set([
  "def", "do", "else", "for", "if", "in", "instanceof", "new", "return",
  "while", "this",
])
const BAL_ATOMS = new Set(["true", "false", "null", "nothing"])
const BAL_TYPES = new Set(["any", "bool", "float", "int", "str"])

const balParser: StreamParser<null> = {
  name: "bal",
  token(stream) {
    if (stream.eatSpace()) return null
    if (stream.match("//")) {
      stream.skipToEnd()
      return "comment"
    }
    const quote = stream.peek()
    if (quote === '"' || quote === "'") {
      stream.next()
      let escaped = false
      let ch: string | void
      while ((ch = stream.next()) !== undefined) {
        if (ch === quote && !escaped) break
        escaped = !escaped && ch === "\\"
      }
      return "string"
    }
    if (stream.match(/^\d+(\.\d+)?/)) return "number"
    if (stream.match(/^[A-Za-z_]\w*/)) {
      const word = stream.current()
      if (BAL_KEYWORDS.has(word)) return "keyword"
      if (BAL_ATOMS.has(word)) return "atom"
      if (BAL_TYPES.has(word)) return "typeName"
      return "variableName"
    }
    stream.next()
    return null
  },
  languageData: { commentTokens: { line: "//" } },
}

/** Syntax highlighting for the BESSER Action Language (BAL). */
export const balLanguage = StreamLanguage.define(balParser)
