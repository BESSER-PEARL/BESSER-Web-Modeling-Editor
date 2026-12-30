/**
 * What a class diagram says that the generators refuse, found while it is
 * drawn: a type nobody defined and names used twice. Read from the nodes
 * only; nothing of it is stored.
 */
import type { Node } from "@xyflow/react"
import { PRIMITIVE_TYPES, isPrimitiveWord, normalizeType } from "./typeNormalization"

interface Row {
  id: string
  name?: string
  attributeType?: string
}

interface ClassData {
  name?: string
  stereotype?: string | null
  attributes?: Row[]
}

const dataOf = (node: Node) => node.data as ClassData
const isClassifier = (node: Node) => node.type === "class"
const isEnumeration = (node: Node) => dataOf(node).stereotype === "Enumeration"
const nameOf = (node: Node) => (dataOf(node).name ?? "").trim()
const unique = (names: string[]) => [...new Set(names.filter(Boolean))]
/** The name of an element that stands for hidden ones; several may share it. */
const PLACEHOLDER_NAME = "..."

/** The enumerations and classes of a diagram, by name: what an attribute can have as its type besides a primitive. */
export interface ModelTypes {
  enumerations: string[]
  classes: string[]
}

export const modelTypes = (nodes: readonly Node[]): ModelTypes => {
  const classifiers = nodes.filter(isClassifier)
  return {
    enumerations: unique(classifiers.filter(isEnumeration).map(nameOf)),
    classes: unique(classifiers.filter((n) => !isEnumeration(n)).map(nameOf)),
  }
}

const PRIMITIVES = PRIMITIVE_TYPES.map((p) => p.value)

/** Every type name an attribute may have: primitives first, then the model's enumerations, then its classes. */
export const allTypes = ({ enumerations, classes }: ModelTypes): string[] =>
  unique([...PRIMITIVES, ...enumerations, ...classes])

/**
 * The types to offer for what was typed after the colon of `name: type`: the
 * type of that name, then those that start with the text, then those that
 * contain it, each group in the order of `allTypes`. A word for a primitive
 * type (`string`, `number`) offers that type. Nothing typed offers every type.
 */
export const typeSuggestions = (typed: string, types: ModelTypes): string[] => {
  const all = allTypes(types)
  const text = typed.trim().toLowerCase()
  if (!text) return all
  const alias = normalizeType(typed.trim())
  const named = all.filter((name) => name === alias || name.toLowerCase() === text)
  const starts = all.filter((name) => name.toLowerCase().startsWith(text))
  const contains = all.filter((name) => name.toLowerCase().includes(text))
  return unique([...named, ...starts, ...contains])
}

/** Whether `type` is what `typed` stands for or begins with: a completion, not only a type that contains the text. */
const completes = (typed: string, type: string): boolean => {
  const text = typed.trim()
  return text !== "" && (type === normalizeType(text) || type.toLowerCase().startsWith(text.toLowerCase()))
}

/** The type Enter takes in the list of suggestions: the first one, when it completes what was typed. */
export const completedType = (typed: string, types: ModelTypes): string | undefined =>
  typeSuggestions(typed, types).slice(0, 1).find((type) => completes(typed, type))

/** The primitive type that is the only type of the model to complete what was typed, for a field without a list. */
export const onlyPrimitive = (typed: string, types: ModelTypes): string | undefined => {
  const matches = allTypes(types).filter((type) => completes(typed, type))
  return matches.length === 1 && PRIMITIVES.includes(matches[0]) ? matches[0] : undefined
}

/** Changes of one character, counting two swapped neighbours as one. */
const editDistance = (a: string, b: string): number => {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)]
  for (let i = 1; i <= a.length; i++) {
    rows.push([i])
    for (let j = 1; j <= b.length; j++) {
      const swapped =
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? rows[i - 2][j - 2] + 1 : Infinity
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        swapped
      )
    }
  }
  return rows[a.length][b.length]
}

/**
 * The one type that was most likely meant by a name that is none: the same
 * word in other capitals, or the only type within a slip of the keys (one
 * change for a short name, two from five letters on). Undefined when no type
 * or more than one is that near, so that a repair never guesses.
 */
