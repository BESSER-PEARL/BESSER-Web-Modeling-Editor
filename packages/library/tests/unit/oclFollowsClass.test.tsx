/**
 * An OCL constraint is tied to its class by the name in its text. Renaming
 * Book to Novel left `context Book inv ...` behind, and the generators dropped
 * the rule ("OCL header references unknown class 'Book'"). A pasted copy of a
 * class and its constraint still said `context Book` and had the invariant's
 * name a second time, so the copy had no rule at all.
 */
import { describe, expect, it } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { withUniqueCopyNames } from "@/utils/elementNaming"
import { oclInvariantName, renameOclClass } from "@/utils/oclText"
import { renameTypeReferences } from "@/utils/typeReferences"

const cls = (id: string, name = id): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  data: { name, attributes: [{ id: `${id}-pages`, name: "pages", attributeType: "int" }], methods: [] },
})
const constraint = (id: string, expression: string): Node => ({
  id,
  type: "ClassOCLConstraint",
  position: { x: 0, y: 0 },
  data: { name: "constraint", expression },
})
const textOf = (nodes: Node[], id: string) => (nodes.find((n) => n.id === id)!.data as { expression: string }).expression

const RULE = "context Book inv pagesPositive: self.pages > 0"

describe("renameOclClass", () => {
  it("renames the class in the header and in the body", () => {
    expect(renameOclClass("context Book inv big: Book.allInstances()->forAll(b | b.oclIsKindOf(Book))", "Book", "Novel")).toBe(
      "context Novel inv big: Novel.allInstances()->forAll(b | b.oclIsKindOf(Novel))"
    )
  })

  it("leaves strings, comments, longer names and a property of that name", () => {
    const text = "context Book inv t: self.title <> 'Book' and self.Book <> null -- every Book\n/* Book */ and BookShelf.allInstances()->size() > 0"
    expect(renameOclClass(text, "Book", "Novel")).toBe(text.replace("context Book", "context Novel"))
  })

  it("leaves an enumeration literal, a spaced property and an invariant of that name", () => {
    const text = "context Shelf inv Book: self.kind = Media::Book or self.kind = Media :: Book or self. Book = 1"
    expect(renameOclClass(text, "Book", "Volume")).toBe(text)
    expect(renameOclClass(text, "Media", "Kind")).toBe(text.replaceAll("Media", "Kind"))
  })

  it("reads the name of the invariant", () => {
    expect(oclInvariantName(RULE)).toBe("pagesPositive")
    expect(oclInvariantName("context Book inv: self.pages > 0")).toBeUndefined()
  })
})

