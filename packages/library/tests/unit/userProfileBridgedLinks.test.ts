import { describe, it, expect, beforeEach } from "vitest"
import { diagramBridge } from "@/services/diagramBridge"
import {
  getUserMetaModelClasses,
  getUserMetaModelV4,
} from "@/services/userMetaModel"
import { objectLinkConnectionRule } from "@/services/connectionRules/objectDiagramRules"

// The profile canvas hides Accessibility / Competence and links Disability / Skill straight to User.
const idOf = (name: string) =>
  getUserMetaModelClasses().find((c) => c.name === name)!.id
const node = (type: string, className: string) => ({
  id: `${className}-node`,
  type,
  position: { x: 0, y: 0 },
  data: { classId: idOf(className) },
})

describe("user-profile links through hidden containers", () => {
  beforeEach(() => diagramBridge.setClassDiagramData(getUserMetaModelV4()))

  it("offers User → Disability only for user-profile boxes", () => {
    expect(
      diagramBridge.getAvailableAssociations(idOf("User"), idOf("Disability"))
    ).toEqual([])
    const bridged = diagramBridge.getAvailableAssociations(
      idOf("User"),
      idOf("Disability"),
      true
    )
    expect(bridged).toHaveLength(1)
    expect(bridged[0].id.startsWith(`bridge:${idOf("User")}:`)).toBe(true)
    expect(bridged[0].target.element).toBe(idOf("Disability"))
  })

  it("keeps direct associations unchanged", () => {
    const direct = diagramBridge.getAvailableAssociations(
      idOf("User"),
      idOf("Personal_Information")
    )
    expect(
      diagramBridge.getAvailableAssociations(
        idOf("User"),
        idOf("Personal_Information"),
        true
      )
    ).toEqual(direct)
  })

  it("lets two UserModelName boxes connect User → Skill, but not two objects", () => {
    const rule = objectLinkConnectionRule as unknown as (
      args: unknown
    ) => boolean | undefined
    expect(
      rule({
        sourceNode: node("UserModelName", "User"),
        targetNode: node("UserModelName", "Skill"),
      })
    ).toBe(true)
    expect(
      rule({
        sourceNode: node("objectName", "User"),
        targetNode: node("objectName", "Skill"),
      })
    ).toBe(false)
  })
})
