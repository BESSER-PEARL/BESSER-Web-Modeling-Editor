import ReactDOM from "react-dom/client"
import { AppWithProvider, fitViewToModel, whenModelRendered } from "./App"
import {
  ReactFlowInstance,
  getViewportForBounds,
  type FitViewOptions,
  type Node,
  type Edge,
} from "@xyflow/react"
import {
  parseDiagramType,
  mapFromReactFlowNodeToBesserNode,
  mapFromReactFlowEdgeToBesserEdge,
  filterRenderedElements,
  getSVG,
  getRenderedDiagramBounds,
  normalizeV4Model,
} from "./utils"
import {
  computeAutoLayout,
  mergeLayoutResult,
  type AutoLayoutOptions,
} from "./utils/autoLayout"
import { normalizeAgentComponents } from "./utils/agentComponents"
import { hardenImportedModel } from "./utils/importHardening"
import { liftClassOCLConstraintRows } from "./utils/oclConstraintRows"
import { createOffscreenExportContainer } from "./utils/exportContainer"
import { inlineSvgImages, snapshotLightPalette } from "./utils/exportUtils"
import { UMLDiagramType } from "./types"
import { isLocaleLoaded, loadLocale } from "./i18n"
import { sameExceptSelection } from "@/utils/storeUtils"
import { createDiagramStore, DiagramStore } from "@/store/diagramStore"
import { createMetadataStore, MetadataStore } from "@/store/metadataStore"
import { createPopoverStore, PopoverStore } from "@/store/popoverStore"
import {
  createAssessmentSelectionStore,
  AssessmentSelectionStore,
} from "@/store/assessmentSelectionStore"
import {
  createAlignmentGuidesStore,
  AlignmentGuidesStore,
} from "@/store/alignmentGuidesStore"
import {
  DiagramStoreContext,
  MetadataStoreContext,
  PopoverStoreContext,
  AssessmentSelectionStoreContext,
  AlignmentGuidesStoreContext,
} from "./store/context"
import {
  MessageType,
  SendBroadcastMessage,
  YjsSyncClass,
} from "@/sync/yjsSyncClass"
import * as Y from "yjs"
import { StoreApi } from "zustand"
import * as Besser from "./typings"
import {
  addBesserErrorListener,
  emitBesserError,
  type BesserError,
} from "@/services/errors"
import { HostProviderSlot } from "@/components/hostProviders/hostProvider"
import {
  agentDiagramLinkerContext,
  elementPickerContext,
  lineageContext,
  traceabilityContext,
  type AgentDiagramLinker,
  type ElementPickerProvider,
  type LineageProvider,
  type TraceabilityProvider,
} from "@/components/hostProviders/contexts"

// Re-export the warning channel from the editor
// barrel so external consumers can `import { BesserError, emitBesserError }`
// from `@besser/wme` without reaching into `services/errors`.
export { emitBesserError, type BesserError }

// Skip selection-only updates before building a wire model or scheduling
// autosave. Drag and resize flags still matter: settling must emit the edit.
function sameModelState(state: DiagramStore, prev: DiagramStore): boolean {
  return (
    state.diagramId === prev.diagramId &&
    state.diagramLocked === prev.diagramLocked &&
    state.assessments === prev.assessments &&
    state.interactiveElements === prev.interactiveElements &&
    state.interactiveRelationships === prev.interactiveRelationships &&
    state.interactiveSelectionInitialized === prev.interactiveSelectionInitialized &&
    sameExceptSelection(state.nodes, prev.nodes) &&
    sameExceptSelection(state.edges, prev.edges)
  )
}

/** A rectangle in client (page) coordinates, as `getBoundingClientRect` gives. */
export type CanvasArea = { x: number; y: number; width: number; height: number }

