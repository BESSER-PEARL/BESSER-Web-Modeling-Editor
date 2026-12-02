import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import {
  getCollaborationDirection,
  getComponentAgentRole,
  getComponentEdgeKind,
  getRetiredEdgeKind,
  isValidComponentRoleEdge,
  retiredEdgeKindSuccessor,
} from "@/utils/componentTokens"
import { hasAgentRolePreset } from "@/utils/agenticTokens"
import { convertV3ToV4, convertV4ToV3User } from "@/utils/versionConverter"
import {
  getUserModelNamePaletteEntries,
  resolveUserModelHeaderLabel,
} from "@/components/svgs/nodes/userDiagram"
import { DiagramBridgeService } from "@/services/diagramBridge"
import { getUserMetaModelV4 } from "@/services/userMetaModel"
import { PersonalizationEditor } from "@/services/userMetaModel/personalization/PersonalizationEditor"
import { materializeClipboardData } from "@/utils/copyPasteUtils"

/**
 * Develop's agentic Component relationship profile and user-profile personalization, ported from the old
 * editor: the token rules, the v3 <-> v4 fields, the profile canvas (labels, chips, hidden containers,
 * bridged associations), the personalization editor and the binding on paste.
 */

describe("Component relationship profile", () => {
  it("reads roles, kinds and retired kinds from stereotypes", () => {
    expect(getComponentAgentRole("«Supervision»")).toBe("supervision")
    expect(getComponentAgentRole("solution skill")).toBeUndefined()
    expect(getComponentEdgeKind("uses, local")).toBe("uses")
    expect(getRetiredEdgeKind("has")).toBe("has")
    expect(getRetiredEdgeKind("knows")).toBeUndefined()
    expect(hasAgentRolePreset("supervision")).toBe(true)
  })

  it("checks the roles each kind joins", () => {
    expect(
      isValidComponentRoleEdge("supervises", "supervision", "solution")
    ).toBe(true)
    expect(
      isValidComponentRoleEdge("supervises", "solution", "supervision")
    ).toBe(false)
    expect(isValidComponentRoleEdge("submits", "solution", "supervision")).toBe(
      true
    )
    expect(
      isValidComponentRoleEdge("collaborates", "solution", "solution")
    ).toBe(true)
    expect(
      isValidComponentRoleEdge("collaborates", "solution", "solution", false)
    ).toBe(false)
    expect(isValidComponentRoleEdge("uses", undefined, undefined)).toBe(true)
  })

  it("names the successor of a retired kind only where the roles fit", () => {
    expect(retiredEdgeKindSuccessor("has", "solution", "skill")).toBe("knows")
    expect(retiredEdgeKindSuccessor("has", "solution", "tool")).toBeUndefined()
    expect(retiredEdgeKindSuccessor("revises", "solution", "supervision")).toBe(
      "submits"
    )
    expect(
      retiredEdgeKindSuccessor("delegates", "supervision", "solution")
    ).toBe("supervises")
    expect(
      retiredEdgeKindSuccessor("granted", "solution", "tool")
    ).toBeUndefined()
  })

  it("reads a collaboration without a direction as reciprocal", () => {
    expect(getCollaborationDirection({ stereotype: "collaborates" })).toBe(
      "reciprocal"
    )
    expect(
      getCollaborationDirection({
        stereotype: "collaborates",
        collaborationDirection: "directed",
      })
    ).toBe("directed")
    expect(getCollaborationDirection({ stereotype: "uses" })).toBeUndefined()
  })

  it("lifts a v3 dependency's binding and direction onto the v4 edge data", () => {
    const relationship = (id: string, extra: Record<string, unknown>) => ({
      id,
      name: "",
      type: "ComponentDependency",
      owner: null,
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      path: [],
      source: { element: "a", direction: "Right" },
      target: { element: "b", direction: "Left" },
      ...extra,
    })
    const element = (id: string, type: string) => ({
      id,
      name: id,
      type,
      owner: null,
      bounds: { x: 0, y: 0, width: 100, height: 60 },
    })
    const v4 = convertV3ToV4({
      version: "3.0.0",
      type: "ComponentDiagram",
      size: { width: 100, height: 100 },
      interactive: { elements: {}, relationships: {} },
      assessments: {},
      elements: {
        a: element("a", "Component"),
        b: element("b", "Component"),
        q: element("q", "ComponentInterface"),
        r: element("r", "ComponentInterface"),
      },
      relationships: {
        bound: relationship("bound", {
          stereotype: "knows",
          interfaceBinding: { required: "q", provided: "r" },
        }),
        peer: relationship("peer", {
          stereotype: "collaborates",
          collaborationDirection: "directed",
        }),
      },
    } as never)
    const data = (id: string) =>
      v4.edges.find((edge) => edge.id === id)?.data as Record<string, unknown>
    expect(data("bound").interfaceBinding).toEqual({
      required: "q",
      provided: "r",
    })
    expect(data("peer").collaborationDirection).toBe("directed")
  })

  it("rebinds a pasted dependency to the pasted interfaces, and drops a binding to one left behind", () => {
    const node = (id: string, type: string) => ({
      id,
      type,
      position: { x: 0, y: 0 },
      width: 20,
      height: 20,
      data: { name: id },
    })
    const dependency = {
      id: "d",
      type: "ComponentDependency",
      source: "a",
      target: "b",
      data: {
        stereotype: "uses",
        interfaceBinding: { required: "q", provided: "r" },
      },
    }
    const pasted = (nodes: ReturnType<typeof node>[]) =>
      materializeClipboardData(
        { nodes, edges: [dependency], timestamp: 0, diagramId: "x" } as never,
        0
      )
    const all = pasted([
      node("a", "component"),
      node("b", "component"),
      node("q", "componentInterface"),
      node("r", "componentInterface"),
    ])
    const binding = all.edges[0].data?.interfaceBinding as {
      required: string
      provided: string
    }
    const byOldName = (name: string) =>
      all.nodes.find((n) => n.data.name === name)!.id
    expect(binding).toEqual({
      required: byOldName("q"),
      provided: byOldName("r"),
    })

    const partial = pasted([
      node("a", "component"),
      node("b", "component"),
      node("q", "componentInterface"),
    ])
    expect(partial.edges[0].data?.interfaceBinding).toBeUndefined()
  })
})

