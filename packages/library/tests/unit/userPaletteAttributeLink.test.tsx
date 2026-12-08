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
import { getAttributePaletteConfig } from "@/services/userMetaModel/attribute-palette-config"
import { isHiddenUserModelContainer } from "@/services/userMetaModel/hidden-containers"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { UMLDiagramType } from "@/types"

afterEach(cleanup)

type Row = { id: string; name: string; attributeId?: string }

type Dropped = { attributes: Row[]; displayLabel?: string }

const droppedEntries = (className: string): Dropped[] =>
  dropElementConfigs[UMLDiagramType.UserDiagram]
    .filter((e) => e.defaultData?.className === className)
    .map((e) => cloneDefaultDataWithFreshRowIds(e.defaultData!) as Dropped)

const droppedData = (className: string) => droppedEntries(className)[0]

describe("UserDiagram palette rows", () => {
  it("every dropped row references its meta-class attribute", () => {
    for (const metaClass of getUserMetaModelClasses()) {
      const entries = droppedEntries(metaClass.name)
      // Accessibility / Competence are hidden grouping containers: not offered.
      if (isHiddenUserModelContainer(metaClass.name)) {
        expect(entries).toEqual([])
        continue
      }
      const chips = metaClass.attributes.filter((a) =>
        getAttributePaletteConfig(metaClass.name, a.name)
      )
      // A class with configured attributes is offered as one chip per attribute.
      const expected = chips.length
        ? chips.map((a) => [a.id])
        : [metaClass.attributes.map((a) => a.id)]
      expect(
        entries.map((e) => e.attributes.map((r) => r.attributeId))
      ).toEqual(expected)
      for (const row of entries.flatMap((e) => e.attributes))
        expect(row.id).not.toBe(row.attributeId)
    }
  })

  it("offers Personal_Information as gender / age / nationality chips", () => {
    const labels = droppedEntries("Personal_Information").map(
      (e) => e.displayLabel
    )
    expect(labels.sort()).toEqual(["age", "gender", "nationality"])
  })

  it("the inspector shows dropped rows as linked, not free-text", () => {
    const metaClass = getUserMetaModelClasses().find(
      (c) => c.attributes.length > 0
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
