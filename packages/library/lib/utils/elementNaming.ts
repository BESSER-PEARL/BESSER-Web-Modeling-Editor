import type { Edge, Node, XYPosition } from "@xyflow/react"
import { CANVAS } from "@/constants"
import { oclInvariantName, renameOclClasses, withOclInvariantName } from "./oclText"

/**
 * Node types whose names must be unique in a diagram (the backend resolves
 * classes and agent states by name). Enumerations are `class` nodes too.
 */
const UNIQUE_NAME_TYPES: ReadonlySet<string> = new Set(["class", "AgentState"])

export const needsUniqueName = (type: string | undefined): boolean =>
  !!type && UNIQUE_NAME_TYPES.has(type)

/**
 * Named node types whose pasted copy (or second palette drop) gets a numeric
 * suffix. A digit suffix keeps a valid object identifier valid
 * (book_1 -> book_2, order -> order2).
 */
const COPY_UNIQUE_NAME_TYPES: ReadonlySet<string> = new Set([
  ...UNIQUE_NAME_TYPES,
  "objectName",
  "State",
  "component",
  "componentSubsystem",
  "componentInterface",
  "deploymentNode",
  "deploymentComponent",
  "deploymentArtifact",
  "deploymentInterface",
  "UserModelName",
])

const nameOf = (node: Node): string | undefined => {
  const name = (node.data as { name?: unknown } | undefined)?.name
  return typeof name === "string" && name !== "" ? name : undefined
}

const takenNames = (type: string, nodes: readonly Node[]): Set<string> =>
  new Set(
    nodes.flatMap((n) => {
      const name = n.type === type ? nameOf(n) : undefined
      return name ? [name] : []
    })
  )

/** Palette default name, numbered: Class -> Class1, Class2, ... */
export const nextNumberedName = (base: string, taken: ReadonlySet<string>) => {
  let i = 1
  while (taken.has(`${base}${i}`)) i += 1
  return `${base}${i}`
}

/**
 * Name for a copy: unchanged when free (cut + paste keeps the name), else the
 * next free number: Book -> Book2, Class1 -> Class2.
 */
export const nextFreeCopyName = (name: string, taken: ReadonlySet<string>) => {
  if (!taken.has(name)) return name
  const match = /^(.*?)(\d+)$/.exec(name)
  const base = match ? match[1] : name
  let i = match ? Number(match[2]) + 1 : 2
  while (taken.has(`${base}${i}`)) i += 1
  return `${base}${i}`
}

const withName = (node: Node, name: string): Node =>
  nameOf(node) === name ? node : { ...node, data: { ...node.data, name } }

/**
 * A freshly created palette element gets a free name: classes and agent
 * states are numbered (Class1, Class2, ...); the other named kinds keep their
 * default when free, else take the next number, as on paste.
 */
export const withNumberedPaletteName = (
  node: Node,
  existing: readonly Node[]
): Node => {
  const name = nameOf(node)
  if (!name || !node.type) return node
  if (needsUniqueName(node.type)) {
    return withName(node, nextNumberedName(name, takenNames(node.type, existing)))
  }
  if (!COPY_UNIQUE_NAME_TYPES.has(node.type)) return node
  return withName(node, nextFreeCopyName(name, takenNames(node.type, existing)))
}

/**
 * NN node types the backend resolves by name among their siblings (layers
 * within one NN, containers at the top level). `NNReference` names another
 * NN, so it may repeat.
 */
const NN_NAMED_TYPES: ReadonlySet<string> = new Set([
  "Conv1DLayer",
  "Conv2DLayer",
  "Conv3DLayer",
  "PoolingLayer",
  "RNNLayer",
  "LSTMLayer",
  "GRULayer",
  "LinearLayer",
  "FlattenLayer",
  "EmbeddingLayer",
  "DropoutLayer",
  "LayerNormalizationLayer",
  "BatchNormalizationLayer",
  "TensorOp",
  "Configuration",
  "TrainingDataset",
  "TestDataset",
  "NNContainer",
])

/**
 * First free NN name for a node: `Conv2D` -> `Conv2D2` -> `Conv2D3`.
 * A container is compared with the other containers. Any other node is
 * compared with every named node of its NN (same `parentId`), whatever
 * its kind: the backend resolves `name_module_input` by name among all
 * modules of one NN. `parentId` defaults to that of the `selfId` node.
 */
export function nextUniqueNNLayerName(
  baseName: string,
  nodeType: string,
  nodes: ReadonlyArray<{
    id: string
    type?: string
    parentId?: string
    data?: { name?: string }
  }>,
  selfId?: string,
  parentId = nodes.find((n) => n.id === selfId)?.parentId
): string {
  const taken = new Set(
    nodes
      .filter((n) => {
        if (n.id === selfId || !n.type) return false
        if (nodeType === "NNContainer") return n.type === "NNContainer"
        return (
          n.type !== "NNContainer" &&
          NN_NAMED_TYPES.has(n.type) &&
          n.parentId === parentId
        )
      })
      .map((n) => (n.data && typeof n.data.name === "string" ? n.data.name : ""))
      .filter((s) => s !== "")
  )
  if (!taken.has(baseName)) return baseName
  let i = 2
  while (taken.has(`${baseName}${i}`)) i += 1
  return `${baseName}${i}`
}

