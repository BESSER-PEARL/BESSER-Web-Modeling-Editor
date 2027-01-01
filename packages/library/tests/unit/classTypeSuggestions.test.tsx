/**
 * Adding attributes: the type had to be known by heart and typed in full, a
 * mistyped one (`flaot`) was stored in silence and refused by the generator,
 * and the type menu listed every class before the enumerations.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { diagramBridge } from "@/services/diagramBridge"
import type { ClassNodeElement, ClassNodeProps } from "@/types"

const cls = (id: string, data: Partial<ClassNodeProps> = {}): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  width: 200,
  height: 100,
  data: { name: id, attributes: [], methods: [], ...data },
})

const open = (elementId: string, book: ClassNodeElement[] = [], more: Node[] = []) => {
  const nodes = [
    cls("Book", { attributes: book }),
    cls("Author"),
    cls("Genre", {
      stereotype: "Enumeration" as ClassNodeProps["stereotype"],
      attributes: [{ id: "l1", name: "NOVEL" }],
    }),
    ...more,
  ]
  diagramBridge.setClassDiagramData({ nodes, edges: [] })
  const ydoc = new Y.Doc()
  const store = createDiagramStore(ydoc)
  // Refreshes the store after an undo.
  new YjsSyncClass(ydoc, store, createMetadataStore(ydoc))
  store.getState().setNodes(nodes)
  store.getState().initializeUndoManager()
  render(
    <DiagramStoreContext.Provider value={store}>
      <ClassEditPanel elementId={elementId} />
    </DiagramStoreContext.Provider>
  )
  const attributes = () =>
    (store.getState().nodes.find((n) => n.id === elementId)!.data as unknown as ClassNodeProps).attributes
  return {
    store,
    attributes,
    typed: () => attributes().map((a) => `${a.name}: ${a.attributeType}`),
  }
}

const addField = () => screen.getByRole("combobox", { name: "add attribute" })

// No pause between the keys, and room for a machine that is busy with other work.
const user = userEvent.setup({ delay: null })
vi.setConfig({ testTimeout: 30_000 })

beforeEach(() => diagramBridge.clearDiagramData())
afterEach(() => diagramBridge.clearDiagramData())

describe("adding an attribute", () => {
  it("lists the primitives, then the enumerations and classes of the diagram, while a name is typed", async () => {
    open("Book")
    await user.type(addField(), "genre")
    const offered = within(screen.getByRole("listbox", { name: "Attribute type" }))
      .getAllByRole("option")
      .map((o) => o.textContent)
    expect(offered.slice(0, 3)).toEqual(["str(string)", "int(integer)", "float(double)"])
    expect(offered.slice(-3)).toEqual(["GenreEnumeration", "BookClass", "AuthorClass"])
  })

  it("completes the type typed after the colon on Enter", async () => {
    const { typed } = open("Book")
    await user.type(addField(), "price: fl{Enter}rating:in{Enter}kind: gen{Enter}")
    expect(typed()).toEqual(["price: float", "rating: int", "kind: Genre"])
    expect(addField()).toHaveValue("")
    expect(addField()).toHaveFocus()
  })

  it("adds a bare name as a str, as before", async () => {
    const { typed } = open("Book")
    await user.type(addField(), "title{Enter}")
    expect(typed()).toEqual(["title: str"])
  })

  it("keeps a type that others only contain", async () => {
    const { typed } = open("Book", [], [cls("OrderLine")])
    await user.type(addField(), "row: Line{Enter}size: ock{Enter}")
    // `d` begins `date`; with `de` only `timedelta` is left, which contains it
    await user.type(addField(), "gap: de{Enter}")
    expect(typed()).toEqual(["row: Line", "size: ock", "gap: de"])
  })

  it("completes a primitive type in the row a class starts with", async () => {
    const { typed } = open("Book", [
      { id: "a1", name: "attribute1", attributeType: "str" },
      { id: "a2", name: "attribute2", attributeType: "str" },
      { id: "a3", name: "attribute3", attributeType: "str" },
    ])
    const names = screen.getAllByRole("textbox", { name: "Attribute name" })
    const texts = ["price: fl{Enter}", "born: da{Enter}", "writer: Aut{Enter}"]
    for (const [i, text] of texts.entries()) {
      await user.clear(names[i])
      await user.type(names[i], text)
    }
    // `da` may be a date or a datetime, and a class is not guessed without a list to see it in.
    expect(typed()).toEqual(["price: float", "born: da", "writer: Aut"])
  })

  it("takes a type picked with the arrow keys, without a colon", async () => {
    const { typed } = open("Book")
    await user.type(addField(), "- pages{ArrowDown}{ArrowDown}{Enter}")
    expect(typed()).toEqual(["pages: int"])
  })

  it("takes a type picked with a click or a tap", async () => {
    const { typed } = open("Book")
    await user.type(addField(), "kind")
    await user.click(screen.getByRole("option", { name: /Genre/ }))
    expect(typed()).toEqual(["kind: Genre"])
    expect(addField()).toHaveValue("")
  })

  it("keeps a type that is none yet when the list is closed first", async () => {
    const { typed } = open("Book")
    await user.type(addField(), "shelf: Shelf{Enter}place: Au{Escape}{Enter}")
    expect(typed()).toEqual(["shelf: Shelf", "place: Au"])
  })

  it("offers nothing after a default value", async () => {
    const { attributes } = open("Book")
    await user.type(addField(), "stock: int = 3")
    expect(screen.queryByRole("listbox")).toBeNull()
    await user.keyboard("{Enter}")
    expect(attributes()[0]).toMatchObject({ name: "stock", attributeType: "int", defaultValue: "3" })
  })

  it("offers no types for the literal of an enumeration", async () => {
    const { attributes } = open("Genre")
    const field = screen.getByRole("combobox", { name: "add literal" })
    await user.type(field, "POETRY")
    expect(screen.queryByRole("listbox")).toBeNull()
    await user.keyboard("{Enter}")
    expect(attributes().map((a) => a.name)).toEqual(["NOVEL", "POETRY"])
  })

  it("adds what is typed when the field is left", async () => {
    const { typed } = open("Book")
    await user.type(addField(), "isbn")
    await user.tab()
    expect(typed()).toEqual(["isbn: str"])
  })
})

describe("the type menu of a row", () => {
  it("lists the enumerations before the classes", () => {
    open("Book", [{ id: "a1", name: "title", attributeType: "str" }])
    const select = document.querySelector('[aria-label="Attribute type"]')!
    fireEvent.mouseDown(select.closest(".MuiInputBase-root")!.querySelector('[role="combobox"]')!)
    const options = screen.getAllByRole("option").map((o) => o.textContent)
    expect(options.indexOf("Genre")).toBeGreaterThan(-1)
    expect(options.indexOf("Genre")).toBeLessThan(options.indexOf("Book"))
  })
})

describe("problems of a class", () => {
  it("names an unknown type under its row and repairs it with one click, as one undo step", async () => {
    const { typed, store } = open("Book", [
      { id: "a1", name: "price", attributeType: "flaot" },
      { id: "a2", name: "shelf", attributeType: "Shelf" },
    ])
    expect(screen.getByText("No type is named flaot.")).toBeInTheDocument()
    // No type is near `Shelf`: the problem is shown, nothing is guessed.
    expect(screen.getByText("No type is named Shelf.")).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /^Use / })).toHaveLength(1)

    await user.click(screen.getByRole("button", { name: "Use float" }))
    expect(typed()).toEqual(["price: float", "shelf: Shelf"])
    expect(screen.queryByText("No type is named flaot.")).toBeNull()

    act(() => store.getState().undo())
    expect(typed()).toEqual(["price: flaot", "shelf: Shelf"])
  })

  it("keeps the default and the limits that fit when a type is repaired, and undoes it in one step", async () => {
    const before: ClassNodeElement[] = [
      { id: "a1", name: "price", attributeType: "flot", defaultValue: "5", minValue: 0.5, maxLength: 9 },
      { id: "a2", name: "genre", attributeType: "genre", defaultValue: "NOVEL" },
    ]
    const { attributes, store } = open("Book", before)
    // Every change is a step of its own, on a fast machine as on a slow one.
    store.getState().undoManager!.captureTimeout = 0
    await user.click(screen.getByRole("button", { name: "Use float" }))
    expect(attributes()[0]).toMatchObject({ attributeType: "float", defaultValue: "5", minValue: 0.5 })
    expect(attributes()[0].maxLength).toBeUndefined()
    act(() => store.getState().undo())
    expect(attributes()).toEqual(before)

    await user.click(screen.getByRole("button", { name: "Use Genre" }))
    expect(attributes()[1]).toMatchObject({ attributeType: "Genre", defaultValue: "NOVEL" })
    act(() => store.getState().undo())
    expect(attributes()).toEqual(before)
  })

  it("says which attribute name is used twice", () => {
    open("Book", [
      { id: "a1", name: "title", attributeType: "str" },
      { id: "a2", name: "title", attributeType: "int" },
    ])
    expect(screen.getByText("Another attribute of this class is named title.")).toBeInTheDocument()
  })

  it("says that another class has the same name", () => {
    open("Book", [], [cls("Book2", { name: "Book" })])
    expect(screen.getByText("Another class or enumeration is named Book.")).toBeInTheDocument()
  })

  it("shows nothing for a sound class", () => {
    open("Book", [{ id: "a1", name: "genre", attributeType: "Genre" }])
    expect(document.querySelector(".bp-problem")).toBeNull()
  })
})

describe("undo", () => {
  it("takes back attributes added in a row one at a time", async () => {
    const { typed, store } = open("Book")
    // Faster than the half second in which changes become one step.
    await user.type(addField(), "a: int{Enter}b: bool{Enter}c{Enter}")
    expect(typed()).toEqual(["a: int", "b: bool", "c: str"])
    act(() => store.getState().undo())
    expect(typed()).toEqual(["a: int", "b: bool"])
    act(() => store.getState().undo())
    expect(typed()).toEqual(["a: int"])
  })
})

describe("from the name of a class to its rows, by Enter", () => {
  it("types over the attribute a new class starts with, then adds new ones", async () => {
    const { typed } = open("Book", [{ id: "a1", name: "attribute", attributeType: "str" }])
    await user.click(screen.getByDisplayValue("Book"))
    await user.keyboard("{Enter}")
    expect(screen.getByRole("textbox", { name: "Attribute name" })).toHaveFocus()
    await user.keyboard("title{Enter}")
    expect(addField()).toHaveFocus()
    await user.keyboard("pages: in{Enter}")
    expect(typed()).toEqual(["title: str", "pages: int"])
  })

  it("adds a row to a class that has attributes of its own", async () => {
    const { typed } = open("Book", [{ id: "a1", name: "title", attributeType: "str" }])
    await user.click(screen.getByDisplayValue("Book"))
    await user.keyboard("{Enter}isbn{Enter}")
    expect(typed()).toEqual(["title: str", "isbn: str"])
  })

  it("types over the literals a new enumeration starts with, one after the other", async () => {
    const { attributes } = open("Genre2", [], [
      cls("Genre2", {
        stereotype: "Enumeration" as ClassNodeProps["stereotype"],
        attributes: [
          { id: "e1", name: "Enum_1" },
          { id: "e2", name: "Enum_2" },
        ],
      }),
    ])
    await user.click(screen.getByDisplayValue("Genre2"))
    await user.keyboard("{Enter}LOW{Enter}HIGH{Enter}")
    expect(attributes().map((a) => a.name)).toEqual(["LOW", "HIGH"])
    expect(screen.getByRole("combobox", { name: "add literal" })).toHaveFocus()
  })
})

describe("moving an attribute to another class", () => {
  it("takes the attribute itself there, as one undo step", async () => {
    const { store, attributes } = open("Book", [
      { id: "a1", name: "title", attributeType: "str" },
      { id: "a2", name: "born", attributeType: "date", isOptional: true, defaultValue: "2000-01-01" },
    ])
    const of = (id: string) =>
      (store.getState().nodes.find((n) => n.id === id)!.data as unknown as ClassNodeProps).attributes
    // The options of the second row are open, because it has a default; they hold the menu.
    const menu = document.querySelector('[aria-label="Move to class…"]')!
    fireEvent.mouseDown(menu.closest(".MuiInputBase-root")!.querySelector('[role="combobox"]')!)
    // Classes only: an enumeration has no attributes.
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Author"])
    await user.click(screen.getByRole("option", { name: "Author" }))

    expect(attributes().map((a) => a.id)).toEqual(["a1"])
    expect(of("Author")).toEqual([
      { id: "a2", name: "born", attributeType: "date", isOptional: true, defaultValue: "2000-01-01" },
    ])

    act(() => store.getState().undo())
    expect(attributes().map((a) => a.id)).toEqual(["a1", "a2"])
    expect(of("Author")).toEqual([])
  })
})

describe("moving an attribute when a class is locked", () => {
  const openMenu = () => {
    const menu = document.querySelector('[aria-label="Move to class…"]')!
    fireEvent.mouseDown(menu.closest(".MuiInputBase-root")!.querySelector('[role="combobox"]')!)
  }
  const born: ClassNodeElement = { id: "a1", name: "born", attributeType: "date", isOptional: true }
  const locked = { ...cls("Shelf"), locked: true } as Node

  it("names the locked class as such and does not offer it", async () => {
    const { store, attributes } = open("Book", [born], [locked])
    openMenu()
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Author", "Shelf (Locked)"])
    const option = screen.getByRole("option", { name: "Shelf (Locked)" })
    expect(option).toHaveAttribute("aria-disabled", "true")
    fireEvent.click(option)
    expect(attributes()).toEqual([born])
    expect((store.getState().nodes.find((n) => n.id === "Shelf")!.data as unknown as ClassNodeProps).attributes).toEqual([])
  })
})

describe("moving an identifier", () => {
  const move = async (target: ClassNodeElement[]) => {
    const { store } = open(
      "Book",
      [{ id: "a1", name: "isbn", attributeType: "str", isId: true }],
      [cls("Shelf", { attributes: target })]
    )
    const menu = document.querySelector('[aria-label="Move to class…"]')!
    fireEvent.mouseDown(menu.closest(".MuiInputBase-root")!.querySelector('[role="combobox"]')!)
    await user.click(screen.getByRole("option", { name: "Shelf" }))
    const shelf = store.getState().nodes.find((n) => n.id === "Shelf")!.data as unknown as ClassNodeProps
    return shelf.attributes.filter((a) => a.isId).map((a) => a.name)
  }

  it("keeps the identifier the other class has", async () => {
    expect(await move([{ id: "s1", name: "code", attributeType: "str", isId: true }])).toEqual(["code"])
  })

  it("stays the identifier in a class without one", async () => {
    expect(await move([])).toEqual(["isbn"])
  })
})

describe("with the keyboard alone, and with other people in the diagram", () => {
  it("repairs a type from the keyboard", async () => {
    const { typed } = open("Book", [{ id: "a1", name: "price", attributeType: "flaot" }])
    screen.getByRole("button", { name: "Use float" }).focus()
    await user.keyboard("{Enter}")
    expect(typed()).toEqual(["price: float"])
  })

  it("moves an attribute from the keyboard", async () => {
    const { store, attributes } = open("Book", [
      { id: "a2", name: "born", attributeType: "date", isOptional: true },
    ])
    const menu = document.querySelector('[aria-label="Move to class…"]')!
    const trigger = menu.closest(".MuiInputBase-root")!.querySelector<HTMLElement>('[role="combobox"]')!
    trigger.focus()
    await user.keyboard("{Enter}")
    await user.keyboard("{Enter}")
    expect(attributes()).toEqual([])
    expect(
      (store.getState().nodes.find((n) => n.id === "Author")!.data as unknown as ClassNodeProps).attributes
    ).toHaveLength(1)
  })

  it("keeps what is being typed when the diagram is changed from elsewhere", async () => {
    const { store, typed } = open("Book")
    await user.type(addField(), "pri")
    act(() =>
      store.getState().setNodes((nodes) => [...nodes, cls("Shelf")])
    )
    expect(addField()).toHaveValue("pri")
    // The class added elsewhere is offered as a type at once.
    await user.type(addField(), "ce: she{Enter}")
    expect(typed()).toEqual(["price: Shelf"])
  })
})
