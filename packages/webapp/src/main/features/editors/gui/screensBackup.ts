import type { Editor } from 'grapesjs';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { getActiveDiagram } from '../../../shared/types/project';

// The pages that "Replace everything" took away, for as long as this browser tab is open: switching to another diagram
// makes a new editor, and a copy in the browser's storage could fill it.
let backup: { diagramId: string; data: object } | undefined;

const activeDiagramId = (): string | undefined => {
  const project = ProjectStorageRepository.getCurrentProject();
  return project ? getActiveDiagram(project, 'GUINoCodeDiagram')?.id : undefined;
};

/** Keep the pages as they are now, to restore them later. */
export function keepScreens(editor: Editor): void {
  const diagramId = activeDiagramId();
  if (diagramId) backup = { diagramId, data: editor.getProjectData() };
}

export const canRestoreScreens = (): boolean => backup !== undefined && backup.diagramId === activeDiagramId();

/** Bring the kept pages back. Those they replace are kept in turn, so that a second time undoes the first. */
export async function restoreScreens(editor: Editor): Promise<void> {
  if (!canRestoreScreens()) return;
  const { data } = backup!;
  keepScreens(editor);
  editor.loadProjectData(data);
  await editor.store();
  // The undo history spans two documents by now
  editor.UndoManager?.clear?.();
}
