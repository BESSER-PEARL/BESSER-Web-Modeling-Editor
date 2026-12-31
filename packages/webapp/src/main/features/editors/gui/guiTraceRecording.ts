import type { Editor } from 'grapesjs';
import { getActiveDiagram } from '../../../shared/types/project';
import type { BesserProject, ProjectDiagram } from '../../../shared/types/project';
import { isTracedComponent } from '../../../shared/traceability/guiModelDiff';
import type { GuiComponentLike } from '../../../shared/traceability/guiModelDiff';
import {
  hasGuiBaseline,
  isTraceabilityEnabled,
  recordGuiDiagramUpdate,
  setGuiBaseline,
} from '../../../shared/traceability/traceStore';
import type { GuiChangeSource } from '../../../shared/traceability/traceStore';

/**
 * Records a GUI editor's saves in the project trace (`recordGuiDiagramUpdate`).
 *
 * The trace knows a component by its persistent id (`attributes.id`), so every traced component gets one when
 * it is added or the project loads. Each save is compared with the GUI last recorded for the diagram (the baseline,
 * kept by the trace store, `setGuiBaseline`, and shared with the assistant's writes through the workspace store):
 * the first is the model as it loaded, ids included, so components that existed before are not recorded as
 * created. A save is the user's unless the assistant loaded the model. While the GUI generator derives the GUI
 * from the class diagram, its saves are held: what the editor holds when the run ends is recorded, compared with
 * the GUI before it, as one session of the generator.
 */
export interface GuiTraceRecorder {
  /** Give every traced component a persistent id and take the editor's model as the baseline. */
  start(): void;
  /** Give a component just added a persistent id when it is traced. */
  added(component: TracedIdTarget): void;
  /** Record what the editor now holds (a model the assistant loaded), ids given first. */
  recordLoaded(project: BesserProject, diagram: ProjectDiagram, source: GuiChangeSource): void;
  /** Record a save of `model` (the editor's project data) to `diagram`. */
  record(project: BesserProject, diagram: ProjectDiagram, model: unknown, source?: GuiChangeSource): void;
  /** The saves until `endDerivation` are the GUI generator's: one run, recorded when it ends. `all`: the run derives the
   *  whole GUI from the class diagram, so what it rebuilt as it was is confirmed (linked again), not left as it was. */
  beginDerivation(options?: { all?: boolean }): void;
  endDerivation(): void;
}

const recorders = new WeakMap<Editor, GuiTraceRecorder>();
/** Where each editor's recorder reads the project the editor is open on. */
const projectReaders = new WeakMap<Editor, () => BesserProject | null>();

/** The part of a GrapesJS component read and written here. */
interface TracedIdTarget {
  get(name: string): unknown;
  getAttributes(): Record<string, unknown>;
  getId(): string;
  addAttributes(attributes: Record<string, unknown>): unknown;
}

/** Give a traced component without a persistent id one: its GrapesJS id, kept in its attributes. */
function ensureTracedId(component: TracedIdTarget): void {
  const traced = isTracedComponent({ type: component.get('type') as string, tagName: component.get('tagName') as string } as GuiComponentLike);
  if (traced && !component.getAttributes().id) component.addAttributes({ id: component.getId() });
}

/** Walks the component models, not `find('*')`: that queries the rendered DOM, and the canvas renders only the page
 *  it shows, so the components of every other page were left without an id and their edits went unrecorded. */
function ensureAllTracedIds(editor: Editor): void {
  for (const page of editor.Pages?.getAll?.() ?? []) {
    page.getMainComponent?.()?.onAll((component) => ensureTracedId(component));
  }
}

/**
 * The recorder of `editor`, made on first use. `projectOf` reads the project the editor is open on; a call that
 * passes one sets it for the recorder, whichever call made the recorder first (a save or an assistant load may
 * reach the recorder before the editor's `load` handler does).
 */
export function guiTraceRecorderOf(editor: Editor, projectOf?: () => BesserProject | null): GuiTraceRecorder {
  let recorder = recorders.get(editor);
  if (recorder) {
    if (projectOf) projectReaders.set(editor, projectOf);
    return recorder;
  }
  projectReaders.set(editor, projectOf ?? (() => null));
  const currentProject = () => projectReaders.get(editor)?.() ?? null;
  let deriving = 0;
  /** Whether the project records, kept until the running code ends: reading it for each of thousands of components takes seconds. */
  let isRecording: boolean | undefined;
  /** The generator run's last save, recorded when the run ends. */
  let derived: { project: BesserProject; diagram: ProjectDiagram } | undefined;
  /** Whether a run under way derives the whole GUI. */
  let derivesAll = false;
  recorder = {
    start() {
      const project = currentProject();
      if (!project || !isTraceabilityEnabled(project)) return;
      ensureAllTracedIds(editor);
      const diagram = getActiveDiagram(project, 'GUINoCodeDiagram');
      // The GUI as it loaded is what the next save is compared with, unless the store already holds a newer
      // recorded one (an assistant's GUI recorded while the editor was closed is the same model).
      if (diagram && !hasGuiBaseline(diagram.id)) setGuiBaseline(diagram.id, editor.getProjectData());
    },
    added(component) {
      if (isRecording === undefined) {
        const project = currentProject();
        isRecording = !!project && isTraceabilityEnabled(project);
        queueMicrotask(() => { isRecording = undefined; });
      }
      if (isRecording) ensureTracedId(component);
    },
    recordLoaded(project, diagram, source) {
      if (!isTraceabilityEnabled(project)) return;
      ensureAllTracedIds(editor);
      this.record(project, diagram, editor.getProjectData(), source);
    },
    record(project, diagram, model, source) {
      if (!isTraceabilityEnabled(project)) return;
      if (deriving > 0 && source === undefined) {
        derived = { project, diagram };
        return;
      }
      // Without a baseline (the editor never loaded with tracing on, or this save came before `start`) there is
      // nothing to compare with yet. Ids are given first, so giving them is not recorded as creating the components.
      if (!hasGuiBaseline(diagram.id)) {
        ensureAllTracedIds(editor);
        setGuiBaseline(diagram.id, editor.getProjectData());
        return;
      }
      recordGuiDiagramUpdate(project, diagram, undefined, model, source ?? 'user');
    },
    beginDerivation(options) {
      deriving += 1;
      if (options?.all) derivesAll = true;
    },
    endDerivation() {
      deriving = Math.max(0, deriving - 1);
      if (deriving > 0) return;
      const project = derived?.project ?? currentProject();
      const diagram = derived?.diagram ?? (project ? getActiveDiagram(project, 'GUINoCodeDiagram') : undefined);
      derived = undefined;
      const all = derivesAll;
      derivesAll = false;
      if (!project || !diagram || !isTraceabilityEnabled(project)) return;
      // What the editor holds now is the generator's result, saved or not: an auto-save debounced past the run's
      // end then finds nothing new, instead of recording the generator's work as the user's.
      ensureAllTracedIds(editor);
      recordGuiDiagramUpdate(project, diagram, undefined, editor.getProjectData(), 'derivation', all);
    },
  };
  recorders.set(editor, recorder);
  return recorder;
}
