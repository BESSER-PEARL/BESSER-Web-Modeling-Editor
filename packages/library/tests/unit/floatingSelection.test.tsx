import { act, renderHook } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { expect, it, vi } from "vitest"
import * as Y from "yjs"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { useFloatingEdgeLayout } from "@/hooks/useFloatingEdges"
import * as floating from "@/utils/floatingEdges"

it("reuses floating routes on selection but recomputes them on movement", () => {
  const doc = new Y.Doc()
  const store = createDiagramStore(doc)
  const state = store.getState()
  state.setNodesAndEdges(
    ["a", "b"].map((id, i) => ({
      id, type: "class", position: { x: 400 * i, y: 0 }, data: {},
    })),
    [{ id: "ab", source: "a", target: "b", type: "ClassBidirectional" }]
  )
  const layout = vi.spyOn(floating, "computeFloatingLayout")
  const hook = renderHook(() => useFloatingEdgeLayout("ab"), {
    wrapper: ({ children }: PropsWithChildren) => (
      <DiagramStoreContext.Provider value={store}>{children}</DiagramStoreContext.Provider>
    ),
  })
  try {
    expect(hook.result.current).toBeDefined()
    layout.mockClear()
    act(() => state.onNodesChange([{ id: "a", type: "select", selected: true }]))
    act(() => state.onEdgesChange([{ id: "ab", type: "select", selected: true }]))
    expect(layout).not.toHaveBeenCalled()
    act(() => state.onNodesChange([{ id: "b", type: "position", position: { x: 600, y: 0 } }]))
    expect(layout).toHaveBeenCalled()
  } finally {
    hook.unmount()
    layout.mockRestore()
    doc.destroy()
  }
})
