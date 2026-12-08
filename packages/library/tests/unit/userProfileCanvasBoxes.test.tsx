/** Develop's attribute chips, profile names and hidden grouping boxes on the v4 canvas. */
import { describe, it, expect } from "vitest"
import type { ComponentProps } from "react"
import { render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import {
  AssessmentSelectionStoreContext,
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createAssessmentSelectionStore } from "@/store/assessmentSelectionStore"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { UserModelName } from "@/nodes/userDiagram/UserModelName"
import { UserModelNameEditPanel } from "@/components/inspectors/userDiagram/UserModelNameEditPanel"
import { UserModelNameNodeProps } from "@/types"
import { LAYOUT } from "@/constants"
import {
  resolveUserModelChipGlyph,
  isHiddenUserModelBox,
} from "@/components/svgs/nodes/userDiagram"

const ICON_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg'><rect width='4' height='4'/></svg>"

const userNode = (data: Partial<UserModelNameNodeProps> = {}): Node => ({
  id: "u1",
  type: "UserModelName",
  position: { x: 0, y: 0 },
  width: 200,
  height: 100,
  data: {
    name: "personal_Information_1",
    className: "Personal_Information",
    icon: ICON_SVG,
    attributes: [],
    ...data,
  },
})

const nodeOf = (store: StoreApi<DiagramStore>) =>
  store.getState().nodes.find((n) => n.id === "u1")!

const renderNode = (node: Node) => {
  const ydoc = new Y.Doc()
  const store = createDiagramStore(ydoc) as StoreApi<DiagramStore>
  store.getState().setNodes([node])
  const utils = render(
    <DiagramStoreContext.Provider value={store}>
      <MetadataStoreContext.Provider value={createMetadataStore(ydoc)}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <AssessmentSelectionStoreContext.Provider
            value={createAssessmentSelectionStore()}
          >
            <ReactFlowProvider>
              <UserModelName
                {...({
                  id: node.id,
                  width: node.width,
                  height: node.height,
                  data: node.data,
                } as unknown as ComponentProps<typeof UserModelName>)}
              />
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  return { store, ...utils }
}

const renderPanel = (node: Node) => {
  const store = createDiagramStore(new Y.Doc()) as StoreApi<DiagramStore>
  store.getState().setNodes([node])
  const utils = render(
    <DiagramStoreContext.Provider value={store}>
      <UserModelNameEditPanel elementId={node.id} />
    </DiagramStoreContext.Provider>
  )
  return { store, ...utils }
}

describe("user-profile canvas boxes", () => {
  it("heads an attribute chip with its attribute, not its class", () => {
    const { container } = renderNode(
      userNode({
        displayLabel: "age",
        attributes: [
          { id: "a", name: "age", attributeOperator: ">=", value: "18" },
        ],
      })
    )
    expect(container.textContent).toContain("age")
    expect(container.textContent).not.toContain("Personal_Information")
  })

  it("puts the value under the glyph of an age chip and sizes the box to it", () => {
    const glyph = resolveUserModelChipGlyph({
      className: "Personal_Information",
      displayLabel: "age",
      attributeLabels: ["age >= 18"],
    })
    expect(glyph).toContain("≥ 18")
    const { store } = renderNode(
      userNode({
        displayLabel: "age",
        view: "icon",
        attributes: [
          { id: "a", name: "age", attributeOperator: ">=", value: "18" },
        ],
      })
    )
    expect(nodeOf(store).height).toBeGreaterThan(
      LAYOUT.DEFAULT_HEADER_HEIGHT + 60
    )
  })

  it("names the root User box after its profile", () => {
    const { container } = renderNode(
      userNode({
        name: "user_1",
        className: "User",
        attributes: [
          { id: "n", name: "name", attributeOperator: "==", value: "Teenager" },
        ],
      })
    )
    expect(container.textContent).toContain("Teenager")
  })

  it("does not draw a hidden grouping box", () => {
    expect(isHiddenUserModelBox({ className: "Accessibility" })).toBe(true)
    expect(isHiddenUserModelBox({ className: "Disability" })).toBe(false)
    const { container } = renderNode(
      userNode({ name: "accessibility_1", className: "Accessibility" })
    )
    expect(container.querySelector("svg")).toBeNull()
  })

  it("offers the box-level personalization in the properties panel", () => {
    renderPanel(userNode({ className: "User", name: "user_1" }))
    expect(
      screen.getAllByRole("button", { name: /Personalization/ }).length
    ).toBeGreaterThan(0)
  })
})
