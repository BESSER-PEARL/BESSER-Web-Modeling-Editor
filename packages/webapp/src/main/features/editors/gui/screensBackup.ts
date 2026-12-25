import type { Editor } from 'grapesjs';
import { followModel } from './followModel';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { getActiveDiagram } from '../../../shared/types/project';

// The pages that "Replace everything" took away, for as long as this browser tab is open: switching to another diagram
// makes a new editor, and a copy in the browser's storage could fill it.
let backup: { diagramId: string; data: object } | undefined;

/** With the project, as an imported copy of a project has the same diagram ids. */
const activeDiagramId = (): string | undefined => {
  const project = ProjectStorageRepository.getCurrentProject();
  const diagram = project && getActiveDiagram(project, 'GUINoCodeDiagram');
  return diagram ? `${project.id} ${diagram.id}` : undefined;
};

/** Keep the pages as they are now, to restore them later. */
export function keepScreens(editor: Editor): void {
  const diagramId = activeDiagramId();
  if (diagramId) backup = { diagramId, data: editor.getProjectData() };
}

export const canRestoreScreens = (): boolean => backup !== undefined && backup.diagramId === activeDiagramId();

/**
 * Bring the kept pages back, into the editor that is open now. Those they replace are kept in turn, so that a second time
 * undoes the first. Gives false when nothing was restored.
 */
export async function restoreScreens(editor: Editor | null): Promise<boolean> {
  if (!editor || !canRestoreScreens()) return false;
  const { data } = backup!;
  const replaced = editor.getProjectData();
  editor.loadProjectData(data);
  followModel(editor);
  backup = { ...backup!, data: replaced };
  await editor.store();
  // The undo history spans two documents by now
  editor.UndoManager?.clear?.();
  return true;
}
