import { createSlice, PayloadAction, UnknownAction, createAsyncThunk, createSelector } from '@reduxjs/toolkit';
import { BesserMode, Locale, Styles, UMLDiagramType, UMLModel, isV3Format } from '@besser/wme';
import {
  ALL_DIAGRAM_TYPES,
  BesserProject,
  DiagramLineage,
  ElementLineageMap,
  InterfaceMode,
  MAX_DIAGRAMS_PER_TYPE,
  PerspectiveSettings,
  ProjectConversation,
  AssistantTurnUsage,
  ProjectDiagram,
  SourceImportReport,
  SupportedDiagramType,
  QuantumCircuitData,
  defaultPerspectivesAllEnabled,
  isPerspectiveVisible,
  isUMLModel,
  toSupportedDiagramType,
  toUMLDiagramType,
  getActiveDiagram,
  getReferencedDiagram,
} from '../../shared/types/project';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { track, trackFailure } from '../../shared/services/analytics/events';
import { DeepPartial } from '../../shared/utils/types';
import { getUserMetaModelV4 } from '@besser/wme';
import i18n from '../../shared/i18n';
import { addTurnUsage } from '../../shared/utils/assistantUsage';
import { mergeComponentDiagram, refreshPipelineDiagram } from '../../shared/utils/mergeComponentDiagram';
import { applicationView } from '../../shared/api/reverse';
import { applicationViewRequest } from '../../shared/utils/applicationViewRequest';
import {
  anchorRecoveryToDiagram,
  MODEL_GENERATORS,
  recordDiagramCreated,
  recordDiagramDeleted,
  recordDiagramRenamed,
  recordDiagramUpdate,
  recordElementLineage,
  recordGenerationTrace,
} from '../../shared/traceability/traceStore';
import type { DiagramChangeSource } from '../../shared/traceability/traceStore';
import { dropLatestAgentIteration, recordAgentIteration } from '../../shared/services/agentChanges/agentChanges';

// ── Types ──────────────────────────────────────────────────────────────

export type EditorOptions = {
  type: UMLDiagramType;
  mode?: BesserMode;
  readonly?: boolean;
  enablePopups?: boolean;
  enableCopyPaste?: boolean;
  theme?: DeepPartial<Styles>;
  locale: Locale;
  colorEnabled?: boolean;
};

export const defaultEditorOptions: EditorOptions = {
  type: UMLDiagramType.ClassDiagram,
  mode: BesserMode.Modelling,
  readonly: false,
  enablePopups: true,
  enableCopyPaste: true,
  locale: Locale.en,
  colorEnabled: true,
};

export interface WorkspaceState {
  // Project
  project: BesserProject | null;

  // Active diagram (denormalized from project for perf)
  activeDiagramType: SupportedDiagramType;
  activeDiagramIndex: number;
  activeDiagram: ProjectDiagram | null;

  // Editor configuration
  editorOptions: EditorOptions;

  // Lifecycle — monotonic counter; editors reinit when this bumps
  editorRevision: number;
  // Counts the changes another browser tab made to the open diagram. The UML canvas and the page editor still show the
  // one before; the circuit and graph editors take the new one from the project.
  otherTabRevision: number;

  // Loading / error
  loading: boolean;
  error: string | null;
}

// ── Helpers ────────────────────────────────────────────────────────────

function deriveEditorOptions(
  base: EditorOptions,
  diagramType: SupportedDiagramType,
): EditorOptions {
  const umlType = toUMLDiagramType(diagramType);
  return { ...base, type: umlType ?? base.type };
}

function buildInitialState(): WorkspaceState {
  let project: BesserProject | null = null;
  const editorOptions = { ...defaultEditorOptions };

  try {
    project = ProjectStorageRepository.getCurrentProject();
    if (project) {
      const umlType = toUMLDiagramType(project.currentDiagramType);
      if (umlType !== null) {
        editorOptions.type = umlType;
      }
    }
  } catch {
    /* first run — no project yet */
  }

  const activeDiagramType = project?.currentDiagramType ?? 'ClassDiagram';
  const activeDiagramIndex = project?.currentDiagramIndices[activeDiagramType] ?? 0;
  const activeDiagram = project ? (getActiveDiagram(project, activeDiagramType) ?? null) : null;

  return {
    project,
    activeDiagramType,
    activeDiagramIndex,
    activeDiagram,
    editorOptions,
    editorRevision: 0,
    otherTabRevision: 0,
    loading: false,
    error: null,
  };
}

// ── Thunks ─────────────────────────────────────────────────────────────

/**
 * Push the model that some diagram editors expect to find in the shared
 * `diagramBridge` before they render. Without this:
 *   - ObjectDiagram → its palette can't resolve the typed objects against
 *     the referenced ClassDiagram, so the canvas can't be edited correctly.
 *   - UserDiagram   → its palette is empty (it's an Object Diagram under
 *     the hood, but it needs the dedicated user metamodel loaded).
 *
 * This used to live inline inside `switchDiagramTypeThunk`, which meant
 * loading a project (via `loadProjectThunk`) whose active diagram was a
 * UserDiagram or ObjectDiagram would skip the setup entirely. Extracted
 * so both code paths share it.
 */
async function setupBridgeForActiveDiagram(
  project: BesserProject,
  activeDiagram: ProjectDiagram | null,
  diagramType: SupportedDiagramType,
): Promise<void> {
  if (diagramType === 'ObjectDiagram') {
    if (!activeDiagram) return;
    const classDiagram = getReferencedDiagram(project, activeDiagram, 'ClassDiagram');
    if (isUMLModel(classDiagram?.model)) {
      try {
        const { diagramBridge } = await import('@besser/wme');
        diagramBridge.setClassDiagramData(classDiagram.model);
      } catch {
        /* bridge not available */
      }
    }
  } else if (diagramType === 'UserDiagram') {
    try {
      const { diagramBridge } = await import('@besser/wme');
      // Fix #4: feed the v4-shape `{nodes, edges}` view of
      // the user meta-model. The raw `userMetaModel` JSON is the v3
      // `{elements, relationships}` shape — passing it directly caused
      // every bridge reader (`getAvailableClasses`, enum-literal lookups
      // in `UserModelNameEditPanel`) to silently return `[]`.
      diagramBridge.setClassDiagramData(getUserMetaModelV4() as unknown as UMLModel);
    } catch {
      /* bridge not available */
    }
  }
}

export const loadProjectThunk = createAsyncThunk(
  'workspace/loadProject',
  async (projectId: string | undefined) => {
    const project = projectId
      ? ProjectStorageRepository.loadProject(projectId)
      : ProjectStorageRepository.getCurrentProject();

    if (!project) throw new Error('Project not found');

    ProjectStorageRepository.setLatestProjectId(project.id);

    // Mirror the bridge setup that `switchDiagramTypeThunk` would do, so
    // imported / template-loaded projects whose active diagram is a User
    // or Object diagram show the correct palette on first render.
    const activeDiagram = getActiveDiagram(project, project.currentDiagramType);
    await setupBridgeForActiveDiagram(project, activeDiagram ?? null, project.currentDiagramType);

    return project;
  },
);

export const createProjectThunk = createAsyncThunk(
  'workspace/createProject',
  async ({
    name,
    description,
    owner,
    perspectives,
    preferredInterface,
    initialDiagramType,
  }: {
    name: string;
    description: string;
    owner: string;
    perspectives?: PerspectiveSettings;
    preferredInterface?: InterfaceMode;
    /** Diagram to open on (a preset's entry diagram); see `resolveInitialDiagramType`. */
    initialDiagramType?: SupportedDiagramType;
  }) => {
    let project!: BesserProject;
    ProjectStorageRepository.withoutNotify(() => {
      project = ProjectStorageRepository.createNewProject(
        name,
        description,
        owner,
        perspectives,
        preferredInterface,
        initialDiagramType,
      );
    });

    // Content-bleed-on-new-project: explicitly clear the singleton
    // `diagramBridge` cache (including its localStorage backup) before
    // priming it for the new project. Without this, the bridge keeps the
    // *previous* project's ClassDiagram data — which surfaces as stale
    // class options in ObjectDiagram/UserDiagram palettes and reference
    // lookups inside the brand-new project. We then mirror
    // `loadProjectThunk`'s setup call so a brand-new project's first
    // active diagram has the correct (here: empty) bridge state.
    try {
      const { diagramBridge } = await import('@besser/wme');
      diagramBridge.clearDiagramData();
    } catch {
      /* bridge not available */
    }
    const activeDiagram = getActiveDiagram(project, project.currentDiagramType);
    await setupBridgeForActiveDiagram(project, activeDiagram ?? null, project.currentDiagramType);

    return project;
  },
);

