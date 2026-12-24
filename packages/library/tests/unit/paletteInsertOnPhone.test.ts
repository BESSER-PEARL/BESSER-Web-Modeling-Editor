/**
 * Adding elements by tapping the palette on a phone: none may lie on another.
 * The room asked for around a new element left no free place on a small canvas,
 * so the second class of a phone in landscape hid the first one.
 */
import { describe, expect, it } from "vitest"
import type { Node } from "@xyflow/react"
import { getClickInsertPosition } from "@/components/DraggableGhost"
import { dropElementConfigs } from "@/constants"
import { UMLDiagramType } from "@/types"
import { revealShift } from "@/utils/fitViewport"

type Size = { width: number; height: number }

/** The canvas of each phone, without the header, the sidebar and the palette. */
const PHONES = {
  "844 x 390": { width: 472, height: 294 },
  "667 x 375": { width: 295, height: 279 },
  "390 x 664": { width: 298, height: 576 },
  "390 x 844": { width: 298, height: 756 },
}

const overlap = (a: Size & { x: number; y: number }, b: Size & { x: number; y: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Taps in the elements; tells where each one is and how many went in before the canvas had to move. */
const tapIn = (canvas: Size, sizes: Size[]) => {
  let view = { x: 0, y: 0, ...canvas }
  let inView = 0
  const placed: (Size & { x: number; y: number })[] = []
  for (const size of sizes) {
    const nodes = placed.map(({ x, y, ...s }, i) => ({ id: String(i), position: { x, y }, ...s, data: {} }) as Node)
    const { x, y, isOutsideView } = getClickInsertPosition(view, size, nodes)
    placed.push({ x, y, ...size })
    if (isOutsideView) {
      const { dx, dy } = revealShift({ x: x - view.x, y: y - view.y, ...size }, view.width, view.height)
      view = { ...view, x: view.x - dx, y: view.y - dy }
    } else if (inView === placed.length - 1) {
      inView++
    }
  }
  const hidden = placed.filter((a, i) => placed.slice(0, i).some((b) => overlap(a, b)))
  return { inView, hidden }
}

describe.each(Object.entries(PHONES))("tapping elements in at %s", (name, canvas) => {
  it.each(["ClassDiagram", "StateMachineDiagram", "AgentDiagram", "DeploymentDiagram"] as const)(
    "puts none on another in a %s",
    (type) => {
      const palette = dropElementConfigs[UMLDiagramType[type]].map((c) => ({
        width: c.dropWidth ?? c.width,
        height: c.dropHeight ?? c.height,
      }))
      const inTurn = Array.from({ length: 12 }, (_, i) => palette[i % palette.length])
      for (const sizes of [inTurn, ...palette.map((size) => Array<Size>(12).fill(size))]) {
        expect(tapIn(canvas, sizes).hidden).toEqual([])
      }
    }
  )

  it("fits in as many classes before the canvas moves as without room for a toolbar", () => {
    const expected = { "844 x 390": 4, "667 x 375": 3, "390 x 664": 5, "390 x 844": 7 }[name]
    expect(tapIn(canvas, Array<Size>(12).fill({ width: 160, height: 70 })).inView).toBe(expected)
  })
})
