import { UMLElements } from '../../packages/uml-elements';
import { AsyncAction } from '../../utils/actions/actions';
import { Point } from '../../utils/geometry/point';
import { filterRoots, getChildren } from '../../utils/geometry/tree';
import { UMLContainer } from '../uml-container/uml-container';
import { UMLContainerRepository } from '../uml-container/uml-container-repository';
import { RemoveAction } from '../uml-container/uml-container-types';
import { LayouterRepository } from '../layouter/layouter-repository';
import { ObjectElementType } from '../../packages/uml-object-diagram';
import { IUMLElement, UMLElement } from './uml-element';
import { CreateAction, DeleteAction, UMLElementActionTypes, UpdateAction } from './uml-element-types';
import { UMLDiagramType } from '../../packages/diagram-type';
import { applyComponentEdit, deleteComponentElements } from '../../packages/uml-component-diagram/component-edits';
import { isComponentRelationshipEdit } from '../../packages/uml-component-diagram/component-connections';

export const UMLElementCommonRepository = {
  /**
   * Creates new instances of `UMLElements`
   *
   * @param value - An array of new values for the instances to create.
   * @param [owner] - Specify the owner for the new elements.
   */
  create:
    <T extends IUMLElement>(value: T | T[], owner?: string): AsyncAction =>
    async (dispatch, getState) => {
      const values = Array.isArray(value) ? value : [value];
      if (values.length && isComponentRelationshipEdit(getState(), values)) {
        dispatch(applyComponentEdit({ values }));
        return;
      }
      dispatch<CreateAction<T>>({
        type: UMLElementActionTypes.CREATE,
        payload: { values },
        undoable: true,
      });

      const roots = values.filter((x) => !x.owner).map((x) => x.id);
      if (roots.length) {
        dispatch(UMLContainerRepository.append(roots, owner));
      }
      
      // 🎯 IMPORTANT: Trigger layout after element creation
      // This ensures that the render() method is called immediately after drag & drop,
      // allowing proper calculation of dimensions, positions, and display properties
      // (like className for objects). Without this, elements would need a page reload
      // to display correctly.
      dispatch(LayouterRepository.layout());
    },

  /** Read an UMLElement */
  get: (element?: IUMLElement): UMLElement | null => {
    if (!element) {
      return null;
    }

    if (UMLElement.isUMLElement(element)) {
      const Classifier = UMLElements[element.type];

      return new Classifier(element);
    }

    return null;
  },

  /** Read an UMLElement by id */
  getById:
    (id: string): AsyncAction<UMLElement | null> =>
    (dispatch, getState) => {
      const { elements } = getState();
      
      if (!elements[id]) {
        console.warn(`Element with ID ${id} not found in state`);
        return null;
      }

      return UMLElementCommonRepository.get(elements[id]);
    },

  /** Update existing elements */
  update: <T extends IUMLElement>(id: string | string[], values: Partial<T>): UpdateAction<T> => ({
    type: UMLElementActionTypes.UPDATE,
    payload: { values: (Array.isArray(id) ? id : [id]).map((i) => ({ id: i, ...values })) },
    undoable: false,
  }),

  /** Delete existing elements */
  delete:
    (id?: string | string[]): AsyncAction =>
    (dispatch, getState) => {
      const { diagram, elements, selected } = getState();
      const ids = id ? (Array.isArray(id) ? id : [id]) : selected;

      const roots = filterRoots(ids, elements);
      if (!roots.length) {
        return;
      }

      if (diagram.type === UMLDiagramType.ComponentDiagram) {
        dispatch(deleteComponentElements(getChildren(roots, elements)));
        return;
      }

      dispatch<RemoveAction>(UMLContainerRepository.remove(roots));

      dispatch<DeleteAction>({
        type: UMLElementActionTypes.DELETE,
        payload: { ids: getChildren(roots, elements) },
        undoable: false,
      });
    },

  /** Composes the absolute position of an element */
  getAbsolutePosition:
    (id: string): AsyncAction<Point> =>
    (dispatch, getState) => {
      const { elements } = getState();
      // if the element is currently moving the position update is only done in moving redux state
      // thus take the elements from moving to calculate absolute position
      let element = elements[id];
      let position = new Point(element.bounds.x, element.bounds.y);
      while (element.owner) {
        element = elements[element.owner];
        position = position.add(element.bounds.x, element.bounds.y);
      }

      return position;
    },

  getChildren:
    (id: string): AsyncAction<IUMLElement[]> =>
    (dispatch, getState) => {
      const { elements } = getState();
      const owner = elements[id];
      if (!owner) {
        return [];
      }

      if (UMLContainer.isUMLContainer(owner)) {
        return owner.ownedElements.reduce<IUMLElement[]>(
          (acc, element) => [...acc, ...dispatch(UMLElementCommonRepository.getChildren(element))],
          [owner],
        );
      }
      return [owner];
    },
};
