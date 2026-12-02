/**
 * Rows of a UserModelName dropped from the palette stay linked to their
 * meta-class attribute (`attributeId`), so the inspector shows the fixed
 * attribute name and an enum-aware value editor instead of an ad-hoc row.
 */
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import type { StoreApi } from "zustand"
import { dropElementConfigs } from "@/constants"
import { cloneDefaultDataWithFreshRowIds } from "@/components/DraggableGhost"
import { UserModelNameEditPanel } from "@/components/inspectors/userDiagram/UserModelNameEditPanel"
import { getUserMetaModelClasses } from "@/services/userMetaModel"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { UMLDiagramType } from "@/types"
import { isHiddenUserModelContainer } from "@/services/userMetaModel/hidden-containers"

afterEach(cleanup)

type Row = { id: string; name: string; attributeId?: string }

const droppedData = (className: string) => {
  const entry = dropElementConfigs[UMLDiagramType.UserDiagram].find(
    (e) => e.defaultData?.className === className
  )!
  return cloneDefaultDataWithFreshRowIds(entry.defaultData!) as {
    attributes: Row[]
  }
}

describe("UserDiagram palette rows", () => {
  it("every dropped row references its meta-class attribute", () => {
    for (const metaClass of getUserMetaModelClasses()) {
      // Hidden grouping containers are not in the palette.
      if (isHiddenUserModelContainer(metaClass.name)) continue
      const entries = dropElementConfigs[UMLDiagramType.UserDiagram].filter(
        (e) => e.defaultData?.className === metaClass.name
      )
      const chips = entries.filter((e) => e.defaultData?.displayLabel)
      const rows = entries.flatMap(
        (e) =>
          (
            cloneDefaultDataWithFreshRowIds(e.defaultData!) as {
              attributes: Row[]
            }
          ).attributes
      )
      if (chips.length > 0) {
        // A class offered as attribute chips: one linked row per chip.
        expect(chips).toHaveLength(entries.length)
        for (const row of rows)
          expect(metaClass.attributes.map((a) => a.id)).toContain(
            row.attributeId
          )
      } else {
        expect(rows.map((r) => r.attributeId)).toEqual(
          metaClass.attributes.map((a) => a.id)
        )
      }
      // The row itself gets a fresh id per drop.
      for (const row of rows) expect(row.id).not.toBe(row.attributeId)
    }
  })

  it("the inspector shows dropped rows as linked, not free-text", () => {
    const metaClass = getUserMetaModelClasses().find(
      (c) => c.attributes.length > 0 && c.name !== "Personal_Information"
    )!
    const node: Node = {
      id: "user-1",
      type: "UserModelName",
      position: { x: 0, y: 0 },
      width: 200,
      height: 100,
      data: droppedData(metaClass.name),
    }
    const store = createDiagramStore(new Y.Doc())
    store.getState().setNodes([node])
    render(
      <DiagramStoreContext.Provider value={store as StoreApi<DiagramStore>}>
        <UserModelNameEditPanel elementId="user-1" />
      </DiagramStoreContext.Provider>
    )
    expect(screen.queryByPlaceholderText("attribute name")).toBeNull()
    expect(
      screen.getAllByText(metaClass.attributes[0].name).length
    ).toBeGreaterThan(0)
  })
})
