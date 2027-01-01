/**
 * Cut, paste, duplicate, select all and undo changed the diagram while the
 * focus was on a button of the properties panel or of a dialog: Ctrl+X after a
 * click on "Abstract" removed the class, and under an open dialog nobody saw
 * what went. Delete and the arrows already left the diagram alone there.
 */
import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import * as Y from "yjs"
import { ReactFlowProvider, type Node } from "@xyflow/react"
import {
  AssessmentSelectionStoreContext,
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
} from "@/store/context"
import { createAssessmentSelectionStore } from "@/store/assessmentSelectionStore"
import { createDiagramStore } from "@/store/diagramStore"
import { createMetadataStore } from "@/store/metadataStore"
import { createPopoverStore } from "@/store/popoverStore"
import { YjsSyncClass } from "@/sync/yjsSyncClass"
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts"

const classNode = (id: string, selected = false): Node => ({
  id,
  type: "class",
  position: { x: 0, y: 0 },
  width: 160,
  height: 100,
  measured: { width: 160, height: 100 },
  selected,
  data: { name: id, attributes: [], methods: [] },
})

const Shortcuts = () => {
  useKeyboardShortcuts()
  return null
}

const setup = () => {
  const ydoc = new Y.Doc()
  const metadata = createMetadataStore(ydoc)
  const diagram = createDiagramStore(ydoc)
  new YjsSyncClass(ydoc, diagram, metadata)
  act(() => {
    diagram.getState().setNodes([classNode("A", true), classNode("B")])
    diagram.getState().setSelectedElementsId(["A"])
    diagram.getState().initializeUndoManager()
  })
  render(
    <DiagramStoreContext.Provider value={diagram}>
      <MetadataStoreContext.Provider value={metadata}>
        <PopoverStoreContext.Provider value={createPopoverStore()}>
          <AssessmentSelectionStoreContext.Provider value={createAssessmentSelectionStore()}>
            <ReactFlowProvider>
              <Shortcuts />
            </ReactFlowProvider>
          </AssessmentSelectionStoreContext.Provider>
        </PopoverStoreContext.Provider>
      </MetadataStoreContext.Provider>
    </DiagramStoreContext.Provider>
  )
  return {
    diagram,
    names: () => diagram.getState().nodes.map((n) => n.id),
    selected: () => diagram.getState().selectedElementIds,
  }
}

/** A focused element inside `wrapper` markup; `at` picks it. */
const place = (html: string, at: string): HTMLElement => {
  const host = document.createElement("div")
  host.innerHTML = html
  document.body.appendChild(host)
  return host.querySelector<HTMLElement>(at)!
}

const press = (target: EventTarget, key: string) => {
  const event = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

afterEach(() => {
  cleanup()
  document.body.innerHTML = ""
})

const PANEL = '<div class="besser-editor"><div class="besser-properties-panel"><button>Abstract</button></div></div>'
const DIALOG = '<div role="dialog"><button>Close</button></div>'
const ALERT = '<div role="alertdialog"><button>OK</button></div>'
const HEADER = "<header><button>Generate</button></header>"
const TOOLBAR = '<div class="besser-editor"><button>Fit view</button></div>'

describe("editing shortcuts with the focus outside the canvas", () => {
  it.each([
    ["a button of the properties panel", PANEL],
    ["a button of a dialog", DIALOG],
    ["a button of an alert", ALERT],
  ])("leave the diagram alone on %s", (_, html) => {
    const { names, selected } = setup()
    const button = place(html, "button")

    // Cut would remove A, select all would take B too.
    expect(press(button, "x").defaultPrevented).toBe(false)
    expect(names()).toEqual(["A", "B"])
    expect(press(button, "a").defaultPrevented).toBe(false)
    expect(selected()).toEqual(["A"])
    press(button, "d")
    press(button, "v")
    expect(names()).toEqual(["A", "B"])
  })

  it("do not cut from a button of the host application, but still select and paste there", () => {
    const { names, selected } = setup()
    const button = place(HEADER, "button")
    expect(press(button, "x").defaultPrevented).toBe(false)
    expect(names()).toEqual(["A", "B"])
    // After a click on a diagram tab the focus is on that tab: paste and select all go on.
    expect(press(button, "a").defaultPrevented).toBe(true)
    expect(selected()).toEqual(["A", "B"])
  })

  it("still act on the diagram from the page and from a button of the editor itself", () => {
    const { diagram, selected } = setup()
    expect(press(place(TOOLBAR, "button"), "a").defaultPrevented).toBe(true)
    expect(selected()).toEqual(["A", "B"])

    act(() => diagram.getState().setSelectedElementsId([]))
    expect(press(document.body, "a").defaultPrevented).toBe(true)
    expect(selected()).toEqual(["A", "B"])
  })

  it("undo from the panel, where it is the next key after a click; not under a dialog", () => {
    const { diagram, names } = setup()
    act(() => diagram.getState().setNodes((nodes) => nodes.filter((n) => n.id !== "B")))
    expect(names()).toEqual(["A"])

    expect(press(place(DIALOG, "button"), "z").defaultPrevented).toBe(false)
    expect(press(place(ALERT, "button"), "z").defaultPrevented).toBe(false)
    expect(names()).toEqual(["A"])

    expect(press(place(PANEL, "button"), "z").defaultPrevented).toBe(true)
    expect(names()).toEqual(["A", "B"])
  })
})
