import type { ClassNodeElement, ClassNodeProps } from "@/types"
import { deepEqual } from "./storeUtils"
import { isPrimitiveType } from "./typeNormalization"
import { renameOclClass } from "./oclText"

interface ClassifierNode {
  id: string
  type?: string
  data: Record<string, unknown>
}

/** The type parts of a member label, a quoted default value or anything else: `: T` runs up to `,`, `=` or `)`. */
const QUOTED_OR_TYPE = /'[^']*'|"[^"]*"|:(?:\[[^\]]*\]|[^,=)'"[])*/g

/** A member row whose types say `to` instead of `from`, list forms (`list[Genre]`) included. */
const retypeRow = (
  row: ClassNodeElement,
  from: string,
  to: string
): ClassNodeElement => {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const wholeName = new RegExp(
    `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`,
    "gu"
  )
  const retype = (type: string) => type.replace(wholeName, () => to)

  const next = { ...row }
  if (row.attributeType) next.attributeType = retype(row.attributeType)
  if (row.returnType) next.returnType = retype(row.returnType)
  if (row.parameters) {
    next.parameters = row.parameters.map((p) =>
      p.parameterType
        ? { ...p, parameterType: retype(p.parameterType) }
        : p
    )
  }
  // Assistant and imported rows keep the types in the name:
  // `+ find(genre: Genre): Genre`.
  if (row.name?.includes(":")) {
    next.name = row.name.replace(QUOTED_OR_TYPE, (part) =>
      part.startsWith(":") ? retype(part) : part
    )
  }
  return next
}

const mapRows = <N extends ClassifierNode>(
  nodes: N[],
  change: (row: ClassNodeElement) => ClassNodeElement
): N[] =>
  nodes.map((node) => {
    if (node.type !== "class") return node
    const { attributes, methods } = node.data as Partial<ClassNodeProps>
    return {
      ...node,
      data: {
        ...node.data,
        ...(attributes && { attributes: attributes.map(change) }),
        ...(methods && { methods: methods.map(change) }),
      },
    }
  })

/** The text of a constraint box, or undefined for any other node. */
const constraintText = (node: ClassifierNode): string | undefined =>
  node.type === "ClassOCLConstraint" && typeof node.data.expression === "string"
    ? node.data.expression
    : undefined

/** The constraint boxes with their text changed by `change`; a text that stays keeps its node. */
const mapConstraints = <N extends ClassifierNode>(
  nodes: N[],
  change: (text: string, node: N) => string
): N[] =>
  nodes.map((node) => {
    const text = constraintText(node)
    if (text === undefined) return node
    const next = change(text, node)
    return next === text ? node : { ...node, data: { ...node.data, expression: next } }
  })

/** Whether rows typed `name` mean the class `classId` and nothing else. */
const ownsTypeName = (
  nodes: ClassifierNode[],
  classId: string,
  name: string
): boolean =>
  name !== "" &&
  !isPrimitiveType(name) &&
  !nodes.some(
    (n) => n.type === "class" && n.id !== classId && n.data.name === name
  )

/**
 * Carries the new name of a class or enumeration into the attribute, return
 * and parameter types that use it, and into the OCL constraints that name it:
 * a constraint is tied to its class by the name in its text. Does nothing
 * while another class has the old name. The class node itself is not renamed.
 */
export const renameTypeReferences = <N extends ClassifierNode>(
  nodes: N[],
  classId: string,
  oldName: string,
  newName: string
): N[] =>
  newName !== "" && ownsTypeName(nodes, classId, oldName)
    ? mapConstraints(
        mapRows(nodes, (row) => retypeRow(row, oldName, newName)),
        (text) => renameOclClass(text, oldName, newName)
      )
    : nodes

/**
 * A rename typed key by key. Each step starts again from the rows as they were
 * before the first key, so passing through the name of another class does not
 * merge the two sets of references.
 */
export class ClassRename {
  private readonly before = new Map<string, ClassNodeElement>()
  /** The text of each constraint box before the first key. */
  private readonly textBefore = new Map<string, string>()
  private readonly oldName: string
  /** Name the class has now, and the type its references have now. */
  private name: string
  private typeName: string

  constructor(nodes: ClassifierNode[], private readonly classId: string) {
    this.oldName = ClassRename.nameOf(nodes, classId)
    this.name = this.typeName = this.oldName
    if (ownsTypeName(nodes, classId, this.oldName)) {
      mapRows(nodes, (row) => {
        this.before.set(row.id, row)
        return row
      })
      mapConstraints(nodes, (text, node) => {
        this.textBefore.set(node.id, text)
        return text
      })
    }
  }

  private static nameOf = (nodes: ClassifierNode[], id: string): string =>
    String(nodes.find((n) => n.id === id)?.data.name ?? "")

  /** False once the class was renamed by something else (undo, another user). */
  continues(nodes: ClassifierNode[], classId: string): boolean {
    return (
      classId === this.classId &&
      ClassRename.nameOf(nodes, classId) === this.name
    )
  }

  apply<N extends ClassifierNode>(nodes: N[], newName: string): N[] {
    const from = this.typeName
    // While the field is empty the references say the old name again.
    const to = newName || this.oldName
    this.name = newName
    this.typeName = to
    const retyped = mapRows(nodes, (row) => {
      const before = this.before.get(row.id)
      // A row changed since by someone else keeps that change.
      if (!before || !deepEqual(row, retypeRow(before, this.oldName, from))) {
        return row
      }
      return retypeRow(before, this.oldName, to)
    })
    return mapConstraints(retyped, (text, node) => {
      const before = this.textBefore.get(node.id)
      // A constraint edited since keeps that edit.
      if (before === undefined || text !== renameOclClass(before, this.oldName, from)) {
        return text
      }
      return renameOclClass(before, this.oldName, to)
    }).map((node) =>
      node.id === this.classId
        ? { ...node, data: { ...node.data, name: newName } }
        : node
    )
  }
}
