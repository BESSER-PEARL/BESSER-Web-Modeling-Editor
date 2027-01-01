/**
 * Renaming a class or an enumeration left the old name in the types that use
 * it: `Genre` renamed to `Category` kept `Book.genre: Genre`, and the diagram
 * failed validation with "Unknown type 'Genre'".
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
import type { ClassNodeProps } from "@/types"

const cls = (id: string, data: Partial<ClassNodeProps>): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  width: 200,
  height: 100,
  data: { name: id, attributes: [], methods: [], ...data },
})

const LIBRARY = () => [
  cls("Genre", {
    stereotype: "Enumeration" as ClassNodeProps["stereotype"],
    attributes: [{ id: "l1", name: "Novel" }],
  }),
  cls("Author", {}),
  cls("Book", {
    attributes: [
      { id: "a1", name: "genre", attributeType: "Genre", defaultValue: "Novel" },
      { id: "a2", name: "subgenre", attributeType: "Subgenre" },
    ],
    methods: [
      {
        id: "m1",
        name: "similar",
        attributeType: "Genre",
        returnType: "Genre",
        parameters: [
          { id: "p1", name: "genre", parameterType: "Genre" },
          { id: "p2", name: "by", parameterType: "Author" },
        ],
      },
      // The assistant stores a whole signature in the name.
      {
        id: "m2",
        name: "+ find(genre: Genre, by: Author): Genre",
        attributeType: "Genre",
      },
    ],
  }),
]

const open = (elementId: string, nodes = LIBRARY()) => {
  const doc = new Y.Doc()
  const store = createDiagramStore(doc)
  // Refreshes the store after an undo.
  new YjsSyncClass(doc, store, createMetadataStore(doc))
  store.getState().setNodes(nodes)
  store.getState().initializeUndoManager()
  render(
    <DiagramStoreContext.Provider value={store}>
      <ClassEditPanel elementId={elementId} />
    </DiagramStoreContext.Provider>
  )
  const data = (id: string) =>
    store.getState().nodes.find((n) => n.id === id)!
      .data as unknown as ClassNodeProps
  return { store, data, field: screen.getByDisplayValue(data(elementId).name) }
}

const typesOfBook = (book: ClassNodeProps) => [
  book.attributes[0].attributeType,
  book.methods[0].returnType,
  book.methods[0].attributeType,
  book.methods[0].parameters?.[0].parameterType,
]

describe("renaming a class in the class panel", () => {
  it("carries the new name into attribute, return and parameter types", async () => {
    const { data, field } = open("Genre")
    await userEvent.clear(field)
    await userEvent.type(field, "Category")
    fireEvent.blur(field)

    const book = data("Book")
    expect(typesOfBook(book)).toEqual(Array(4).fill("Category"))
    expect(book.methods[1].name).toBe("+ find(genre: Category, by: Author): Category")
    expect(book.attributes[0].defaultValue).toBe("Novel")
    expect(book.attributes[1].attributeType).toBe("Subgenre")
    expect(book.methods[0].parameters?.[1].parameterType).toBe("Author")
  })

  it("does not mix up references when the text passes through another class name", async () => {
    const { data, field } = open("Genre")
    await userEvent.clear(field)
    await userEvent.type(field, "Authors")
    const book = data("Book")
    expect(typesOfBook(book)).toEqual(Array(4).fill("Authors"))
    expect(book.methods[0].parameters?.[1].parameterType).toBe("Author")
  })

  // Emptying the field letter by letter left the types at the last letter
  // ("G"), and typing the name again did not bring them back.
  it("puts the types back when the field is emptied letter by letter and left", async () => {
    const { data, field } = open("Genre")
    await userEvent.type(field, "{Backspace>5/}")
    expect(data("Genre").name).toBe("")
    expect(typesOfBook(data("Book"))).toEqual(Array(4).fill("Genre"))
    fireEvent.blur(field)

    await userEvent.type(field, "Genre")
    fireEvent.blur(field)
    expect(data("Genre").name).toBe("Genre")
    expect(typesOfBook(data("Book"))).toEqual(Array(4).fill("Genre"))
    expect(data("Book").methods[1].name).toBe("+ find(genre: Genre, by: Author): Genre")
  })

  it("carries a name typed after the field was emptied letter by letter", async () => {
    const { data, field } = open("Genre")
    await userEvent.type(field, "{Backspace>5/}Category")
    expect(typesOfBook(data("Book"))).toEqual(Array(4).fill("Category"))
  })

  it("restores the name and its uses in one undo step", () => {
    const { store, data, field } = open("Genre")
    fireEvent.change(field, { target: { value: "Category" } })
    expect(data("Book").attributes[0].attributeType).toBe("Category")
    act(() => store.getState().undo())
    expect(data("Genre").name).toBe("Genre")
    expect(typesOfBook(data("Book"))).toEqual(Array(4).fill("Genre"))
  })

  it("keeps the types while another class still has the old name", () => {
    const { data, field } = open("Genre", [
      ...LIBRARY(),
      cls("copy", { name: "Genre" }),
    ])
    fireEvent.change(field, { target: { value: "Category" } })
    expect(typesOfBook(data("Book"))).toEqual(Array(4).fill("Genre"))
  })

  it("leaves a type changed by someone else during the rename alone", () => {
    const { store, data, field } = open("Genre")
    fireEvent.change(field, { target: { value: "Cat" } })
    act(() =>
      store.getState().setNodes((nodes) =>
        nodes.map((n) =>
          n.id === "Book"
            ? {
                ...n,
                data: {
                  ...n.data,
                  attributes: [{ id: "a1", name: "genre", attributeType: "str" }],
                },
              }
            : n
        )
      )
    )
    fireEvent.change(field, { target: { value: "Category" } })
    expect(data("Book").attributes[0].attributeType).toBe("str")
    expect(data("Book").methods[0].returnType).toBe("Category")
  })

  it("does not touch the primitive a class happens to be called after", () => {
    const { data, field } = open("date", [
      cls("date", {}),
      cls("Book", { attributes: [{ id: "a1", name: "due", attributeType: "date" }] }),
    ])
    fireEvent.change(field, { target: { value: "Appointment" } })
    expect(data("Book").attributes[0].attributeType).toBe("date")
  })
})
