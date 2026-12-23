/**
 * The type field beside the type menu kept the type the row had when the panel
 * opened: after picking "Author" in the menu it still showed "Genre", and a
 * click in it wrote "Genre" back on blur. "custom…" wrote the current primitive
 * again and opened no field. The return type of a method shared both faults.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { diagramBridge } from "@/services/diagramBridge"
import type { ClassNodeProps } from "@/types"

const cls = (id: string, data: Partial<ClassNodeProps>): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  width: 200,
  height: 100,
  data: { name: id, attributes: [], methods: [], ...data },
})

const renderBook = (type: string) => {
  const nodes = [
    cls("Book", {
      attributes: [
        { id: "a1", name: "genre", attributeType: type, defaultValue: "x" },
      ],
      methods: [{ id: "m1", name: "kind", attributeType: type, returnType: type }],
    }),
    cls("Author", {}),
    cls("Genre", { stereotype: "Enumeration" as ClassNodeProps["stereotype"] }),
  ]
  diagramBridge.setClassDiagramData({ nodes, edges: [] })
  const store = createDiagramStore(new Y.Doc())
  store.getState().setNodes(nodes)
  render(
    <DiagramStoreContext.Provider value={store}>
      <ClassEditPanel elementId="Book" />
    </DiagramStoreContext.Provider>
  )
  return {
    store,
    data: () => store.getState().nodes[0].data as unknown as ClassNodeProps,
  }
}

const pick = (menu: string, option: string) => {
  const select = document.querySelector(`[aria-label="${menu}"]`)!
  fireEvent.mouseDown(
    select.closest(".MuiInputBase-root")!.querySelector('[role="combobox"]')!
  )
  fireEvent.click(screen.getByRole("option", { name: option }))
}

const FIELDS = [
  {
    what: "attribute",
    menu: "Attribute type",
    field: "Custom type",
    typeOf: (d: ClassNodeProps) => d.attributes[0].attributeType,
  },
  {
    what: "method",
    menu: "Return type",
    field: "Custom return type",
    typeOf: (d: ClassNodeProps) => d.methods[0].returnType,
  },
]

beforeEach(() => diagramBridge.clearDiagramData())
afterEach(() => diagramBridge.clearDiagramData())

describe.each(FIELDS)("type of an $what", ({ menu, field, typeOf }) => {
  it("shows the picked type and keeps it when the field is left untouched", () => {
    const { data } = renderBook("Genre")
    pick(menu, "Author")
    const input = screen.getByRole("textbox", { name: field })
    expect(input).toHaveValue("Author")
    fireEvent.focus(input)
    fireEvent.blur(input)
    expect(typeOf(data())).toBe("Author")
  })

  it("follows a type changed outside the panel (undo, assistant, collaborator)", () => {
    const { store, data } = renderBook("Genre")
    act(() =>
      store.getState().setNodes((nodes) =>
        nodes.map((n) =>
          n.id === "Book"
            ? {
                ...n,
                data: {
                  ...n.data,
                  attributes: [{ id: "a1", name: "genre", attributeType: "Author" }],
                  methods: [
                    { id: "m1", name: "kind", attributeType: "Author", returnType: "Author" },
                  ],
                },
              }
            : n
        )
      )
    )
    const input = screen.getByRole("textbox", { name: field })
    expect(input).toHaveValue("Author")
    fireEvent.blur(input)
    expect(typeOf(data())).toBe("Author")
  })

  it("opens an empty, focused field for custom… on a primitive type", async () => {
    const { data } = renderBook("str")
    pick(menu, "custom…")
    const input = screen.getByRole("textbox", { name: field })
    expect(input).toHaveValue("")
    await waitFor(() => expect(input).toHaveFocus())
    expect(typeOf(data())).toBe("str")

    await userEvent.type(input, "Money")
    fireEvent.blur(input)
    expect(typeOf(data())).toBe("Money")
    expect(screen.getByRole("textbox", { name: field })).toHaveValue("Money")
  })

  it("keeps the old type when the custom field is left empty", () => {
    const { data } = renderBook("str")
    pick(menu, "custom…")
    fireEvent.blur(screen.getByRole("textbox", { name: field }))
    expect(typeOf(data())).toBe("str")
    expect(screen.queryByRole("textbox", { name: field })).toBeNull()
  })
})

it("keeps the default value when the type field is left without a change", () => {
  const { data } = renderBook("Genre")
  const input = screen.getByRole("textbox", { name: "Custom type" })
  fireEvent.change(input, { target: { value: "Genre " } })
  fireEvent.blur(input)
  expect(data().attributes[0].defaultValue).toBe("x")
})

describe("default value typed in the name field", () => {
  const typeName = (...texts: string[]) => {
    const input = screen.getByRole("textbox", { name: "Attribute name" })
    for (const text of texts) fireEvent.change(input, { target: { value: text } })
    fireEvent.blur(input)
  }

  it("is stored", () => {
    const { data } = renderBook("str")
    typeName("genre = a", "genre = ab")
    expect(data().attributes[0].defaultValue).toBe("ab")
  })

  // Only text after "=" was patched, so the last fragment stayed as the default.
  it("gives the earlier default back when it is removed again", () => {
    const { data } = renderBook("str")
    typeName("genre = ab", "genre = a", "genre = ", "genre")
    expect(data().attributes[0].defaultValue).toBe("x")
  })

  it("leaves no default on an attribute that had none", () => {
    const { store, data } = renderBook("int")
    act(() =>
      store.getState().setNodes((nodes) =>
        nodes.map((n) =>
          n.id === "Book"
            ? { ...n, data: { ...n.data, attributes: [{ id: "a1", name: "copies", attributeType: "int" }] } }
            : n
        )
      )
    )
    typeName("copies: int = 3", "copies: int = ", "copies: int")
    expect(data().attributes[0].defaultValue).toBeUndefined()
  })

  it("belongs to one edit: removing the text of an earlier one changes nothing", () => {
    const { data } = renderBook("str")
    typeName("genre = ab")
    typeName("genres")
    expect(data().attributes[0]).toMatchObject({ name: "genres", defaultValue: "ab" })
  })
})
