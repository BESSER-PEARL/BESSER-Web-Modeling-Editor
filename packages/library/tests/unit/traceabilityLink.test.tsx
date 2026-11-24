import { describe, it, expect, vi } from "vitest"
import React from "react"
import { act, fireEvent, render, screen } from "@testing-library/react"
import {
  traceabilityContext,
  type TraceabilityProvider,
} from "@/components/hostProviders/contexts"
import { HostProviderSlot } from "@/components/hostProviders/hostProvider"
import { TraceabilityLink } from "@/components/inspectors/shared"
import { convertV3ToV4, convertV4ToV3Agent } from "@/utils/versionConverter"

const provider = (traced: string[]): TraceabilityProvider => ({
  hasTrace: vi.fn((id: string) => traced.includes(id)),
  onShowTrace: vi.fn(),
})

function mount(value: TraceabilityProvider | null, elementId: string) {
  const slot = new HostProviderSlot<TraceabilityProvider>(traceabilityContext)
  slot.set(value)
  return {
    slot,
    ...render(slot.wrap(<TraceabilityLink elementId={elementId} />)),
  }
}

describe("TraceabilityLink", () => {
  it("renders nothing without a provider", () => {
    const { container } = mount(null, "c1")
    expect(container).toBeEmptyDOMElement()
  })

  it("renders nothing for an element the trace does not know", () => {
    const { container } = mount(provider(["other"]), "c1")
    expect(container).toBeEmptyDOMElement()
  })

  it("links a traced element to the host's traceability page", () => {
    const host = provider(["c1"])
    mount(host, "c1")
    fireEvent.click(screen.getByRole("button", { name: /Show traceability/ }))
    expect(host.onShowTrace).toHaveBeenCalledWith("c1")
  })

  it("follows a provider set after mount", () => {
    const { slot, container } = mount(null, "c1")
    expect(container).toBeEmptyDOMElement()
    act(() => slot.set(provider(["c1"])))
    expect(screen.getByTestId("traceability-link")).toBeInTheDocument()
  })
})

describe("options reply label (ws_options_label)", () => {
  it("survives v3 → v4 → v3", () => {
    const v3 = {
      version: "3.0.0",
      type: "AgentDiagram",
      size: { width: 0, height: 0 },
      interactive: { elements: {}, relationships: {} },
      elements: {
        s1: {
          id: "s1",
          type: "AgentState",
          name: "Ask",
          owner: null,
          bounds: { x: 0, y: 0, width: 160, height: 100 },
        },
        b1: {
          id: "b1",
          type: "AgentStateBody",
          name: "Options: 2 option(s)",
          owner: "s1",
          bounds: { x: 0, y: 40, width: 160, height: 30 },
          replyType: "ws_options",
          ws_options: "Yes\nNo",
          ws_options_label: "Choisissez une option",
        },
      },
      relationships: {},
      assessments: {},
    }
    const v4 = convertV3ToV4(v3 as never)
    const state = v4.nodes.find((n) => n.id === "s1")!
    const body = (state.data as { bodies?: Record<string, unknown>[] })
      .bodies![0]
    expect(body.ws_options_label).toBe("Choisissez une option")
    const back = convertV4ToV3Agent(v4) as unknown as {
      elements: Record<string, Record<string, unknown>>
    }
    expect(back.elements.b1.ws_options_label).toBe("Choisissez une option")
  })
})
