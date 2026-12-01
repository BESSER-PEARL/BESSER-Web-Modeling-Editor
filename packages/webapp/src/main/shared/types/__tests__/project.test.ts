import { describe, expect, it } from 'vitest';
import { UMLDiagramType, type UMLModel } from '@besser/wme';
import {
  ALL_DIAGRAM_TYPES,
  PROJECT_SCHEMA_VERSION,
  type BesserProject,
  type ProjectDiagram,
  type SupportedDiagramType,
  createDefaultPerspectives,
  createDefaultProject,
  createEmptyDiagram,
  defaultPerspectivesAllEnabled,
  ensureProjectMigrated,
  findHiddenReferencedPerspectives,
  isPerspectiveVisible,
  isProject,
} from '../project';
import { PERSPECTIVES, isPresetActive, perspectivesFromDiagramList } from '../../perspectives';

const populatedClassModel = (): UMLModel => ({
  version: '3.0.0',
  type: UMLDiagramType.ClassDiagram,
  size: { width: 1400, height: 740 },
  elements: {
    'class-1': { id: 'class-1', name: 'Foo', type: 'Class', owner: null, bounds: { x: 0, y: 0, width: 0, height: 0 } } as any,
  },
  relationships: {},
  interactive: { elements: {}, relationships: {} },
  assessments: {},
});

describe('createDefaultPerspectives', () => {
  it('returns true for every supported diagram type', () => {
    const map = createDefaultPerspectives();
    for (const type of ALL_DIAGRAM_TYPES) {
      expect(map[type]).toBe(true);
    }
  });
});

describe('defaultPerspectivesAllEnabled', () => {
  it('returns all-true when given undefined', () => {
    const map = defaultPerspectivesAllEnabled(undefined);
    for (const type of ALL_DIAGRAM_TYPES) {
      expect(map[type]).toBe(true);
    }
  });

  it('preserves explicit user choices and fills missing keys with true', () => {
    const partial: Partial<Record<SupportedDiagramType, boolean>> = {
      ClassDiagram: false,
      GUINoCodeDiagram: false,
    };
    const map = defaultPerspectivesAllEnabled(partial);
    expect(map.ClassDiagram).toBe(false);
    expect(map.GUINoCodeDiagram).toBe(false);
    expect(map.ObjectDiagram).toBe(true);
    expect(map.AgentDiagram).toBe(true);
    expect(map.UserDiagram).toBe(true);
    expect(map.StateMachineDiagram).toBe(true);
    expect(map.QuantumCircuitDiagram).toBe(true);
  });
});

describe('isPerspectiveVisible', () => {
  it('treats undefined map as fully visible', () => {
    expect(isPerspectiveVisible(undefined, 'ClassDiagram')).toBe(true);
  });

  it('treats missing key as visible (default-on safety net)', () => {
    expect(isPerspectiveVisible({} as any, 'ObjectDiagram')).toBe(true);
  });

  it('returns false only when explicitly false', () => {
    expect(isPerspectiveVisible({ ClassDiagram: false } as any, 'ClassDiagram')).toBe(false);
    expect(isPerspectiveVisible({ ClassDiagram: true } as any, 'ClassDiagram')).toBe(true);
  });
});

describe('createDefaultProject', () => {
  it('initializes settings.perspectives with all types enabled', () => {
    const project = createDefaultProject('Demo', 'desc', 'me');
    expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    for (const type of ALL_DIAGRAM_TYPES) {
      expect(project.settings.perspectives[type]).toBe(true);
    }
  });

  it('records no traces until the user turns recording on', () => {
    expect(createDefaultProject('Demo', 'desc', 'me').settings.traceabilityEnabled).toBe(false);
  });
});

