import type { Reducer } from 'redux';
import type { ModelState } from '../../components/store/model-state';
import type { Actions } from '../../services/actions';
import { undoable } from '../../services/undo/undo-reducer';
import { UndoActionTypes } from '../../services/undo/undo-types';
import { UMLDiagramType } from '../diagram-type';
import { ComponentEditActionType, reduceComponentEdit } from './component-edits';

export function componentHistory(reduce: Reducer<ModelState, Actions>): Reducer<ModelState, Actions> {
  const history = undoable<ModelState, Actions>((state, action) => {
    const next =
      state && action.type === ComponentEditActionType.APPLY
        ? reduceComponentEdit(state, action.payload, reduce)
        : state;
    return reduce(next, action);
  });
  return (state, action) => {
    const next = history(state, action);
    if ((action.type === UndoActionTypes.UNDO || action.type === UndoActionTypes.REDO) && next.componentEditRequest) {
      return { ...next, componentEditRequest: null };
    }
    return next;
  };
}

export function mergeComponentSnapshot(merged: ModelState, snapshot: ModelState): ModelState {
  if (snapshot.diagram.type !== UMLDiagramType.ComponentDiagram) return merged;
  const relationships = new Set(snapshot.diagram.ownedRelationships);
  return {
    ...merged,
    diagram: {
      ...merged.diagram,
      ownedElements: merged.diagram.ownedElements.filter((id) => !relationships.has(id)),
      ownedRelationships: snapshot.diagram.ownedRelationships,
    },
    componentEditRequest: null,
  };
}
