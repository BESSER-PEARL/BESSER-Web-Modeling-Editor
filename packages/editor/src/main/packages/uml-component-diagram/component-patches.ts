import type { UMLModel } from '../../typings';
import { UMLDiagramType } from '../diagram-type';
import { ComponentRelationshipType } from '.';

export function keepsComponentRelationshipPatch(model: unknown, relationshipId: string, path: string): boolean {
  const snapshot = model as Partial<UMLModel> | null;
  if (snapshot?.type !== UMLDiagramType.ComponentDiagram) return false;
  const relationship = snapshot.relationships?.[relationshipId];
  if (!Object.values(ComponentRelationshipType).some((type) => type === relationship?.type)) return false;

  // The common patcher groups geometry into complete fields. A Component edit
  // can change topology and geometry together, so keep the semantic operations.
  const field = path.split('/')[3];
  return field !== 'bounds' && field !== 'path' && field !== 'isManuallyLayouted';
}
