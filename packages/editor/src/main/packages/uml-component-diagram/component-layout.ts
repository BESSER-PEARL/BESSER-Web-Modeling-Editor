import type { IUMLElement } from '../../services/uml-element/uml-element';
import type { UMLElementState } from '../../services/uml-element/uml-element-types';
import type { IUMLRelationship } from '../../services/uml-relationship/uml-relationship';
import { computeBoundingBox } from '../../utils/geometry/boundary';
import { Point } from '../../utils/geometry/point';
import { ComponentRelationshipType } from '.';
import { bindingOwnership, isComponentDependency, isComponentInterfaceLink } from './component-profile';

function center(elements: UMLElementState, id: string): Point {
  const element = elements[id];
  const { x, y, width, height } = element.bounds;
  const result = new Point(x + width / 2, y + height / 2);
  for (let owner = element.owner; owner && elements[owner]; owner = elements[owner].owner) {
    result.x += elements[owner].bounds.x;
    result.y += elements[owner].bounds.y;
  }
  return result;
}

export function componentSocketPosition(elements: UMLElementState, link: IUMLRelationship): Point | undefined {
  if (!elements[link.source.element] || !elements[link.target.element]) return undefined;
  const socket = center(elements, link.target.element);
  // An interface can serve as both endpoints, including after shorthand expansion.
  // Leave visible space between its socket and lollipop.
  if (
    Object.values(elements).some(
      (other) =>
        isComponentInterfaceLink(other) &&
        other.type === ComponentRelationshipType.ComponentInterfaceProvided &&
        other.target.element === link.target.element,
    )
  ) {
    const agent = center(elements, link.source.element);
    const dx = agent.x - socket.x;
    const dy = agent.y - socket.y;
    const distance = Math.hypot(dx, dy);
    socket.x += distance ? (dx / distance) * 34 : -34;
    socket.y += distance ? (dy / distance) * 34 : 0;
  }
  return socket;
}

export function componentSocketOffset(elements: UMLElementState, link: IUMLRelationship): Point | undefined {
  if (link.type !== ComponentRelationshipType.ComponentInterfaceRequired) return undefined;
  return componentSocketPosition(elements, link)?.subtract(link.bounds.x, link.bounds.y);
}

export function componentBindingLayout(elements: UMLElementState, edge: IUMLRelationship) {
  if (!isComponentDependency(edge) || !elements[edge.source.element] || !elements[edge.target.element])
    return undefined;
  const ownership = bindingOwnership(elements, edge);
  if (!ownership) return undefined;
  const source = componentSocketPosition(elements, ownership.required);
  if (!source) return undefined;
  const target = center(elements, ownership.provided.target.element);
  const absolute = (point: { x: number; y: number }) => new Point(edge.bounds.x + point.x, edge.bounds.y + point.y);
  const matches = (point: Point, anchor: Point) => Math.hypot(point.x - anchor.x, point.y - anchor.y) < 0.1;
  if (
    edge.path?.length >= 2 &&
    matches(absolute(edge.path[0]), source) &&
    matches(absolute(edge.path[edge.path.length - 1]), target)
  ) {
    return { bounds: edge.bounds, path: edge.path };
  }
  const waypoints = edge.isManuallyLayouted ? (edge.path ?? []).slice(1, -1).map(absolute) : [];
  const points = [source, ...waypoints, target];
  const bounds = computeBoundingBox(points);
  return {
    bounds: { ...bounds, width: Math.max(1, bounds.width), height: Math.max(1, bounds.height) },
    path: points.map(({ x, y }) => ({ x: x - bounds.x, y: y - bounds.y })) as IUMLRelationship['path'],
  };
}

export function preserveComponentBindingLayout(elements: UMLElementState, relationship: IUMLElement): boolean {
  return isComponentDependency(relationship) && !!bindingOwnership(elements, relationship);
}

export function componentBindingMovesWith(
  elements: UMLElementState,
  relationship: IUMLRelationship,
  movedIds: string[],
): boolean {
  if (!isComponentDependency(relationship) || !relationship.interfaceBinding) return false;
  return [relationship.interfaceBinding.required, relationship.interfaceBinding.provided].some(
    (id) => movedIds.includes(id) || (elements[id]?.owner && movedIds.includes(elements[id].owner!)),
  );
}

export function componentRelationshipForCanvas(
  elements: UMLElementState,
  relationship: IUMLRelationship,
): IUMLRelationship {
  const geometry = componentBindingLayout(elements, relationship);
  return geometry && geometry.bounds !== relationship.bounds ? { ...relationship, ...geometry } : relationship;
}

export function projectComponentExport(elements: UMLElementState, relationships: IUMLRelationship[]): void {
  for (const relationship of relationships) {
    Object.assign(relationship, componentBindingLayout(elements, relationship));
  }
}
