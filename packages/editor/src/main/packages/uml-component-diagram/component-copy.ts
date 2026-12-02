import type { IUMLElement } from '../../services/uml-element/uml-element';
import type { IUMLRelationship } from '../../services/uml-relationship/uml-relationship';
import { bindingOwnership, isComponentDependency } from './component-profile';

export function remapComponentBindings(
  elements: IUMLElement[],
  relationships: IUMLRelationship[],
  cloneIds: Record<string, string>,
): IUMLRelationship[] {
  const remapped = relationships.flatMap((relationship): IUMLRelationship[] => {
    if (!isComponentDependency(relationship) || relationship.interfaceBinding === undefined) return [relationship];
    const binding = relationship.interfaceBinding;
    if (!binding || !cloneIds[binding.required] || !cloneIds[binding.provided]) return [];
    const copy = {
      ...relationship,
      interfaceBinding: { required: cloneIds[binding.required], provided: cloneIds[binding.provided] },
    };
    return [copy];
  });

  // A pasted connector must have both ownership relationships in the pasted graph.
  const pasted = Object.fromEntries([...elements, ...remapped].map((element) => [element.id, element]));
  return remapped.filter(
    (relationship) =>
      !isComponentDependency(relationship) ||
      relationship.interfaceBinding === undefined ||
      bindingOwnership(pasted, relationship),
  );
}
