// Test-only v4 -> v3 converters. They are not part of the shipped library: the
// editor only ever migrates v3 -> v4. The round-trip tests use them to check that
// the forward migration (convertV3ToV4 and the migrate*DiagramV3ToV4 wrappers)
// keeps every field: v3 -> v4 -> v3 -> v4 must be stable.
import { UMLModel } from "@/typings"
import { ClassType } from "@/types/nodes/enums"
import {
  V3UMLModel,
  V3UMLElement,
  V3UMLRelationship,
  V3Assessment,
} from "@/utils/v3Typings"
import {
  ClassNodeProps,
  ClassNodeElement,
  ObjectNodeProps,
  ClassifierVisibility,
  ClassifierMethodImplementationType,
  StateNodeProps,
  StateBodyNodeProps,
  StateBodyRow,
  StateActionNodeProps,
  StateObjectNodeProps,
  StateCodeBlockProps,
} from "@/types/nodes/NodeProps"
import { canonicalizeAgentLLMProvider } from "@/services/agentLlm"
import { v3AttributeTypeFor } from "@/nodes/nnDiagram/nnAttributeWidgetConfig"
import {
  normalizeAgentInitialMarker,
  pickAgentRowPassthrough,
} from "@/utils/agentMigrationShared"

/**
 * Reverse direction of `convertV3ToV4` for round-trip tests on the
 * BESSER diagram types this SA owns (ClassDiagram + ObjectDiagram).
 *
 * Semantics: emit a canonical v3 `UMLModel` from a v4 `UMLModel`,
 * re-expanding the collapsed child rows (`ClassAttribute`, `ClassMethod`,
 * `ObjectAttribute`, `ObjectMethod`, `ClassOCLConstraint`,
 * `ObjectIcon`) back into top-level `elements` keyed by id and pointing
 * at their owner via `owner`.
 *
 * Round-trip assertion: `convertV3ToV4(convertV4ToV3Class(m))` ⇔ `m` for
 * ClassDiagram and ObjectDiagram fixtures (modulo the canonicalisation
 * the migrator performs on legacy-format names — that's why the test
 * fixtures use the structured format).
 */