export class BesserEditor {
  private root: ReactDOM.Root
  private reactFlowInstance: ReactFlowInstance | null = null
  private readonly syncManager: YjsSyncClass
  private readonly ydoc: Y.Doc
  private readonly diagramStore: StoreApi<DiagramStore>
  private readonly metadataStore: StoreApi<MetadataStore>
  private readonly popoverStore: StoreApi<PopoverStore>
  private readonly assessmentSelectionStore: StoreApi<AssessmentSelectionStore>
  private readonly alignmentGuidesStore: StoreApi<AlignmentGuidesStore>
  private subscribers: Besser.Subscribers = {}
  /** The last locale asked for, so an older locale that finishes loading later does not win. */
  private requestedLocale?: Besser.Locale
  /** `options.scale` at construction (v3 `getScaleFactor()`). */
  private scaleFactor = 1
  /**
   * Agent components migrated out of a legacy model on load (canvas nodes /
   * `agentComponents` → `components`, see `prepareAgentModel`). They are
   * not editor state, so they ride on the emitted `model` only until the
   * first model-change notification has handed them to the host for
   * persisting; later emissions omit `components` so they never overwrite
   * the host's (possibly newer) copy — the webapp keeps the stored
   * `model.components` when an emitted model lacks them.
   */
  private migratedAgentComponents?: Besser.UMLModel["components"]
  private clearMigratedScheduled = false
  // `ready` resolves once React Flow has initialised (i.e. once
  // `setReactFlowInstance` has been invoked by `<AppWithProvider
  // onReactFlowInit={...} />`). It replaces the v3 `nextRender` getter
  // — a Promise-shaped readiness signal v2 webapp call sites await
  // before reading `editor.model` or interacting with the canvas.
  private readyPromise!: Promise<void>
  private resolveReady!: () => void
  private cancelModelSettle?: () => void
  /** Viewport move to run once the model being loaded has rendered. */
  private pendingViewportAction?: () => void
  /** Called when `pendingViewportAction` is replaced or dropped unrun. */
  private dropPendingViewportAction?: () => void
  /** The host element the canvas renders into (`fitViewInto` measures it). */
  private readonly container: HTMLElement
  // Host-supplied providers read by the inspectors; a setter call updates the
  // mounted provider root without rebuilding the editor tree.
  private readonly lineageSlot = new HostProviderSlot<LineageProvider>(
    lineageContext
  )
  private readonly elementPickerSlot =
    new HostProviderSlot<ElementPickerProvider>(elementPickerContext)
  private readonly agentDiagramLinkerSlot =
    new HostProviderSlot<AgentDiagramLinker>(agentDiagramLinkerContext)
  private readonly traceabilitySlot =
    new HostProviderSlot<TraceabilityProvider>(traceabilityContext)
  constructor(element: HTMLElement, options?: Besser.BesserOptions) {
    if (!(element instanceof HTMLElement)) {
      throw new Error("Element is required to initialize BesserEditor")
    }
    this.container = element

    // Prepare the `ready` promise before render. `setReactFlowInstance`
    // resolves it once `<AppWithProvider />` mounts and React Flow signals
    // its `onReactFlowInit` hook.
    this.readyPromise = new Promise<void>((resolve) => {
      this.resolveReady = resolve
    })

    this.ydoc = new Y.Doc()
    this.diagramStore = createDiagramStore(this.ydoc)
    this.metadataStore = createMetadataStore(this.ydoc)
    this.popoverStore = createPopoverStore()
    this.assessmentSelectionStore = createAssessmentSelectionStore()
    this.alignmentGuidesStore = createAlignmentGuidesStore()
    this.syncManager = new YjsSyncClass(
      this.ydoc,
      this.diagramStore,
      this.metadataStore
    )

    const diagramId =
      options?.model?.id || Math.random().toString(36).substring(2, 15)

    // Initialize React root
    this.root = ReactDOM.createRoot(element, {
      identifierPrefix: `besser-${diagramId}`,
    })

    this.diagramStore.getState().setDiagramId(diagramId)

    // Initialize metadata and diagram type
    const diagramName = options?.model?.title || "Untitled Diagram"
    const diagramType =
      options?.type || options?.model?.type || UMLDiagramType.ClassDiagram
    this.metadataStore
      .getState()
      .updateMetaData(diagramName, parseDiagramType(diagramType))

    if (options?.model) {
      // AgentDiagram: move legacy component nodes off the canvas.
      options = { ...options, model: this.prepareAgentModel(options.model) }
    }
    if (options?.model) {
      const nodes = options.model.nodes || []
      const edges = options.model.edges || []
      const assessments = options.model.assessments || {}
      this.diagramStore.getState().loadNodesAndEdges(nodes, edges)
      this.diagramStore.getState().setAssessments(assessments)
      this.diagramStore.getState().setInteractive(options.model.interactive)
      this.diagramStore.getState().setDiagramLocked(!!options.model.locked)
    }

    if (options?.mode) {
      this.metadataStore.getState().setMode(options.mode)
    }
    if (options?.view) {
      this.metadataStore.getState().setView(options.view)
    }
    const availableViews = options?.availableViews
      ? Array.from(
          new Set([
            Besser.BesserView.Modelling,
            ...options.availableViews,
            ...(options.view ? [options.view] : []),
          ])
        )
      : options?.view === Besser.BesserView.Highlight
        ? [Besser.BesserView.Modelling, Besser.BesserView.Highlight]
        : undefined
    if (availableViews) {
      this.metadataStore.getState().setAvailableViews(availableViews)
    }
    if (options?.enablePopups !== undefined) {
      this.popoverStore.getState().setPopupEnabled(options.enablePopups)
    }
    if (options?.readonly !== undefined) {
      this.metadataStore.getState().setReadonly(options.readonly)
    }
    if (options?.debug !== undefined) {
      this.metadataStore.getState().setDebug(options.debug)
    }
    if (options?.scrollLock !== undefined) {
      this.metadataStore.getState().setScrollLock(options.scrollLock)
    }
    if (options?.locale !== undefined) {
      this.applyLocale(options.locale)
    }
    if (options?.agenticEnabled !== undefined) {
      this.metadataStore.getState().setAgenticEnabled(options.agenticEnabled)
    }
    // v3 `getScaleFactor()` parity: the configured `options.scale`.
    this.scaleFactor = options?.scale || 1

    if (
      this.metadataStore.getState().mode === Besser.BesserMode.Modelling &&
      !options?.collaborationEnabled
    ) {
      this.diagramStore.getState().initializeUndoManager()
    }

    this.root.render(
      <DiagramStoreContext.Provider value={this.diagramStore}>
        <MetadataStoreContext.Provider value={this.metadataStore}>
          <PopoverStoreContext.Provider value={this.popoverStore}>
            <AssessmentSelectionStoreContext.Provider
              value={this.assessmentSelectionStore}
            >
              <AlignmentGuidesStoreContext.Provider
                value={this.alignmentGuidesStore}
              >
                {this.traceabilitySlot.wrap(
                  this.elementPickerSlot.wrap(
                    this.lineageSlot.wrap(
                      this.agentDiagramLinkerSlot.wrap(
                        <AppWithProvider
                          onReactFlowInit={this.setReactFlowInstance.bind(this)}
                        />
                      )
                    )
                  )
                )}
              </AlignmentGuidesStoreContext.Provider>
            </AssessmentSelectionStoreContext.Provider>
          </PopoverStoreContext.Provider>
        </MetadataStoreContext.Provider>
      </DiagramStoreContext.Provider>
    )
  }

