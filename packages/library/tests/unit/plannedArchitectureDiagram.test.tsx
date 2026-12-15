/**
 * The Component diagram a Spec-Driven run plans (BESSER `planning/architecture.py`) opens in the editor as
 * it was sent: the fixture is the backend's own output for a web app with an agent.
 */
import { act } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { BesserEditor } from "@/besser-editor"
import { UMLDiagramType } from "@/types"
import type { UMLModel } from "@/typings"
import planned from "../fixtures/plannedArchitecture.json"

vi.mock("@/App", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/App")>()),
  AppWithProvider: () => null,
}))

let editor: BesserEditor | null = null
afterEach(() => {
  act(() => editor?.destroy())
  editor = null
})

const byId = <T extends { id: string }>(items: T[], pick: (item: T) => unknown) =>
  Object.fromEntries(items.map((item) => [item.id, pick(item)]))

describe("a planned architecture", () => {
  it("keeps every component, interface and link when the editor loads and saves it", () => {
    const element = document.createElement("div")
    document.body.appendChild(element)
    act(() => {
      editor = new BesserEditor(element, {
        type: UMLDiagramType.ComponentDiagram,
        model: structuredClone(planned) as unknown as UMLModel,
      })
    })
    const saved = editor!.model as unknown as typeof planned

    const node = (n: (typeof planned.nodes)[number]) => [n.type, n.position, n.data.name, (n.data as { stereotype?: string }).stereotype]
    expect(byId(saved.nodes, node)).toEqual(byId(planned.nodes, node))
    const edge = (e: (typeof planned.edges)[number]) => [e.type, e.source, e.target, (e.data as { stereotype?: string }).stereotype]
    expect(byId(saved.edges, edge)).toEqual(byId(planned.edges, edge))
  })
})