export function convertV4ToV3Class(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  // Map v4 `node.type === 'class'` + stereotype back to the v3 element type.
  const classV3Type = (stereotype?: ClassType | string | null): string => {
    if (stereotype === ClassType.Abstract) return "AbstractClass"
    if (stereotype === ClassType.Interface) return "Interface"
    if (stereotype === ClassType.Enumeration) return "Enumeration"
    return "Class"
  }

  for (const node of v4.nodes) {
    if (node.type === "class") {
      const data = node.data as ClassNodeProps
      // Preserve freeform stereotype
      // + italic / underline / description / uri / icon on v3 emit.
      const isPredefinedStereotype =
        data.stereotype === ClassType.Abstract ||
        data.stereotype === ClassType.Interface ||
        data.stereotype === ClassType.Enumeration
      const v3Element: V3UMLElement & {
        stereotype?: string | null
        italic?: boolean
        underline?: boolean
        description?: string
        uri?: string
        icon?: string
      } = {
        id: node.id,
        name: data.name,
        type: classV3Type(data.stereotype),
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
        attributes: data.attributes.map((a) => a.id),
        methods: data.methods.map((m) => m.id),
        ...(data.fillColor && { fillColor: data.fillColor }),
        ...(data.strokeColor && { strokeColor: data.strokeColor }),
        ...(data.textColor && { textColor: data.textColor }),
        ...(!isPredefinedStereotype && data.stereotype
          ? { stereotype: data.stereotype }
          : {}),
        ...(data.italic !== undefined && { italic: !!data.italic }),
        ...(data.underline !== undefined && { underline: !!data.underline }),
        ...(data.description !== undefined && {
          description: data.description,
        }),
        ...(data.uri !== undefined && { uri: data.uri }),
        ...(data.icon !== undefined && { icon: data.icon }),
      }
      elements[node.id] = v3Element

      for (const attr of data.attributes) {
        elements[attr.id] = childRowToV3(attr, node.id, "ClassAttribute")
      }
      for (const m of data.methods) {
        elements[m.id] = childRowToV3(m, node.id, "ClassMethod")
      }
      for (const ocl of data.oclConstraints ?? []) {
        elements[ocl.id] = {
          id: ocl.id,
          name: ocl.name,
          type: "ClassOCLConstraint",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          ...(ocl.expression !== undefined &&
            ({
              expression: ocl.expression,
            } as { expression?: string })),
          ...(ocl.description &&
            ({ description: ocl.description } as {
              description?: string
            })),
          ...(ocl.kind && ({ kind: ocl.kind } as { kind?: string })),
          ...(ocl.constraintName &&
            ({
              constraintName: ocl.constraintName,
            } as { constraintName?: string })),
          ...(ocl.targetMethodId &&
            ({
              targetMethodId: ocl.targetMethodId,
            } as { targetMethodId?: string })),
        } as V3UMLElement & {
          expression?: string
          description?: string
          kind?: string
          constraintName?: string
          targetMethodId?: string
        }
      }
    } else if (node.type === "objectName") {
      const data = node.data as ObjectNodeProps
      const v3Element: V3UMLElement & {
        classId?: string
        className?: string
        stereotype?: string | null
      } = {
        id: node.id,
        name: data.name,
        type: "ObjectName",
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
        attributes: data.attributes.map((a) => a.id),
        // Object instances don't carry methods —
        // emit an empty `methods` array on the v3 element so the wire
        // shape stays compatible with consumers that read the field.
        methods: [],
        ...(data.fillColor && { fillColor: data.fillColor }),
        ...(data.strokeColor && { strokeColor: data.strokeColor }),
        ...(data.textColor && { textColor: data.textColor }),
        ...(data.classId && { classId: data.classId }),
        ...(data.className && { className: data.className }),
        // Re-emit stereotype on the v3 element so the round
        // trip preserves the `«…»` band.
        ...(data.stereotype !== undefined &&
          data.stereotype !== null && { stereotype: data.stereotype }),
      }
      elements[node.id] = v3Element

      for (const attr of data.attributes) {
        const child = childRowToV3(
          attr,
          node.id,
          "ObjectAttribute"
        ) as V3UMLElement & {
          attributeId?: string
          attributeType?: string
        }
        if (attr.attributeId) child.attributeId = attr.attributeId
        // Preserve the v3 "name = value" wire form when the row carries a
        // structured `value`. The collapse on the v4 side stripped `=
        // value` into a separate field; recombine on emit.
        if (
          attr.value !== undefined &&
          attr.value !== null &&
          attr.value !== ""
        ) {
          child.name = `${attr.name} = ${attr.value}`
        }
        elements[attr.id] = child
      }
      // No ObjectMethod rows to emit — object
      // instances don't carry methods.
      // Re-emit ObjectIcon as a separate child element when present.
      if (data.icon) {
        const iconId = `${node.id}-icon`
        elements[iconId] = {
          id: iconId,
          name: "",
          type: "ObjectIcon",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          icon: data.icon,
        } as V3UMLElement & { icon?: string }
      }
    } else if (node.type === "ClassOCLConstraint") {
      // Free-standing OCL constraint node — round-trip
      // back to a v3 `ClassOCLConstraint` element with the OCL body
      // stored in the v3-canonical `constraint` field.
      const data = node.data as {
        name?: string
        expression?: string
        description?: string
        kind?: string
        constraintName?: string
        targetMethodId?: string
      }
      elements[node.id] = {
        id: node.id,
        name: data.name ?? "",
        type: "ClassOCLConstraint",
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
        ...(data.expression !== undefined && {
          constraint: data.expression,
        }),
        ...(data.description !== undefined && {
          description: data.description,
        }),
        ...(data.kind !== undefined && { kind: data.kind }),
        ...(data.constraintName && { constraintName: data.constraintName }),
        ...(data.targetMethodId && { targetMethodId: data.targetMethodId }),
      } as V3UMLElement & {
        constraint?: string
        description?: string
        kind?: string
        constraintName?: string
        targetMethodId?: string
      }
    } else {
      // Other node types (e.g. Package): pass through with v3 type
      // recovery via the inverse type map. only owns Class /
      // Object diagrams — anything else falls through to a best-effort
      // shape that other SAs can refine.
      elements[node.id] = {
        id: node.id,
        name: (node.data as { name?: string }).name ?? "",
        type: invertNodeType(node.type),
        owner: node.parentId ?? null,
        bounds: {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        },
      } as V3UMLElement
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
        ...(typeof data.sourceMultiplicity === "string" &&
          data.sourceMultiplicity && {
            multiplicity: data.sourceMultiplicity as string,
          }),
        ...(typeof data.sourceRole === "string" &&
          data.sourceRole && {
            role: data.sourceRole as string,
          }),
        // v4 `data.sourceNavigable` → v3 end `navigable`.
        ...(typeof data.sourceNavigable === "boolean" && {
          navigable: data.sourceNavigable,
        }),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
        ...(typeof data.targetMultiplicity === "string" &&
          data.targetMultiplicity && {
            multiplicity: data.targetMultiplicity as string,
          }),
        ...(typeof data.targetRole === "string" &&
          data.targetRole && {
            role: data.targetRole as string,
          }),
        ...(typeof data.targetNavigable === "boolean" && {
          navigable: data.targetNavigable,
        }),
      },
      ...(data.isManuallyLayouted === true && { isManuallyLayouted: true }),
      ...(typeof data.flowType === "string" && {
        flowType: data.flowType as string,
      }),
      // ObjectLink → v3 root-level `associationId`. Other edge
      // types never set this field, so the spread is a no-op for them.
      ...(typeof data.associationId === "string" &&
        data.associationId && {
          associationId: data.associationId as string,
        }),
    } as V3UMLRelationship
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/**
 * Helper: serialise one v4 row (`ClassNodeElement` / `ObjectNodeAttribute`)
 * back into a v3 `ClassAttribute` / `ClassMethod` / `ObjectAttribute` /
 * `ObjectMethod` element. Preserves all the structured BESSER fields so
 * `convertV3ToV4` can round-trip without falling back to the legacy
 * name parser.
 */
function childRowToV3(
  row: ClassNodeElement,
  ownerId: string,
  type: "ClassAttribute" | "ClassMethod" | "ObjectAttribute" | "ObjectMethod"
): V3UMLElement {
  const out: V3UMLElement & {
    visibility?: ClassifierVisibility
    attributeType?: string
    code?: string
    implementationType?: ClassifierMethodImplementationType
    stateMachineId?: string
    quantumCircuitId?: string
    neuralNetworkId?: string
    isOptional?: boolean
    isDerived?: boolean
    isId?: boolean
    isExternalId?: boolean
    defaultValue?: unknown
    // ClassMethod-only fields. v3 v3 method elements
    // historically baked params + return type into the `name` string
    // ("foo(a: int): str"). The v4 row stores them as structured
    // `parameters[]` + `returnType`. Persist both back to v3 so a
    // round-trip cycle never loses data even though the legacy v3
    // inspector cannot edit them out of band.
    parameters?: {
      id: string
      name: string
      parameterType?: string
      defaultValue?: unknown
    }[]
    returnType?: string
  } = {
    id: row.id,
    name: row.name,
    type,
    owner: ownerId,
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    ...(row.fillColor && { fillColor: row.fillColor }),
    ...(row.textColor && { textColor: row.textColor }),
  }
  if (row.visibility !== undefined) out.visibility = row.visibility
  if (row.attributeType !== undefined) out.attributeType = row.attributeType
  if (row.code !== undefined) out.code = row.code
  if (row.implementationType !== undefined)
    out.implementationType = row.implementationType
  if (row.stateMachineId) out.stateMachineId = row.stateMachineId
  if (row.quantumCircuitId) out.quantumCircuitId = row.quantumCircuitId
  if (row.neuralNetworkId) out.neuralNetworkId = row.neuralNetworkId
  if (row.isOptional !== undefined) out.isOptional = row.isOptional
  if (row.isDerived !== undefined) out.isDerived = row.isDerived
  if (row.isId !== undefined) out.isId = row.isId
  if (row.isExternalId !== undefined) out.isExternalId = row.isExternalId
  if (row.defaultValue !== undefined) out.defaultValue = row.defaultValue
  // Only emit on method rows. Attribute rows never set
  // these in v4 (they're documented "ignored on attribute rows").
  if (type === "ClassMethod" || type === "ObjectMethod") {
    if (Array.isArray(row.parameters) && row.parameters.length > 0) {
      out.parameters = row.parameters.map((p) => ({
        id: p.id,
        name: p.name,
        ...(p.parameterType !== undefined && {
          parameterType: p.parameterType,
        }),
        ...(p.defaultValue !== undefined && { defaultValue: p.defaultValue }),
      }))
    }
    if (row.returnType !== undefined) out.returnType = row.returnType
  }
  return out
}

const invertNodeType = (v4Type: string): string => {
  const map: Record<string, string> = {
    class: "Class",
    package: "Package",
    objectName: "ObjectName",
    // Free-form sticky-note Comment. v3 element type is
    // `Comments` (plural — see `v3 source: common/comments/`).
    comment: "Comments",
    // v3 `common/color-legend` element type.
    colorDescription: "ColorLegend",
    // StateMachine node-type strings are PascalCase identical to
    // v3 element types — falling through is correct, but listed here
    // for grep-ability.
    State: "State",
    StateBody: "StateBody",
    StateFallbackBody: "StateFallbackBody",
    StateCodeBlock: "StateCodeBlock",
    StateActionNode: "StateActionNode",
    StateObjectNode: "StateObjectNode",
    StateInitialNode: "StateInitialNode",
    StateFinalNode: "StateFinalNode",
    StateMergeNode: "StateMergeNode",
    StateForkNode: "StateForkNode",
    StateForkNodeHorizontal: "StateForkNodeHorizontal",

    // AgentDiagram + UserDiagram — passthrough.
    AgentState: "AgentState",
    AgentStateBody: "AgentStateBody",
    AgentStateFallbackBody: "AgentStateFallbackBody",
    AgentIntent: "AgentIntent",
    AgentIntentBody: "AgentIntentBody",
    AgentIntentDescription: "AgentIntentDescription",
    AgentIntentObjectComponent: "AgentIntentObjectComponent",
    AgentRagElement: "AgentRagElement",
    // No `AgentReasoningState` entry: reasoning states are folded into
    // `AgentState` (`stateType: "reasoning"`), so no v4 node of the old
    // type exists to invert.
    AgentTool: "AgentTool",
    AgentSkill: "AgentSkill",
    AgentWorkspace: "AgentWorkspace",
    AgentLLM: "AgentLLM",
    UserModelName: "UserModelName",
    UserModelAttribute: "UserModelAttribute",
    UserModelIcon: "UserModelIcon",

    // NNDiagram passthrough for the inverse migrator.
    Conv1DLayer: "Conv1DLayer",
    Conv2DLayer: "Conv2DLayer",
    Conv3DLayer: "Conv3DLayer",
    PoolingLayer: "PoolingLayer",
    RNNLayer: "RNNLayer",
    LSTMLayer: "LSTMLayer",
    GRULayer: "GRULayer",
    LinearLayer: "LinearLayer",
    FlattenLayer: "FlattenLayer",
    EmbeddingLayer: "EmbeddingLayer",
    DropoutLayer: "DropoutLayer",
    LayerNormalizationLayer: "LayerNormalizationLayer",
    BatchNormalizationLayer: "BatchNormalizationLayer",
    TensorOp: "TensorOp",
    Configuration: "Configuration",
    TrainingDataset: "TrainingDataset",
    TestDataset: "TestDataset",
    NNContainer: "NNContainer",
    NNReference: "NNReference",
  }
  return map[v4Type] ?? v4Type
}

/**
 * Inverse migrator: v4 StateMachineDiagram → v3 `UMLModel`.
 *
 * Mirrors `convertV4ToV3Class` but for the StateMachine universe. The
 * only structural rewrite is the body/fallback-body mapping: in v4 they
 * sit as children with `parentId`, and the parent state's v3 wire form
 * cached `bodies: string[]` / `fallbackBodies: string[]`. We rebuild
 * those arrays at emit time by walking the children once.
 *
 * Edge data round-trip:
 *  - `name`, `guard` pass through verbatim,
 *  - `params` (canonical v4 ordered array) is emitted in develop's
 *    richest wire form (`uml-state-transition.ts::serialize()`):
 *    plain string for one value, `string[]` for several. Legacy v4
 *    docs that still carry a single string or a `{[id]: string}` dict
 *    are emitted verbatim — the v3 deserializer accepts all three,
 *  - `code` and `eventName` (BESSER additions per the brief) are
 *    preserved on the relationship element.
 */
export function convertV4ToV3StateMachine(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  // Pre-index children by parentId so the State emitter can rebuild
  // the v3 `bodies` / `fallbackBodies` id arrays without quadratic walks.
  const childrenByParent: Record<
    string,
    { bodies: string[]; fallbackBodies: string[] }
  > = {}
  for (const node of v4.nodes) {
    if (!node.parentId) continue
    const slot = (childrenByParent[node.parentId] ||= {
      bodies: [],
      fallbackBodies: [],
    })
    // node.type is narrowed to upstream DiagramNodeType keys; widen with
    // a string cast since BESSER state types are runtime-registered.
    const nt = node.type as string
    if (nt === "StateBody") slot.bodies.push(node.id)
    else if (nt === "StateFallbackBody") slot.fallbackBodies.push(node.id)
  }

  for (const node of v4.nodes) {
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(node.type as string),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    switch (node.type as string) {
      case "State": {
        const data = node.data as StateNodeProps
        const slot = childrenByParent[node.id]

        // Canonical v4 stores body / fallback rows INLINE on
        // `data.bodies` / `data.fallbackBodies` (the importer collapses
        // legacy child nodes onto them). Re-expand them into top-level
        // v3 `UMLStateBody` / `UMLStateFallbackBody` elements with their
        // original ids — mirroring the AgentState emitter — including
        // the per-row fillColor / textColor styling (develop
        // `uml-state-body-update.tsx`). Legacy child-node fixtures that
        // bypass the normalizer still contribute via `childrenByParent`.
        const bodyIds: string[] = [...(slot?.bodies ?? [])]
        const fallbackIds: string[] = [...(slot?.fallbackBodies ?? [])]
        const emitInlineRow = (row: StateBodyRow, isFallback: boolean) => {
          // Skip rows that also exist as legacy child NODES (partially
          // normalized fixtures): the child-node case emits the element
          // and `childrenByParent` already recorded the id.
          if (
            elements[row.id] ||
            bodyIds.includes(row.id) ||
            fallbackIds.includes(row.id)
          ) {
            return
          }
          elements[row.id] = {
            id: row.id,
            name: row.name ?? "",
            type: isFallback ? "StateFallbackBody" : "StateBody",
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            ...(row.fillColor && { fillColor: row.fillColor }),
            ...(row.textColor && { textColor: row.textColor }),
          } as V3UMLElement
          if (isFallback) fallbackIds.push(row.id)
          else bodyIds.push(row.id)
        }
        for (const row of data.bodies ?? []) emitInlineRow(row, false)
        for (const row of data.fallbackBodies ?? []) emitInlineRow(row, true)

        const stateOut = {
          ...baseV3,
          ...(data.stereotype !== undefined && {
            stereotype: data.stereotype as string | null,
          }),
          ...(data.italic !== undefined && { italic: data.italic }),
          ...(data.underline !== undefined && { underline: data.underline }),
          bodies: bodyIds,
          fallbackBodies: fallbackIds,
          hasBody: bodyIds.length > 0,
          hasFallbackBody: fallbackIds.length > 0,
        } as unknown as V3UMLElement
        elements[node.id] = stateOut
        break
      }
      case "StateBody":
      case "StateFallbackBody": {
        const data = node.data as StateBodyNodeProps & {
          code?: string
          kind?: string
        }
        const out: V3UMLElement & { code?: string; kind?: string } = {
          ...baseV3,
          ...(data.code !== undefined && { code: data.code }),
          ...(data.kind !== undefined && { kind: data.kind }),
        }
        elements[node.id] = out as V3UMLElement
        break
      }
      case "StateActionNode": {
        const data = node.data as StateActionNodeProps & { code?: string }
        elements[node.id] = {
          ...baseV3,
          ...(data.code !== undefined && {
            code: data.code,
          }),
        } as V3UMLElement & { code?: string }
        break
      }
      case "StateObjectNode": {
        const data = node.data as StateObjectNodeProps
        elements[node.id] = {
          ...baseV3,
          ...(data.classId && { classId: data.classId }),
          ...(data.className && { className: data.className }),
        } as V3UMLElement & { classId?: string; className?: string }
        break
      }
      case "StateCodeBlock": {
        const data = node.data as StateCodeBlockProps
        elements[node.id] = {
          ...baseV3,
          code: data.code ?? "",
          language: data.language ?? "python",
        } as V3UMLElement & { code: string; language: string }
        break
      }
      case "StateInitialNode":
      case "StateFinalNode":
      case "StateMergeNode":
      case "StateForkNode":
      case "StateForkNodeHorizontal": {
        elements[node.id] = baseV3
        break
      }
      default: {
        // Other node types in a StateMachine fixture (unlikely): pass
        // through with a best-effort shape.
        elements[node.id] = baseV3
      }
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    const rawParams = data.params as
      | string[]
      | string
      | { [k: string]: string }
      | undefined
    let paramsOut: string | string[] | { [k: string]: string } | undefined
    if (Array.isArray(rawParams)) {
      const values = rawParams.filter((p): p is string => typeof p === "string")
      paramsOut =
        values.length === 0
          ? undefined
          : values.length === 1
            ? values[0]
            : values
    } else if (typeof rawParams === "string") {
      paramsOut = rawParams.length > 0 ? rawParams : undefined
    } else if (
      rawParams &&
      typeof rawParams === "object" &&
      Object.keys(rawParams).length > 0
    ) {
      paramsOut = rawParams
    }
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
      ...(paramsOut !== undefined && { params: paramsOut }),
      ...(typeof data.guard === "string" &&
        data.guard && {
          guard: data.guard,
        }),
      ...(typeof data.code === "string" && data.code && { code: data.code }),
      ...(typeof data.eventName === "string" &&
        data.eventName && {
          eventName: data.eventName,
        }),
    } as V3UMLRelationship & {
      params?: string | string[] | { [k: string]: string }
      guard?: string
      code?: string
      eventName?: string
    }
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

const invertHandle = (h: string | undefined): string => {
  if (!h) return ""
  const map: Record<string, string> = {
    top: "Up",
    right: "Right",
    bottom: "Down",
    left: "Left",
  }
  return map[h] ?? h
}

/* -------------------------------------------------------------------------- */
/* AgentDiagram + UserDiagram reverse migrators                          */
/* -------------------------------------------------------------------------- */

type AgentTransitionV4 = {
  name?: string
  transitionType?: "predefined" | "custom"
  predefined?: {
    predefinedType?: string
    intentName?: string
    fileType?: string
    conditionValue?:
      | string
      | { variable?: string; operator?: string; targetValue?: string }
  }
  custom?: { event?: string; condition?: string[]; guiEventGuiId?: string }
  params?: { [k: string]: string }
  legacyShape?: 1 | 2 | 3 | 4 | 5
  legacy?: Record<string, unknown>
}

/**
 * Inverse migrator: v4 AgentDiagram → v3 `UMLModel`.
 *
 * Re-emits the canonical v3 wire shape (matching the most common writer
 * pattern — shapes #1 and #2 from the spec). The round-trip is
 * "v3 → v4 → v3' where v3' is canonicalised but information-equivalent";
 * the test asserts structural equality after a second migrate-back, not
 * literal equality with the original v3 input.
 *
 * For `AgentStateTransition`:
 *  - In the predefined branch, emit `{transitionType, predefined: {predefinedType,
 *    intentName?, fileType?, conditionValue?}, custom: {condition: []}}`.
 *  - In the custom branch, emit `{transitionType, predefined: {predefinedType: ''},
 *    custom: {event, condition}}`.
 */
export function convertV4ToV3Agent(model: UMLModel): V3UMLModel {
  // A model that still flags its entry state gets the v3 marker + init edge.
  const v4 = normalizeAgentInitialMarker(model)
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  for (const node of v4.nodes) {
    const nt = node.type as string
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(nt),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    switch (nt) {
      case "AgentState": {
        // Re-expand the inline `data.bodies` array back
        // into top-level v3 elements (`AgentStateBody` /
        // `AgentStateFallbackBody`) with the original ids preserved.
        // The parent state also re-emits the v3 `bodies: string[]` /
        // `fallbackBodies: string[]` arrays so the v3 wire form is
        // round-trip equivalent.
        type AgentBodyRowV4 = {
          id: string
          name?: string
          code?: string
          replyType?: string
          llm_name?: string
          ragDatabaseName?: string
          dbSelectionType?: string
          dbCustomName?: string
          dbQueryMode?: string
          dbOperation?: string
          dbSqlQuery?: string
          // Remaining `AgentStateMember` reply-type extras.
          prompt?: string
          system_message?: string
          initial_url?: string
          max_depth?: number
          max_pages?: number
          crawl_format?: string
          base_url_prefix?: string
          run_crawl?: boolean
          no_crawl_error_message?: string
          system_message_prefix?: string
          ws_message?: string
          ws_audio_speed?: number | null
          ws_options?: string
          ws_options_label?: string
          ws_latitude?: number
          ws_longitude?: number
          fillColor?: string
          textColor?: string
        }
        const data = node.data as Record<string, unknown> & {
          bodies?: AgentBodyRowV4[]
          fallbackBodies?: AgentBodyRowV4[]
        }
        const bodyIds: string[] = []
        const fallbackIds: string[] = []
        const emitRow = (row: AgentBodyRowV4, isFallback: boolean) => {
          const v3Type: string = isFallback
            ? "AgentStateFallbackBody"
            : "AgentStateBody"
          const rt = row.replyType ?? "text"
          const isWs = rt.startsWith("ws_")
          elements[row.id] = {
            id: row.id,
            name: row.name ?? "",
            type: v3Type,
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            ...(row.replyType !== undefined && { replyType: row.replyType }),
            // v3 `AgentStateMember.serialize` always persists
            // `llm_name`; emit it back verbatim when the row carries
            // one (older fixtures without the field stay untouched).
            ...(row.llm_name !== undefined && { llm_name: row.llm_name }),
            ...(row.ragDatabaseName !== undefined && {
              ragDatabaseName: row.ragDatabaseName,
            }),
            ...(row.dbSelectionType !== undefined && {
              dbSelectionType: row.dbSelectionType,
            }),
            ...(row.dbCustomName !== undefined && {
              dbCustomName: row.dbCustomName,
            }),
            ...(row.dbQueryMode !== undefined && {
              dbQueryMode: row.dbQueryMode,
            }),
            ...(row.dbOperation !== undefined && {
              dbOperation: row.dbOperation,
            }),
            ...(row.dbSqlQuery !== undefined && {
              dbSqlQuery: row.dbSqlQuery,
            }),
            ...(row.code !== undefined && { code: row.code }),
            // Remaining `AgentStateMember` extras, gated per-`replyType`
            // exactly as develop `agent-state-member.ts serialize()`
            // (spread-if-defined so v4 → v3 → v4 round-trips verbatim):
            //   rag           → prompt
            //   llm/llm_chat  → system_message
            //   web_crawl_llm → initial_url/…/system_message_prefix
            //   ws_*          → ws_message/ws_audio_speed/ws_options/lat/long
            ...(rt === "rag" &&
              row.prompt !== undefined && { prompt: row.prompt }),
            ...((rt === "llm" || rt === "llm_chat") &&
              row.system_message !== undefined && {
                system_message: row.system_message,
              }),
            ...(rt === "web_crawl_llm" &&
              row.initial_url !== undefined && {
                initial_url: row.initial_url,
              }),
            ...(rt === "web_crawl_llm" &&
              row.max_depth !== undefined && { max_depth: row.max_depth }),
            ...(rt === "web_crawl_llm" &&
              row.max_pages !== undefined && { max_pages: row.max_pages }),
            ...(rt === "web_crawl_llm" &&
              row.crawl_format !== undefined && {
                crawl_format: row.crawl_format,
              }),
            ...(rt === "web_crawl_llm" &&
              row.base_url_prefix !== undefined && {
                base_url_prefix: row.base_url_prefix,
              }),
            ...(rt === "web_crawl_llm" &&
              row.run_crawl !== undefined && { run_crawl: row.run_crawl }),
            ...(rt === "web_crawl_llm" &&
              row.no_crawl_error_message !== undefined && {
                no_crawl_error_message: row.no_crawl_error_message,
              }),
            ...(rt === "web_crawl_llm" &&
              row.system_message_prefix !== undefined && {
                system_message_prefix: row.system_message_prefix,
              }),
            ...(isWs &&
              row.ws_message !== undefined && { ws_message: row.ws_message }),
            ...(isWs &&
              row.ws_audio_speed !== undefined && {
                ws_audio_speed: row.ws_audio_speed,
              }),
            ...(isWs &&
              row.ws_options !== undefined && { ws_options: row.ws_options }),
            ...(isWs &&
              row.ws_options_label !== undefined && {
                ws_options_label: row.ws_options_label,
              }),
            ...(isWs &&
              row.ws_latitude !== undefined && {
                ws_latitude: row.ws_latitude,
              }),
            ...(isWs &&
              row.ws_longitude !== undefined && {
                ws_longitude: row.ws_longitude,
              }),
            ...pickAgentRowPassthrough(
              row as unknown as Record<string, unknown>
            ),
            ...(row.fillColor && { fillColor: row.fillColor }),
            ...(row.textColor && { textColor: row.textColor }),
          } as V3UMLElement
          if (isFallback) fallbackIds.push(row.id)
          else bodyIds.push(row.id)
        }
        for (const row of data.bodies ?? []) emitRow(row, false)
        for (const row of data.fallbackBodies ?? []) emitRow(row, true)
        // Develop `agent-state.ts serialize()`: always emit `stateType`
        // + `fallbackBodyEnabled`; emit the reasoning fields only when
        // `stateType === "reasoning"` (L97-104).
        const stateType =
          typeof data.stateType === "string" ? data.stateType : "standard"
        const isReasoning = stateType === "reasoning"
        elements[node.id] = {
          ...baseV3,
          ...(data.replyType !== undefined && {
            replyType: data.replyType,
          }),
          ...(data.stereotype !== undefined && { stereotype: data.stereotype }),
          ...(data.italic !== undefined && { italic: !!data.italic }),
          ...(data.underline !== undefined && { underline: !!data.underline }),
          stateType,
          ...(data.fallbackBodyEnabled !== undefined && {
            fallbackBodyEnabled: !!data.fallbackBodyEnabled,
          }),
          ...(data.description !== undefined && {
            description: data.description,
          }),
          ...(isReasoning && {
            llm_name: (data.llm_name as string) || "",
            max_steps:
              data.max_steps !== undefined ? (data.max_steps as number) : 8,
            enable_task_planning:
              data.enable_task_planning !== undefined
                ? !!data.enable_task_planning
                : true,
            stream_steps:
              data.stream_steps !== undefined ? !!data.stream_steps : true,
            system_prompt: (data.system_prompt as string) || "",
            fallback_message: (data.fallback_message as string) || "",
          }),
          ...(bodyIds.length > 0 && { bodies: bodyIds }),
          ...(fallbackIds.length > 0 && { fallbackBodies: fallbackIds }),
        } as V3UMLElement
        break
      }
      case "AgentIntent": {
        const data = node.data as Record<string, unknown> & {
          training_phrases?: Array<{ id: string; name: string }>
          entity_slots?: Array<{
            id: string
            name: string
            entity?: string
            slot?: string
            value?: string
          }>
        }
        // Re-expand the inline arrays back into
        // top-level v3 elements. `training_phrases` → `AgentIntentBody`;
        // `entity_slots` → `AgentIntentObjectComponent`. Original row
        // ids are preserved so the v4 → v3 → v4 cycle keeps stable ids.
        //
        // v3 has no `AgentIntentDescription` element type; the parent's
        // `intent_description` carries the description on the v3 wire.
        // Prefer the v4 parent's value, but fall back to a
        // legacy `AgentIntentDescription` child if older code left one
        // behind (during partial migrations).
        let intentDescription = data.intent_description as string | undefined
        if (intentDescription === undefined || intentDescription === "") {
          const descChild = v4.nodes.find(
            (c) =>
              c.parentId === node.id &&
              (c.type as string) === "AgentIntentDescription"
          )
          if (descChild) {
            const childName = (descChild.data as { name?: string }).name
            if (typeof childName === "string" && childName !== "") {
              intentDescription = childName
            }
          }
        }
        for (const phrase of data.training_phrases ?? []) {
          elements[phrase.id] = {
            id: phrase.id,
            name: phrase.name ?? "",
            type: "AgentIntentBody",
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
          } as V3UMLElement
        }
        for (const slot of data.entity_slots ?? []) {
          elements[slot.id] = {
            id: slot.id,
            name: slot.name ?? "",
            type: "AgentIntentObjectComponent",
            owner: node.id,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            ...(slot.entity !== undefined && { entity: slot.entity }),
            ...(slot.slot !== undefined && { slot: slot.slot }),
            ...(slot.value !== undefined && { value: slot.value }),
          } as V3UMLElement
        }
        elements[node.id] = {
          ...baseV3,
          ...(intentDescription !== undefined && {
            intent_description: intentDescription,
          }),
          ...(data.stereotype !== undefined && { stereotype: data.stereotype }),
          ...(data.italic !== undefined && { italic: !!data.italic }),
          ...(data.underline !== undefined && { underline: !!data.underline }),
        } as V3UMLElement
        break
      }
      case "AgentIntentBody": {
        // Any surviving free-standing
        // `AgentIntentBody` (no parent intent) emits as-is for legacy
        // round-trip. The normaliser folds the owned ones onto the
        // parent's `training_phrases` so this case is rarely hit.
        elements[node.id] = baseV3
        break
      }
      case "AgentIntentDescription":
      case "AgentIntentObjectComponent": {
        // Skip these EXTRA-in-v4 child types on export. v3
        // doesn't recognise `AgentIntentDescription` (it's absent from
        // the v3 `AgentElementType` registry); description content is
        // preserved on the parent intent's `intent_description` (rolled
        // up in the `AgentIntent` case above).
        // `AgentIntentObjectComponent` rows are now re-emitted from the
        // parent's `entity_slots` array (rolled up in the `AgentIntent`
        // case above), so any free-standing `AgentIntentObjectComponent`
        // node (no parent intent) is also dropped here. Round-trip
        // parity is maintained because `migrateAgentDiagramV3ToV4` folds
        // the v3 children back onto the parent's inline arrays on
        // import.
        break
      }
      case "AgentRagElement": {
        const data = node.data as Record<string, unknown>
        // emit BOTH `ragDatabaseName` and
        // `dbCustomName` verbatim.
        elements[node.id] = {
          ...baseV3,
          ...(data.ragDatabaseName !== undefined && {
            ragDatabaseName: data.ragDatabaseName,
          }),
          ...(data.dbSelectionType !== undefined && {
            dbSelectionType: data.dbSelectionType,
          }),
          ...(data.dbCustomName !== undefined && {
            dbCustomName: data.dbCustomName,
          }),
          ...(data.dbQueryMode !== undefined && {
            dbQueryMode: data.dbQueryMode,
          }),
          ...(data.dbOperation !== undefined && {
            dbOperation: data.dbOperation,
          }),
          ...(data.dbSqlQuery !== undefined && {
            dbSqlQuery: data.dbSqlQuery,
          }),
          ...(data.ragType !== undefined && { ragType: data.ragType }),
          ...(data.llm_name !== undefined && { llm_name: data.llm_name }),
          // Develop `agent-rag-element.ts` fields.
          ...(data.llm_prompt !== undefined && { llm_prompt: data.llm_prompt }),
          ...(data.k !== undefined && { k: data.k }),
          ...(data.num_previous_messages !== undefined && {
            num_previous_messages: data.num_previous_messages,
          }),
          // smart-gen embedding + hybrid RAG settings.
          ...(data.embedding_provider !== undefined && {
            embedding_provider: data.embedding_provider,
          }),
          ...(data.embedding_base_url !== undefined && {
            embedding_base_url: data.embedding_base_url,
          }),
          ...(data.embedding_model !== undefined && {
            embedding_model: data.embedding_model,
          }),
          ...(data.use_hybrid_rag !== undefined && {
            use_hybrid_rag: !!data.use_hybrid_rag,
          }),
          ...(data.bm25_weight !== undefined && {
            bm25_weight: data.bm25_weight,
          }),
        } as V3UMLElement
        break
      }
      case "AgentLLM": {
        // Emit the develop wire form (`agent-llm.ts` serialize()):
        // every field present with its deserialize default applied.
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          provider: canonicalizeAgentLLMProvider(data.provider),
          parameters:
            data.parameters &&
            typeof data.parameters === "object" &&
            !Array.isArray(data.parameters)
              ? (data.parameters as Record<string, unknown>)
              : {},
          num_previous_messages:
            typeof data.num_previous_messages === "number"
              ? (data.num_previous_messages as number)
              : 1,
          global_context:
            data.global_context == null ? "" : String(data.global_context),
        } as V3UMLElement
        break
      }
      // NOTE: no `case "AgentReasoningState"` — reasoning states are
      // folded into `AgentState` (`stateType: "reasoning"`) and their
      // reasoning fields are emitted in the `case "AgentState"` block
      // above, so no v4 node of the old type reaches this switch.
      case "AgentTool": {
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          description: (data.description as string) || "",
          code: (data.code as string) || "",
        } as V3UMLElement
        break
      }
      case "AgentSkill": {
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          content: (data.content as string) || "",
          description: (data.description as string) || "",
        } as V3UMLElement
        break
      }
      case "AgentWorkspace": {
        const data = node.data as Record<string, unknown>
        elements[node.id] = {
          ...baseV3,
          path: (data.path as string) || "",
          description: (data.description as string) || "",
          writable: data.writable !== undefined ? !!data.writable : true,
          max_read_bytes:
            data.max_read_bytes !== undefined
              ? (data.max_read_bytes as number)
              : 200000,
        } as V3UMLElement
        break
      }
      default: {
        elements[node.id] = baseV3
      }
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown> &
      AgentTransitionV4
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0

    const baseRel: V3UMLRelationship = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
    }

    if ((edge.type as string) === "AgentStateTransition") {
      // Emit the canonical wire form (shape #1 / #2 in the spec). The
      // round-trip test should compare via a normalization function
      // because the original v3 fixture's exact shape will not survive.
      const params = data.params ?? {}
      if (data.transitionType === "custom") {
        const ev = data.custom?.event ?? "WildcardEvent"
        const cond = data.custom?.condition ?? []
        relationships[edge.id] = {
          ...baseRel,
          transitionType: "custom",
          predefined: { predefinedType: "" },
          custom: {
            event: ev,
            condition: cond,
            ...(data.custom?.guiEventGuiId && {
              guiEventGuiId: data.custom.guiEventGuiId,
            }),
          },
          ...(Object.keys(params).length > 0 && { params }),
        } as V3UMLRelationship
      } else {
        const pre = data.predefined ?? { predefinedType: "when_intent_matched" }
        relationships[edge.id] = {
          ...baseRel,
          transitionType: "predefined",
          predefined: pre,
          custom: { condition: [] },
          ...(Object.keys(params).length > 0 && { params }),
        } as V3UMLRelationship
      }
    } else {
      relationships[edge.id] = baseRel
    }
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    // Off-canvas agent components round-trip verbatim (v3 and v4 share the
    // flat smart-gen entry shape).
    ...(v4.components && { components: v4.components }),
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/**
 * Inverse migrator: v4 UserDiagram → v3 `UMLModel`. Re-expands
 * the collapsed `UserModelAttribute` / `UserModelIcon` rows back into
 * top-level `elements` keyed by id and pointing at the owner via
 * `owner`.
 */
export function convertV4ToV3User(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  for (const node of v4.nodes) {
    const nt = node.type as string
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(nt),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    if (nt === "UserModelName") {
      const data = node.data as Record<string, unknown> & {
        attributes?: Array<{
          id: string
          name: string
          attributeType?: string
          defaultValue?: unknown
          attributeOperator?: string
          attributeId?: string
          value?: unknown
          personalization?: unknown
          fillColor?: string
          textColor?: string
        }>
        classId?: string
        className?: string
        description?: string
        icon?: string
        view?: "icon" | "attributes"
        displayLabel?: string
        personalization?: unknown
      }
      const attrs = data.attributes ?? []
      elements[node.id] = {
        ...baseV3,
        attributes: attrs.map((a) => a.id),
        ...(data.classId && { classId: data.classId }),
        ...(data.className && { className: data.className }),
        ...(data.description && { description: data.description }),
        // Preserve per-node view on v3 emit so a
        // v4 → v3 → v4 round-trip preserves the user's explicit choice
        // (the v3 → v4 migrator defaults `view` to `"icon"` when absent,
        // so a missing field on v3 also round-trips cleanly).
        ...(data.view && { view: data.view }),
        ...(data.displayLabel && { displayLabel: data.displayLabel }),
        ...(data.personalization !== undefined && {
          personalization: data.personalization,
        }),
      } as V3UMLElement & {
        attributes: string[]
        classId?: string
        className?: string
        description?: string
        view?: "icon" | "attributes"
      }

      // Re-expand attribute rows.
      for (const a of attrs) {
        elements[a.id] = {
          id: a.id,
          name: a.name,
          type: "UserModelAttribute",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          ...(a.attributeType !== undefined && {
            attributeType: a.attributeType,
          }),
          ...(a.defaultValue !== undefined && {
            defaultValue: a.defaultValue,
          }),
          ...(a.attributeOperator !== undefined && {
            attributeOperator: a.attributeOperator,
          }),
          ...(a.attributeId !== undefined && { attributeId: a.attributeId }),
          ...(a.value !== undefined && { value: a.value }),
          ...(a.personalization !== undefined && {
            personalization: a.personalization,
          }),
          ...(a.fillColor && { fillColor: a.fillColor }),
          ...(a.textColor && { textColor: a.textColor }),
        } as V3UMLElement
      }

      // Re-expand icon (rare).
      if (data.icon) {
        const iconId = `${node.id}-icon`
        elements[iconId] = {
          id: iconId,
          name: "",
          type: "UserModelIcon",
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          icon: data.icon,
        } as V3UMLElement & { icon?: string }
      }
    } else if (nt === "UserModelAttribute") {
      const data = node.data as Record<string, unknown>
      elements[node.id] = {
        ...baseV3,
        ...(data.attributeType !== undefined && {
          attributeType: data.attributeType,
        }),
        ...(data.defaultValue !== undefined && {
          defaultValue: data.defaultValue,
        }),
        ...(data.attributeOperator !== undefined && {
          attributeOperator: data.attributeOperator,
        }),
      } as V3UMLElement
    } else if (nt === "UserModelIcon") {
      const data = node.data as Record<string, unknown>
      elements[node.id] = {
        ...baseV3,
        ...(data.icon !== undefined && { icon: data.icon }),
      } as V3UMLElement
    } else {
      elements[node.id] = baseV3
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
    } as V3UMLRelationship
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}

/** v4 layer-node kinds that share the flat-`attributes` shape. */
const NN_LAYER_KINDS: ReadonlySet<string> = new Set([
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
])

/**
 * Inverse migrator: v4 NNDiagram → v3 `UMLModel`. Re-expands the
 * collapsed `data.attributes` dict back into per-attribute child
 * elements pointing at the layer via `owner`. The reconstructed v3
 * attribute element-type string is recovered from the (layerKind,
 * slug) pair via `v3AttributeTypeFor`. Attributes whose slugs aren't
 * recognised (rare; would only happen if the user added a custom
 * field via direct JSON editing) are dropped on emit — the round-trip
 * test fixtures use only canonical slugs.
 */
export function convertV4ToV3NN(v4: UMLModel): V3UMLModel {
  const elements: Record<string, V3UMLElement> = {}
  const relationships: Record<string, V3UMLRelationship> = {}

  for (const node of v4.nodes) {
    const nt = node.type as string
    const baseV3: V3UMLElement = {
      id: node.id,
      name: (node.data as { name?: string }).name ?? "",
      type: invertNodeType(nt),
      owner: node.parentId ?? null,
      bounds: {
        x: node.position.x,
        y: node.position.y,
        width: node.width,
        height: node.height,
      },
      ...((node.data as { fillColor?: string }).fillColor && {
        fillColor: (node.data as { fillColor?: string }).fillColor,
      }),
      ...((node.data as { strokeColor?: string }).strokeColor && {
        strokeColor: (node.data as { strokeColor?: string }).strokeColor,
      }),
      ...((node.data as { textColor?: string }).textColor && {
        textColor: (node.data as { textColor?: string }).textColor,
      }),
    }

    if (NN_LAYER_KINDS.has(nt)) {
      const data = node.data as Record<string, unknown> & {
        attributes?: Record<string, unknown>
        description?: string
        assessmentNote?: string
      }
      const attrs = data.attributes ?? {}
      // Name attribute value: the instance name the backend reads.
      const instanceName =
        typeof attrs["name"] === "string" && attrs["name"] !== ""
          ? (attrs["name"] as string)
          : baseV3.name
      // Re-emit one v3 element per (slug, value) pair.
      const ownedAttributeIds: string[] = []
      // Always synthesize the `Name*` attribute element that v3 expected
      // alongside the layer; its value is the layer's `name`.
      const nameType = v3AttributeTypeFor(nt, "name")
      if (nameType) {
        const nameId = `${node.id}-name`
        elements[nameId] = {
          id: nameId,
          name: nameType,
          type: nameType,
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          value: instanceName,
        } as V3UMLElement & { value?: unknown }
        ownedAttributeIds.push(nameId)
      }
      for (const [key, value] of Object.entries(attrs)) {
        if (key === "name") continue // emitted above
        // Strip the layer-kind prefix off qualified slugs.
        const plainSlug = key.includes(".") ? key.split(".").pop()! : key
        const v3Type = v3AttributeTypeFor(nt, plainSlug)
        if (!v3Type) continue
        const childId = `${node.id}-attr-${plainSlug}`
        const v3Value =
          typeof value === "boolean"
            ? value
              ? "true"
              : "false"
            : value === null || value === undefined
              ? ""
              : String(value)
        elements[childId] = {
          id: childId,
          name: v3Type,
          type: v3Type,
          owner: node.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          value: v3Value,
        } as V3UMLElement & { value?: unknown }
        ownedAttributeIds.push(childId)
      }
      elements[node.id] = {
        ...baseV3,
        ...(data.description && { description: data.description }),
        ...(data.assessmentNote && { assessmentNote: data.assessmentNote }),
        ownedElements: ownedAttributeIds,
      } as V3UMLElement & { ownedElements?: string[]; description?: string }
    } else if (nt === "NNContainer") {
      const data = node.data as Record<string, unknown> & {
        entryLayerId?: string
        description?: string
        input_var?: string
        return_vars?: string[]
      }
      elements[node.id] = {
        ...baseV3,
        ...(data.entryLayerId && { entryLayerId: data.entryLayerId }),
        ...(data.description && { description: data.description }),
        ...(data.input_var && { input_var: data.input_var }),
        ...(Array.isArray(data.return_vars) &&
          data.return_vars.length > 0 && {
            return_vars: data.return_vars.join(", "),
          }),
      } as V3UMLElement & { entryLayerId?: string; description?: string }
    } else if (nt === "NNReference") {
      // Emit both the v4 `referenceTarget` and the v3
      // legacy `referencedNN` field so a round-trip through the v3
      // editor (which still reads `referencedNN`) preserves the
      // reference target.
      const data = node.data as Record<string, unknown> & {
        referenceTarget?: string
      }
      elements[node.id] = {
        ...baseV3,
        ...(data.referenceTarget && {
          referenceTarget: data.referenceTarget,
          referencedNN: data.referenceTarget,
        }),
      } as V3UMLElement & { referenceTarget?: string; referencedNN?: string }
    } else {
      elements[node.id] = baseV3
    }
  }

  for (const edge of v4.edges) {
    const data = (edge.data ?? {}) as Record<string, unknown>
    const points = (data.points as { x: number; y: number }[]) ?? []
    const minX = points.length ? Math.min(...points.map((p) => p.x)) : 0
    const minY = points.length ? Math.min(...points.map((p) => p.y)) : 0
    relationships[edge.id] = {
      id: edge.id,
      name: (data.name as string) ?? (data.label as string) ?? "",
      type: edge.type,
      owner: null,
      bounds: { x: minX, y: minY, width: 0, height: 0 },
      path: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
      source: {
        element: edge.source,
        direction: invertHandle(edge.sourceHandle),
      },
      target: {
        element: edge.target,
        direction: invertHandle(edge.targetHandle),
      },
    } as V3UMLRelationship
  }

  return {
    version: "3.0.0",
    type: v4.type,
    size: { width: 0, height: 0 },
    interactive: v4.interactive
      ? {
          elements: v4.interactive.elements,
          relationships: v4.interactive.relationships,
        }
      : { elements: {}, relationships: {} },
    elements,
    relationships,
    assessments:
      v4.assessments &&
      Object.fromEntries(
        Object.entries(v4.assessments).map(([id, a]) => [id, a as V3Assessment])
      ),
  } as V3UMLModel
}