export const switchDiagramTypeThunk = createAsyncThunk(
  'workspace/switchDiagramType',
  async (
    /** `index`: the diagram of the type to open (default: its active one). */
    { diagramType, index }: { diagramType: UMLDiagramType | SupportedDiagramType; index?: number },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    // Only BPMN's two names differ ('BPMN' vs the editor's 'BPMNDiagram'), and
    // toSupportedDiagramType falls back to ClassDiagram for a name it does not know.
    const supportedType = (ALL_DIAGRAM_TYPES as readonly string[]).includes(diagramType)
      ? (diagramType as SupportedDiagramType)
      : toSupportedDiagramType(diagramType as UMLDiagramType);

    let diagram: ProjectDiagram | null = null;
    try {
      ProjectStorageRepository.withoutNotify(() => {
        diagram = ProjectStorageRepository.switchDiagramType(project.id, supportedType, index);
      });
      if (!diagram) throw new Error('Failed to switch diagram type');

      await setupBridgeForActiveDiagram(project, diagram, supportedType);
    } catch (error) {
      trackFailure('diagram_type_switch_failed', error, { to_type: supportedType });
      throw error;
    }

    // Every switch (sidebar, palette, assistant, perspective auto-switch) passes here.
    if (project.currentDiagramType !== supportedType) {
      track('diagram_type_switched', { from_type: project.currentDiagramType, to_type: supportedType });
    }
    return { diagram, diagramType: supportedType, index };
  },
);

export const switchDiagramIndexThunk = createAsyncThunk(
  'workspace/switchDiagramIndex',
  async (
    { diagramType, index }: { diagramType: SupportedDiagramType; index: number },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    let diagram: ProjectDiagram | null = null;
    ProjectStorageRepository.withoutNotify(() => {
      diagram = ProjectStorageRepository.switchDiagramIndex(project.id, diagramType, index);
    });
    if (!diagram) throw new Error('Failed to switch diagram index');

    return { diagram, diagramType, index };
  },
);

/**
 * Open the diagram at `index` of any diagram type, e.g. for the lineage "jump to source" links. Type and index change
 * in one step: the type's active diagram, shown on the way, would clear what belongs to the open one (the findings).
 */
export const openDiagramThunk = createAsyncThunk(
  'workspace/openDiagram',
  async ({ diagramType, index }: { diagramType: SupportedDiagramType; index: number }, { dispatch }) => {
    await dispatch(switchDiagramTypeThunk({ diagramType, index })).unwrap();
  },
);

export type DiagramModelUpdate = Partial<Pick<ProjectDiagram, 'model' | 'title' | 'description'>> & {
  /** Who made the change, for the project trace: the user on the canvas (default), the assistant, or a model
   *  generator (a template, an import, a derivation from another diagram). */
  traceSource?: DiagramChangeSource;
  /** The user undoes the assistant's last edit: its change marks are dropped with it. */
  undoesAssistantEdit?: boolean;
  /** The diagram an editor was built for, saved even when another one is active by now (default: the active one). */
  target?: DiagramTarget;
};

export type DiagramTarget = { projectId: string; diagramType: SupportedDiagramType; diagramId: string };

/** Whether two models are stored as the same one (a v3 model gets another id each time it is lifted). */
const isSameModel = (a: ProjectDiagram['model'], b: ProjectDiagram['model']): boolean =>
  JSON.stringify({ ...a, id: '' }) === JSON.stringify({ ...b, id: '' });

const modelOf = (project: BesserProject | null, target: DiagramTarget) =>
  project?.diagrams[target.diagramType].find((d) => d.id === target.diagramId)?.model;

/** Whether storage holds this model already, as when two tabs open a diagram and both measure its boxes. */
export const isStored = (model: ProjectDiagram['model'], target: DiagramTarget): boolean => {
  const stored = modelOf(ProjectStorageRepository.loadProject(target.projectId), target);
  return !!stored && isSameModel(stored, model);
};

/** Whether storage holds another model of a diagram than this tab: another tab saved it, and its event is still on the way. */
export const isSavedByOtherTab = (project: BesserProject | null, target: DiagramTarget): boolean => {
  if (project?.id !== target.projectId) return false;
  const stored = modelOf(ProjectStorageRepository.loadProject(project.id), target);
  return !!stored && !isSameModel(stored, modelOf(project, target));
};

export const updateDiagramModelThunk = createAsyncThunk(
  'workspace/updateDiagramModel',
  async (
    { traceSource = 'user', undoesAssistantEdit, target, ...updates }: DiagramModelUpdate,
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project, activeDiagramIndex } = state.workspace;
    if (!project) return null;
    // Saving makes a project the latest one, so an editor of a project that was left does not save.
    if (target && target.projectId !== project.id) return null;

    const diagramType = target?.diagramType ?? state.workspace.activeDiagramType;
    const current = target
      ? project.diagrams[diagramType].find((d) => d.id === target.diagramId)
      : getActiveDiagram(project, diagramType);
    if (!current) return null;
    // A diagram whose v3 model could not be migrated is read-only: never
    // overwrite the only copy of the user's data.
    if (updates.model !== undefined && isV3Format(current.model, { projectModel: true })) {
      throw new Error(i18n.t('editors.legacyDiagram.saveRefused', { title: current.title }));
    }
    let updatedUpdates = updates;
    // For AgentDiagram: when the editor fires a canvas model-change it only carries
    // canvas elements (no components). Preserve the existing model.components so
    // off-canvas components (intents, tools, RAGs …) are never wiped.
    if (diagramType === 'AgentDiagram' && isUMLModel(updates.model) && isUMLModel(current.model)) {
      const existingComponents = current.model.components;
      if (existingComponents && !updates.model.components) {
        updatedUpdates = { ...updates, model: { ...updates.model, components: existingComponents } };
      }
    }
    const updated: ProjectDiagram = {
      ...current,
      ...updatedUpdates,
      lastUpdate: new Date().toISOString(),
    };

    let success = false;
    ProjectStorageRepository.withoutNotify(() => {
      success = target
        ? ProjectStorageRepository.updateDiagramById(project.id, diagramType, updated)
        : ProjectStorageRepository.updateDiagram(project.id, diagramType, updated, activeDiagramIndex);
    });
    // Another browser tab deleted the target.
    if (!success && target) return null;
    if (!success) throw new Error('Failed to update diagram');
    // Every diagram type is recorded, except the user's GUI edits, which the GUI editor records from its own saves
    // (an assistant's or a generator's GUI written here is compared with the same baseline, so none is recorded twice).
    if (updates.model && !(diagramType === 'GUINoCodeDiagram' && traceSource === 'user')) {
      recordDiagramUpdate(project, diagramType, updated, current.model, updated.model, traceSource);
    }
    if (updates.title !== undefined) recordDiagramRenamed(project, current.id, current.title, updates.title);
    // What the assistant changed is marked on the canvas until the user clears the marks (view only).
    if (updates.model && traceSource === 'assistant') recordAgentIteration(project.id, current.id, current.model, updated.model);
    if (undoesAssistantEdit) dropLatestAgentIteration(project.id, current.id);
    return updated;
  },
);

/**
 * Write the component diagram of an imported database into the project's first Component diagram, merged by id
 * with what is there (see `mergeComponentDiagram`). Storage only: the caller puts the result in the store.
 */