describe("a constraint follows its class", () => {
  const open = (nodes: Node[]) => {
    const doc = new Y.Doc()
    const store = createDiagramStore(doc)
    new YjsSyncClass(doc, store, createMetadataStore(doc))
    store.getState().setNodes(nodes)
    store.getState().initializeUndoManager()
    render(
      <DiagramStoreContext.Provider value={store}>
        <ClassEditPanel elementId="Book" />
      </DiagramStoreContext.Provider>
    )
    return { store, text: (id: string) => textOf(store.getState().nodes, id), field: screen.getByDisplayValue("Book") }
  }

  it("when the class is renamed in its panel, key by key", async () => {
    const user = userEvent.setup({ delay: null })
    const { text, field } = open([
      cls("Book"),
      cls("Author"),
      constraint("c1", RULE),
      constraint("c2", "context Author inv known: self.pages > 0 and Book.allInstances()->notEmpty()"),
    ])
    await user.clear(field)
    // Passes through "No" and "Nov" on the way; a constraint of another class follows in its body only.
    await user.type(field, "Novel")
    expect(text("c1")).toBe("context Novel inv pagesPositive: self.pages > 0")
    expect(text("c2")).toBe("context Author inv known: self.pages > 0 and Novel.allInstances()->notEmpty()")
  }, 30_000)

  it("and goes back with the name in one undo step", () => {
    const { store, text, field } = open([cls("Book"), constraint("c1", RULE)])
    fireEvent.change(field, { target: { value: "Novel" } })
    expect(text("c1")).toBe("context Novel inv pagesPositive: self.pages > 0")
    act(() => store.getState().undo())
    expect(text("c1")).toBe(RULE)
    expect(screen.getByDisplayValue("Book")).toBeInTheDocument()
  })

  it("keeps a constraint someone edited while the name was typed", () => {
    const { store, text, field } = open([cls("Book"), constraint("c1", RULE)])
    fireEvent.change(field, { target: { value: "Boo" } })
    expect(text("c1")).toBe("context Boo inv pagesPositive: self.pages > 0")
    act(() =>
      store.getState().setNodes((nodes) =>
        nodes.map((n) => (n.id === "c1" ? { ...n, data: { ...n.data, expression: "context Boo inv other: true" } } : n))
      )
    )
    fireEvent.change(field, { target: { value: "Bo" } })
    expect(text("c1")).toBe("context Boo inv other: true")
  })

  it("not while another class has the same name", () => {
    const { text, field } = open([cls("Book"), cls("Book2", "Book"), constraint("c1", RULE)])
    fireEvent.change(field, { target: { value: "Novel" } })
    expect(text("c1")).toBe(RULE)
  })

  it("when the assistant renames the class", () => {
    const nodes = renameTypeReferences([cls("Book"), constraint("c1", RULE)], "Book", "Book", "Novel")
    expect(textOf(nodes, "c1")).toBe("context Novel inv pagesPositive: self.pages > 0")
  })
})

describe("a pasted constraint", () => {
  const existing = [cls("Book"), constraint("c1", RULE)]

  it("is a rule of the copy when it is pasted with its class", () => {
    const pasted = withUniqueCopyNames([cls("copy", "Book"), constraint("c2", RULE)], existing)
    expect((pasted[0].data as { name: string }).name).toBe("Book2")
    expect(textOf(pasted, "c2")).toBe("context Book2 inv pagesPositive2: self.pages > 0")
  })

  it("keeps the enumeration its copied attribute still has as type", () => {
    const media = (id: string): Node => ({
      ...cls(id, "Media"),
      data: { name: "Media", stereotype: "Enumeration", attributes: [{ id: `${id}-film`, name: "Film" }], methods: [] },
    })
    const rule = "context Book inv film: self.kind = Media::Film"
    const pasted = withUniqueCopyNames([cls("b2", "Book"), media("m2"), constraint("c2", rule)], [cls("Book"), media("m1")])
    expect(textOf(pasted, "c2")).toBe("context Book2 inv film: self.kind = Media::Film")
  })

  it("stays on its own class when the new name of one copy is the old name of another", () => {
    const pasted = withUniqueCopyNames(
      [cls("a", "Book"), cls("b", "Book2"), constraint("c1", "context Book inv one: true"), constraint("c2", "context Book2 inv two: true")],
      [cls("Book")]
    )
    expect(pasted.slice(0, 2).map((n) => n.data.name)).toEqual(["Book2", "Book3"])
    expect(textOf(pasted, "c1")).toBe("context Book2 inv one: true")
    expect(textOf(pasted, "c2")).toBe("context Book3 inv two: true")
  })

  it("stays on its class under a free name when it is pasted alone", () => {
    const pasted = withUniqueCopyNames([constraint("c2", RULE)], existing)
    expect(textOf(pasted, "c2")).toBe("context Book inv pagesPositive2: self.pages > 0")
  })

  it("is left as it was when nothing has its names (cut and paste)", () => {
    const pasted = withUniqueCopyNames([cls("copy", "Book"), constraint("c2", RULE)], [])
    expect(textOf(pasted, "c2")).toBe(RULE)
    expect(pasted[1]).toEqual(constraint("c2", RULE))
  })
})
