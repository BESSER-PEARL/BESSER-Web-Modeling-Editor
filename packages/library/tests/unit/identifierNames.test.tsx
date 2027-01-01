/**
 * Names typed in the inspectors lost their letters: `sanitizeIdentifier`
 * deleted everything outside [a-zA-Z0-9_], so "Prénom" was stored as "Prnom",
 * "Straße" as "Strae", "phone number" as "phonenumber", and "Имя" became
 * "attribute1", each time without a word to the user.
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as Y from "yjs"
import type { Node } from "@xyflow/react"
import { DiagramStoreContext } from "@/store/context"
import { createDiagramStore } from "@/store/diagramStore"
import { ClassEditPanel } from "@/components/inspectors/classDiagram/ClassEditPanel"
import { ObjectEditPanel } from "@/components/inspectors/objectDiagram/ObjectEditPanel"
import {
  parseAttributeInput,
  parseMethodInput,
  sanitizeIdentifier,
} from "@/utils/classifierMemberDisplay"
import type { ClassNodeProps } from "@/types"

vi.mock("@/components/inspectors/_shared/LazyCodeEditor", () => ({
  default: () => null,
}))

// MUI measures the class description, a field that grows with its text, after
// every render. jsdom matches every stylesheet again for each measurement, about
// 20 ms per typed key: most of the time of these tests, and on a slow runner
// more than their limit. The style of the field never changes here, so jsdom
// works it out once per field.
const computeStyle = window.getComputedStyle.bind(window)
const textareaStyles = new WeakMap<Element, CSSStyleDeclaration>()
vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
  if (pseudo || element.tagName !== "TEXTAREA") {
    return computeStyle(element, pseudo)
  }
  const style = textareaStyles.get(element) ?? computeStyle(element)
  textareaStyles.set(element, style)
  return style
})

const renderPanel = (
  Panel: typeof ClassEditPanel,
  data: Record<string, unknown>,
  type = "class"
) => {
  const store = createDiagramStore(new Y.Doc())
  store.getState().setNodes([
    {
      id: "n1",
      type,
      position: { x: 0, y: 0 },
      width: 200,
      height: 100,
      data: { name: "Person", attributes: [], methods: [], ...data },
    } as Node,
  ])
  render(
    <DiagramStoreContext.Provider value={store}>
      <Panel elementId="n1" />
    </DiagramStoreContext.Provider>
  )
  return () => store.getState().nodes[0].data as unknown as ClassNodeProps
}

describe("sanitizeIdentifier", () => {
  it.each([
    ["Prénom", "Prenom"],
    ["Commande café", "Commande_cafe"],
    ["Straße", "Strasse"],
    ["cœur", "coeur"],
    ["Søren Łódź", "Soren_Lodz"],
    ["col·legi", "collegi"],
    ["phone number", "phone_number"],
    ["home-address", "home_address"],
    ["price  -  in euro", "price_in_euro"],
    ["my attr-1!", "my_attr_1"],
    ["ok_name", "ok_name"],
    [" price ", "price"],
    ["Имя клиента", ""],
  ])("%s -> %s", (typed, stored) => {
    expect(sanitizeIdentifier(typed)).toBe(stored)
  })

  it("does not turn the space before a colon or a parenthesis into an underscore", () => {
    expect(parseAttributeInput("price : float").name).toBe("price")
    expect(parseMethodInput("+ find book (title : str): str")).toMatchObject({
      name: "find_book",
      parameters: [{ name: "title", parameterType: "str" }],
    })
  })
})

describe("typing a name with spaces and accents", () => {
  it("keeps the words of a class name typed key by key", async () => {
    const data = renderPanel(ClassEditPanel, {})
    const field = screen.getByDisplayValue("Person")
    await userEvent.clear(field)
    await userEvent.type(field, "Commande café")
    expect(field).toHaveValue("Commande café")
    expect(data().name).toBe("Commande_cafe")
    expect(screen.getByRole("status")).toHaveTextContent("Saved as Commande_cafe")

    fireEvent.blur(field)
    expect(field).toHaveValue("Commande_cafe")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("keeps the words of an attribute, a parameter and an object slot", async () => {
    const data = renderPanel(ClassEditPanel, {
      attributes: [{ id: "a1", name: "phone", attributeType: "str" }],
      methods: [
        {
          id: "m1",
          name: "call",
          parameters: [{ id: "p1", name: "at", parameterType: "str" }],
        },
      ],
    })
    await userEvent.type(screen.getByDisplayValue("phone"), " number")
    await userEvent.type(screen.getByDisplayValue("at"), " noon")
    expect(data().attributes[0].name).toBe("phone_number")
    expect(data().methods[0].parameters?.[0].name).toBe("at_noon")
  })

  it("keeps the words of an object attribute", async () => {
    const data = renderPanel(
      ObjectEditPanel,
      { attributes: [{ id: "a1", name: "phone", attributeType: "str" }] },
      "objectName"
    )
    await userEvent.type(screen.getByDisplayValue("phone"), " numéro")
    expect(data().attributes[0].name).toBe("phone_numero")
  })

  // The hint read the name up to "(", which only ends the name of a method:
  // "price (eur)" was stored as price_eur without a word.
  it("shows the stored name of an attribute with a parenthesis in it", async () => {
    const data = renderPanel(ClassEditPanel, {
      attributes: [{ id: "a1", name: "price", attributeType: "float" }],
    })
    const row = screen.getByDisplayValue("price")
    await userEvent.type(row, " (eur)")
    expect(data().attributes[0].name).toBe("price_eur")
    expect(screen.getByRole("status")).toHaveTextContent("Saved as price_eur")
    fireEvent.blur(row)

    const add = screen.getByPlaceholderText("+ attribute: str")
    // Pasted: the list of types is placed again after every key, which costs jsdom about 50 ms.
    await userEvent.click(add)
    await userEvent.paste("+ weight (kg): float = 3")
    expect(screen.getByRole("status")).toHaveTextContent("Saved as weight_kg")
    await userEvent.type(add, "{Enter}")
    expect(data().attributes[1].name).toBe("weight_kg")
  })

  it("shows the stored name of a method with an equals sign in it", async () => {
    const data = renderPanel(ClassEditPanel, {})
    const add = screen.getByPlaceholderText(/^\+ method/)
    await userEvent.type(add, "find = all")
    expect(screen.getByRole("status")).toHaveTextContent("Saved as find_all")
    await userEvent.type(add, "{Enter}")
    expect(data().methods[0].name).toBe("find_all")
  })

  it("shows no hint for the parameters of a method", async () => {
    renderPanel(ClassEditPanel, {})
    const add = screen.getByPlaceholderText(/^\+ method/)
    await userEvent.type(add, "find(title: str): str")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("says so when no letter can be kept, instead of adding attribute1", async () => {
    const data = renderPanel(ClassEditPanel, {})
    const field = screen.getByPlaceholderText("+ attribute: str")
    await userEvent.type(field, "Имя{Enter}")
    expect(data().attributes).toHaveLength(0)
    expect(field).toHaveValue("Имя")
    expect(screen.getByRole("status")).toHaveTextContent(/A to Z/)
  })

  it("keeps the stored name while the typed one has no usable letter", async () => {
    const data = renderPanel(ClassEditPanel, {})
    const field = screen.getByDisplayValue("Person")
    fireEvent.change(field, { target: { value: "Имя" } })
    expect(data().name).toBe("Person")
    expect(screen.getByRole("status")).toHaveTextContent(/A to Z/)
  })
})