function saveImportedComponentDiagram(project: BesserProject, incoming: Record<string, unknown>): ProjectDiagram | undefined {
  const current = project.diagrams.ComponentDiagram?.[0];
  if (!current) return undefined;
  const model = mergeComponentDiagram(current.model as unknown as Record<string, unknown>, incoming);
  const updated: ProjectDiagram = { ...current, model: model as unknown as ProjectDiagram['model'], lastUpdate: new Date().toISOString() };
  let saved = false;
  ProjectStorageRepository.withoutNotify(() => {
    saved = ProjectStorageRepository.updateDiagram(project.id, 'ComponentDiagram', updated, 0);
  });
  if (!saved) {
    console.warn('The component diagram of the imported database could not be saved.');
    return undefined;
  }
  return updated;
}

/** The title of the Component diagram that holds View A, how BESSER processes the imported source. */
export const PIPELINE_DIAGRAM_TITLE = 'Pipeline view';

/**
 * Write the pipeline diagram (View A) of an imported database into the project's Component diagram titled
 * `PIPELINE_DIAGRAM_TITLE`, creating it next to the application view (the first one) when absent. The diagram the
 * user has open stays open. Storage only: the caller puts the result in the store.
 */
function saveImportedPipelineDiagram(project: BesserProject, incoming: Record<string, unknown>): { diagram: ProjectDiagram; index: number } | undefined {
  let index = (project.diagrams.ComponentDiagram ?? []).findIndex((diagram) => diagram.title === PIPELINE_DIAGRAM_TITLE);
  let current: ProjectDiagram | undefined = index >= 0 ? project.diagrams.ComponentDiagram[index] : undefined;
  let saved = false;
  ProjectStorageRepository.withoutNotify(() => {
    if (!current) {
      const added = ProjectStorageRepository.addDiagram(project.id, 'ComponentDiagram', PIPELINE_DIAGRAM_TITLE);
      if (!added) return;
      ({ index, diagram: current } = added);
      const stored = ProjectStorageRepository.loadProject(project.id);
      if (stored) {
        stored.currentDiagramIndices.ComponentDiagram = project.currentDiagramIndices.ComponentDiagram ?? 0;
        ProjectStorageRepository.saveProject(stored);
      }
    }
    const model = refreshPipelineDiagram(current.model as unknown as Record<string, unknown>, incoming);
    current = { ...current, model: model as unknown as ProjectDiagram['model'], lastUpdate: new Date().toISOString() };
    saved = ProjectStorageRepository.updateDiagram(project.id, 'ComponentDiagram', current, index);
  });
  if (!saved || !current) {
    console.warn('The pipeline diagram of the imported database could not be saved.');
    return undefined;
  }
  return { diagram: current, index };
}

/** Put a saved pipeline diagram in the store's project, at its index. */
function placePipelineDiagram(project: BesserProject, saved: { diagram: ProjectDiagram; index: number }) {
  project.diagrams.ComponentDiagram[saved.index] = saved.diagram;
}

/**
 * Keep the report of the database import that created the open project (view-only, no revision bump). With the
 * import's `trace` (the recovery: database item -> model element), the project records its trace from now on and
 * starts with that one, as when a project file with a trace is imported.
 */
export const setSourceImportThunk = createAsyncThunk(
  'workspace/setSourceImport',
  async ({ report, trace, components, pipeline }: { report: SourceImportReport; trace?: unknown; components?: Record<string, unknown>; pipeline?: Record<string, unknown> }, { getState }) => {
    const { project } = (getState() as { workspace: WorkspaceState }).workspace;
    if (!project) throw new Error('No active project');
    const settings = trace ? { ...project.settings, traceabilityEnabled: true } : project.settings;
    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.saveProject({ ...project, settings, sourceImport: report });
    });
    if (trace) {
      const diagram = getActiveDiagram(project, 'ClassDiagram');
      const anchored = diagram ? anchorRecoveryToDiagram(trace, diagram.id) : trace;
      recordGenerationTrace(project.id, { ...(anchored as object), projectId: project.id });
    }
    const componentDiagram = components ? saveImportedComponentDiagram(project, components) : undefined;
    const pipelineDiagram = pipeline ? saveImportedPipelineDiagram(project, pipeline) : undefined;
    return { report, traceabilityEnabled: trace ? true : undefined, componentDiagram, pipelineDiagram };
  },
);

/**
 * After a generator ran on an imported project: ask the backend for the application view (View B) with every generator
 * that has run, and merge it by id into the project's first Component diagram. Nothing happens for a project that was
 * not imported, or for a generator that does not read the class diagram. Returns the comparison with the plan of
 * View A (planned outputs that did not run, generators that ran unplanned). A null generator forgets every earlier
 * run: the view is the imported database alone.
 */
export const refreshApplicationViewThunk = createAsyncThunk(
  'workspace/refreshApplicationView',
  async ({ generator }: { generator: string | null }, { getState }) => {
    const { project } = (getState() as { workspace: WorkspaceState }).workspace;
    const request = project ? applicationViewRequest(project, generator, PIPELINE_DIAGRAM_TITLE) : undefined;
    if (!project?.sourceImport || !request) return undefined;
    const response = await applicationView(request);
    const componentDiagram = saveImportedComponentDiagram(project, response.componentDiagram);
    const report = { ...project.sourceImport, generatedWith: request.generated };
    ProjectStorageRepository.withoutNotify(() => {
      const saved = ProjectStorageRepository.loadProject(project.id);
      if (saved) ProjectStorageRepository.saveProject({ ...saved, sourceImport: report });
    });
    return { report, componentDiagram, comparison: response.comparison ?? undefined };
  },
);

/**
 * Apply a re-sync: the merged class diagram replaces the project's (the component diagrams of the source are merged by
 * id), and the import report moves to the new read
 * (`report.baseDiagram` is the source as just read, never the user's merged diagram). With the read's `trace`, it is
 * merged into the project's trace when recording is on.
 */
export const applyResyncThunk = createAsyncThunk(
  'workspace/applyResync',
  async (
    { merged, report, trace, components, pipeline }: { merged: Record<string, unknown>; report: SourceImportReport; trace?: unknown; components?: Record<string, unknown>; pipeline?: Record<string, unknown> },
    { getState },
  ) => {
    const { project } = (getState() as { workspace: WorkspaceState }).workspace;
    if (!project) throw new Error('No active project');
    const current = getActiveDiagram(project, 'ClassDiagram');
    if (!current) throw new Error('The project has no class diagram');
    const index = project.currentDiagramIndices.ClassDiagram ?? 0;
    const updated: ProjectDiagram = { ...current, model: merged as unknown as ProjectDiagram['model'], lastUpdate: new Date().toISOString() };
    let success = false;
    ProjectStorageRepository.withoutNotify(() => {
      success = ProjectStorageRepository.updateDiagram(project.id, 'ClassDiagram', updated, index);
      const saved = ProjectStorageRepository.loadProject(project.id);
      if (success && saved) ProjectStorageRepository.saveProject({ ...saved, sourceImport: report });
    });
    if (!success) throw new Error('Failed to update diagram');
    recordDiagramUpdate(project, 'ClassDiagram', updated, current.model, updated.model, { generator: MODEL_GENERATORS.dbResync });
    if (trace && project.settings.traceabilityEnabled) {
      recordGenerationTrace(project.id, { ...(anchorRecoveryToDiagram(trace, current.id) as object), projectId: project.id });
    }
    const componentDiagram = components ? saveImportedComponentDiagram(project, components) : undefined;
    const pipelineDiagram = pipeline ? saveImportedPipelineDiagram(project, pipeline) : undefined;
    return { diagram: updated, index, report, componentDiagram, pipelineDiagram };
  },
);

/** Turn trace recording on or off for the open project (view-only, no revision bump). */
export const setTraceabilityEnabledThunk = createAsyncThunk(
  'workspace/setTraceabilityEnabled',
  async (enabled: boolean, { getState }) => {
    const { project } = (getState() as { workspace: WorkspaceState }).workspace;
    if (!project) throw new Error('No active project');
    const updatedProject: BesserProject = {
      ...project,
      settings: { ...project.settings, traceabilityEnabled: enabled },
    };
    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.saveProject(updatedProject);
    });
    return enabled;
  },
);

