import type { Editor } from 'grapesjs';
import { getModelNames, withClassDiagram } from './diagram-helpers';
import { followModel, followModelInData } from './followModel';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { recordDiagramUpdate } from '../../../shared/traceability/traceStore';
import { getReferencedDiagram, isGrapesJSProjectData, type BesserProject, type ProjectDiagram } from '../../../shared/types/project';
import { getPageVariants } from '../../../shared/utils/buildWebAppVersions';

const MODEL_CHANGED_EVENT = 'wme:class-diagram-changed';

const classModelOf = (project: BesserProject, gui: ProjectDiagram): unknown => getReferencedDiagram(project, gui, 'ClassDiagram')?.model;
const namesIn = (model: unknown): string => JSON.stringify(withClassDiagram(model, getModelNames));

const hasContent = (page: any): boolean => getPageVariants(page).length > 0
  || (page?.frames ?? []).some((frame: any) => frame.component?.components?.length > 0);

/**
 * Let the stored pages follow their class diagram after a change from `before` to `after`, one project, whoever made it:
 * the generated app and the assistant read them, also when nobody opens the pages. `before` is missing for a project
 * just opened, whose pages say themselves what they were written with.
 */
export function followModelInScreens(before: BesserProject | undefined, after: BesserProject): void {
  const followed = new Map<string, ProjectDiagram['model']>();
  const renamed: string[] = [];
  for (const gui of after.diagrams.GUINoCodeDiagram ?? []) {
    if (!isGrapesJSProjectData(gui.model) || !gui.model.pages.some(hasContent)) continue;
    const earlier = before?.diagrams.GUINoCodeDiagram?.find(({ id }) => id === gui.id);
    const [modelBefore, modelAfter] = [before && earlier && classModelOf(before, earlier), classModelOf(after, gui)];
    if (modelBefore ? modelBefore === modelAfter || namesIn(modelBefore) === namesIn(modelAfter) : !gui.model.modelNames) continue;
    renamed.push(gui.id);
    // Without names of their own the pages were written with those from before the change
    const known = gui.model.modelNames ? gui.model : withClassDiagram(modelBefore, () => followModelInData(gui.model as any));
    const model = withClassDiagram(modelAfter, () => followModelInData(known));
    if (model !== gui.model) followed.set(gui.id, model);
  }
  const project = followed.size > 0 && ProjectStorageRepository.loadProject(after.id);
  if (project) {
    project.diagrams.GUINoCodeDiagram.filter(({ id }) => followed.has(id)).forEach((diagram) => {
      const previous = diagram.model;
      diagram.model = followed.get(diagram.id)!;
      diagram.lastUpdate = new Date().toISOString();
      recordDiagramUpdate(project, 'GUINoCodeDiagram', diagram, previous, diagram.model, 'user');
    });
    ProjectStorageRepository.saveProject(project);
  }
  // An open GUI editor holds its own copy, which its next save would write back; another tab can have changed the stored one
  renamed.forEach((id) => window.dispatchEvent(new CustomEvent<string>(MODEL_CHANGED_EVENT, { detail: id })));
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
