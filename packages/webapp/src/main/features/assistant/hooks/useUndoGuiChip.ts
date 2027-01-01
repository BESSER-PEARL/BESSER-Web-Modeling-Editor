import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '../../../app/store/hooks';
import { selectActiveDiagramType, selectProject } from '../../../app/store/workspaceSlice';
import { getActiveDiagram } from '../../../shared/types/project';
import { lastEdit, onEdits } from '../services/undoStack';
import { UNDO_GUI_CHIP_ACTION } from './suggestedActionRouting';
import type { SuggestedAction } from './useAssistantLogic';

/** The chip that undoes the assistant's last edit of the GUI, under message `messageId`, as long as there is one. */
export function useUndoGuiChip(messageId?: string): SuggestedAction[] {
  const { t } = useTranslation();
  const isGuiOpen = useAppSelector(selectActiveDiagramType) === 'GUINoCodeDiagram';
  const diagramId = useAppSelector((state) => {
    const project = selectProject(state);
    return project ? getActiveDiagram(project, 'GUINoCodeDiagram')?.id : undefined;
  });
  const projectId = useAppSelector((state) => selectProject(state)?.id);
  const edit = useSyncExternalStore(onEdits, () => (diagramId ? lastEdit(projectId, diagramId) : undefined));
  const isOwn = edit?.messageId === messageId;
  if (!edit || !messageId || !(isGuiOpen || isOwn)) return [];
  const label = t(isOwn ? 'assistant.guiEdit.undo' : 'assistant.guiEdit.undoLast');
  return [{ label, prompt: '', action: UNDO_GUI_CHIP_ACTION }];
}