/** Turn architecture planning by Spec-Driven runs on or off for the open project (no revision bump). */
export const setPlanArchitectureThunk = createAsyncThunk(
  'workspace/setPlanArchitecture',
  async (enabled: boolean, { getState }) => {
    const { project } = (getState() as { workspace: WorkspaceState }).workspace;
    if (!project) throw new Error('No active project');
    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.saveProject({ ...project, settings: { ...project.settings, planArchitecture: enabled } });
    });
    return enabled;
  },
);

/** Keep what the user chose for a generator with the open project (no revision bump); nothing chosen removes the entry. */
export const setGeneratorOptionsThunk = createAsyncThunk(
  'workspace/setGeneratorOptions',
  async ({ generator, options }: { generator: string; options: Record<string, unknown> }, { getState }) => {
    const { project } = (getState() as { workspace: WorkspaceState }).workspace;
    if (!project) throw new Error('No active project');
    // The stored project: the page editor saves there before the state follows
    const stored = ProjectStorageRepository.loadProject(project.id) ?? project;
    const { [generator]: _previous, ...others } = stored.settings.generatorOptions ?? {};
    const generatorOptions = Object.keys(options).length > 0 ? { ...others, [generator]: options } : others;
    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.saveProject({ ...stored, settings: { ...stored.settings, generatorOptions } });
    });
    return generatorOptions;
  },
);

export const updateQuantumDiagramThunk = createAsyncThunk(
  'workspace/updateQuantumDiagram',
  async (
    { model, traceSource = 'user' }: { model: QuantumCircuitData; traceSource?: DiagramChangeSource },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    const qIndex = project.currentDiagramIndices.QuantumCircuitDiagram ?? 0;
    const quantumDiagrams = project.diagrams.QuantumCircuitDiagram;
    const safeIndex = qIndex < quantumDiagrams.length ? qIndex : 0;
    const current = quantumDiagrams[safeIndex];
    if (!current) throw new Error('No quantum diagram found');
    const updated: ProjectDiagram = {
      ...current,
      model,
      lastUpdate: new Date().toISOString(),
    };

    let success = false;
    ProjectStorageRepository.withoutNotify(() => {
      success = ProjectStorageRepository.updateDiagram(
        project.id,
        'QuantumCircuitDiagram',
        updated,
        safeIndex,
      );
    });
    if (!success) throw new Error('Failed to update quantum diagram');
    recordDiagramUpdate(project, 'QuantumCircuitDiagram', updated, current.model, model, traceSource);
    return updated;
  },
);

/**
 * Lightweight sync: re-reads the project from storage into Redux
 * WITHOUT bumping editorRevision (no editor reinit).
 * Use after direct ProjectStorageRepository writes from editors
 * (GrapesJS, Quantum, Agent) that bypass Redux thunks.
 *
 * ## bumpEditorRevision contract
 *
 * This thunk DOES NOT bump `editorRevision`, by design. It exists for
 * "metadata-only" project refreshes where the active editor's bound
 * model has not changed (e.g. another diagram was renamed, an agent
 * config was updated, perspective settings changed). Bumping the
 * revision would tear down and recreate the BesserEditor, dropping
 * unsaved edits and clearing undo history — neither of which is the
 * intended side-effect of a "refresh metadata" call.
 *
 * If the caller's mutation DOES alter the body of the currently-
 * active diagram's model (e.g. retrofitting nodes onto the live tab),
 * the caller MUST dispatch `bumpEditorRevision()` AFTER this thunk's
 * fulfilled action resolves. In development a warning is logged when the
 * active diagram's model content changed and no bump followed by the next
 * task, so the contract violation is surfaced instead of producing a
 * silently stale canvas.
 *
 * Callers known to correctly pair a bump:
 *   - AgentConfigurationPanel: bumps after applying agent profiles
 *   - GraphicalUIEditor template injection: bumps after notifyChange
 *
 * Callers that intentionally do NOT bump (active model unchanged):
 *   - PerspectiveSettingsDialog
 *   - GitHubSidebar after pulling project metadata
 */
export const refreshProjectStateThunk = createAsyncThunk(
  'workspace/refreshProjectState',
  async (_: void, { getState }) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) return null;
    const activeType = state.workspace.activeDiagramType;
    const activeIndex = state.workspace.activeDiagramIndex;
    const loaded = ProjectStorageRepository.loadProject(project.id);
    if (import.meta.env?.DEV && loaded) {
      warnOnUnbumpedActiveModelChange(state.workspace, loaded, getState as () => { workspace: WorkspaceState });
    }
    return {
      project: loaded,
      activeType,
      activeIndex,
    };
  },
);

/**
 * Development-only check of the bumpEditorRevision contract above: warns when
 * the refresh rewrote the body of the diagram the editor shows and nothing
 * bumped the revision by the next task. A freshly loaded project always has
 * new object identities, so models are compared by content; a refresh that
 * also changes which diagram is active (the Define-agent flow) is not one.
 */
const warnOnUnbumpedActiveModelChange = (
  before: WorkspaceState,
  loaded: BesserProject,
  getState: () => { workspace: WorkspaceState },
): void => {
  const previous = before.activeDiagram;
  const next = getActiveDiagram(loaded, loaded.currentDiagramType ?? before.activeDiagramType);
  if (!previous || !next || previous.id !== next.id) return;
  if (JSON.stringify(previous.model) === JSON.stringify(next.model)) return;
  const revision = before.editorRevision;
  setTimeout(() => {
    if (getState().workspace.editorRevision !== revision) return;
    // eslint-disable-next-line no-console
    console.warn(
      '[refreshProjectStateThunk] Active diagram model body changed but editorRevision was not bumped. ' +
        "Callers that mutate the active diagram's model must dispatch bumpEditorRevision() " +
        'after the refresh resolves; otherwise the canvas will keep rendering the stale model. ' +
        'See refreshProjectStateThunk JSDoc.',
    );
  }, 0);
};

/**
 * Toggle a single modeling perspective (e.g. ClassDiagram, GUINoCodeDiagram)
 * on or off for the active project.
 *
 * Behavior:
 *  - Last-enabled guard: refuses to disable the only remaining enabled
 *    perspective (the workspace would have nothing to show).
 *  - Active-hidden auto-switch: if the toggled-off perspective is the
 *    `currentDiagramType`, dispatches `switchDiagramTypeThunk` to the first
 *    perspective still enabled (in `ALL_DIAGRAM_TYPES` order) so the editor
 *    lands on a working canvas.
 *  - Persists the updated project via `ProjectStorageRepository` inside
 *    `withoutNotify` to avoid the storage-listener loop.
 */
export const setPerspectiveEnabledThunk = createAsyncThunk(
  'workspace/setPerspectiveEnabled',
  async (
    { type, enabled }: { type: SupportedDiagramType; enabled: boolean },
    { getState, dispatch },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    const current = defaultPerspectivesAllEnabled(project.settings?.perspectives);
    if (current[type] === enabled) {
      return { type, enabled, perspectives: current, autoSwitchTo: null as SupportedDiagramType | null };
    }

    if (!enabled) {
      const enabledCount = ALL_DIAGRAM_TYPES.filter((t) => current[t] !== false).length;
      if (enabledCount <= 1) {
        throw new Error('At least one perspective must be enabled');
      }
    }

    const next: PerspectiveSettings = { ...current, [type]: enabled };

    const updatedProject: BesserProject = {
      ...project,
      settings: {
        ...project.settings,
        perspectives: next,
      },
    };

    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.saveProject(updatedProject);
    });

    let autoSwitchTo: SupportedDiagramType | null = null;
    if (!enabled && project.currentDiagramType === type) {
      autoSwitchTo = ALL_DIAGRAM_TYPES.find((t) => next[t] !== false) ?? null;
    }

    if (autoSwitchTo) {
      void dispatch(switchDiagramTypeThunk({ diagramType: autoSwitchTo }));
    }

    return { type, enabled, perspectives: next, autoSwitchTo };
  },
);

/**
 * Apply a perspective preset: replaces the per-diagram visibility map with
 * exactly the diagrams in `diagrams`. Same guards as `setPerspectiveEnabledThunk`
 * (must keep ≥1 enabled, auto-switch the active editor if it would be hidden).
 */