  private setReactFlowInstance(instance: ReactFlowInstance) {
    this.reactFlowInstance = instance
    // App fits the initial model itself; only its first measurement pass
    // (written to the Yjs doc) must not become an undo step.
    this.settleLoadedModel(false)
    // Resolve the `ready` promise so v2 webapp call sites awaiting
    // `editor.ready` (or its `nextRender` alias) unblock the moment
    // React Flow has produced its instance.
    this.resolveReady?.()
  }

  /**
   * Resolves once React Flow has finished initialising and the editor is
   * safe to interact with (e.g. setting `model`, reading `getNodes()`).
   * Mirrors React Flow's `onInit` semantics in promise form.
   */
  get ready(): Promise<void> {
    return this.readyPromise
  }

  /**
   * @deprecated Use `ready` instead. Alias retained for legacy webapp call sites.
   */
  get nextRender(): Promise<void> {
    return this.ready
  }

  /**
   * @deprecated Use `unsubscribe(id)` instead. Alias retained for legacy webapp call sites.
   */
  unsubscribeFromModelChange(id: number): void {
    return this.unsubscribe(id)
  }

  public getNodes(): Node[] {
    if (this.reactFlowInstance) {
      return this.reactFlowInstance.getNodes()
    }
    return []
  }

  public getEdges(): Edge[] {
    return this.reactFlowInstance ? this.reactFlowInstance.getEdges() : []
  }

  set diagramType(type: UMLDiagramType) {
    this.metadataStore.getState().updateDiagramType(type)
    this.diagramStore.getState().loadNodesAndEdges([], [])
    this.diagramStore.getState().setAssessments({})
  }

  public destroy() {
    try {
      // Clean up all active subscriptions before destroying
      Object.keys(this.subscribers).forEach((subscriberId) => {
        const unsubscribeCallback = this.subscribers[parseInt(subscriberId)]
        unsubscribeCallback?.()
      })
      this.subscribers = {}

      this.cancelModelSettle?.()
      this.setPendingViewportAction(undefined)
      this.syncManager.stopSync()
      this.root.unmount()
      this.ydoc.destroy()
      this.reactFlowInstance = null
      // Zustand stores are automatically garbage-collected when references are gone
    } catch {
      // ignore
    }
  }

  /**
   * renders a model as a svg and returns it. Therefore the svg is temporarily added to the dom and removed after it has been rendered.
   *
   * The third positional `theme` parameter has
   * been dropped — the BESSER theme is applied via CSS variables on the
   * embedding document (`--besser-*`), so a per-call style override has
   * no path to actually flow into the rendered SVG. Passing one was a
   * silent no-op (`void theme`) and confused integrators. Removing it
   * keeps the type signature honest.
   * @param model the BESSER WME model to export as a svg
   * @param options options to change the export behavior (add margin, exclude element ...)
   */
  static async exportModelAsSvg(
    model: Besser.UMLModel,
    options?: Besser.ExportOptions
  ): Promise<Besser.SVG> {
    // Fixed, pointer-inert off-screen mount (upstream Apollon #841): an
    // absolute 4000x4000 box grew the host page's scroll area while an
    // async export ran.
    const container = createOffscreenExportContainer()
    // Exports are always light (develop parity), whatever the host theme.
    for (const [cssVar, value] of Object.entries(snapshotLightPalette())) {
      container.style.setProperty(cssVar, value)
    }

    document.body.appendChild(container)

    const ydoc = new Y.Doc()
    const diagramStore = createDiagramStore(ydoc)
    const metadataStore = createMetadataStore(ydoc)
    const popoverStore = createPopoverStore()
    const assessmentSelectionStore = createAssessmentSelectionStore()
    const alignmentGuidesStore = createAlignmentGuidesStore()
    const diagramId = Math.random().toString(36).substring(2, 15)

    const svgRoot = ReactDOM.createRoot(container, {
      identifierPrefix: `besser-exportAsSVG-${diagramId}`,
    })

    // Agent components never render: strip legacy component nodes
    // (smart-gen 3d720bdd — exporting an agent diagram with an intent
    // crashed the old editor's SVG export).
    // Same contract-neutral load hardening as `set model`.
    model = normalizeAgentComponents(
      liftClassOCLConstraintRows(normalizeV4Model(hardenImportedModel(model)))
    )
    diagramStore.getState().loadNodesAndEdges(model.nodes, model.edges)
    diagramStore.getState().setAssessments(model.assessments)
    metadataStore
      .getState()
      .updateMetaData(model.title, parseDiagramType(model.type))

    try {
      return await BesserEditor.renderExport(
        svgRoot,
        container,
        diagramStore,
        options,
        (onInit) => (
          <DiagramStoreContext.Provider value={diagramStore}>
            <MetadataStoreContext.Provider value={metadataStore}>
              <PopoverStoreContext.Provider value={popoverStore}>
                <AssessmentSelectionStoreContext.Provider
                  value={assessmentSelectionStore}
                >
                  <AlignmentGuidesStoreContext.Provider
                    value={alignmentGuidesStore}
                  >
                    <AppWithProvider onReactFlowInit={onInit} />
                  </AlignmentGuidesStoreContext.Provider>
                </AssessmentSelectionStoreContext.Provider>
              </PopoverStoreContext.Provider>
            </MetadataStoreContext.Provider>
          </DiagramStoreContext.Provider>
        )
      )
    } finally {
      svgRoot.unmount()
      container.remove()
      ydoc.destroy()
    }
  }