describe("User profile personalization", () => {
  const userModelV3 = {
    version: "3.0.0",
    type: "UserDiagram",
    size: { width: 100, height: 100 },
    interactive: { elements: {}, relationships: {} },
    assessments: {},
    relationships: {},
    elements: {
      u: {
        id: "u",
        name: "user_1",
        type: "UserModelName",
        owner: null,
        bounds: { x: 0, y: 0, width: 200, height: 80 },
        attributes: ["n"],
        className: "User",
        displayLabel: "gender",
        personalization: { presentation: { language: "french" } },
      },
      n: {
        id: "n",
        name: "name = Ada",
        type: "UserModelAttribute",
        owner: "u",
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        attributeOperator: "==",
        personalization: { content: { adaptContentToUserProfile: true } },
      },
    },
  }

  it("round-trips the personalization specs and the chip label through v3 <-> v4", () => {
    const v4 = convertV3ToV4(userModelV3 as never)
    const data = v4.nodes[0].data as {
      displayLabel?: string
      personalization?: unknown
      attributes: { personalization?: unknown }[]
    }
    expect(data.displayLabel).toBe("gender")
    expect(data.personalization).toEqual({
      presentation: { language: "french" },
    })
    expect(data.attributes[0].personalization).toEqual({
      content: { adaptContentToUserProfile: true },
    })
    const v3 = convertV4ToV3User(v4) as unknown as {
      elements: Record<
        string,
        { displayLabel?: string; personalization?: unknown }
      >
    }
    expect(v3.elements.u.displayLabel).toBe("gender")
    expect(v3.elements.u.personalization).toEqual({
      presentation: { language: "french" },
    })
    expect(v3.elements.n.personalization).toEqual({
      content: { adaptContentToUserProfile: true },
    })
  })

  it("heads a chip with its attribute and a named root User box with its profile name", () => {
    expect(
      resolveUserModelHeaderLabel({
        name: "p_1",
        className: "Personal_Information",
        displayLabel: "age",
      })
    ).toBe("age")
    expect(
      resolveUserModelHeaderLabel({
        name: "user_1",
        className: "User",
        attributes: [{ name: "name == Ada" }],
      })
    ).toBe("Ada")
    expect(
      resolveUserModelHeaderLabel({
        name: "user_1",
        className: "User",
        attributes: [{ name: "name", value: "Bo" }],
      })
    ).toBe("Bo")
    expect(
      resolveUserModelHeaderLabel({
        name: "user_1",
        className: "User",
        attributes: [],
      })
    ).toBe("User")
  })

  it("offers attribute chips and leaves the hidden containers out of the palette", () => {
    const entries = getUserModelNamePaletteEntries()
    const names = entries.map((entry) => entry.className)
    expect(names).not.toContain("Accessibility")
    expect(names).not.toContain("Competence")
    const chips = entries.filter((entry) => entry.displayLabel)
    expect(chips.map((chip) => chip.displayLabel)).toEqual(
      expect.arrayContaining(["gender"])
    )
    expect(
      chips.every(
        (chip) =>
          chip.className === "Personal_Information" &&
          chip.attributes.length === 1
      )
    ).toBe(true)
  })

  it("offers User -> Disability through the hidden Accessibility container on profile canvases only", () => {
    const bridge = new DiagramBridgeService()
    bridge.setClassDiagramData(getUserMetaModelV4() as never)
    const classes = bridge.getAvailableClasses()
    const id = (name: string) => classes.find((c) => c.name === name)!.id
    expect(
      bridge.getAvailableAssociations(id("User"), id("Disability"))
    ).toEqual([])
    const bridged = bridge.getAvailableAssociations(
      id("User"),
      id("Disability"),
      true
    )
    expect(bridged.length).toBeGreaterThan(0)
    expect(bridged[0].id.startsWith("bridge:")).toBe(true)
  })

  it("edits a sparse spec: a cleared field is removed", () => {
    const changes: unknown[] = []
    render(
      <PersonalizationEditor
        value={{ presentation: { useAbbreviations: true } }}
        onChange={(next) => changes.push(next)}
        defaultOpen
      />
    )
    screen.getByRole("checkbox", { name: /abbreviations/i }).click()
    expect(changes.at(-1)).toBeUndefined()
  })
})
