import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { TaggedValues, wrapTaggedValue } from "@/components/svgs/nodes/componentDiagram/TaggedValues"

// The same cases as `test_a_fact_wraps_under_its_key_without_repeating_it` in the backend: the box is sized there.
describe("wrapTaggedValue", () => {
  it.each([
    ["reason", "one two three four five", 180, ["one two", "three four", "five"]],
    ["reason", "short", 440, ["short"]],
    ["reason", "", 440, [""]],
    ["lost_features", ["CHECK x", "DEFAULT y"], 260, ["[CHECK x,", "DEFAULT y]"]],
    ["k", "abcdefghijklmnopqrstuvwxyz", 140, ["abcdefghijkl", "mnopqrstuvwx", "yz"]],
  ] as const)("%s in %i wide", (key, value, width, expected) => {
    expect(wrapTaggedValue(key, value as string | string[], width)).toEqual(expected)
  })
})

describe("TaggedValues", () => {
  it("draws a long value as one key with continuation lines, not as further keys", () => {
    const { container } = render(
      <svg>
        <TaggedValues
          tags={{ status: "compatible", reason: "one two three four five" }}
          shownTags={["status", "reason"]}
          width={180}
          top={40}
          color="black"
        />
      </svg>
    )
    const texts = Array.from(container.querySelectorAll("text")).map((node) => node.textContent)
    expect(texts).toEqual(["status = compatible", "reason = one two", "         three four", "         five"])
    expect(texts.filter((text) => text?.includes("reason"))).toHaveLength(1)
  })
})