  private static async renderExport(
    svgRoot: ReactDOM.Root,
    container: HTMLElement,
    diagramStore: StoreApi<DiagramStore>,
    options: Besser.ExportOptions | undefined,
    app: (onInit: (instance: ReactFlowInstance) => void) => React.ReactNode
  ): Promise<Besser.SVG> {
    let setReactFlowInstance: (instance: ReactFlowInstance) => void = () => {}
    const reactFlowInstancePromise = new Promise<ReactFlowInstance>(
      (resolve) => {
        setReactFlowInstance = resolve
      }
    )

    // Render the component
    svgRoot.render(app(setReactFlowInstance))

    // Wait for React Flow to initialize (3 s cap)
    let initTimer: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<null>((resolve) => {
      initTimer = setTimeout(() => resolve(null), 3000)
    })
    const reactFlowInstance = await Promise.race([
      reactFlowInstancePromise,
      timeoutPromise,
    ])
    clearTimeout(initTimer)

    if (!reactFlowInstance) {
      throw new Error("React Flow instance not initialized")
    }

    // Wait for webfonts to load before we measure: canvas text measurement
    // (used by the wrap layout) otherwise falls back to the generic-family
    // metrics and the exported SVG's wrap decisions would drift from the
    // on-screen render. Best-effort — older browsers may lack document.fonts.
    if (typeof document !== "undefined" && document.fonts?.ready) {
      await document.fonts.ready.catch(() => {})
    }

    // Wait until React Flow has measured every node (and so its handles),
    // then one more frame so edges routed from those handles have painted.
    await new Promise<void>((resolve) => {
      whenModelRendered(
        reactFlowInstance,
        () => diagramStore.getState().nodes,
        () => requestAnimationFrame(() => resolve())
      )
    })

    filterRenderedElements(container, options)

    const bounds = getRenderedDiagramBounds(reactFlowInstance, container)

    // develop parity: `options.margin`, default 15 on every side.
    const margin = options?.margin ?? 15
    const m =
      typeof margin === "number"
        ? { top: margin, right: margin, bottom: margin, left: margin }
        : { top: 0, right: 0, bottom: 0, left: 0, ...margin }
    const clip = {
      x: bounds.x - m.left,
      y: bounds.y - m.top,
      width: bounds.width + m.left + m.right,
      height: bounds.height + m.top + m.bottom,
    }

    return {
      svg: await inlineSvgImages(getSVG(container, clip, options)),
      clip,
    }
  }

  /**
   * exports current model as svg
   * @param options options to change the export behavior (add margin, exclude element ...)
   */
  exportAsSVG(options?: Besser.ExportOptions): Promise<Besser.SVG> {
    return BesserEditor.exportModelAsSvg(this.model, options)
  }

  private getNewSubscriptionId(): number {
    const subscribers = this.subscribers
    // largest key + 1
    if (Object.keys(subscribers).length === 0) return 0
    return Math.max(...Object.keys(subscribers).map((key) => parseInt(key))) + 1
  }

