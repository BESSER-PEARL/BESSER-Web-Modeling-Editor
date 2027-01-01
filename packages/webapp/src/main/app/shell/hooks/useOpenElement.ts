import { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppDispatch } from '../../store/hooks';
import { openDiagramThunk } from '../../store/workspaceSlice';
import { useStableCallback } from '../../hooks/useStableCallback';
import { BesserEditorContext, diagramShownBy } from '../../../features/editors';
import { reportError } from '../../../shared/services/errors/reportError';
import {
  clearElementFocusRequest,
  focusElementsOnCanvas,
  requestElementFocusOnNextSetup,
} from '../../../shared/utils/elementFocusSignal';
import type { ElementLocation } from '../../../shared/components/command-palette/elementActions';

/** Shows an element on the canvas, opening its diagram first when another one (or a page) is shown. */
export function useOpenElement(canLeaveDiagram: () => Promise<boolean>): (location: ElementLocation) => Promise<void> {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { editor } = useContext(BesserEditorContext);

  return useStableCallback(async ({ elementId, diagramId, diagramType, index }) => {
    if (editor && pathname === '/' && diagramShownBy(editor) === diagramId) {
      focusElementsOnCanvas(editor, [elementId]);
      return;
    }
    if (!(await canLeaveDiagram())) return;
    requestElementFocusOnNextSetup(elementId);
    try {
      await dispatch(openDiagramThunk({ diagramType, index })).unwrap();
      if (pathname !== '/') navigate('/');
    } catch (error) {
      clearElementFocusRequest();
      reportError(t('shared.commandPalette.openFailed', { defaultValue: 'Could not open the diagram of this element.' }), {
        error,
      });
    }
  });
}
