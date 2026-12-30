import type { Editor } from 'grapesjs';
import { getClassOptions, getModelNames, withClassDiagram } from './diagram-helpers';
import { classesOnPages, followModel, followModelInData } from './followModel';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { recordDiagramUpdate } from '../../../shared/traceability/traceStore';
import {
  getReferencedDiagram, isGrapesJSProjectData, type BesserProject, type GrapesJSProjectData, type ProjectDiagram,
} from '../../../shared/types/project';
import { getPageVariants } from '../../../shared/utils/buildWebAppVersions';

const MODEL_CHANGED_EVENT = 'wme:class-diagram-changed';

const classModelOf = (project: BesserProject, gui: ProjectDiagram): unknown => getReferencedDiagram(project, gui, 'ClassDiagram')?.model;
const namesIn = (model: unknown): string => JSON.stringify(withClassDiagram(model, getModelNames));

const hasContent = (page: any): boolean => getPageVariants(page).length > 0
  || (page?.frames ?? []).some((frame: any) => frame.component?.components?.length > 0);

/**
 * The class diagram that pages without a reference are of: the one with most of their classes, by id or else by name.
 * Among equals it is `open`, the one they used until now. Undefined when they show no class.
 */
function classDiagramOf(pages: GrapesJSProjectData, diagrams: ProjectDiagram[], open: ProjectDiagram | undefined): string | undefined {
  const used = classesOnPages(pages);
  const inOrder = [...diagrams].sort((a, b) => Number(b.id === open?.id) - Number(a.id === open?.id));
  for (const key of ['value', 'label'] as const) {
    const [most] = inOrder.map(({ id, model }) => {
      const classes = new Set(withClassDiagram(model, getClassOptions).map((one) => one[key]));
      return { id, count: used.filter((one) => classes.has(one)).length };
    }).sort((a, b) => b.count - a.count);
    if (most.count > 0) return most.id;
  }
  return undefined;
}

/**
 * Let the stored pages follow their class diagram after a change from `before` to `after`, one project, whoever made it:
 * the generated app and the assistant read them, also when nobody opens the pages. `before` is missing for a project
 * just opened, whose pages say themselves what they were written with.
 *
 * Once there is a second class diagram, pages without a reference get one to theirs: else they would be of the one that
 * is open, and a class of the same name there would take the place of their own.
 */
export function followModelInScreens(before: BesserProject | undefined, after: BesserProject): void {
  const renamed: { id: string; modelBefore: unknown; modelAfter: unknown }[] = [];
  const links = new Map<string, string>();
  for (const gui of after.diagrams.GUINoCodeDiagram ?? []) {
    if (!isGrapesJSProjectData(gui.model) || !gui.model.pages.some(hasContent)) continue;
    const earlier = before?.diagrams.GUINoCodeDiagram?.find(({ id }) => id === gui.id);
    if (after.diagrams.ClassDiagram.length > 1 && !gui.references?.ClassDiagram) {
      const open = getReferencedDiagram(before && earlier ? before : after, earlier, 'ClassDiagram');
      const own = classDiagramOf(gui.model, after.diagrams.ClassDiagram, open);
      if (own) links.set(gui.id, own);
    }
    const linked = links.has(gui.id) ? { ...gui, references: { ...gui.references, ClassDiagram: links.get(gui.id) } } : gui;
    // Pages that had no reference before were of the same class diagram: the reference is new, not the diagram
    const modelBefore = before && earlier && classModelOf(before, earlier.references?.ClassDiagram ? earlier : linked);
    const modelAfter = classModelOf(after, linked);
    if (modelBefore ? modelBefore === modelAfter || namesIn(modelBefore) === namesIn(modelAfter) : !gui.model.modelNames) continue;
    renamed.push({ id: gui.id, modelBefore, modelAfter });
  }
  // The stored pages are changed, not those in `after`: they can be newer, with the app's new name for one
  const project = renamed.length + links.size > 0 && ProjectStorageRepository.loadProject(after.id);
  if (project) {
    let changed = false;
    for (const gui of project.diagrams.GUINoCodeDiagram) {
      if (!links.has(gui.id) || gui.references?.ClassDiagram) continue;
      gui.references = { ...gui.references, ClassDiagram: links.get(gui.id) };
      changed = true;
    }
    for (const { id, modelBefore, modelAfter } of renamed) {
      const diagram = project.diagrams.GUINoCodeDiagram.find((gui) => gui.id === id);
      const previous = diagram?.model;
      if (!diagram || !isGrapesJSProjectData(previous)) continue;
      // Without names of their own the pages were written with those from before the change
      const known = previous.modelNames ? previous : withClassDiagram(modelBefore, () => followModelInData(previous));
      const model = withClassDiagram(modelAfter, () => followModelInData(known));
      if (model === previous) continue;
      diagram.model = model;
      diagram.lastUpdate = new Date().toISOString();
      recordDiagramUpdate(project, 'GUINoCodeDiagram', diagram, previous, model, 'user');
      changed = true;
    }
    if (changed) ProjectStorageRepository.saveProject(project);
  }
  // An open GUI editor holds its own copy, which its next save would write back; another tab can have changed the stored one
  renamed.forEach(({ id }) => window.dispatchEvent(new CustomEvent<string>(MODEL_CHANGED_EVENT, { detail: id })));
}

/** Let the pages open in `editor` follow the class diagram when it changes under them. Returns the function that stops it. */
export function followModelWhileOpen(editor: Editor, diagramId: string | null): () => void {
  const onChanged = (event: Event) => {
    if ((event as CustomEvent<string>).detail !== diagramId) return;
    followModel(editor);
    void editor.store();
  };
  window.addEventListener(MODEL_CHANGED_EVENT, onChanged);
  return () => window.removeEventListener(MODEL_CHANGED_EVENT, onChanged);
}