export const applyPerspectivePresetThunk = createAsyncThunk(
  'workspace/applyPerspectivePreset',
  async (
    { diagrams }: { diagrams: SupportedDiagramType[] },
    { getState, dispatch },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    if (diagrams.length === 0) {
      throw new Error('At least one perspective must be enabled');
    }

    const allowed = new Set(diagrams);
    const next = {} as PerspectiveSettings;
    for (const t of ALL_DIAGRAM_TYPES) {
      next[t] = allowed.has(t);
    }

    const updatedProject: BesserProject = {
      ...project,
      settings: {
        ...project.settings,
        perspectives: next,
      },
    };

    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.saveProject(updatedProject);
    });

    let autoSwitchTo: SupportedDiagramType | null = null;
    if (next[project.currentDiagramType] === false) {
      autoSwitchTo = ALL_DIAGRAM_TYPES.find((t) => next[t] === true) ?? null;
    }

    if (autoSwitchTo) {
      void dispatch(switchDiagramTypeThunk({ diagramType: autoSwitchTo }));
    }

    return { perspectives: next, autoSwitchTo };
  },
);

export const updateDiagramReferencesThunk = createAsyncThunk(
  'workspace/updateDiagramReferences',
  async (
    { diagramType, diagramIndex, references }: {
      diagramType: SupportedDiagramType;
      diagramIndex: number;
      references: Partial<Record<SupportedDiagramType, string>>;
    },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    // Suppress notifyChange — the thunk's fulfilled reducer already updates
    // Redux state, so a redundant syncProjectFromStorage would be a no-op at
    // best and a race-condition source at worst.
    let success = false;
    ProjectStorageRepository.withoutNotify(() => {
      success = ProjectStorageRepository.updateDiagramReferences(
        project.id, diagramType, diagramIndex, references,
      );
    });
    if (!success) throw new Error('Failed to update diagram references');

    return { diagramType, diagramIndex, references };
  },
);

export const addDiagramThunk = createAsyncThunk(
  'workspace/addDiagram',
  async (
    {
      diagramType,
      title,
      derivedFrom,
      traceSource = 'user',
    }: {
      diagramType: SupportedDiagramType;
      title?: string;
      /** Lineage metadata set by inter-diagram derivation hooks. */
      derivedFrom?: DiagramLineage;
      /** Who added the diagram, for the project trace (the user by default). */
      traceSource?: DiagramChangeSource;
    },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    // The only blocking failure from addDiagram is the hard project limit —
    // title collisions are resolved in-place by auto-suffixing ("Agent",
    // "Agent 2", ...). Check the limit up-front so we can give a specific
    // error instead of the generic null-handling below.
    const existing = project.diagrams[diagramType] ?? [];
    if (existing.length >= MAX_DIAGRAMS_PER_TYPE) {
      throw new Error(
        `Cannot add more ${diagramType}s: project limit of ${MAX_DIAGRAMS_PER_TYPE} reached.`,
      );
    }

    let result: { index: number; diagram: ProjectDiagram } | null = null;
    ProjectStorageRepository.withoutNotify(() => {
      result = ProjectStorageRepository.addDiagram(project.id, diagramType, title, derivedFrom);
    });
    if (!result) throw new Error('Failed to add diagram');

    const { index: newIndex, diagram } = result as { index: number; diagram: ProjectDiagram };
    recordDiagramCreated(project, diagramType, diagram, traceSource);
    return { diagramType, index: newIndex, diagram };
  },
);

/**
 * Combined add + switch in a single thunk.
 *
 * Background: the Assistant's "new tab" flow used to dispatch three
 * separate actions — `addDiagramThunk` (bumps editorRevision once),
 * `switchDiagramIndexThunk` (bumps a second time), and a manual
 * `bumpEditorRevision` after writing the model. Each bump destroys and
 * recreates the BesserEditor, so the editor was reinitialized three
 * times for a single user-visible operation. This thunk performs both
 * the create and the switch in storage, then emits a SINGLE
 * `editorRevision` bump via its fulfilled reducer.
 *
 * Use this whenever a caller wants to create a diagram and immediately
 * focus it — which is virtually every add-diagram path except the
 * tabs strip's `+` button (which is fine as-is because it doesn't
 * follow-up with a model write).
 */
export const addAndSwitchDiagramThunk = createAsyncThunk(
  'workspace/addAndSwitchDiagram',
  async (
    { diagramType, title, initialModel, traceSource = 'user' }: {
      diagramType: SupportedDiagramType;
      title?: string;
      /** Who added the diagram and its initial model, for the project trace (the user by default). */
      traceSource?: DiagramChangeSource;
      /** Optional initial model to seed the new diagram with. When
       * provided, the model is written to storage BEFORE the single
       * editorRevision bump in the fulfilled reducer, so the editor
       * sets up exactly once with the seeded model. */
      initialModel?: ProjectDiagram['model'];
    },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    const existing = project.diagrams[diagramType] ?? [];
    if (existing.length >= MAX_DIAGRAMS_PER_TYPE) {
      throw new Error(
        `Cannot add more ${diagramType}s: project limit of ${MAX_DIAGRAMS_PER_TYPE} reached.`,
      );
    }

    let result: { index: number; diagram: ProjectDiagram } | null = null;
    let created: ProjectDiagram | undefined;
    ProjectStorageRepository.withoutNotify(() => {
      result = ProjectStorageRepository.addDiagram(project.id, diagramType, title);
      if (result) {
        created = result.diagram;
        // A tab of another type also switches the active type, or the editor
        // remounts as the old type and saves into its tab.
        ProjectStorageRepository.switchDiagramType(project.id, diagramType);
        ProjectStorageRepository.switchDiagramIndex(project.id, diagramType, result.index);
        if (initialModel) {
          // Overwrite the just-created empty model with the caller-
          // provided one, BEFORE we return so the reducer reads the
          // seeded diagram out of storage and the editor sees it on
          // its first (and only) setup pass.
          const seeded: ProjectDiagram = {
            ...result.diagram,
            model: initialModel,
            lastUpdate: new Date().toISOString(),
          };
          ProjectStorageRepository.updateDiagram(
            project.id,
            diagramType,
            seeded,
            result.index,
          );
          result = { index: result.index, diagram: seeded };
        }
      }
    });
    if (!result) throw new Error('Failed to add diagram');

    const { index: newIndex, diagram } = result as { index: number; diagram: ProjectDiagram };
    if (created) {
      recordDiagramCreated(project, diagramType, created, traceSource);
      if (initialModel) {
        recordDiagramUpdate(project, diagramType, diagram, created.model, initialModel, traceSource);
        if (traceSource === 'assistant') recordAgentIteration(project.id, diagram.id, created.model, initialModel);
      }
    }
    if (diagramType !== state.workspace.activeDiagramType) {
      await setupBridgeForActiveDiagram(project, diagram, diagramType);
    }
    return { diagramType, index: newIndex, diagram };
  },
);

/**
 * Write an `ElementLineageMap` sidecar for a derived diagram.
 * Called by inter-diagram derivation hooks after the derived
 * diagram is added and its model is stamped.
 */
export const setElementLineageThunk = createAsyncThunk(
  'workspace/setElementLineage',
  async (
    {
      derivedDiagramId,
      mapping,
      generator,
      sourceDiagramId,
    }: {
      derivedDiagramId: string;
      mapping: ElementLineageMap;
      /** The diagram the mapping's source elements are in, when the derived diagram has no `derivedFrom`. */
      sourceDiagramId?: string;
      /** The model generator that derived the diagram (`MODEL_GENERATORS`), recorded in the project trace. */
      generator?: string;
    },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    let saved: BesserProject | null = null;
    ProjectStorageRepository.withoutNotify(() => {
      const p = ProjectStorageRepository.loadProject(project.id);
      if (!p) return;
      p.elementLineage = { ...(p.elementLineage ?? {}), [derivedDiagramId]: mapping };
      ProjectStorageRepository.saveProject(p);
      saved = p;
    });
    // The lineage is also the trace's: each derived element is linked from its source element.
    const savedProject = saved as BesserProject | null;
    if (savedProject && generator) recordElementLineage(savedProject, derivedDiagramId, mapping, generator, sourceDiagramId);

    return { derivedDiagramId, mapping };
  },
);

