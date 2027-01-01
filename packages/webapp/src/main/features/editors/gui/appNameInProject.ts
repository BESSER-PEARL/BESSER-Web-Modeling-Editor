import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { recordDiagramUpdate } from '../../../shared/traceability/traceStore';
import type { BesserProject } from '../../../shared/types/project';
import { appRenames, renameHeaders, type AppRename } from '../../../shared/utils/appNameInScreens';

/** Tells an open GUI editor of the new name (`followAppName` in defaultScreens.ts). */
export const APP_RENAMED_EVENT = 'wme:app-renamed';

/**
 * Carry the app's new name into the headers of its default screens, in the stored project and in an open GUI editor.
 * `before` and `after` are the project around the change: its own name, or a class diagram's title when it has none.
 * A header the user edited stays as it is.
 */
export function renameAppInScreens(before: BesserProject, after: BesserProject): void {
  const renames = appRenames(before, after);
  const project = renames.length > 0 && ProjectStorageRepository.loadProject(after.id);
  if (!project) return;
  let changed = false;
  for (const rename of renames) {
    const diagram = project.diagrams.GUINoCodeDiagram.find(({ id }) => id === rename.diagramId);
    if (!diagram) continue;
    const previous = diagram.model;
    const model = structuredClone(previous);
    if (!renameHeaders(model, rename)) continue;
    diagram.model = model;
    diagram.lastUpdate = new Date().toISOString();
    recordDiagramUpdate(project, 'GUINoCodeDiagram', diagram, previous, model, 'user');
    changed = true;
  }
  if (changed) ProjectStorageRepository.saveProject(project);
  // An open GUI editor holds its own copy, which its next save would write back.
  renames.forEach((detail) => window.dispatchEvent(new CustomEvent<AppRename>(APP_RENAMED_EVENT, { detail })));
}
