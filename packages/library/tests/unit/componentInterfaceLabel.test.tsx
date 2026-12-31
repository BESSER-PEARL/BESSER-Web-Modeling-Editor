import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import * as Y from "yjs"
import type { StoreApi } from "zustand"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { ComponentInterfaceNodeSVG } from "@/components/svgs/nodes/componentDiagram"

afterEach(cleanup)

describe("component interface label", () => {
  it("is centred under the ball, clear of the box beside it and of the connector leaving the ball", () => {
    const diagram = createDiagramStore(new Y.Doc())
    const { container } = render(
      <DiagramStoreContext.Provider value={diagram as StoreApi<DiagramStore>}>
        <svg>
          <ComponentInterfaceNodeSVG id="i" width={20} height={20} data={{ name: "schema" }} />
        </svg>
      </DiagramStoreContext.Provider>
    )
    const label = [...container.querySelectorAll("text")].find((t) => t.textContent === "schema")!
    expect(label.getAttribute("text-anchor")).toBe("middle")
    expect(Number(label.getAttribute("x"))).toBe(10) // the ball's centre
    expect(Number(label.getAttribute("y"))).toBeGreaterThanOrEqual(20) // below the ball: the connector is level with its centre
  })
})