export const nearestType = (type: string, types: ModelTypes): string | undefined => {
  const all = allTypes(types)
  const text = type.trim()
  if (!text || all.includes(text)) return undefined
  const alias = normalizeType(text)
  if (all.includes(alias)) return alias
  const lower = text.toLowerCase()
  const sameWord = all.filter((name) => name.toLowerCase() === lower)
  if (sameWord.length) return sameWord.length === 1 ? sameWord[0] : undefined
  const reach = lower.length >= 5 ? 2 : 1
  const near = all
    .map((name) => ({ name, distance: editDistance(lower, name.toLowerCase()) }))
    .filter(({ distance }) => distance <= reach)
    .sort((a, b) => a.distance - b.distance)
  if (!near.length || (near.length > 1 && near[1].distance === near[0].distance)) return undefined
  return near[0].name
}

export type ClassProblemKind = "unknownType" | "duplicateAttribute" | "duplicateLiteral" | "duplicateName" | "primitiveName"

export interface ClassProblem {
  kind: ClassProblemKind
  /** The attribute or literal it is about; none for the name of the class. */
  rowId?: string
  /** The type or name it is about. */
  subject: string
  /** For an unknown type: the type to use instead, when only one is likely. */
  repair?: string
}

const problemsByNodes = new WeakMap<readonly Node[], Map<string, ClassProblem[]>>()
/** What the last list of nodes said, to tell a move or a selection from a change of content. */
let lastRead: { content: readonly unknown[]; problems: Map<string, ClassProblem[]> } | undefined

/**
 * The problems of each class and enumeration of a diagram, by node id; a node
 * without problems has no entry. Computed once for a list of nodes, and not
 * again while the nodes only move or change their selection: a drag gives a
 * new list on every step, with the same `data` in each node.
 */
export const classProblems = (nodes: readonly Node[]): Map<string, ClassProblem[]> => {
  const cached = problemsByNodes.get(nodes)
  if (cached) return cached
  const content = nodes.flatMap((node) => [node.id, node.type, node.data])
  if (lastRead?.content.length === content.length && content.every((part, i) => part === lastRead!.content[i])) {
    problemsByNodes.set(nodes, lastRead.problems)
    return lastRead.problems
  }

  const types = modelTypes(nodes)
  const known = new Set(allTypes(types))
  const timesNamed = new Map<string, number>()
  for (const node of nodes) {
    if (isClassifier(node) && nameOf(node)) timesNamed.set(nameOf(node), (timesNamed.get(nameOf(node)) ?? 0) + 1)
  }

  const found = new Map<string, ClassProblem[]>()
  for (const node of nodes) {
    if (!isClassifier(node)) continue
    const problems: ClassProblem[] = []
    if ((timesNamed.get(nameOf(node)) ?? 0) > 1 && nameOf(node) !== PLACEHOLDER_NAME) {
      problems.push({ kind: "duplicateName", subject: nameOf(node) })
    }
    if (PRIMITIVES.includes(nameOf(node))) problems.push({ kind: "primitiveName", subject: nameOf(node) })
    const seen = new Set<string>()
    for (const row of dataOf(node).attributes ?? []) {
      const name = (row.name ?? "").trim()
      // A row without a name is left out of the generated model, whatever its type.
      if (!name) continue
      if (seen.has(name)) {
        problems.push({ kind: isEnumeration(node) ? "duplicateLiteral" : "duplicateAttribute", rowId: row.id, subject: name })
      }
      seen.add(name)
      // A row without a type is a `str`; a literal has none.
      const type = (row.attributeType ?? "").trim()
      if (!isEnumeration(node) && type && !known.has(type) && !isPrimitiveWord(type)) {
        const repair = nearestType(type, types)
        problems.push({ kind: "unknownType", rowId: row.id, subject: type, ...(repair && { repair }) })
      }
    }
    if (problems.length) found.set(node.id, problems)
  }
  problemsByNodes.set(nodes, found)
  lastRead = { content, problems: found }
  return found
}
