import type { ModelState } from '../../components/store/model-state';
import type { IUMLElement, UMLElement } from '../../services/uml-element/uml-element';
import { Direction, IUMLElementPort } from '../../services/uml-element/uml-element-port';
import type { Connection } from '../../services/uml-relationship/connection';
import type { IUMLRelationship, UMLRelationship } from '../../services/uml-relationship/uml-relationship';
import { UMLDiagramType } from '../diagram-type';
import { ComponentElementType, ComponentRelationshipType } from '.';
import {
  componentBindingFromInterfaces,
  isComponentDependency,
  isComponentInterfaceLink,
  isComponentNode,
} from './component-profile';
import { componentBindingLayout } from './component-layout';
import { UMLComponentDependency } from './uml-component-dependency/uml-component-dependency';
import { UMLComponentInterfaceProvided } from './uml-component-interface-provided/uml-component-interface-provided';

type ConnectionElements = Connection & { sourceElement: IUMLElement; targetElement: IUMLElement };

export function isComponentSocket(
  diagram: ModelState['diagram'],
  element: IUMLElement,
  port: IUMLElementPort,
): boolean {
  return (
    diagram.type === UMLDiagramType.ComponentDiagram &&
    element.type === ComponentRelationshipType.ComponentInterfaceRequired &&
    port.direction === Direction.Center
  );
}

/** Undefined continues with ordinary connection handling. Null rejects a Component gesture. */
export function createComponentConnection(
  { diagram, elements }: ModelState,
  { source, target, sourceElement, targetElement }: ConnectionElements,
): UMLRelationship | null | undefined {
  if (diagram.type !== UMLDiagramType.ComponentDiagram) return undefined;
  const fromInterface = sourceElement.type === ComponentElementType.ComponentInterface;
  const toInterface = targetElement.type === ComponentElementType.ComponentInterface;
  if (isComponentSocket(diagram, sourceElement, source) || (fromInterface && toInterface)) {
    if (!toInterface) return null;
    const binding = componentBindingFromInterfaces(elements, sourceElement.id, targetElement.id);
    if (!binding) return null;
    const dependency = new UMLComponentDependency(binding);
    return Object.assign(dependency, componentBindingLayout(elements, dependency));
  }
  if (fromInterface && isComponentNode(targetElement)) {
    // Interface ownership runs from the component to its interface, regardless of drag direction.
    const provision = new UMLComponentInterfaceProvided({ source: target, target: source });
    provision.render(null!, targetElement as UMLElement, sourceElement as UMLElement);
    return provision;
  }
  return undefined;
}

export function isComponentRelationshipEdit(state: ModelState, values: IUMLElement[]): boolean {
  return (
    state.diagram.type === UMLDiagramType.ComponentDiagram &&
    values.every((element) => isComponentDependency(element) || isComponentInterfaceLink(element))
  );
}

export function canReconnectComponentEndpoint(relationship: IUMLRelationship): boolean {
  return !isComponentDependency(relationship) || !relationship.interfaceBinding;
}

export function componentReconnections(
  state: ModelState,
  connections: (Connection & { id: string })[],
): IUMLRelationship[] | undefined {
  const { elements } = state;
  if (
    !isComponentRelationshipEdit(
      state,
      connections.map(({ id }) => elements[id]),
    )
  )
    return undefined;
  const values: IUMLRelationship[] = [];
  for (const { id, source, target } of connections) {
    const edge = elements[id] as IUMLRelationship;
    if (!isComponentNode(elements[source.element])) continue;
    if (isComponentDependency(edge)) {
      if (!canReconnectComponentEndpoint(edge) || !isComponentNode(elements[target.element])) continue;
    } else if (elements[target.element]?.type !== ComponentElementType.ComponentInterface) {
      continue;
    }
    values.push({ ...edge, source, target, isManuallyLayouted: false });
  }
  return values;
}
