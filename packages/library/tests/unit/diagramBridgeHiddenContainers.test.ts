import { describe, expect, it } from "vitest"
import { DiagramBridgeService } from "@/services/diagramBridge"

const classNode = (id: string, name: string) => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  width: 100,
  height: 60,
  data: { name, attributes: [], methods: [] },
})
const association = (
  id: string,
  source: string,
  target: string,
  name = ""
) => ({
  id,
  type: "ClassBidirectional",
  source,
  target,
  data: { name },
})

describe("diagram bridge associations", () => {
  it("only synthesizes hidden-container links for user profile elements", () => {
    const bridge = new DiagramBridgeService()
    bridge.setClassDiagramData({
      nodes: [
        classNode("b", "Building"),
        classNode("a", "Accessibility"),
        classNode("r", "Ramp"),
      ],
      edges: [
        association("r1", "b", "a"),
        association("r2", "a", "r", "Accessibility_Ramp"),
      ],
    } as never)
    expect(bridge.getAvailableAssociations("b", "r")).toEqual([])
    expect(bridge.getAvailableAssociations("b", "r", true)).toEqual([
      expect.objectContaining({ id: "bridge:b:r2" }),
    ])
    expect(
      bridge.getAvailableAssociations("b", "a").map((a) => a.id)
    ).toContain("r1")
  })
})
