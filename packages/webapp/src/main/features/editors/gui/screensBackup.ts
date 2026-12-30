import type { Editor } from 'grapesjs';
import { followModel } from './followModel';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { getActiveDiagram } from '../../../shared/types/project';
import { sameGuiPart } from '../../../shared/utils/guiAssistantEdit';

// The pages that "Replace all pages" took away, by GUI diagram and the latest at the end, until this browser tab is closed
// or reloaded: switching to another diagram makes a new editor, and a copy in the browser's storage could fill it.
const kept = new Map<string, object[]>();
/** The pages as the last "Replace all pages" made them, by GUI diagram. */
const made = new Map<string, unknown>();

/** With the project, as an imported copy of a project has the same diagram ids. */
const activeDiagramId = (): string | undefined => {
  const project = ProjectStorageRepository.getCurrentProject();
  const diagram = project && getActiveDiagram(project, 'GUINoCodeDiagram');
  return diagram ? `${project.id} ${diagram.id}` : undefined;
};

const contentOf = (editor: Editor): unknown => {
  const { pages, styles } = editor.getProjectData();
  return structuredClone({ pages, styles });
};

/**
 * Keep the pages as they are now, to restore them later. Those that were made for the user and not touched since are left
 * out when there are others: they can be made again, and would stand before the pages made by hand.
 */
export function keepScreens(editor: Editor): void {
  const diagramId = activeDiagramId();
  if (!diagramId) return;
  const earlier = kept.get(diagramId) ?? [];
  if (earlier.length > 0 && sameGuiPart(contentOf(editor), made.get(diagramId))) return;
  kept.set(diagramId, [...earlier, editor.getProjectData()]);
}

/** The pages open now were all made from the class diagram. */
export function noteMadeScreens(editor: Editor): void {
  const diagramId = activeDiagramId();
  if (diagramId) made.set(diagramId, contentOf(editor));
}

export const canRestoreScreens = (): boolean => kept.has(activeDiagramId() ?? '');

/**
 * Bring the latest kept pages back, into the editor that is open now. Those they replace are kept in turn, behind the
 * others: a next time goes one further back, and after the last one it starts again. Gives false when nothing was restored.
 */
export async function restoreScreens(editor: Editor | null): Promise<boolean> {
  const diagramId = activeDiagramId();
  const screens = kept.get(diagramId ?? '');
  if (!editor || !diagramId || !screens) return false;
  const replaced = editor.getProjectData();
  editor.loadProjectData(screens[screens.length - 1]);
  followModel(editor);
  kept.set(diagramId, [replaced, ...screens.slice(0, -1)]);
  await editor.store();
  // The undo history spans two documents by now
  editor.UndoManager?.clear?.();
  return true;
}
