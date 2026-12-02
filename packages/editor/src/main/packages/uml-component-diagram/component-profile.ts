import type { InterfaceBinding } from '../../typings';
import type { IUMLElement } from '../../services/uml-element/uml-element';
import type { UMLElementState } from '../../services/uml-element/uml-element-types';
import type { IUMLRelationship } from '../../services/uml-relationship/uml-relationship';
import { ComponentElementType, ComponentRelationshipType } from '.';
import {
  CAPABILITY_TOKENS,
  getComponentAgentRole,
  getComponentEdgeKind,
  stereotypeTokens,
} from './component-tokens';
import type { IUMLComponentDependency } from './uml-component-dependency/uml-component-dependency';
import { UMLComponentInterfaceRequired } from './uml-component-interface-required/uml-component-interface-required';

const { ComponentDependency, ComponentInterfaceProvided, ComponentInterfaceRequired } = ComponentRelationshipType;

export function isComponentNode(element?: IUMLElement): boolean {
  return element?.type === ComponentElementType.Component || element?.type === ComponentElementType.Subsystem;
}

export function isComponentInterfaceLink(element?: IUMLElement): element is IUMLRelationship {
  return element?.type === ComponentInterfaceProvided || element?.type === ComponentInterfaceRequired;
}

export function isComponentDependency(element?: IUMLElement): element is IUMLComponentDependency {
  return element?.type === ComponentDependency;
}

export function isCapabilityDependency(dependency: IUMLComponentDependency): boolean {
  const kind = getComponentEdgeKind(dependency.stereotype);
  return kind === 'knows' || kind === 'uses';
}

export function componentInterfaceLinks(
  elements: UMLElementState,
  component: string,
  type: string,
): IUMLRelationship[] {
  return Object.values(elements).filter(
    (element): element is IUMLRelationship =>
      isComponentInterfaceLink(element) &&
      element.type === type &&
      element.source.element === component &&
      elements[element.target.element]?.type === ComponentElementType.ComponentInterface,
  );
}

export function componentInterfaceIds(elements: UMLElementState, component: string, type: string): string[] {
  return [...new Set(componentInterfaceLinks(elements, component, type).map(({ target }) => target.element))];
}

/** Apply only to a provision edit. A loaded snapshot carries no previous provision state. */
export function expandComponentShorthand(
  before: UMLElementState,
  after: UMLElementState,
  providers: Iterable<string>,
): IUMLElement[] {
  const updates: IUMLElement[] = [];
  const reused = new Set<string>();
  const dependencies = Object.values(before).filter(isComponentDependency);
  for (const provider of new Set(providers)) {
    const previous = componentInterfaceIds(before, provider, ComponentInterfaceProvided);
    const current = componentInterfaceIds(after, provider, ComponentInterfaceProvided);
    if (previous.length !== 1 || current.length < 2 || !current.includes(previous[0])) continue;

    const provided = previous[0];
    for (const edge of dependencies) {
      if (
        !after[edge.id] ||
        edge.target.element !== provider ||
        edge.interfaceBinding !== undefined ||
        !isCapabilityDependency(edge)
      )
        continue;
      const agent = edge.source.element;
      if (!after[agent]) continue;
      const ownershipKey = JSON.stringify([agent, provided]);
      if (!reused.has(ownershipKey)) {
        const required = componentInterfaceIds(after, agent, ComponentInterfaceRequired);
        if (!required.includes(provided)) {
          updates.push(
            new UMLComponentInterfaceRequired({
              source: edge.source,
              target: { element: provided, direction: edge.target.direction },
            }),
          );
        }
        reused.add(ownershipKey);
      }
      updates.push({
        ...edge,
        interfaceBinding: { required: provided, provided },
        isManuallyLayouted: false,
      } as IUMLComponentDependency);
    }
  }
  return updates;
}

export function bindingOwnership(elements: UMLElementState, edge: IUMLComponentDependency) {
  const pair = edge.interfaceBinding;
  if (!pair || !isCapabilityDependency(edge)) return undefined;
  const required = componentInterfaceLinks(elements, edge.source.element, ComponentInterfaceRequired).find(
    ({ target }) => target.element === pair.required,
  );
  const provided = componentInterfaceLinks(elements, edge.target.element, ComponentInterfaceProvided).find(
    ({ target }) => target.element === pair.provided,
  );
  return required && provided ? { required, provided } : undefined;
}

/** Resolve direct socket-to-lollipop drags where the two ownership links are unambiguous. */
export function componentBindingFromInterfaces(
  elements: UMLElementState,
  socketOrInterface: string,
  provided: string,
):
  | {
      source: IUMLRelationship['source'];
      target: IUMLRelationship['target'];
      stereotype: 'knows' | 'uses';
      interfaceBinding: InterfaceBinding;
    }
  | undefined {
  const links = Object.values(elements).filter(isComponentInterfaceLink);
  const socket = links.find((link) => link.id === socketOrInterface && link.type === ComponentInterfaceRequired);
  const required = socket?.target.element ?? socketOrInterface;
  const agents = new Map(
    links
      .filter(
        (link) =>
          link.type === ComponentInterfaceRequired &&
          link.target.element === required &&
          (!socket || socket.id === link.id),
      )
      .filter(
        ({ source: { element: id } }) =>
          elements[id]?.type === ComponentElementType.Component &&
          getComponentAgentRole((elements[id] as { stereotype?: string }).stereotype),
      )
      .map(({ source }) => [source.element, source]),
  );
  const providers = new Map(
    links
      .filter((link) => link.type === ComponentInterfaceProvided && link.target.element === provided)
      .filter(
        ({ source: { element: id } }) =>
          elements[id]?.type === ComponentElementType.Subsystem ||
          (elements[id]?.type === ComponentElementType.Component &&
            !getComponentAgentRole((elements[id] as { stereotype?: string }).stereotype)),
      )
      .map(({ source }) => [source.element, source]),
  );
  if (agents.size !== 1 || providers.size !== 1) return undefined;
  const [source] = agents.values();
  const [target] = providers.values();
  const provider = elements[target.element];
  const capabilities: readonly string[] = CAPABILITY_TOKENS;
  const skill =
    provider.type === ComponentElementType.Component &&
    stereotypeTokens((provider as { stereotype?: string }).stereotype).find((token) => capabilities.includes(token)) ===
      'skill';
  return {
    source,
    target,
    stereotype: skill ? 'knows' : 'uses',
    interfaceBinding: { required, provided },
  };
}