  public subscribeToModelChange(
    callback: (state: Besser.UMLModel) => void
  ): number {
    const subscriberId = this.getNewSubscriptionId()
    const unsubscribeCallback = this.diagramStore.subscribe((state, prev) => {
      if (sameModelState(state, prev)) return
      // Mid-drag/resize every pointer move lands here; emit once the
      // gesture ends instead of serializing the whole model per frame.
      if (state.nodes.some((node) => node.dragging || node.resizing)) return
      callback(this.model)
      this.scheduleClearMigratedAgentComponents()
    })
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  /**
   * Normalizes an AgentDiagram model on load: component-typed nodes and
   * legacy `agentComponents` move into `components`. Remembers what was
   * migrated so the next emitted model hands it to the host once.
   */
  private prepareAgentModel(model: Besser.UMLModel): Besser.UMLModel {
    const normalized = normalizeAgentComponents(model)
    this.migratedAgentComponents =
      normalized !== model ? normalized.components : undefined
    return normalized
  }

  /** Drop the load-time components after every subscriber saw them once. */
  private scheduleClearMigratedAgentComponents() {
    if (!this.migratedAgentComponents || this.clearMigratedScheduled) return
    this.clearMigratedScheduled = true
    queueMicrotask(() => {
      this.migratedAgentComponents = undefined
      this.clearMigratedScheduled = false
    })
  }

  public subscribeToDiagramNameChange(
    callback: (diagramTitle: string) => void
  ) {
    const subscriberId = this.getNewSubscriptionId()
    const unsubscribeCallback = this.metadataStore.subscribe((state) =>
      callback(state.diagramTitle)
    )
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  public subscribeToAssessmentSelection(
    callback: (selectedElementIds: string[]) => void
  ) {
    const subscriberId = this.getNewSubscriptionId()
    const unsubscribeCallback = this.assessmentSelectionStore.subscribe(
      (state) => callback(state.selectedElementIds)
    )
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  /**
   * v3 API parity (`apollon-editor.ts` `subscribeToModelDiscreteChange`):
   * notify only on *discrete* model changes — i.e. not on every
   * intermediate frame of a drag / resize, and not on selection-only
   * changes. Fires once when the gesture ends (the store update that
   * clears `dragging` / `resizing`) and after any other committed edit.
   * Returns a numeric id usable with `unsubscribe(id)`.
   */
  public subscribeToModelDiscreteChange(
    callback: (model: Besser.UMLModel) => void
  ): number {
    const subscriberId = this.getNewSubscriptionId()
    let lastSerialized: string | null = null
    const unsubscribeCallback = this.diagramStore.subscribe((state, prev) => {
      if (sameModelState(state, prev)) return
      if (state.nodes.some((node) => node.dragging || node.resizing)) return
      const model = this.model
      // `model` strips view-only fields (selection, dragging), so an
      // unchanged serialization means nothing discrete happened.
      const serialized = JSON.stringify({
        nodes: model.nodes,
        edges: model.edges,
        assessments: model.assessments,
        locked: model.locked,
        interactive: model.interactive,
      })
      if (serialized === lastSerialized) return
      lastSerialized = serialized
      callback(model)
    })
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  /**
   * v3 API parity (`apollon-editor.ts` `subscribeToAssessmentChange`):
   * called with the full assessment list whenever an assessment is added,
   * changed or removed. Returns a numeric id usable with `unsubscribe(id)`.
   */
  public subscribeToAssessmentChange(
    callback: (assessments: Besser.Assessment[]) => void
  ): number {
    const subscriberId = this.getNewSubscriptionId()
    let lastSerialized = JSON.stringify(
      this.diagramStore.getState().assessments
    )
    const unsubscribeCallback = this.diagramStore.subscribe((state, prev) => {
      if (state.assessments === prev.assessments) return
      const serialized = JSON.stringify(state.assessments)
      if (serialized === lastSerialized) return
      lastSerialized = serialized
      callback(Object.values(state.assessments))
    })
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  /**
   * v3 API parity (`apollon-editor.ts` `getScaleFactor`): the scale factor
   * the editor was configured with (`options.scale`, default 1).
   */
  public getScaleFactor(): number {
    return this.scaleFactor
  }

  public unsubscribe(subscriberId: number) {
    const unsubscribeCallback = this.subscribers[subscriberId]
    if (unsubscribeCallback) {
      unsubscribeCallback()
      delete this.subscribers[subscriberId]
    }
  }

  public sendBroadcastMessage(sendFn: SendBroadcastMessage) {
    this.syncManager.setSendBroadcastMessage(sendFn)
  }

  public receiveBroadcastedMessage(base64Data: string) {
    this.syncManager.handleReceivedData(base64Data)
  }

  public updateDiagramTitle(name: string) {
    this.metadataStore.getState().updateDiagramTitle(name)
  }

  public toggleInteractiveElementsMode(forceEnabled?: boolean): void {
    const currentView = this.metadataStore.getState().view
    const shouldEnable =
      forceEnabled ?? currentView !== Besser.BesserView.Highlight

    this.metadataStore
      .getState()
      .setView(
        shouldEnable
          ? Besser.BesserView.Highlight
          : Besser.BesserView.Modelling
      )
  }

  public getInteractiveForSerialization():
    | Besser.InteractiveElements
    | undefined {
    return this.diagramStore.getState().getInteractiveForSerialization()
  }

  public getDiagramMetadata() {
    const { diagramTitle, diagramType } = this.metadataStore.getState()
    return { diagramTitle, diagramType }
  }

  get model(): Besser.UMLModel {
    const { nodes, edges, diagramId, diagramLocked } =
      this.diagramStore.getState()
    const { diagramTitle, diagramType } = this.metadataStore.getState()
    const interactive = this.getInteractiveForSerialization()
    return {
      id: diagramId,
      version: "4.0.0",
      title: diagramTitle,
      type: diagramType,
      nodes: nodes.map((node) => mapFromReactFlowNodeToBesserNode(node)),
      edges: edges.map((edge) => mapFromReactFlowEdgeToBesserEdge(edge)),
      assessments: this.diagramStore.getState().assessments,
      ...(interactive && { interactive }),
      ...(diagramLocked && { locked: true }),
      ...(this.migratedAgentComponents && {
        components: this.migratedAgentComponents,
      }),
    }
  }

  set model(model: Besser.UMLModel) {
    // Run the v4 normalizer on EVERY model set so
    // template / project JSON that ships the wrong v4 shape (orphan
    // AgentStateBody, missing extent/draggable on AgentIntent children,
    // lowercase `classoclconstraint` types) is canonicalised before the
    // editor sees it. Webapp call sites set `editor.model = template`
    // directly, bypassing `importDiagram`, so this is the only chokepoint
    // we can rely on to scrub legacy inputs.
    // Contract-neutral hardening first (strip persisted selected / dragging
    // / resizing flags, guard edges with null `data` or missing `points`)
    // so the normalizers below never dereference a malformed edge.
    const normalized = this.prepareAgentModel(
      liftClassOCLConstraintRows(normalizeV4Model(hardenImportedModel(model)))
    )
    const { nodes, edges, assessments, interactive } = normalized

    this.diagramStore.getState().loadNodesAndEdges(nodes, edges)
    this.diagramStore.getState().setAssessments(assessments)
    this.diagramStore.getState().setInteractive(interactive)
    this.diagramStore.getState().setDiagramLocked(!!normalized.locked)
    this.metadataStore
      .getState()
      .updateMetaData(normalized.title, parseDiagramType(normalized.type))

    // A model swap starts a fresh history (v3 recreated the editor): clear
    // AFTER the write, or the write itself becomes an undo step that empties
    // the canvas.
    this.diagramStore.getState().undoManager?.clear()
    this.settleLoadedModel(true)
  }

  /**
   * Replaces the model as ONE undoable step, keeping the undo history (for
   * edits applied programmatically, e.g. by the assistant or a form). The
   * `model` setter is for loads: it starts a fresh history and fits the view.
   * The viewport is kept unless the canvas was empty before. Element locks
   * are taken from `model` as given and not enforced; the diagram lock is
   * kept.
   */
  public applyModel(model: Besser.UMLModel): void {
    const normalized = this.prepareAgentModel(
      liftClassOCLConstraintRows(normalizeV4Model(hardenImportedModel(model)))
    )
    const { nodes, edges, assessments, interactive } = normalized
    const state = this.diagramStore.getState()
    const wasEmpty = state.nodes.length === 0
    const undoManager = state.undoManager

    // Separate this step from the edits before and after it; the writes in
    // between fall within one capture window and merge into a single step.
    undoManager?.stopCapturing()
    state.loadNodesAndEdges(nodes, edges)
    state.setAssessments(assessments)
    state.setInteractive(interactive)
    this.metadataStore
      .getState()
      .updateMetaData(normalized.title, parseDiagramType(normalized.type))

    this.cancelModelSettle?.()
    const instance = this.reactFlowInstance
    if (!instance || typeof window === "undefined") {
      undoManager?.stopCapturing()
      return
    }
    this.setPendingViewportAction(
      wasEmpty ? () => void fitViewToModel(instance) : undefined
    )
    // React Flow's measurement of new nodes joins the same step.
    this.cancelModelSettle = whenModelRendered(
      instance,
      () => this.diagramStore.getState().nodes,
      () => {
        this.cancelModelSettle = undefined
        this.diagramStore.getState().undoManager?.stopCapturing()
        this.runPendingViewportAction()
      }
    )
  }

  /**
   * Once React Flow has rendered the model now in the store: drop the undo
   * steps recorded by React Flow's first measurement of the new nodes, then
   * move the viewport -- by default (`fit`) as develop did on every model
   * set; a `fitView` / `fitToElements` call made meanwhile replaces that.
   */
  private settleLoadedModel(fit: boolean) {
    this.cancelModelSettle?.()
    const instance = this.reactFlowInstance
    if (!instance || typeof window === "undefined") return
    this.setPendingViewportAction(
      fit ? () => void fitViewToModel(instance) : undefined
    )
    this.cancelModelSettle = whenModelRendered(
      instance,
      () => this.diagramStore.getState().nodes,
      () => {
        this.cancelModelSettle = undefined
        this.diagramStore.getState().undoManager?.clear()
        this.runPendingViewportAction()
      }
    )
  }

  /** Queue `action`; a queued action it replaces is dropped (its `drop` runs). */
  private setPendingViewportAction(action?: () => void, drop?: () => void) {
    const replaced = this.dropPendingViewportAction
    this.pendingViewportAction = action
    this.dropPendingViewportAction = drop
    replaced?.()
  }

  private runPendingViewportAction() {
    const action = this.pendingViewportAction
    this.pendingViewportAction = undefined
    this.dropPendingViewportAction = undefined
    action?.()
  }

  /**
   * Runs `move` now, or after the model being loaded has rendered. `drop`
   * runs instead when a later load or viewport move replaces it.
   */
  private moveViewport(move: () => void, drop?: () => void) {
    if (this.cancelModelSettle) this.setPendingViewportAction(move, drop)
    else move()
  }

  /**
   * Fit the viewport to the diagram (React Flow `fitView`). Resolves to
   * `false` before the canvas has mounted, when there is nothing to fit, or
   * when a later load or viewport move replaces this one before it ran.
   */
  public fitView(options?: FitViewOptions): Promise<boolean> {
    const instance = this.reactFlowInstance
    if (!instance) return Promise.resolve(false)
    return new Promise((resolve) =>
      this.moveViewport(
        () => void instance.fitView(options).then(resolve),
        () => resolve(false)
      )
    )
  }

  /**
   * Fit the diagram into part of the canvas, e.g. the strip an overlay
   * (a chat panel, a palette strip) leaves visible. `area` is in client
   * coordinates, or a function from the canvas's client rect to that area;
   * it is clipped to the canvas. A plain `fitView` when the area is
   * missing or too small to show a diagram in. Queued like `fitView`.
   */
  public fitViewInto(
    area: CanvasArea | ((canvas: CanvasArea) => CanvasArea | null),
    {
      padding = 0.1,
      minZoom = 0.1,
      maxZoom = 1,
      duration = 0,
    }: { padding?: number; minZoom?: number; maxZoom?: number; duration?: number } = {}
  ): Promise<boolean> {
    const instance = this.reactFlowInstance
    if (!instance) return Promise.resolve(false)
    return new Promise((resolve) =>
      this.moveViewport(() => {
        const nodes = instance.getNodes().filter((node) => !node.hidden)
        const pane = this.container.querySelector(".react-flow")
        if (nodes.length === 0 || !pane) return resolve(false)
        const { x, y, width, height } = pane.getBoundingClientRect()
        const target = typeof area === "function" ? area({ x, y, width, height }) : area
        const left = Math.max(x, target?.x ?? x)
        const top = Math.max(y, target?.y ?? y)
        const right = Math.min(x + width, target ? target.x + target.width : x + width)
        const bottom = Math.min(y + height, target ? target.y + target.height : y + height)
        if (!target || right - left < 120 || bottom - top < 80) {
          void instance.fitView({ padding, minZoom, maxZoom, duration }).then(resolve)
          return
        }
        const vp = getViewportForBounds(
          instance.getNodesBounds(nodes),
          right - left,
          bottom - top,
          minZoom,
          maxZoom,
          padding
        )
        void instance
          .setViewport({ x: vp.x + left - x, y: vp.y + top - y, zoom: vp.zoom }, { duration })
          .then(() => resolve(true))
      }, () => resolve(false))
    )
  }

  /**
   * Bring the given nodes into view (e.g. the active state during an agent
   * simulation). Unknown ids are ignored; a no-op when none exist.
   */
  public fitToElements(ids: string[]): void {
    const instance = this.reactFlowInstance
    if (!instance) return
    this.moveViewport(() => {
      const nodes = ids
        .filter((id) => instance.getNode(id))
        .map((id) => ({ id }))
      if (nodes.length === 0) return
      void instance.fitView({ nodes, duration: 300, padding: 0.4, maxZoom: 1 })
    })
  }

  /**
   * The canvas pan and zoom, or undefined before React Flow has mounted and
   * while the diagram is empty (a model loaded into it later is fitted).
   */
  get canvasView(): Besser.CanvasView | undefined {
    if (this.diagramStore.getState().nodes.length === 0) return undefined
    return this.reactFlowInstance?.getViewport()
  }

  /**
   * Move the canvas back to a `canvasView` read from this or an earlier editor.
   * Queued like `fitView`, so it replaces the fit of a model being loaded.
   */
  public restoreView(view: Besser.CanvasView): void {
    const instance = this.reactFlowInstance
    if (!instance) return
    this.moveViewport(() => void instance.setViewport(view))
  }

  /**
   * Centre the canvas on an element: a node, an edge (its midpoint), or a
   * row of a node (an attribute, method, …, shown on its node). Zooms in to
   * at least 75 % so the element can be read. A no-op for an unknown id.
   * Resolves once the canvas has arrived (after a model being loaded has
   * rendered and the pan has ended), so a mark drawn over the element can
   * wait for it; `false` when nothing moved or a later move replaced it.
   */
  public scrollToElement(id: string): Promise<boolean> {
    const instance = this.reactFlowInstance
    if (!instance) return Promise.resolve(false)
    return new Promise((resolve) =>
      this.moveViewport(
        () => {
          const center = this.elementCenter(instance, id)
          if (!center) return resolve(false)
          const zoom = Math.max(instance.getViewport().zoom, 0.75)
          void instance.setCenter(center.x, center.y, { zoom, duration: 300 }).then(resolve)
        },
        () => resolve(false)
      )
    )
  }

  /** Flow-coordinate centre of a node, an edge or a node's row. */
  private elementCenter(
    instance: ReactFlowInstance,
    id: string
  ): { x: number; y: number } | null {
    const nodeCenter = (nodeId: string) => {
      const node = instance.getInternalNode(nodeId)
      if (!node) return null
      const { x, y } = node.internals.positionAbsolute
      const width = node.measured?.width ?? node.width ?? 0
      const height = node.measured?.height ?? node.height ?? 0
      return { x: x + width / 2, y: y + height / 2 }
    }
    const direct = nodeCenter(id)
    if (direct) return direct
    const edge = instance.getEdge(id)
    if (edge) {
      const source = nodeCenter(edge.source)
      const target = nodeCenter(edge.target)
      if (source && target) {
        return { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 }
      }
      return source ?? target
    }
    const owner = findRowOwner(this.diagramStore.getState().nodes, id)
    return owner ? nodeCenter(owner) : null
  }

  /**
   * Replace the canvas selection. Mirrors the v3
   * `editor.select(ids)` API. Filters to known node/edge ids so callers
   * can pass a stale id set without surprising behaviour.
   */
  public select(ids: string[]): void {
    const { nodes, edges } = this.diagramStore.getState()
    const known = new Set<string>([
      ...nodes.map((n) => n.id),
      ...edges.map((e) => e.id),
    ])
    const filtered = [
      ...new Set(
        ids
          .map((id) => (known.has(id) ? id : findRowOwner(nodes, id)))
          .filter((id): id is string => !!id && known.has(id))
      ),
    ]
    const wanted = new Set(filtered)
    // `selected` is runtime-only state (not persisted), so set it directly
    // like React Flow's own select changes do.
    const flag = <T extends { id: string; selected?: boolean }>(item: T): T =>
      !!item.selected === wanted.has(item.id)
        ? item
        : { ...item, selected: wanted.has(item.id) }
    this.diagramStore.setState({
      nodes: nodes.map(flag),
      edges: edges.map(flag),
      selectedElementIds: filtered,
    })
  }

  /**
   * Subscribe to canvas selection changes.
   * Coalesces consecutive selection mutations within the same tick into
   * a single callback (`queueMicrotask` debounces to one tick). Returns
   * a numeric subscriber id compatible with `unsubscribe(id)`, matching
   * the existing `subscribeToModelChange` shape.
   */
  public subscribeToSelectionChange(
    callback: (selectedElementIds: string[]) => void
  ): number {
    const subscriberId = this.getNewSubscriptionId()
    let scheduled = false
    const unsubscribeCallback = this.diagramStore.subscribe((state, prev) => {
      if (state.selectedElementIds === prev.selectedElementIds) return
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        callback([...this.diagramStore.getState().selectedElementIds])
      })
    })
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  /**
   * Subscribe to non-fatal warnings emitted from inside the library.
   * Returns a numeric id usable with `unsubscribe(id)`.
   */
  public subscribeToBesserErrors(
    callback: (err: BesserError) => void
  ): number {
    const subscriberId = this.getNewSubscriptionId()
    const unsubscribeCallback = addBesserErrorListener(callback)
    this.subscribers[subscriberId] = unsubscribeCallback
    return subscriberId
  }

  /**
   * Publish a non-fatal warning. Library callers
   * use this when they reject a malformed model or fall back to a
   * default. Subscribers attached via `subscribeToBesserErrors` receive
   * the payload.
   */
  public emitError(err: BesserError | string): void {
    const payload: BesserError =
      typeof err === "string" ? { message: err } : err
    emitBesserError(payload)
  }

  /**
   * External undo. Proxies the Yjs `UndoManager`
   * already wired in `diagramStore`. No-op when collaboration is on
   * (the manager isn't initialised in that path) or the stack is empty.
   */
  public undo(): void {
    this.diagramStore.getState().undo()
  }

  /**
   * External redo. See `undo` above.
   */
  public redo(): void {
    this.diagramStore.getState().redo()
  }

  public getSelectedElements(): string[] {
    const { mode, readonly } = this.metadataStore.getState()
    if (mode === Besser.BesserMode.Assessment && readonly) {
      return this.assessmentSelectionStore.getState().selectedElementIds
    }
    return this.diagramStore.getState().selectedElementIds
  }

  /**
   * Current UI language of the editor chrome.
   */
  get locale(): Besser.Locale {
    return this.metadataStore.getState().locale
  }

  /**
   * Switch the editor's UI language in place. Only the metadata store is
   * touched — the model, selection and undo history are preserved (the v3
   * editor had to tear down and recreate itself for this).
   * @param locale supported locale
   */
  set locale(locale: Besser.Locale) {
    this.applyLocale(locale)
  }

  /** Switch now when the locale's labels are loaded, otherwise once they are. */
  private applyLocale(locale: Besser.Locale) {
    this.requestedLocale = locale
    const apply = () => {
      if (this.requestedLocale === locale) this.metadataStore.getState().setLocale(locale)
    }
    if (isLocaleLoaded(locale)) apply()
    else void loadLocale(locale).then(apply)
  }

  /**
   * Shows or hides the agentic BPMN controls (the Agentic switches on lanes,
   * tasks and gateways). Updates in place; the model is untouched.
   */
  set agenticEnabled(enabled: boolean) {
    this.metadataStore.getState().setAgenticEnabled(enabled)
  }

  /**
   * Register a lineage provider so derived elements can link back to their
   * source element. Pass `null` to clear. Safe before or after mount.
   */
  public setLineageProvider(provider: LineageProvider | null): void {
    this.lineageSlot.set(provider)
  }

  /**
   * Register an element-picker provider so cross-diagram pickers
   * (`realizes`, `manifests`) can list elements of other diagrams. Pass
   * `null` to clear. Safe before or after mount.
   */
  public setElementPickerProvider(
    provider: ElementPickerProvider | null
  ): void {
    this.elementPickerSlot.set(provider)
  }

  /**
   * Register an agent-diagram linker so an agentic BPMN lane or task can
   * define or open its Agent diagram. Pass `null` to clear. Safe before or
   * after mount.
   */
  public setAgentDiagramLinker(linker: AgentDiagramLinker | null): void {
    this.agentDiagramLinkerSlot.set(linker)
  }

  /**
   * Register a traceability provider so inspectors show "Show traceability"
   * for elements the host's trace knows. Pass `null` to clear. Safe before or
   * after mount.
   */
  public setTraceabilityProvider(provider: TraceabilityProvider | null): void {
    this.traceabilitySlot.set(provider)
  }

  /**
   * Re-arrange the current diagram with ELK — the same per-diagram-type
   * routine the in-canvas auto-layout button runs (`options.strategy` picks
   * one of `getAutoLayoutStrategies(diagramType)`; default: the first). Node positions and
   * edge handles are replaced in the store (one undoable step) and the
   * viewport is fitted to the result once React Flow has mounted. Resolves
   * when the layout has been applied; a no-op for an empty diagram.
   */
  public async autoLayout(options: AutoLayoutOptions = {}): Promise<void> {
    const before = this.diagramStore.getState()
    if (before.nodes.length === 0) return
    const { diagramType } = this.metadataStore.getState()
    const layouted = await computeAutoLayout(
      before.nodes,
      before.edges,
      diagramType,
      options
    )
    // Merged into the live diagram: edits made while ELK ran survive.
    const current = this.diagramStore.getState()
    const merged = mergeLayoutResult(before, layouted, current)
    current.setNodesAndEdges(merged.nodes, merged.edges)
    const instance = this.reactFlowInstance
    if (instance && typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        void instance.fitView({ duration: 300, padding: 0.1, maxZoom: 1 })
      })
    }
  }

  get view(): Besser.BesserView {
    return this.metadataStore.getState().view
  }

  set view(view: Besser.BesserView) {
    this.metadataStore.getState().setView(view)
  }

  public addOrUpdateAssessment(assessment: Besser.Assessment): void {
    this.diagramStore.getState().addOrUpdateAssessment(assessment)
  }

  static generateInitialSyncMessage(): string {
    const syncMessage = new Uint8Array(new Uint8Array([MessageType.YjsSYNC]))
    return YjsSyncClass.uint8ToBase64(syncMessage)
  }
}

/** Id of the node whose `data` holds a row (attribute, method, body, …) with this id. */
function findRowOwner(
  nodes: ReadonlyArray<{ id: string; data: unknown }>,
  rowId: string
): string | null {
  for (const node of nodes) {
    const data = node.data as Record<string, unknown> | undefined
    if (!data) continue
    for (const value of Object.values(data)) {
      if (
        Array.isArray(value) &&
        value.some(
          (row) =>
            row !== null &&
            typeof row === "object" &&
            (row as { id?: unknown }).id === rowId
        )
      ) {
        return node.id
      }
    }
  }
  return null
}