describe('ensureProjectMigrated v1 → v2', () => {
  // A v1 project, as the editor saved it before projects held several diagrams
  // per type: one diagram per type, no schemaVersion, no currentDiagramIndices.
  const v1Project = (): any => {
    const project: any = createDefaultProject('Old', 'saved by a v1 editor', 'me');
    for (const type of ['ClassDiagram', 'ObjectDiagram', 'StateMachineDiagram', 'AgentDiagram',
      'GUINoCodeDiagram', 'QuantumCircuitDiagram', 'BPMN'] as const) {
      project.diagrams[type] = project.diagrams[type][0];
    }
    project.diagrams.ClassDiagram.model = populatedClassModel();
    for (const type of ['UserDiagram', 'NNDiagram', 'KnowledgeGraphDiagram', 'ComponentDiagram', 'DeploymentDiagram']) {
      delete project.diagrams[type];
    }
    delete project.schemaVersion;
    delete project.currentDiagramIndices;
    delete project.settings.perspectives;
    return project;
  };

  it('opens a v1 project, which has no currentDiagramIndices', () => {
    const project = v1Project();
    expect(isProject(project)).toBe(true);

    const migrated = ensureProjectMigrated(project);

    for (const type of ALL_DIAGRAM_TYPES) {
      expect(Array.isArray(migrated.diagrams[type])).toBe(true);
      expect(migrated.currentDiagramIndices[type]).toBe(0);
    }
    expect((migrated.diagrams.ClassDiagram[0].model as UMLModel).elements['class-1'].name).toBe('Foo');
  });
});

