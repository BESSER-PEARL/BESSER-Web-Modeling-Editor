import type { ModelState } from '../../components/store/model-state';
import type { Actions } from '../../services/actions';
import { LayouterRepository } from '../../services/layouter/layouter-repository';
import { UMLContainerActionTypes } from '../../services/uml-container/uml-container-types';
import { UMLDiagramActionTypes } from '../../services/uml-diagram/uml-diagram-types';
import type { IUMLElement } from '../../services/uml-element/uml-element';
import { UMLElementActionTypes } from '../../services/uml-element/uml-element-types';
import { UMLRelationship } from '../../services/uml-relationship/uml-relationship';
import type { Action, AsyncAction } from '../../utils/actions/actions';
import type { InterfaceBinding } from '../../typings';
import { ComponentElementType, ComponentRelationshipType } from '.';
import {
  getComponentAgentRole,
  getComponentEdgeKind,
  isValidComponentRoleEdge,
} from './component-tokens';
import {
  bindingOwnership,
  componentInterfaceIds,
  expandComponentShorthand,
  isCapabilityDependency,
  isComponentDependency,
  isComponentInterfaceLink,
  isComponentNode,
} from './component-profile';
import { componentBindingLayout } from './component-layout';
import type { IUMLComponentDependency } from './uml-component-dependency/uml-component-dependency';

const { ComponentDependency, ComponentInterfaceProvided, ComponentInterfaceRequired } = ComponentRelationshipType;

export const enum ComponentEditActionType {
  APPLY = '@@component-profile/APPLY_END',
  REQUEST = '@@component-profile/REQUEST',
}

type Edit = { values?: IUMLElement[]; remove?: string[] };
type AffectedEdge = { id: string; label: string; alternatives: string[] };
type EditRequest = { edit: Edit; affected: AffectedEdge[]; type: 'role' | 'binding' };

export type ComponentEditAction =
  | (Action<ComponentEditActionType.APPLY> & { payload: Edit })
  | (Action<ComponentEditActionType.REQUEST> & { payload: { edit: EditRequest | null } });

export function componentEditRequest(state: EditRequest | null = null, action: Actions): EditRequest | null {
  if (action.type === ComponentEditActionType.REQUEST) return action.payload.edit;
  return state;
}

/** Run the existing element/diagram reducers in one undoable transaction. */
export function reduceComponentEdit(
  state: ModelState,
  { values = [], remove = [] }: Edit,
  reduce: (state: ModelState, action: Actions) => ModelState,
) {
  const addedRelationships = values.filter(
    (value) => !state.elements[value.id] && UMLRelationship.isUMLRelationship(value),
  );
  let next = state;
  for (const action of [
    { type: UMLContainerActionTypes.REMOVE, payload: { ids: remove }, undoable: false },
    { type: UMLElementActionTypes.DELETE, payload: { ids: remove }, undoable: false },
    { type: UMLElementActionTypes.CREATE, payload: { values }, undoable: false },
  ] as const) {
    if (action.type === UMLElementActionTypes.CREATE ? values.length : remove.length) {
      next = reduce(next, action);
    }
  }
  if (addedRelationships.length) {
    next = reduce(next, {
      type: UMLDiagramActionTypes.APPEND,
      payload: { ids: addedRelationships.map(({ id }) => id) },
      undoable: false,
    });
  }
  return next;
}

function projectEdit(elements: ModelState['elements'], { values = [], remove = [] }: Edit) {
  const next = { ...elements };
  for (const id of remove) delete next[id];
  for (const value of values) next[value.id] = value;
  return next;
}

/** Plan a topology edit using the state before the edit for shorthand expansion. */
function withShorthandExpansion(elements: ModelState['elements'], edit: Edit): Edit {
  const providers = (edit.values ?? [])
    .filter(isComponentInterfaceLink)
    .filter((link) => link.type === ComponentInterfaceProvided)
    .map((link) => link.source.element);
  if (!providers.length) return edit;
  const expanded = expandComponentShorthand(elements, projectEdit(elements, edit), providers);
  return expanded.length ? { ...edit, values: [...(edit.values ?? []), ...expanded] } : edit;
}

