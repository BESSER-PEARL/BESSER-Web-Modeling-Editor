import { useCallback, useContext } from 'react';
import { useProject } from '../../../app/hooks/useProject';
import { BesserEditorContext, isAskedAbout } from '../../editors';

/** Writes the open diagram into the stored project, so a GitHub action reads the latest model.
 *  Not while the user is asked which version of a diagram stays: that would put this tab's over the other one. */
export function useFlushEditorModel() {
  const { currentProject, updateCurrentDiagram } = useProject();
  const editor = useContext(BesserEditorContext)?.editor;
  return useCallback(() => {
    if (!editor || !currentProject || isAskedAbout()) return;
    try {
      updateCurrentDiagram(editor.model);
    } catch (error) {
      console.error('Failed to save editor state:', error);
    }
  }, [editor, currentProject, updateCurrentDiagram]);
}