export const removeDiagramThunk = createAsyncThunk(
  'workspace/removeDiagram',
  async (
    { diagramType, index }: { diagramType: SupportedDiagramType; index: number },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    const removed = project.diagrams[diagramType]?.[index];
    let success = false;
    let updatedProject: BesserProject | null = null;
    ProjectStorageRepository.withoutNotify(() => {
      success = ProjectStorageRepository.removeDiagram(project.id, diagramType, index);
      if (success) {
        updatedProject = ProjectStorageRepository.loadProject(project.id);
      }
    });
    if (!success) throw new Error('Cannot remove diagram');
    if (!updatedProject) throw new Error('Failed to reload project after removal');
    if (removed) recordDiagramDeleted(project, removed.id, removed.title);
    return { project: updatedProject as BesserProject, diagramType };
  },
);

export const renameDiagramThunk = createAsyncThunk(
  'workspace/renameDiagram',
  async (
    { diagramType, index, newTitle }: { diagramType: SupportedDiagramType; index: number; newTitle: string },
    { getState },
  ) => {
    const state = getState() as { workspace: WorkspaceState };
    const { project } = state.workspace;
    if (!project) throw new Error('No active project');

    const diagrams = project.diagrams[diagramType];
    if (index < 0 || index >= diagrams.length) throw new Error('Invalid diagram index');

    // Short-circuit no-op renames — avoid writing to storage for an identity change.
    if (newTitle.trim() === diagrams[index].title.trim()) {
      return { diagramType, index, diagram: diagrams[index] };
    }

    // AgentDiagram titles must be unique: downstream code (GUI ``agent-name``
    // bindings, generator output layout, render.yaml service names) identifies
    // agents by name, so duplicates silently overwrite each other.
    if (diagramType === 'AgentDiagram') {
      const trimmed = newTitle.trim();
      const collision = diagrams.some(
        (d, i) => i !== index && d.title.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      if (collision) {
        throw new Error(`An agent named "${trimmed}" already exists in this project.`);
      }
    }

    const updated = { ...diagrams[index], title: newTitle };
    ProjectStorageRepository.withoutNotify(() => {
      ProjectStorageRepository.updateDiagram(project.id, diagramType, updated, index);
    });
    recordDiagramRenamed(project, updated.id, diagrams[index].title, newTitle);
    return { diagramType, index, diagram: updated };
  },
);

// ── Slice ──────────────────────────────────────────────────────────────

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState: buildInitialState(),
  reducers: {
    diagramChangedInOtherTab(state) {
      state.otherTabRevision += 1;
    },
    bumpEditorRevision(state) {
      state.editorRevision += 1;
    },
    /** Who added what, after a save: the model and the editor stay as they are. */
    setProjectAttribution(
      state,
      action: PayloadAction<{ projectId: string; attribution: NonNullable<BesserProject['attribution']> }>,
    ) {
      if (state.project?.id === action.payload.projectId) state.project.attribution = action.payload.attribution;
    },
    /** The assistant conversation kept with the project (BESSER#745). */
    setProjectConversation(
      state,
      action: PayloadAction<{ projectId: string; conversation: ProjectConversation | undefined }>,
    ) {
      const { projectId, conversation } = action.payload;
      if (state.project?.id !== projectId) return;
      if (conversation) state.project.assistantConversation = conversation;
      else delete state.project.assistantConversation;
      ProjectStorageRepository.withoutNotify(() => {
        ProjectStorageRepository.saveProject(state.project!);
      });
    },
    /** A usage report of an assistant turn: added to this copy's running total (`previous`: the turn's earlier report). */
    recordAssistantTurnUsage(
      state,
      action: PayloadAction<{ projectId: string; previous?: AssistantTurnUsage; usage: AssistantTurnUsage; at: string }>,
    ) {
      const { projectId, previous, usage, at } = action.payload;
      if (state.project?.id !== projectId) return;
      const totals = state.project.assistantUsage;
      state.project.assistantUsage = { ...totals, [projectId]: addTurnUsage(totals?.[projectId], previous, usage, at) };
      ProjectStorageRepository.withoutNotify(() => {
        ProjectStorageRepository.saveProject(state.project!);
      });
    },
    /** Whether the assistant conversation is saved in the project's GitHub repo (`settings.publishAssistantConversation`). */
    setPublishAssistantConversation(state, action: PayloadAction<{ projectId: string; publish: boolean }>) {
      const { projectId, publish } = action.payload;
      if (state.project?.id !== projectId) return;
      state.project.settings = { ...state.project.settings, publishAssistantConversation: publish };
      ProjectStorageRepository.withoutNotify(() => {
        ProjectStorageRepository.saveProject(state.project!);
      });
    },
    clearError(state) {
      state.error = null;
    },
    updateProjectInfo(
      state,
      action: PayloadAction<Partial<Pick<BesserProject, 'name' | 'description' | 'owner'>>>,
    ) {
      if (state.project) {
        Object.assign(state.project, action.payload);
        // Suppress change notification — Redux is already up-to-date
        ProjectStorageRepository.withoutNotify(() => {
          ProjectStorageRepository.saveProject(state.project!);
        });
      }
    },
    changeEditorMode(state, action: PayloadAction<BesserMode>) {
      state.editorOptions.mode = action.payload;
    },
    changeReadonlyMode(state, action: PayloadAction<boolean>) {
      state.editorOptions.readonly = action.payload;
    },
    /**
     * Sync Redux state from an externally-provided project snapshot
     * (e.g. after a direct localStorage write by the GUI/Quantum editor).
     *
     * This bumps editorRevision only when another diagram became the active one
     * (another browser tab switched to it or deleted the shown one), and does NOT
     * write back to localStorage — avoiding infinite sync loops.
     */
    syncProjectFromStorage(state, action: PayloadAction<BesserProject>) {
      const p = action.payload;
      const shownId = state.activeDiagram?.id;
      state.project = p;

      // Sync activeDiagramType if storage has a different value
      if (p.currentDiagramType && p.currentDiagramType !== state.activeDiagramType) {
        state.activeDiagramType = p.currentDiagramType;
        state.editorOptions = deriveEditorOptions(state.editorOptions, p.currentDiagramType);
      }

      // Sync activeDiagramIndex if storage has a different value for the active type
      const storedIndex = p.currentDiagramIndices?.[state.activeDiagramType];
      if (storedIndex !== undefined && storedIndex !== state.activeDiagramIndex) {
        state.activeDiagramIndex = storedIndex;
      }

      state.activeDiagram = getActiveDiagram(p, state.activeDiagramType) ?? state.activeDiagram;
      if (state.activeDiagram?.id !== shownId) state.editorRevision += 1;
    },
  },
  extraReducers: (builder) => {
    builder
      // ── Load project ──────────────────────────────────────────
      .addCase(loadProjectThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loadProjectThunk.fulfilled, (state, action) => {
        const p = action.payload;
        state.loading = false;
        state.project = p;
        state.activeDiagramType = p.currentDiagramType;
        state.activeDiagramIndex = p.currentDiagramIndices[p.currentDiagramType] ?? 0;
        state.activeDiagram = getActiveDiagram(p, p.currentDiagramType) ?? null;
        state.editorOptions = deriveEditorOptions(state.editorOptions, p.currentDiagramType);
        state.editorRevision += 1;
      })
      .addCase(loadProjectThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || 'Failed to load project';
      })

      // ── Create project ────────────────────────────────────────
      .addCase(createProjectThunk.fulfilled, (state, action) => {
        const p = action.payload;
        state.project = p;
        state.activeDiagramType = p.currentDiagramType;
        state.activeDiagramIndex = 0;
        state.activeDiagram = getActiveDiagram(p, p.currentDiagramType) ?? null;
        state.editorOptions = deriveEditorOptions(state.editorOptions, p.currentDiagramType);
        state.editorRevision += 1;
      })
      .addCase(createProjectThunk.rejected, (state, action) => {
        console.error('createProjectThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to create project';
      })

      // ── Switch diagram type ───────────────────────────────────
      .addCase(switchDiagramTypeThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(switchDiagramTypeThunk.fulfilled, (state, action) => {
        state.loading = false;
        const { diagram, diagramType, index } = action.payload;
        if (state.project && index !== undefined) state.project.currentDiagramIndices[diagramType] = index;
        state.activeDiagram = diagram;
        state.activeDiagramType = diagramType;
        state.activeDiagramIndex = state.project?.currentDiagramIndices[diagramType] ?? 0;
        state.editorOptions = deriveEditorOptions(state.editorOptions, diagramType);
        state.editorRevision += 1;
        if (state.project) state.project.currentDiagramType = diagramType;
      })
      .addCase(switchDiagramTypeThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || 'Failed to switch diagram type';
      })

      // ── Switch diagram index ──────────────────────────────────
      .addCase(switchDiagramIndexThunk.fulfilled, (state, action) => {
        const { diagram, diagramType, index } = action.payload;
        state.activeDiagram = diagram;
        state.activeDiagramIndex = index;
        state.editorRevision += 1;
        if (state.project) {
          state.project.currentDiagramIndices[diagramType] = index;
        }
      })
      .addCase(switchDiagramIndexThunk.rejected, (state, action) => {
        console.error('switchDiagramIndexThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to switch diagram index';
      })

      // ── Update diagram model (no revision bump) ───────────────
      .addCase(updateDiagramModelThunk.fulfilled, (state, action) => {
        const updated = action.payload;
        if (!updated) return;
        const { target } = action.meta.arg;
        if (target) {
          const diagrams = state.project?.id === target.projectId ? state.project.diagrams[target.diagramType] : [];
          const index = diagrams.findIndex((d) => d.id === target.diagramId);
          if (index >= 0) diagrams[index] = updated;
          if (state.activeDiagram?.id === target.diagramId) state.activeDiagram = updated;
          return;
        }
        state.activeDiagram = updated;
        if (state.project) {
          state.project.diagrams[state.activeDiagramType][state.activeDiagramIndex] = updated;
        }
      })
      .addCase(updateDiagramModelThunk.rejected, (state, action) => {
        state.error = action.error.message || 'Failed to update diagram';
      })

      // ── Update quantum diagram ────────────────────────────────
      .addCase(updateQuantumDiagramThunk.fulfilled, (state, action) => {
        if (state.project) {
          const qIndex = state.project.currentDiagramIndices.QuantumCircuitDiagram ?? 0;
          state.project.diagrams.QuantumCircuitDiagram[qIndex] = action.payload;
        }
        if (state.activeDiagramType === 'QuantumCircuitDiagram') {
          state.activeDiagram = action.payload;
        }
      })
      .addCase(updateQuantumDiagramThunk.rejected, (state, action) => {
        console.error('updateQuantumDiagramThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to update quantum diagram';
      })

      // ── Add diagram ───────────────────────────────────────────
      .addCase(addDiagramThunk.fulfilled, (state, action) => {
        const { diagramType, index, diagram } = action.payload;
        if (state.project) {
          // Reload project from storage to stay in sync (storage already added the diagram)
          const freshProject = ProjectStorageRepository.loadProject(state.project.id);
          if (freshProject) {
            state.project = freshProject;
          } else {
            console.warn('[workspaceSlice] addDiagramThunk: storage reload failed, falling back to manual push');
            state.project.diagrams[diagramType].push(diagram);
          }
          state.project.currentDiagramIndices[diagramType] = index;
        }
        state.activeDiagram = diagram;
        state.activeDiagramIndex = index;
        state.editorRevision += 1;
      })
      .addCase(addDiagramThunk.rejected, (state, action) => {
        console.error('addDiagramThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to add diagram';
      })

      // ── Add + switch diagram (single editor reinit) ──────────
      .addCase(addAndSwitchDiagramThunk.fulfilled, (state, action) => {
        const { diagramType, index, diagram } = action.payload;
        if (state.project) {
          const freshProject = ProjectStorageRepository.loadProject(state.project.id);
          if (freshProject) {
            state.project = freshProject;
          } else {
            console.warn('[workspaceSlice] addAndSwitchDiagramThunk: storage reload failed, falling back to manual push');
            state.project.diagrams[diagramType].push(diagram);
          }
          state.project.currentDiagramIndices[diagramType] = index;
          state.project.currentDiagramType = diagramType;
        }
        if (state.activeDiagramType !== diagramType) {
          state.activeDiagramType = diagramType;
          state.editorOptions = deriveEditorOptions(state.editorOptions, diagramType);
        }
        state.activeDiagram = diagram;
        state.activeDiagramIndex = index;
        // SINGLE editorRevision bump for the combined
        // add + switch (vs. the previous 3 bumps when add, switch, and
        // a manual bumpEditorRevision were dispatched separately).
        state.editorRevision += 1;
      })
      .addCase(addAndSwitchDiagramThunk.rejected, (state, action) => {
        console.error('addAndSwitchDiagramThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to add diagram';
      })

      // ── Element lineage sidecar ────────────────────────────────
      .addCase(setElementLineageThunk.fulfilled, (state, action) => {
        if (!state.project) return;
        state.project.elementLineage = {
          ...(state.project.elementLineage ?? {}),
          [action.payload.derivedDiagramId]: action.payload.mapping,
        };
      })
      .addCase(setElementLineageThunk.rejected, (state, action) => {
        console.error('setElementLineageThunk failed:', action.error.message);
      })

      // ── Remove diagram ────────────────────────────────────────
      .addCase(removeDiagramThunk.fulfilled, (state, action) => {
        const { project, diagramType } = action.payload;
        state.project = project;
        state.activeDiagramIndex = project.currentDiagramIndices[diagramType] ?? 0;
        state.activeDiagram = getActiveDiagram(project, diagramType) ?? null;
        state.editorRevision += 1;
      })
      .addCase(removeDiagramThunk.rejected, (state, action) => {
        console.error('removeDiagramThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to remove diagram';
      })

      // ── Rename diagram ────────────────────────────────────────
      .addCase(renameDiagramThunk.fulfilled, (state, action) => {
        const { diagramType, index, diagram } = action.payload;
        if (state.project) {
          state.project.diagrams[diagramType][index] = diagram;
        }
        if (state.activeDiagramIndex === index && state.activeDiagramType === diagramType) {
          state.activeDiagram = diagram;
        }
      })
      .addCase(renameDiagramThunk.rejected, (state, action) => {
        console.error('renameDiagramThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to rename diagram';
      })

      // ── Update diagram references ─────────────────────────────
      .addCase(updateDiagramReferencesThunk.fulfilled, (state, action) => {
        const { diagramType, diagramIndex, references } = action.payload;
        if (state.project) {
          const diagram = state.project.diagrams[diagramType][diagramIndex];
          if (diagram) {
            diagram.references = { ...diagram.references, ...references };
          }
          // Keep activeDiagram in sync
          if (state.activeDiagramType === diagramType && state.activeDiagramIndex === diagramIndex) {
            state.activeDiagram = diagram;
          }
        }
      })
      .addCase(updateDiagramReferencesThunk.rejected, (state, action) => {
        console.error('updateDiagramReferencesThunk failed:', action.error.message);
        state.error = action.error.message || 'Failed to update diagram references';
      })

      // ── Toggle perspective visibility (view-only, no revision bump) ──
      .addCase(setPerspectiveEnabledThunk.fulfilled, (state, action) => {
        const { perspectives } = action.payload;
        if (state.project) {
          state.project.settings = {
            ...state.project.settings,
            perspectives,
          };
        }
      })
      .addCase(setPerspectiveEnabledThunk.rejected, (state, action) => {
        state.error = action.error.message || 'Failed to update perspective';
      })
      .addCase(applyPerspectivePresetThunk.fulfilled, (state, action) => {
        const { perspectives } = action.payload;
        if (state.project) {
          state.project.settings = {
            ...state.project.settings,
            perspectives,
          };
        }
      })
      .addCase(setSourceImportThunk.fulfilled, (state, action) => {
        if (!state.project) return;
        state.project.sourceImport = action.payload.report;
        if (action.payload.componentDiagram) state.project.diagrams.ComponentDiagram[0] = action.payload.componentDiagram;
        if (action.payload.pipelineDiagram) placePipelineDiagram(state.project, action.payload.pipelineDiagram);
        if (action.payload.traceabilityEnabled) {
          state.project.settings = { ...state.project.settings, traceabilityEnabled: true };
        }
      })
      .addCase(refreshApplicationViewThunk.fulfilled, (state, action) => {
        if (!state.project || !action.payload) return;
        state.project.sourceImport = action.payload.report;
        if (action.payload.componentDiagram) state.project.diagrams.ComponentDiagram[0] = action.payload.componentDiagram;
      })
      .addCase(applyResyncThunk.fulfilled, (state, action) => {
        const { diagram, index, report, componentDiagram, pipelineDiagram } = action.payload;
        if (!state.project) return;
        state.project.diagrams.ClassDiagram[index] = diagram;
        if (componentDiagram) state.project.diagrams.ComponentDiagram[0] = componentDiagram;
        if (pipelineDiagram) placePipelineDiagram(state.project, pipelineDiagram);
        state.project.sourceImport = report;
        if (state.activeDiagramType === 'ClassDiagram' && state.activeDiagramIndex === index) state.activeDiagram = diagram;
      })
      .addCase(setTraceabilityEnabledThunk.fulfilled, (state, action) => {
        if (state.project) {
          state.project.settings = { ...state.project.settings, traceabilityEnabled: action.payload };
        }
      })
      .addCase(setTraceabilityEnabledThunk.rejected, (state, action) => {
        state.error = action.error.message || 'Failed to update traceability';
      })
      .addCase(setGeneratorOptionsThunk.fulfilled, (state, action) => {
        if (state.project) {
          state.project.settings = { ...state.project.settings, generatorOptions: action.payload };
        }
      })
      .addCase(setPlanArchitectureThunk.fulfilled, (state, action) => {
        if (state.project) {
          state.project.settings = { ...state.project.settings, planArchitecture: action.payload };
        }
      })
      .addCase(setPlanArchitectureThunk.rejected, (state, action) => {
        state.error = action.error.message || 'Failed to update architecture planning';
      })
      .addCase(applyPerspectivePresetThunk.rejected, (state, action) => {
        state.error = action.error.message || 'Failed to apply perspective preset';
      })

      // ── Refresh project from storage (no revision bump) ─────
      .addCase(refreshProjectStateThunk.fulfilled, (state, action) => {
        if (!action.payload || !action.payload.project) return;
        const { project: p } = action.payload;
        state.project = p;

        // Sync activeDiagramType if storage has a different value
        if (p.currentDiagramType && p.currentDiagramType !== state.activeDiagramType) {
          state.activeDiagramType = p.currentDiagramType;
          state.editorOptions = deriveEditorOptions(state.editorOptions, p.currentDiagramType);
        }

        // Sync activeDiagramIndex if storage has a different value for the active type
        const storedIndex = p.currentDiagramIndices?.[state.activeDiagramType];
        if (storedIndex !== undefined && storedIndex !== state.activeDiagramIndex) {
          state.activeDiagramIndex = storedIndex;
        }

        // Keep active diagram in sync without triggering editor reinit
        const nextActive = getActiveDiagram(p, state.activeDiagramType);
        state.activeDiagram = nextActive ?? state.activeDiagram;
      })
      .addCase(refreshProjectStateThunk.rejected, (_state, action) => {
        console.error('refreshProjectStateThunk failed:', action.error.message);
      });
  },
});

// ── Exports ────────────────────────────────────────────────────────────

/** Take the project another browser tab saved, following it to the diagram it opened. */
export const syncProjectFromOtherTab =
  (project: BesserProject) =>
  async (dispatch: (action: UnknownAction) => unknown, getState: () => { workspace: WorkspaceState }): Promise<void> => {
    const active = getActiveDiagram(project, project.currentDiagramType) ?? null;
    if (active && active.id !== getState().workspace.activeDiagram?.id) {
      await setupBridgeForActiveDiagram(project, active, project.currentDiagramType);
    }
    const { activeDiagram: shown, activeDiagramType: shownType } = getState().workspace;
    dispatch(workspaceSlice.actions.syncProjectFromStorage(project));
    const theirs = project.diagrams[shownType].find((d) => d.id === shown?.id);
    if (shown && theirs && !isSameModel(shown.model, theirs.model)) {
      dispatch(workspaceSlice.actions.diagramChangedInOtherTab());
    }
  };

export const {
  bumpEditorRevision,
  setProjectAttribution,
  setProjectConversation,
  recordAssistantTurnUsage,
  setPublishAssistantConversation,
  clearError,
  updateProjectInfo,
  changeEditorMode,
  changeReadonlyMode,
  syncProjectFromStorage,
} = workspaceSlice.actions;

export const workspaceReducer = workspaceSlice.reducer;

// ── Selectors ──────────────────────────────────────────────────────────

// Base selectors (direct state access — no memoization needed for primitives/references)
export const selectProject = (state: { workspace: WorkspaceState }) => state.workspace.project;
export const selectActiveDiagram = (state: { workspace: WorkspaceState }) => state.workspace.activeDiagram;
export const selectActiveDiagramType = (state: { workspace: WorkspaceState }) => state.workspace.activeDiagramType;
export const selectActiveDiagramIndex = (state: { workspace: WorkspaceState }) => state.workspace.activeDiagramIndex;
export const selectEditorOptions = (state: { workspace: WorkspaceState }) => state.workspace.editorOptions;
export const selectEditorRevision = (state: { workspace: WorkspaceState }) => state.workspace.editorRevision;
export const selectOtherTabRevision = (state: { workspace: WorkspaceState }) => state.workspace.otherTabRevision;
export const selectWorkspaceLoading = (state: { workspace: WorkspaceState }) => state.workspace.loading;
export const selectWorkspaceError = (state: { workspace: WorkspaceState }) => state.workspace.error;

// Derived selectors (memoized to avoid unnecessary re-renders)

const EMPTY_DIAGRAMS: ProjectDiagram[] = [];

export const selectProjectId = createSelector(selectProject, (project) => project?.id);

export const selectDiagrams = createSelector(
  selectProject,
  (project) => project?.diagrams,
);

export const selectClassDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.ClassDiagram ?? EMPTY_DIAGRAMS,
);

export const selectObjectDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.ObjectDiagram ?? EMPTY_DIAGRAMS,
);

export const selectStateMachineDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.StateMachineDiagram ?? EMPTY_DIAGRAMS,
);

export const selectAgentDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.AgentDiagram ?? EMPTY_DIAGRAMS,
);

export const selectGUIDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.GUINoCodeDiagram ?? EMPTY_DIAGRAMS,
);