describe('ensureProjectMigrated v4 → v5', () => {
  const v4Project = (perspectives: Partial<BesserProject['settings']['perspectives']>) => {
    const project = createDefaultProject('Legacy', '', 'me');
    project.schemaVersion = 4;
    project.settings.perspectives = { ...project.settings.perspectives, ...perspectives };
    return project;
  };

  it('hides the new Component and Deployment types in a project with chosen perspectives', () => {
    const migrated = ensureProjectMigrated(v4Project({ AgentDiagram: false }));
    expect(migrated.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(migrated.settings.perspectives.ComponentDiagram).toBe(false);
    expect(migrated.settings.perspectives.DeploymentDiagram).toBe(false);
    expect(migrated.settings.perspectives.AgentDiagram).toBe(false);
    expect(migrated.settings.perspectives.ClassDiagram).toBe(true);
  });

  it('adds Component and Deployment diagrams to a v4 project that has none', () => {
    const project = v4Project({});
    const diagrams: Partial<BesserProject['diagrams']> = project.diagrams;
    delete diagrams.ComponentDiagram;
    delete diagrams.DeploymentDiagram;
    const migrated = ensureProjectMigrated(project);
    expect(migrated.diagrams.ComponentDiagram).toHaveLength(1);
    expect(migrated.diagrams.DeploymentDiagram).toHaveLength(1);
  });

  it('leaves a new project untouched', () => {
    const project = createDefaultProject('Fresh', '', 'me');
    const migrated = ensureProjectMigrated(project);
    expect(migrated.settings.perspectives.ComponentDiagram).toBe(true);
    expect(migrated.settings.perspectives.DeploymentDiagram).toBe(true);
  });
});

describe('ensureProjectMigrated v5 → v6', () => {
  const v5Project = (perspectives: Partial<BesserProject['settings']['perspectives']>) => {
    const project = createDefaultProject('Legacy', '', 'me');
    project.schemaVersion = 5;
    const diagrams: Partial<BesserProject['diagrams']> = project.diagrams;
    delete diagrams.KnowledgeGraphDiagram;
    // A saved v5 map predates the KG type, so it has no KnowledgeGraphDiagram key.
    const { KnowledgeGraphDiagram: _kg, ...saved } = project.settings.perspectives;
    project.settings.perspectives = { ...saved, ...perspectives } as BesserProject['settings']['perspectives'];
    return project;
  };

  it('adds the Knowledge Graph diagram and hides it where perspectives were already chosen', () => {
    const migrated = ensureProjectMigrated(v5Project({ AgentDiagram: false }));
    expect(migrated.schemaVersion).toBe(6);
    expect(migrated.diagrams.KnowledgeGraphDiagram).toHaveLength(1);
    expect(migrated.currentDiagramIndices.KnowledgeGraphDiagram).toBe(0);
    expect(migrated.settings.perspectives.KnowledgeGraphDiagram).toBe(false);
    expect(isPerspectiveVisible(migrated.settings.perspectives, 'KnowledgeGraphDiagram')).toBe(false);
    // Every other choice is untouched.
    expect(migrated.settings.perspectives.AgentDiagram).toBe(false);
    expect(migrated.settings.perspectives.ClassDiagram).toBe(true);
  });

  it('keeps an explicit Knowledge Graph choice saved while the editor was a branch', () => {
    const migrated = ensureProjectMigrated(v5Project({ KnowledgeGraphDiagram: true }));
    expect(migrated.settings.perspectives.KnowledgeGraphDiagram).toBe(true);
  });

  it('shows the Knowledge Graph type in a project that never had saved perspectives', () => {
    const project = v5Project({});
    project.schemaVersion = 3;
    delete (project.settings as { perspectives?: unknown }).perspectives;
    const migrated = ensureProjectMigrated(project);
    expect(migrated.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(migrated.settings.perspectives.KnowledgeGraphDiagram).toBe(true);
  });

  /** A v5 project holding a graph saved by the first settings revision. */
  const withKgSettings = (settings: Record<string, unknown>) => {
    const project = v5Project({});
    project.diagrams.KnowledgeGraphDiagram = [
      { ...createEmptyDiagram('KG', null, 'kg'), model: { version: '1.0.0', nodes: [], edges: [], settings } as any },
    ];
    return project;
  };
  const kgSettings = (project: BesserProject) => (project.diagrams.KnowledgeGraphDiagram[0].model as any).settings;

  it('renames maxVisibleNodes, from the first settings revision, to softLimit', () => {
    const migrated = ensureProjectMigrated(withKgSettings({ maxVisibleNodes: 30, layout: 'grid' }));
    expect(kgSettings(migrated)).toEqual({ softLimit: 30, layout: 'grid' });
  });

  it('keeps an explicit softLimit over the legacy field, and drops the legacy one', () => {
    const migrated = ensureProjectMigrated(withKgSettings({ maxVisibleNodes: 30, softLimit: 70 }));
    expect(kgSettings(migrated)).toEqual({ softLimit: 70 });
  });

  it('leaves a new project untouched', () => {
    const migrated = ensureProjectMigrated(createDefaultProject('Fresh', '', 'me'));
    expect(migrated.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(migrated.settings.perspectives.KnowledgeGraphDiagram).toBe(true);
  });
});

describe('ensureProjectMigrated v3 → v4', () => {
  it('adds perspectives with all-true defaults to a v3 project that lacks them', () => {
    const v3Project = {
      ...createDefaultProject('Legacy', 'desc', 'me'),
      schemaVersion: 3,
      settings: {
        defaultDiagramType: 'ClassDiagram',
        autoSave: true,
        collaborationEnabled: false,
      } as any,
    } as BesserProject;

    expect(isProject(v3Project)).toBe(true);

    const migrated = ensureProjectMigrated(v3Project);
    expect(migrated.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    for (const type of ALL_DIAGRAM_TYPES) {
      expect(migrated.settings.perspectives[type]).toBe(true);
    }
  });

  it('preserves existing user-set perspectives on a v3 project that already has some', () => {
    const v3Project = {
      ...createDefaultProject('Legacy', 'desc', 'me'),
      schemaVersion: 3,
      settings: {
        defaultDiagramType: 'ClassDiagram',
        autoSave: true,
        collaborationEnabled: false,
        perspectives: { ClassDiagram: false, ObjectDiagram: true } as any,
      } as any,
    } as BesserProject;

    const migrated = ensureProjectMigrated(v3Project);
    expect(migrated.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(migrated.settings.perspectives.ClassDiagram).toBe(false);
    expect(migrated.settings.perspectives.ObjectDiagram).toBe(true);
    expect(migrated.settings.perspectives.AgentDiagram).toBe(true);
    expect(migrated.settings.perspectives.QuantumCircuitDiagram).toBe(true);
  });

  it('is idempotent on an already-migrated v4 project', () => {
    const project = createDefaultProject('Fresh', '', 'me');
    project.settings.perspectives.AgentDiagram = false;
    const migrated = ensureProjectMigrated(project);
    expect(migrated.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(migrated.settings.perspectives.AgentDiagram).toBe(false);
    expect(migrated.settings.perspectives.ClassDiagram).toBe(true);
  });
});

describe('findHiddenReferencedPerspectives', () => {
  function withDiagrams(
    project: BesserProject,
    type: SupportedDiagramType,
    diagrams: ProjectDiagram[],
  ): BesserProject {
    return { ...project, diagrams: { ...project.diagrams, [type]: diagrams } };
  }

  it('returns [] when all perspectives visible', () => {
    const project = createDefaultProject('Clean', '', 'me');
    expect(findHiddenReferencedPerspectives(project)).toEqual([]);
  });

  it('returns hidden type when it has its own non-empty content', () => {
    let project = createDefaultProject('HasContent', '', 'me');
    project.settings.perspectives.ObjectDiagram = false;
    const objectDiagram = createEmptyDiagram('Obj', UMLDiagramType.ObjectDiagram);
    objectDiagram.model = {
      ...(objectDiagram.model as UMLModel),
      elements: { 'obj-1': { id: 'obj-1' } as any },
    } as any;
    project = withDiagrams(project, 'ObjectDiagram', [objectDiagram]);

    expect(findHiddenReferencedPerspectives(project)).toEqual(['ObjectDiagram']);
  });

  it('returns hidden type referenced by another diagram with content', () => {
    let project = createDefaultProject('Refs', '', 'me');
    project.settings.perspectives.ClassDiagram = false;

    const classDiag = project.diagrams.ClassDiagram[0];
    classDiag.model = populatedClassModel();
    project = withDiagrams(project, 'ClassDiagram', [classDiag]);

    const guiDiag = project.diagrams.GUINoCodeDiagram[0];
    guiDiag.references = { ClassDiagram: classDiag.id };
    project = withDiagrams(project, 'GUINoCodeDiagram', [guiDiag]);

    expect(findHiddenReferencedPerspectives(project)).toEqual(['ClassDiagram']);
  });

  it('does not flag a hidden type whose diagrams are all empty and unreferenced', () => {
    const project = createDefaultProject('Empty', '', 'me');
    project.settings.perspectives.AgentDiagram = false;
    expect(findHiddenReferencedPerspectives(project)).toEqual([]);
  });

  it('does not flag a hidden type when the reference points at a missing target', () => {
    const project = createDefaultProject('BrokenRef', '', 'me');
    project.settings.perspectives.ClassDiagram = false;
    const guiDiag = project.diagrams.GUINoCodeDiagram[0];
    guiDiag.references = { ClassDiagram: 'nonexistent-id' };
    expect(findHiddenReferencedPerspectives(project)).toEqual([]);
  });

  it('returns multiple hidden types in canonical order', () => {
    let project = createDefaultProject('Multi', '', 'me');
    project.settings.perspectives.ObjectDiagram = false;
    project.settings.perspectives.AgentDiagram = false;

    const obj = createEmptyDiagram('Obj', UMLDiagramType.ObjectDiagram);
    obj.model = {
      ...(obj.model as UMLModel),
      elements: { 'obj-1': { id: 'obj-1' } as any },
    } as any;
    project = withDiagrams(project, 'ObjectDiagram', [obj]);

    const agent = createEmptyDiagram('Agent', UMLDiagramType.AgentDiagram);
    agent.model = {
      ...(agent.model as UMLModel),
      elements: { 'a-1': { id: 'a-1' } as any },
    } as any;
    project = withDiagrams(project, 'AgentDiagram', [agent]);

    expect(findHiddenReferencedPerspectives(project)).toEqual(['ObjectDiagram', 'AgentDiagram']);
  });
});

describe('preset helpers', () => {
  it('isPresetActive matches "Show All" when every perspective is enabled', () => {
    const all = createDefaultPerspectives();
    const showAll = PERSPECTIVES.find((p) => p.key === 'all')!;
    expect(isPresetActive(showAll, all)).toBe(true);
  });

  it('isPresetActive matches the Data preset when only Class+Object are enabled', () => {
    const map = perspectivesFromDiagramList(['ClassDiagram', 'ObjectDiagram']);
    const data = PERSPECTIVES.find((p) => p.key === 'data')!;
    expect(isPresetActive(data, map)).toBe(true);
    const fullApp = PERSPECTIVES.find((p) => p.key === 'fullApp')!;
    expect(isPresetActive(fullApp, map)).toBe(false);
  });

  it('isPresetActive matches the Knowledge Engineer preset for Class+Object+KG', () => {
    const map = perspectivesFromDiagramList(['ClassDiagram', 'ObjectDiagram', 'KnowledgeGraphDiagram']);
    const knowledge = PERSPECTIVES.find((p) => p.key === 'knowledge')!;
    expect(knowledge.diagrams).toEqual(['ClassDiagram', 'ObjectDiagram', 'KnowledgeGraphDiagram']);
    expect(isPresetActive(knowledge, map)).toBe(true);
    // The Data preset is a strict subset, so it must not also read as active.
    const data = PERSPECTIVES.find((p) => p.key === 'data')!;
    expect(isPresetActive(data, map)).toBe(false);
  });

  it('perspectivesFromDiagramList enables exactly the listed types', () => {
    const map = perspectivesFromDiagramList(['QuantumCircuitDiagram']);
    expect(map.QuantumCircuitDiagram).toBe(true);
    expect(map.ClassDiagram).toBe(false);
    expect(map.AgentDiagram).toBe(false);
  });
});

describe('ensureProjectMigrated Component collaborations', () => {
  const collaborates = (id: string, source: string, target: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'ComponentDependency',
    stereotype: 'collaborates',
    source: { element: source, direction: 'Right' },
    target: { element: target, direction: 'Left' },
    ...extra,
  });
  const withComponents = (relationships: Record<string, unknown>) => {
    const project = createDefaultProject('Agents', '', 'me');
    project.diagrams.ComponentDiagram[0].model = {
      ...(project.diagrams.ComponentDiagram[0].model as UMLModel),
      relationships,
    } as any;
    return ensureProjectMigrated(project).diagrams.ComponentDiagram[0].model as UMLModel;
  };

  it('folds the two direction-less edges the old BPMN derivation drew into one reciprocal collaboration', () => {
    const model = withComponents({ ab: collaborates('ab', 'coder', 'tester'), ba: collaborates('ba', 'tester', 'coder') });
    expect(Object.keys(model.relationships)).toEqual(['ab']);
    expect(model.relationships.ab).toMatchObject({ collaborationDirection: 'reciprocal' });
  });

  it('keeps an opposite pair that states a direction for the backend to report', () => {
    const relationships = {
      ab: collaborates('ab', 'coder', 'tester', { collaborationDirection: 'directed' }),
      ba: collaborates('ba', 'tester', 'coder', { collaborationDirection: 'directed' }),
    };
    expect(Object.keys(withComponents(relationships).relationships)).toEqual(['ab', 'ba']);
  });
});

describe('ensureProjectMigrated retired Component dependency kinds', () => {
  const component = (id: string, stereotype: string) => ({ id, type: 'Component', name: id, owner: null, stereotype });
  const dependency = (id: string, source: string, target: string, stereotype: string) => ({
    id,
    type: 'ComponentDependency',
    stereotype,
    source: { element: source, direction: 'Right' },
    target: { element: target, direction: 'Left' },
  });
  const migrate = (project: BesserProject) => ensureProjectMigrated(project).diagrams.ComponentDiagram[0].model as UMLModel;

  it('types a stored has / revises edge whose endpoints fit, once, and keeps the others as plain UML', () => {
    const project = createDefaultProject('Agents', '', 'me');
    project.diagrams.ComponentDiagram[0].model = {
      ...(project.diagrams.ComponentDiagram[0].model as UMLModel),
      elements: {
        writer: component('writer', 'solution'),
        peer: component('peer', 'solution'),
        lead: component('lead', 'supervision'),
        search: component('search', 'skill'),
        repo: component('repo', 'tool'),
      },
      relationships: {
        has: dependency('has', 'writer', 'search', 'has'),
        revises: dependency('revises', 'writer', 'lead', 'revises'),
        hasTool: dependency('hasTool', 'writer', 'repo', 'has'),
        revisesPeer: dependency('revisesPeer', 'writer', 'peer', 'revises'),
        delegates: dependency('delegates', 'lead', 'writer', 'delegates'),
        granted: dependency('granted', 'writer', 'repo', 'granted'),
      },
    } as any;
    const stereotypes = () =>
      Object.fromEntries(
        Object.entries(migrate(project).relationships).map(([id, rel]) => [id, (rel as { stereotype?: string }).stereotype]),
      );
    const expected = {
      has: 'knows',
      revises: 'submits',
      hasTool: 'has',
      revisesPeer: 'revises',
      delegates: 'delegates',
      granted: 'granted',
    };
    expect(stereotypes()).toEqual(expected);
    expect(stereotypes()).toEqual(expected);
  });
});
