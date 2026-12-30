/**
 * A type nobody defined (`flaot`, `status` for the enumeration `Status`) and a
 * name used twice were accepted in silence and refused only by the generator.
 */
import { describe, expect, it } from "vitest"
import type { Node } from "@xyflow/react"
import { classProblems, modelTypes, nearestType, typeSuggestions } from "@/utils/classProblems"

type Row = { id: string; name: string; attributeType?: string }
const cls = (id: string, name: string, attributes: Row[] = [], stereotype?: string): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  data: { name, stereotype, attributes, methods: [] },
})
const enumeration = (id: string, name: string, literals: string[]) =>
  cls(id, name, literals.map((l, i) => ({ id: `${id}-${i}`, name: l })), "Enumeration")

const types = { enumerations: ["Status", "Genre"], classes: ["Book", "Author", "State"] }

describe("typeSuggestions", () => {
  it("offers the primitives, then the model's enumerations, then its classes", () => {
    expect(typeSuggestions("", types)).toEqual([
      "str", "int", "float", "bool", "date", "datetime", "time", "timedelta", "any",
      "Status", "Genre", "Book", "Author", "State",
    ])
  })

  it("puts the types that start with the typed text first, in any capitals", () => {
    expect(typeSuggestions("st", types)).toEqual(["str", "Status", "State"])
    expect(typeSuggestions("DAT", types)).toEqual(["date", "datetime"])
    expect(typeSuggestions("ook", types)).toEqual(["Book"])
  })

  it("puts the type of exactly that name before a longer one", () => {
    const order = { enumerations: ["OrderStatus"], classes: ["Order"] }
    expect(typeSuggestions("Order", order)).toEqual(["Order", "OrderStatus"])
    expect(typeSuggestions("order", order)).toEqual(["Order", "OrderStatus"])
    expect(typeSuggestions("date", order)).toEqual(["date", "datetime"])
  })

  it("offers the primitive a common word stands for", () => {
    expect(typeSuggestions("number", types)[0]).toBe("float")
    expect(typeSuggestions("string", types)[0]).toBe("str")
    expect(typeSuggestions("boolean", types)[0]).toBe("bool")
  })

  it("offers nothing for a text no type contains", () => {
    expect(typeSuggestions("xyz", types)).toEqual([])
  })
})

describe("nearestType", () => {
  it.each([
    ["flaot", "float"],
    ["status", "Status"],
    ["STR", "str"],
    ["Integer", "int"],
    ["Athor", "Author"],
    ["datetim", "datetime"],
    ["Gener", "Genre"],
  ])("reads %s as %s", (typed, meant) => {
    expect(nearestType(typed, types)).toBe(meant)
  })

  it("does not guess when two types are as near", () => {
    // One change away from both `Status` and `State`.
    expect(nearestType("Statu", types)).toBeUndefined()
    expect(nearestType("Stats", { enumerations: ["Stat1", "Stat2"], classes: [] })).toBeUndefined()
  })

  it("has no repair for a known type or a text far from every type", () => {
    expect(nearestType("float", types)).toBeUndefined()
    expect(nearestType("Invoice", types)).toBeUndefined()
    expect(nearestType("", types)).toBeUndefined()
  })
})

describe("classProblems", () => {
  const nodes = [
    cls("book", "Book", [
      { id: "a1", name: "title", attributeType: "str" },
      { id: "a2", name: "price", attributeType: "flaot" },
      { id: "a3", name: "genre", attributeType: "Genre" },
      { id: "a4", name: "title", attributeType: "str" },
      { id: "a5", name: "shelf", attributeType: "Shelf" },
      { id: "a6", name: "writer", attributeType: "Author" },
      { id: "a7", name: "untyped" },
    ]),
    cls("author", "Author"),
    cls("author2", "Author"),
    enumeration("genre", "Genre", ["NOVEL", "POETRY", "NOVEL"]),
    { id: "note", type: "ClassOCLConstraint", position: { x: 0, y: 0 }, data: { name: "Author" } } as Node,
  ]

  it("reads the enumerations and classes of the diagram", () => {
    expect(modelTypes(nodes)).toEqual({ enumerations: ["Genre"], classes: ["Book", "Author"] })
  })

  it("finds unknown types, with the one likely type as repair, and names used twice", () => {
    expect(classProblems(nodes).get("book")).toEqual([
      { kind: "unknownType", rowId: "a2", subject: "flaot", repair: "float" },
      { kind: "duplicateAttribute", rowId: "a4", subject: "title" },
      { kind: "unknownType", rowId: "a5", subject: "Shelf" },
    ])
    expect(classProblems(nodes).get("author")).toEqual([{ kind: "duplicateName", subject: "Author" }])
    expect(classProblems(nodes).get("author2")).toEqual([{ kind: "duplicateName", subject: "Author" }])
    expect(classProblems(nodes).get("genre")).toEqual([
      { kind: "duplicateLiteral", rowId: "genre-2", subject: "NOVEL" },
    ])
  })

  it("finds a class named like a primitive type, which the generators refuse", () => {
    expect(classProblems([cls("d", "date"), cls("s", "Str")])).toEqual(
      new Map([["d", [{ kind: "primitiveName", subject: "date" }]]])
    )
  })

  it("has no entry for a sound class or for a node that is no class", () => {
    const sound = [cls("a", "A", [{ id: "x", name: "n", attributeType: "int" }]), nodes[4]]
    expect(classProblems(sound).size).toBe(0)
  })

  it("leaves alone what the generators accept: the placeholder name and a row without a name", () => {
    const accepted = [
      cls("p1", "..."),
      cls("p2", "..."),
      cls("a", "A", [
        { id: "x", name: "", attributeType: "nothing" },
        { id: "y", name: "", attributeType: "str" },
      ]),
    ]
    expect(classProblems(accepted).size).toBe(0)
  })

  it("accepts every spelling of a primitive type the generators read, in any capitals", () => {
    const spellings = [
      "Int", "INTEGER", "Long", "short", "Str", "text", "char", "real", "Decimal", "Bool",
      "LocalDate", "localdatetime", "Timestamp", "LocalTime", "Duration", " text ", "ANY",
    ]
    const rows = (types: string[]) => types.map((attributeType, i) => ({ id: `r${i}`, name: `n${i}`, attributeType }))
    expect(classProblems([cls("a", "A", rows(spellings))]).size).toBe(0)
    // What they refuse is still marked, with its repair.
    expect(classProblems([cls("a", "A", rows(["texte", "object", "flaot", "int[]"]))]).get("a")!.map((p) => p.subject)).toEqual(
      ["texte", "object", "flaot", "int[]"]
    )
  })

  it("computes a list of nodes once, and not again when the nodes only moved", () => {
    const drawn = [...nodes, cls("shelf", "Shelf")]
    const read = classProblems(drawn)
    expect(classProblems(drawn)).toBe(read)
    // A drag step: new node objects, the same data.
    const moved = drawn.map((n) => ({ ...n, position: { x: n.position.x + 5, y: 0 }, selected: true }))
    expect(classProblems(moved)).toBe(read)
    // A change of content is read again.
    const renamed = moved.map((n) => (n.id === "author2" ? { ...n, data: { ...n.data, name: "Editor" } } : n))
    expect(classProblems(renamed)).not.toBe(read)
    expect(classProblems(renamed).has("author")).toBe(false)
  })
})