/** Renames an NN node, keeping `attributes.name` (what the backend reads) in step. */
const withNNName = (node: Node, name: string): Node => {
  if (nameOf(node) === name) return node
  const data = node.data as Record<string, unknown> & {
    attributes?: Record<string, unknown>
  }
  const attributes =
    data.attributes && "name" in data.attributes
      ? { ...data.attributes, name }
      : data.attributes
  return {
    ...node,
    data: { ...data, name, ...(attributes !== undefined && { attributes }) },
  }
}

/** A newly created NN node gets a name unique among its siblings. */
export const withUniqueNNName = (node: Node, existing: readonly Node[]): Node => {
  const name = nameOf(node)
  if (!name || !node.type || !NN_NAMED_TYPES.has(node.type)) return node
  return withNNName(
    node,
    nextUniqueNNLayerName(name, node.type, existing, node.id, node.parentId)
  )
}

const OCL_CONSTRAINT = "ClassOCLConstraint"

const constraintText = (node: Node): string | undefined => {
  const text = (node.data as { expression?: unknown } | undefined)?.expression
  return node.type === OCL_CONSTRAINT && typeof text === "string" ? text : undefined
}

/**
 * Pasted constraints follow the copies they came with: a class that got a new
 * name in this paste gets it in their text too, and the invariant gets a free
 * name, since the generators keep only the first constraint of a name. A copied
 * enumeration is not followed: the copied attributes keep the type they had.
 */
const withCopiedConstraints = (
  before: readonly Node[],
  after: Node[],
  existing: readonly Node[]
): Node[] => {
  const renamed = new Map<string, string>()
  before.forEach((node, i) => {
    const [from, to] = [nameOf(node), nameOf(after[i])]
    const isClass = node.type === "class" && node.data.stereotype !== "Enumeration"
    if (isClass && from && to && !renamed.has(from)) renamed.set(from, to)
  })
  const invariants = new Set(
    existing.flatMap((node) => oclInvariantName(constraintText(node) ?? "") ?? [])
  )
  return after.map((node) => {
    const text = constraintText(node)
    if (text === undefined) return node
    let next = renameOclClasses(text, renamed)
    const invariant = oclInvariantName(next)
    if (invariant) {
      const free = nextFreeCopyName(invariant, invariants)
      invariants.add(free)
      next = withOclInvariantName(next, free)
    }
    return next === text ? node : { ...node, data: { ...node.data, expression: next } }
  })
}

/** Pasted copies get the next free name where theirs is already taken. */
export const withUniqueCopyNames = (
  pasted: readonly Node[],
  existing: readonly Node[]
): Node[] => {
  const taken = new Map<string, Set<string>>()
  const placed: Node[] = [...existing]
  const named = pasted.map((node) => {
    if (node.type && NN_NAMED_TYPES.has(node.type)) {
      const renamed = withUniqueNNName(node, placed)
      placed.push(renamed)
      return renamed
    }
    const name = nameOf(node)
    if (!name || !node.type || !COPY_UNIQUE_NAME_TYPES.has(node.type)) return node
    let names = taken.get(node.type!)
    if (!names) {
      names = takenNames(node.type!, existing)
      taken.set(node.type!, names)
    }
    const unique = nextFreeCopyName(name, names)
    names.add(unique)
    return withName(node, unique)
  })
  return withCopiedConstraints(pasted, named, existing)
}

/**
 * Moves pasted elements so the bounding box of their root nodes is centred
 * on `target` (flow coordinates, grid-snapped shift). Child positions are
 * parent-relative and follow their parent; edge bend points move with the
 * roots. A lone child pasted back into its original parent is left alone.
 */
export const centerPastedOn = (
  nodes: readonly Node[],
  edges: readonly Edge[],
  target: XYPosition
): { nodes: Node[]; edges: Edge[] } => {
  const ids = new Set(nodes.map((n) => n.id))
  const roots = nodes.filter((n) => !n.parentId || !ids.has(n.parentId))
  if (roots.length === 0 || roots.some((n) => n.parentId)) {
    return { nodes: [...nodes], edges: [...edges] }
  }
  const size = (n: Node) => ({
    w: n.width ?? n.measured?.width ?? 0,
    h: n.height ?? n.measured?.height ?? 0,
  })
  const minX = Math.min(...roots.map((n) => n.position.x))
  const minY = Math.min(...roots.map((n) => n.position.y))
  const maxX = Math.max(...roots.map((n) => n.position.x + size(n).w))
  const maxY = Math.max(...roots.map((n) => n.position.y + size(n).h))
  const grid = CANVAS.SNAP_TO_GRID_PX
  const dx = Math.round((target.x - (minX + maxX) / 2) / grid) * grid
  const dy = Math.round((target.y - (minY + maxY) / 2) / grid) * grid
  if (dx === 0 && dy === 0) return { nodes: [...nodes], edges: [...edges] }
  const rootIds = new Set(roots.map((n) => n.id))
  return {
    nodes: nodes.map((n) =>
      rootIds.has(n.id)
        ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }
        : n
    ),
    edges: edges.map((e) => {
      const points = e.data?.points
      if (!Array.isArray(points)) return e
      return {
        ...e,
        data: {
          ...e.data,
          points: (points as XYPosition[]).map((p) => ({
            x: p.x + dx,
            y: p.y + dy,
          })),
        },
      }
    }),
  }
}
