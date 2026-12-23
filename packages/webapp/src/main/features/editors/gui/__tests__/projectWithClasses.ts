import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../../shared/types/project';

type Attribute = [name: string, type: string, extra?: Record<string, unknown>];
export interface ClassSpec {
  attributes?: Attribute[];
  methods?: string[];
  abstract?: boolean;
  extends?: string;
}
/** [class, role, multiplicity] of both ends, and the class that describes the link, the line's own type or an end that is not navigable. */
export type AssociationSpec = [
  source: [string, string, string], target: [string, string, string], extra?: { linkClass?: string; type?: string; hidden?: string }];

/** Makes a project with these classes the current one. A class has its name as id, an attribute `Class.name`. */
export function setProjectWithClasses(
  classes: Record<string, ClassSpec>, associations: AssociationSpec[] = [], enums: Record<string, string[]> = {},
): void {
  localStorage.clear();
  ProjectStorageRepository.revision = 0;
  const node = (name: string, data: Record<string, unknown>) => ({
    id: name, type: 'class', position: { x: 0, y: 0 }, data: { name, methods: [], ...data },
  });
  const nodes = [
    ...Object.entries(classes).map(([name, spec]) => node(name, {
      attributes: (spec.attributes ?? []).map(([attribute, attributeType, extra]) => (
        { id: `${name}.${attribute}`, name: attribute, attributeType, ...extra })),
      methods: (spec.methods ?? []).map((method) => ({ id: `${name}.${method}`, name: method, parameters: [{ id: `${name}.${method}.self`, name: 'self' }] })),
      ...(spec.abstract && { stereotype: 'Abstract' }),
    })),
    ...Object.entries(enums).map(([name, literals]) => node(name, {
      stereotype: 'Enumeration', attributes: literals.map((literal) => ({ id: `${name}.${literal}`, name: literal })),
    })),
  ];
  const edges = [
    ...associations.flatMap(([source, target, extra], index) => [
      {
        id: `edge-${index}`, type: extra?.type ?? 'ClassBidirectional', source: source[0], target: target[0],
        data: { sourceRole: source[1], sourceMultiplicity: source[2], targetRole: target[1], targetMultiplicity: target[2], points: [],
          ...(extra?.hidden && { sourceNavigable: source[1] !== extra.hidden, targetNavigable: target[1] !== extra.hidden }) },
      },
      ...(extra?.linkClass
        ? [{ id: `link-${index}`, type: 'ClassLinkRel', source: `edge-${index}`, target: extra.linkClass, data: { points: [] } }]
        : []),
    ]),
    ...Object.entries(classes).filter(([, spec]) => spec.extends).map(([name, spec]) => (
      { id: `is-${name}`, type: 'ClassInheritance', source: name, target: spec.extends, data: { points: [] } })),
  ];
  const project = createDefaultProject('Shop', '', 'user');
  project.diagrams.ClassDiagram = [{
    id: 'cd1', title: 'Classes', lastUpdate: new Date().toISOString(),
    model: { version: '4.0.0', id: 'cd1', title: 'Classes', type: 'ClassDiagram', nodes, edges } as any,
  }];
  ProjectStorageRepository.saveProject(project);
}