export const applyComponentEdit =
  (edit: Edit): AsyncAction =>
  (dispatch, getState) => {
    const { elements } = getState();
    const expanded = withShorthandExpansion(elements, edit);
    const next = projectEdit(elements, expanded);
    const values = new Map((expanded.values ?? []).map((value) => [value.id, value]));
    for (const value of Object.values(next)) {
      if (!isComponentDependency(value)) continue;
      const previous = elements[value.id];
      const previousGeometry = isComponentDependency(previous) ? componentBindingLayout(elements, previous) : undefined;
      const geometry = componentBindingLayout(next, value);
      if (
        geometry &&
        (!previousGeometry ||
          geometry.path.some((point, i) => {
            const oldPoint = previousGeometry.path[i];
            return !oldPoint || oldPoint.x !== point.x || oldPoint.y !== point.y;
          }) ||
          previousGeometry.bounds.x !== geometry.bounds.x ||
          previousGeometry.bounds.y !== geometry.bounds.y)
      ) {
        const update: IUMLComponentDependency = { ...value, ...geometry, isManuallyLayouted: false };
        values.set(value.id, update);
      }
    }
    dispatch({
      type: ComponentEditActionType.APPLY,
      payload: { ...expanded, values: [...values.values()] },
      undoable: true,
    });
    dispatch(LayouterRepository.layout());
  };

function label(elements: ModelState['elements'], edge: IUMLComponentDependency, binding?: InterfaceBinding): string {
  const name = (id: string) => elements[id]?.name || id;
  const source = name(edge.source.element);
  const target = name(edge.target.element);
  const kind = getComponentEdgeKind(edge.stereotype);
  return binding
    ? `${source} · ${name(binding.required)} → ${target} · ${name(binding.provided)} (${kind})`
    : `${source} → ${target} (${kind})`;
}

function request(edit: EditRequest | null): ComponentEditAction {
  return { type: ComponentEditActionType.REQUEST, payload: { edit }, undoable: false };
}

export const cancelComponentEdit = (): ComponentEditAction => request(null);

export const changeComponentStereotype =
  (id: string, stereotype: string): AsyncAction =>
  (dispatch, getState) => {
    const { elements } = getState();
    const element = elements[id] as IUMLElement & { stereotype?: string };
    if (!isComponentNode(element) || element.stereotype === stereotype) return;
    const role = getComponentAgentRole(stereotype);
    const value = { ...element, stereotype };
    const affected =
      role !== getComponentAgentRole(element.stereotype)
        ? Object.values(elements)
            .filter(isComponentDependency)
            .filter((edge) => {
              const source = edge.source.element;
              const target = edge.target.element;
              if (source !== id && target !== id) return false;
              const previousRole = (key: string) =>
                getComponentAgentRole((elements[key] as typeof element | undefined)?.stereotype);
              const proposedRole = (key: string) => (key === id ? role : previousRole(key));
              const kind = getComponentEdgeKind(edge.stereotype);
              return (
                isValidComponentRoleEdge(kind, previousRole(source), previousRole(target), source !== target) &&
                !isValidComponentRoleEdge(kind, proposedRole(source), proposedRole(target), source !== target)
              );
            })
        : [];
    const edit = { values: [value], remove: affected.map((edge) => edge.id) };
    if (affected.length) {
      dispatch(
        request({
          edit,
          type: 'role',
          affected: affected.map((edge) => ({
            id: edge.id,
            label: label(elements, edge),
            alternatives: [],
          })),
        }),
      );
    } else {
      dispatch(applyComponentEdit(edit));
    }
  };

