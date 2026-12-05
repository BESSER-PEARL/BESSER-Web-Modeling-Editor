/**
 * Assessment feature (ported from develop's
 * `services/assessment/assessment-service-test.ts`): the redux
 * `AssessmentRepository.assess` / `getById` became the diagram store's
 * `addOrUpdateAssessment` / `getAssessment`; the editor exposes
 * `addOrUpdateAssessment` and `subscribeToAssessmentChange`.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"
import * as Y from "yjs"
import { createDiagramStore } from "@/store/diagramStore"
import { BesserEditor } from "@/besser-editor"
import { UMLDiagramType } from "@/types"
import { convertV3ToV4 } from "@/utils/versionConverter"
import type { Assessment } from "@/typings"
import classV3 from "../fixtures/v3/classDiagram.json"

vi.mock("@/App", () => ({ AppWithProvider: () => null }))

const assessment: Assessment = {
  modelElementId: "c1",
  elementType: "node",
  score: 1,
  feedback: "Test Assessment",
}

describe("assessment store", () => {
  it("assess element", () => {
    const store = createDiagramStore(new Y.Doc())
    expect(Object.keys(store.getState().assessments)).toHaveLength(0)
    store.getState().addOrUpdateAssessment(assessment)
    expect(Object.keys(store.getState().assessments)).toHaveLength(1)
    expect(store.getState().assessments["c1"]).toEqual(assessment)
  })

  it("get assessment by id", () => {
    const store = createDiagramStore(new Y.Doc())
    store.getState().addOrUpdateAssessment(assessment)
    expect(store.getState().getAssessment("c1")).toEqual(assessment)
    expect(store.getState().getAssessment("nope")).toBeUndefined()
  })

  it("updates an existing assessment instead of duplicating it", () => {
    const store = createDiagramStore(new Y.Doc())
    store.getState().addOrUpdateAssessment(assessment)
    store.getState().addOrUpdateAssessment({ ...assessment, score: 4 })
    expect(Object.keys(store.getState().assessments)).toHaveLength(1)
    expect(store.getState().getAssessment("c1")?.score).toBe(4)
  })

  it("syncs assessments through the Yjs document", () => {
    const doc = new Y.Doc()
    const a = createDiagramStore(doc)
    const b = createDiagramStore(doc)
    a.getState().addOrUpdateAssessment(assessment)
    b.getState().updateAssessmentFromYjs()
    expect(b.getState().getAssessment("c1")).toEqual(assessment)
  })
})

describe("BesserEditor assessments", () => {
  let editor: BesserEditor | null = null
  afterEach(() => {
    act(() => editor?.destroy())
    editor = null
  })

  it("addOrUpdateAssessment appears in the model and notifies subscribers", () => {
    const el = document.createElement("div")
    document.body.appendChild(el)
    act(() => {
      editor = new BesserEditor(el, { type: UMLDiagramType.ClassDiagram })
    })
    const calls: Assessment[][] = []
    editor!.subscribeToAssessmentChange((a) => calls.push(a))
    act(() => editor!.addOrUpdateAssessment(assessment))
    expect(calls).toEqual([[assessment]])
    expect(editor!.model.assessments).toEqual({ c1: assessment })
  })

  it("loads assessments from a model and round-trips them", () => {
    const el = document.createElement("div")
    document.body.appendChild(el)
    act(() => {
      editor = new BesserEditor(el, {
        type: UMLDiagramType.ClassDiagram,
        model: {
          version: "4.0.0",
          id: "d1",
          title: "t",
          type: UMLDiagramType.ClassDiagram,
          nodes: [],
          edges: [],
          assessments: { c1: assessment },
        },
      })
    })
    expect(editor!.model.assessments).toEqual({ c1: assessment })
  })
})

describe("v3 assessments migration", () => {
  it("keeps score, feedback, label and dropInfo for several elements", () => {
    const v3 = JSON.parse(JSON.stringify(classV3))
    const m = v3.model ?? v3
    m.assessments = {
      a1: {
        modelElementId: "a1",
        elementType: "Class",
        score: 2,
        feedback: "needs work",
        dropInfo: { type: "class" },
      },
      b1: { modelElementId: "b1", elementType: "Class", score: 0 },
    }
    const out = convertV3ToV4(v3)
    expect(Object.keys(out.assessments).sort()).toEqual(["a1", "b1"])
    expect(out.assessments["a1"]).toMatchObject({
      score: 2,
      feedback: "needs work",
      dropInfo: { type: "class" },
    })
    expect(out.assessments["b1"].score).toBe(0)
  })
})