export const selectQuantumCircuitDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.QuantumCircuitDiagram ?? EMPTY_DIAGRAMS,
);

export const selectNNDiagrams = createSelector(
  selectDiagrams,
  (diagrams) => diagrams?.NNDiagram ?? EMPTY_DIAGRAMS,
);

export const selectUMLDiagramType = createSelector(
  selectActiveDiagramType,
  (activeDiagramType) => toUMLDiagramType(activeDiagramType) ?? UMLDiagramType.ClassDiagram,
);

export const selectDiagramsForActiveType = createSelector(
  [selectDiagrams, selectActiveDiagramType],
  (diagrams, activeDiagramType) => diagrams?.[activeDiagramType] ?? EMPTY_DIAGRAMS,
);

export const selectIsUMLEditor = createSelector(
  selectActiveDiagramType,
  (activeDiagramType) => toUMLDiagramType(activeDiagramType) !== null,
);

export const selectIsGUIEditor = createSelector(
  selectActiveDiagramType,
  (activeDiagramType) => activeDiagramType === 'GUINoCodeDiagram',
);

export const selectIsQuantumEditor = createSelector(
  selectActiveDiagramType,
  (activeDiagramType) => activeDiagramType === 'QuantumCircuitDiagram',
);

export const selectPerspectives = createSelector(
  selectProject,
  (project) => project?.settings?.perspectives,
);

export const selectVisiblePerspectives = createSelector(
  selectPerspectives,
  (perspectives) => ALL_DIAGRAM_TYPES.filter((t) => isPerspectiveVisible(perspectives, t)),
);