export const editComponentTopology =
  (edit: Edit): AsyncAction =>
  (dispatch, getState) => {
    const { elements } = getState();
    const next = projectEdit(elements, edit);
    const collaborations = Object.values(next)
      .filter(isComponentDependency)
      .filter((edge) => getComponentEdgeKind(edge.stereotype) === 'collaborates');
    for (const edge of (edit.values ?? []).filter(isComponentDependency)) {
      if (getComponentEdgeKind(edge.stereotype) !== 'collaborates') continue;
      const source = edge.source.element;
      const target = edge.target.element;
      if (
        source === target ||
        collaborations.some(
          (other) =>
            other.id !== edge.id &&
            ((other.source.element === source && other.target.element === target) ||
              (other.source.element === target && other.target.element === source)),
        )
      )
        return;
    }
    const affected: AffectedEdge[] = [];
    for (const edge of Object.values(elements).filter(isComponentDependency)) {
      if (!edge.interfaceBinding || !next[edge.id] || !bindingOwnership(elements, edge) || bindingOwnership(next, edge))
        continue;
      const required = componentInterfaceIds(next, edge.source.element, ComponentInterfaceRequired);
      affected.push({
        id: edge.id,
        label: label(elements, edge, edge.interfaceBinding),
        alternatives: required.includes(edge.interfaceBinding.required)
          ? componentInterfaceIds(next, edge.target.element, ComponentInterfaceProvided)
          : [],
      });
    }
    if (affected.length) dispatch(request({ edit, affected, type: 'binding' }));
    else dispatch(applyComponentEdit(edit));
  };

export const deleteComponentElements =
  (ids: string[]): AsyncAction =>
  (dispatch, getState) => {
    const { elements } = getState();
    const remove = new Set(ids);
    const relationships = Object.values(elements).filter(UMLRelationship.isUMLRelationship);
    let size: number;
    do {
      size = remove.size;
      for (const edge of relationships) {
        if (remove.has(edge.source.element) || remove.has(edge.target.element)) remove.add(edge.id);
      }
    } while (remove.size > size);
    dispatch(editComponentTopology({ remove: [...remove] }));
  };

export const resolveComponentEdit =
  (choices: Record<string, string | null>): AsyncAction =>
  (dispatch, getState) => {
    const { componentEditRequest: pending, elements } = getState();
    if (!pending) return;
    const values = [...(pending.edit.values ?? [])];
    const remove = new Set(pending.edit.remove);
    if (pending.type === 'binding') {
      for (const { id, alternatives } of pending.affected) {
        const edge = elements[id];
        if (!isComponentDependency(edge) || !edge.interfaceBinding) continue;
        const provided = alternatives.length ? choices[id] : null;
        if (provided === null) {
          remove.add(id);
        } else {
          if (!alternatives.includes(provided)) return;
          values.push({ ...edge, interfaceBinding: { ...edge.interfaceBinding, provided } } as IUMLComponentDependency);
        }
      }
    }
    dispatch(cancelComponentEdit());
    dispatch(applyComponentEdit({ values, remove: [...remove] }));
  };

export const changeComponentRelationship =
  (id: string, changes: Partial<IUMLComponentDependency>): AsyncAction =>
  (dispatch, getState) => {
    const { elements } = getState();
    const current = elements[id];
    if (!current || !UMLRelationship.isUMLRelationship(current)) return;
    const edge: IUMLComponentDependency = { ...current, ...changes };
    if (edge.type !== ComponentDependency || !isCapabilityDependency(edge)) edge.interfaceBinding = undefined;
    if (edge.type !== ComponentDependency || getComponentEdgeKind(edge.stereotype) !== 'collaborates')
      edge.collaborationDirection = undefined;
    if (isComponentInterfaceLink(edge)) {
      const component = elements[edge.source.element];
      if (
        !isComponentNode(component) ||
        elements[edge.target.element]?.type !== ComponentElementType.ComponentInterface
      )
        return;
      edge.stereotype = undefined;
    }
    dispatch(editComponentTopology({ values: [edge] }));
  };
