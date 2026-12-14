import { describe, it, expect } from 'vitest';
import { UMLDiagramType, type UMLComponentDependency, type UMLModel, type UMLRelationship } from '@besser/wme';
import { importProjectFromJson } from '../../services/project-import/projectImport';
import { ProjectStorageRepository } from '../../services/storage/ProjectStorageRepository';
import {
  buildExportableProjectPayload,
  buildProjectPayloadForBackend,
  buildProjectExportEnvelope,
  ExportableProjectPayload,
} from '../projectExportUtils';
import {
  createDefaultProject,
  createEmptyDiagram,
  diagramHasContent,
  BesserProject,
  ProjectDiagram,
  GrapesJSProjectData,
  QuantumCircuitData,
  ALL_DIAGRAM_TYPES,
  SupportedDiagramType,
} from '../../types/project';

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

/** Create a UML diagram that has at least one element (i.e. non-empty). */
const createNonEmptyUMLDiagram = (
  title: string,
  type: UMLDiagramType,
): ProjectDiagram => {
  const diagram = createEmptyDiagram(title, type);
  const model = diagram.model as any;
  model.elements = {
    'element-1': {
      id: 'element-1',
      name: 'TestClass',
      type: 'Class',
      owner: null,
      bounds: { x: 100, y: 100, width: 200, height: 100 },
    },
  };
  return diagram;
};

/** Create a GrapesJS GUI diagram that has at least one component (i.e. non-empty). */
const createNonEmptyGUIDiagram = (title: string): ProjectDiagram => {
  const diagram = createEmptyDiagram(title, null, 'gui');
  const model = diagram.model as GrapesJSProjectData;
  model.pages[0].frames[0].component.components = [
    { type: 'text', content: 'Hello' },
  ];
  return diagram;
};

/** Create a quantum circuit diagram that has at least one column (i.e. non-empty). */
const createNonEmptyQuantumDiagram = (title: string): ProjectDiagram => {
  const diagram = createEmptyDiagram(title, null, 'quantum');
  const model = diagram.model as QuantumCircuitData;
  model.cols = [['H', 1]];
  return diagram;
};

// ────────────────────────────────────────────────────────────────────────────
// diagramHasContent
// ────────────────────────────────────────────────────────────────────────────

describe('diagramHasContent', () => {
  it('returns false for empty UML diagram (no elements, no relationships)', () => {
    const diagram = createEmptyDiagram('Class Diagram', UMLDiagramType.ClassDiagram);
    expect(diagramHasContent(diagram)).toBe(false);
  });

  it('returns true for UML diagram with elements', () => {
    const diagram = createNonEmptyUMLDiagram('Class Diagram', UMLDiagramType.ClassDiagram);
    expect(diagramHasContent(diagram)).toBe(true);
  });

  it('returns true for UML diagram with only relationships', () => {
    const diagram = createEmptyDiagram('Class Diagram', UMLDiagramType.ClassDiagram);
    const model = diagram.model as any;
    model.relationships = {
      'rel-1': { id: 'rel-1', type: 'ClassBidirectional' },
    };
    expect(diagramHasContent(diagram)).toBe(true);
  });

  it('keeps an Agent diagram with only off-canvas components or SQL configuration', () => {
    const agent = createEmptyDiagram('Agent', UMLDiagramType.AgentDiagram);
    (agent.model as any).components = { skill: { id: 'skill', type: 'AgentSkill', name: 'Review', owner: null } };
    expect(diagramHasContent(agent)).toBe(true);
    delete (agent.model as any).components;
    agent.agentConfigForm = { db: { sqlDatabases: [{ name: 'Orders' }] } };
    expect(diagramHasContent(agent)).toBe(true);
  });

  it('returns false for empty GrapesJS GUI diagram', () => {
    const diagram = createEmptyDiagram('GUI Diagram', null, 'gui');
    expect(diagramHasContent(diagram)).toBe(false);
  });

  it('returns true for GrapesJS diagram with components', () => {
    const diagram = createNonEmptyGUIDiagram('GUI Diagram');
    expect(diagramHasContent(diagram)).toBe(true);
  });

  it('returns false for empty quantum circuit (no cols)', () => {
    const diagram = createEmptyDiagram('Quantum Circuit', null, 'quantum');
    expect(diagramHasContent(diagram)).toBe(false);
  });

  it('returns true for quantum circuit with cols', () => {
    const diagram = createNonEmptyQuantumDiagram('Quantum Circuit');
    expect(diagramHasContent(diagram)).toBe(true);
  });

  it('returns false when model is undefined', () => {
    const diagram: ProjectDiagram = {
      id: 'no-model',
      title: 'No Model',
      lastUpdate: new Date().toISOString(),
    };
    expect(diagramHasContent(diagram)).toBe(false);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// buildExportableProjectPayload
// ────────────────────────────────────────────────────────────────────────────

describe.each([
  ['export', buildExportableProjectPayload],
  ['backend', buildProjectPayloadForBackend],
] as const)('%s diagram selection preservation', (_name, buildPayload) => {
  it('preserves active identities and resolves legacy references before filtering', () => {
    const project = createDefaultProject('Selection', 'desc', 'owner');
    const classA = createNonEmptyUMLDiagram('A', UMLDiagramType.ClassDiagram);
    const classB = createNonEmptyUMLDiagram('B', UMLDiagramType.ClassDiagram);
    const guiA = createNonEmptyGUIDiagram('GUI A');
    const guiB = createNonEmptyGUIDiagram('GUI B');
    guiA.references = { ClassDiagram: 1 } as unknown as ProjectDiagram['references'];
    guiB.references = { ClassDiagram: classB.id };
    project.diagrams.ClassDiagram = [createEmptyDiagram('Empty', UMLDiagramType.ClassDiagram), classA, classB];
    project.diagrams.GUINoCodeDiagram = [createEmptyDiagram('Empty GUI', null, 'gui'), guiA, guiB];
    project.currentDiagramIndices.ClassDiagram = 2;
    project.currentDiagramIndices.GUINoCodeDiagram = 1;
    const original = structuredClone(project);

    const payload = buildPayload(project) as ExportableProjectPayload;
    expect(payload.currentDiagramIndices.ClassDiagram).toBe(1);
    expect(payload.currentDiagramIndices.GUINoCodeDiagram).toBe(0);
    expect(payload.diagrams.GUINoCodeDiagram[0].id).toBe(guiA.id);
    expect(payload.diagrams.GUINoCodeDiagram[0].references?.ClassDiagram).toBe(classA.id);
    expect(payload.diagrams.GUINoCodeDiagram[1].references?.ClassDiagram).toBe(classB.id);
    expect(project).toEqual(original);
  });

  it('selects the first retained diagram when the active one is empty and respects type filters', () => {
    const project = createDefaultProject('Selection', 'desc', 'owner');
    const retained = createNonEmptyUMLDiagram('Retained', UMLDiagramType.ClassDiagram);
    project.diagrams.ClassDiagram = [createEmptyDiagram('Empty', UMLDiagramType.ClassDiagram), retained];
    project.diagrams.GUINoCodeDiagram = [createNonEmptyGUIDiagram('GUI')];
    const payload = buildPayload(project, ['ClassDiagram']) as ExportableProjectPayload;
    expect(payload.currentDiagramIndices.ClassDiagram).toBe(0);
    expect(payload.diagrams.ClassDiagram[0].id).toBe(retained.id);
    expect(payload.diagrams.GUINoCodeDiagram).toBeUndefined();
  });
});

describe('buildExportableProjectPayload', () => {
  it('drops the description the create form used to pre-fill, and keeps a real one', () => {
    const legacy = createDefaultProject('Shop', 'Modern workspace project for UML, GUI and quantum modeling.', 'owner');
    expect(buildExportableProjectPayload(legacy).description).toBe('');
    expect(legacy.description).toBe('Modern workspace project for UML, GUI and quantum modeling.');

    const own = createDefaultProject('Shop', 'An online shop', 'owner');
    expect(buildExportableProjectPayload(own).description).toBe('An online shop');
  });

  it('filters out diagram types where ALL diagrams are empty', () => {
    const project = createDefaultProject('Test Project', 'desc', 'owner');
    // Default project has all empty diagrams
    const payload = buildExportableProjectPayload(project);

    // Every default diagram is empty, so diagrams record should have no keys
    expect(Object.keys(payload.diagrams)).toHaveLength(0);
  });

  it('keeps diagram types with at least one non-empty diagram', () => {
    const project = createDefaultProject('Test Project', 'desc', 'owner');

    // Add a non-empty class diagram
    project.diagrams.ClassDiagram = [
      createNonEmptyUMLDiagram('My Class Diagram', UMLDiagramType.ClassDiagram),
    ];

    const payload = buildExportableProjectPayload(project);

    expect(payload.diagrams['ClassDiagram']).toBeDefined();
    expect(payload.diagrams['ClassDiagram']).toHaveLength(1);
    // Other types remain empty, so they should be excluded
    expect(payload.diagrams['ObjectDiagram']).toBeUndefined();
    expect(payload.diagrams['StateMachineDiagram']).toBeUndefined();
    expect(payload.diagrams['AgentDiagram']).toBeUndefined();
    expect(payload.diagrams['GUINoCodeDiagram']).toBeUndefined();
    expect(payload.diagrams['QuantumCircuitDiagram']).toBeUndefined();
  });

  it('keeps only non-empty diagrams within a type that has a mix', () => {
    const project = createDefaultProject('Test Project', 'desc', 'owner');

    // Mix of empty and non-empty class diagrams
    project.diagrams.ClassDiagram = [
      createEmptyDiagram('Empty Class', UMLDiagramType.ClassDiagram),
      createNonEmptyUMLDiagram('Full Class', UMLDiagramType.ClassDiagram),
      createEmptyDiagram('Another Empty', UMLDiagramType.ClassDiagram),
    ];

    const payload = buildExportableProjectPayload(project);

    expect(payload.diagrams['ClassDiagram']).toBeDefined();
    expect(payload.diagrams['ClassDiagram']).toHaveLength(1);
    expect(payload.diagrams['ClassDiagram'][0].title).toBe('Full Class');
  });

  it('works with selectedDiagramTypes filter', () => {
    const project = createDefaultProject('Test Project', 'desc', 'owner');

    // Make both ClassDiagram and StateMachineDiagram non-empty
    project.diagrams.ClassDiagram = [
      createNonEmptyUMLDiagram('Class', UMLDiagramType.ClassDiagram),
    ];
    project.diagrams.StateMachineDiagram = [
      createNonEmptyUMLDiagram('SM', UMLDiagramType.StateMachineDiagram),
    ];

    // Only select ClassDiagram
    const payload = buildExportableProjectPayload(project, ['ClassDiagram']);

    expect(payload.diagrams['ClassDiagram']).toBeDefined();
    expect(payload.diagrams['StateMachineDiagram']).toBeUndefined();
  });

  it('selectedDiagramTypes filter still applies empty-diagram filtering', () => {
    const project = createDefaultProject('Test Project', 'desc', 'owner');
    // ClassDiagram is empty (default)

    const payload = buildExportableProjectPayload(project, ['ClassDiagram']);

    // Even though ClassDiagram is selected, it is empty so it should be excluded
    expect(payload.diagrams['ClassDiagram']).toBeUndefined();
    expect(Object.keys(payload.diagrams)).toHaveLength(0);
  });

  it('normalizes project name (trims and collapses whitespace to single underscores)', () => {
    const project = createDefaultProject('  My  Cool  Project  ', 'desc', 'owner');
    const payload = buildExportableProjectPayload(project);

    // normalizeProjectName trims then replaces each whitespace run with a single underscore
    expect(payload.name).toBe('My_Cool_Project');
  });

  it('uses "project" as default name when name is empty', () => {
    const project = createDefaultProject('', 'desc', 'owner');
    project.name = '';
    const payload = buildExportableProjectPayload(project);

    expect(payload.name).toBe('project');
  });

  it('preserves project metadata (id, type, schemaVersion, etc.)', () => {
    const project = createDefaultProject('Meta Test', 'a description', 'alice');
    const payload = buildExportableProjectPayload(project);

    expect(payload.id).toBe(project.id);
    expect(payload.type).toBe('Project');
    expect(payload.schemaVersion).toBe(project.schemaVersion);
    expect(payload.description).toBe('a description');
    expect(payload.owner).toBe('alice');
  });

  it('does not mutate the original project', () => {
    const project = createDefaultProject('Original', 'desc', 'owner');
    project.diagrams.ClassDiagram = [
      createNonEmptyUMLDiagram('Class', UMLDiagramType.ClassDiagram),
    ];

    const originalDiagramCount = Object.keys(project.diagrams).length;
    buildExportableProjectPayload(project);

    // Original project should still have all supported diagram types
    expect(Object.keys(project.diagrams)).toHaveLength(originalDiagramCount);
    expect(project.name).toBe('Original');
  });

  it('handles multiple non-empty diagram types', () => {
    const project = createDefaultProject('Multi', 'desc', 'owner');

    project.diagrams.ClassDiagram = [
      createNonEmptyUMLDiagram('Class', UMLDiagramType.ClassDiagram),
    ];
    project.diagrams.GUINoCodeDiagram = [
      createNonEmptyGUIDiagram('GUI'),
    ];
    project.diagrams.QuantumCircuitDiagram = [
      createNonEmptyQuantumDiagram('Quantum'),
    ];

    const payload = buildExportableProjectPayload(project);

    expect(Object.keys(payload.diagrams)).toHaveLength(3);
    expect(payload.diagrams['ClassDiagram']).toBeDefined();
    expect(payload.diagrams['GUINoCodeDiagram']).toBeDefined();
    expect(payload.diagrams['QuantumCircuitDiagram']).toBeDefined();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Round-trip: export -> verify filtering -> simulate import with fillMissing
// ────────────────────────────────────────────────────────────────────────────

describe('round-trip: export filters empty diagrams, import restores them', () => {
  // Goes through the REAL importer. A hand-copied fill function here used to
  // carry its own list of diagram kinds, which hid that the importer's list
  // was missing the Knowledge Graph type.
  const reimport = (project: BesserProject): Promise<BesserProject> =>
    importProjectFromJson(
      new File([JSON.stringify(buildProjectExportEnvelope(project, undefined, { includePersonalization: false }))], 'project.json', {
        type: 'application/json',
      }),
    );

  it('exports the Team Card as TeamDiagram while preserving user profiles and reimports it', async () => {
    const project = createDefaultProject('Team and users', '', 'owner');
    const userDiagram = createNonEmptyUMLDiagram('User Profile', UMLDiagramType.UserDiagram);
    project.diagrams.UserDiagram = [userDiagram];
    project.teamCardModel = {
      ...(userDiagram.model as UMLModel),
      elements: { team: { id: 'team', type: 'UserModelName', className: 'Group', name: 'Team' } },
    } as unknown as UMLModel;
    const envelope = buildProjectExportEnvelope(project, undefined, { includePersonalization: false });
    expect(envelope.project.diagrams.TeamDiagram[0].model).toMatchObject({ type: 'TeamDiagram', elements: { team: { className: 'Group' } } });
    expect(envelope.project.diagrams.UserDiagram[0].model).toMatchObject({ type: 'UserDiagram' });
    expect(envelope.project.teamCardModel).toBeUndefined();
    expect(project.teamCardModel.type).toBe('UserDiagram');
    const imported = await importProjectFromJson(new File([JSON.stringify(envelope)], 'team.json', { type: 'application/json' }));
    expect(imported.teamCardModel).toMatchObject({ type: 'UserDiagram', elements: { team: { className: 'Group' } } });
    expect(imported.diagrams.UserDiagram[0].model).toMatchObject({ type: 'UserDiagram' });
    expect((imported.diagrams as Record<string, unknown>).TeamDiagram).toBeUndefined();
  });

  it('includes the Team card only when selected in a partial export', () => {
    const project = createDefaultProject('Team and users', '', 'owner');
    project.diagrams.UserDiagram = [createNonEmptyUMLDiagram('User Profile', UMLDiagramType.UserDiagram)];
    project.teamCardModel = createNonEmptyUMLDiagram('Team', UMLDiagramType.UserDiagram).model as UMLModel;
    const team = buildProjectExportEnvelope(project, ['TeamDiagram'], { includePersonalization: false });
    expect(team.project.diagrams.TeamDiagram).toHaveLength(1);
    expect(team.project.diagrams.UserDiagram).toBeUndefined();
    const users = buildProjectExportEnvelope(project, ['UserDiagram'], { includePersonalization: false });
    expect(users.project.diagrams.TeamDiagram).toBeUndefined();
    expect(users.project.teamCardModel).toBeUndefined();
  });

  it('still imports earlier project JSON with a teamCardModel', async () => {
    const project = createDefaultProject('Old card', '', 'owner');
    project.teamCardModel = createNonEmptyUMLDiagram('Team', UMLDiagramType.UserDiagram).model as UMLModel;
    const file = new File([JSON.stringify({ project })], 'old-team.json', { type: 'application/json' });
    const imported = await importProjectFromJson(file);
    expect(imported.teamCardModel).toEqual(project.teamCardModel);
  });

  it('export excludes empty diagrams, import restores all types', async () => {
    // 1. Create a project with only ClassDiagram having content
    const project = createDefaultProject('Round Trip', 'test', 'owner');
    project.diagrams.ClassDiagram = [
      createNonEmptyUMLDiagram('My Class', UMLDiagramType.ClassDiagram),
    ];

    // 2. Export: empty diagram types should be filtered out
    const exported = buildExportableProjectPayload(project);
    expect(Object.keys(exported.diagrams)).toHaveLength(1);
    expect(exported.diagrams['ClassDiagram']).toBeDefined();
    expect(exported.diagrams['ObjectDiagram']).toBeUndefined();
    expect(exported.diagrams['GUINoCodeDiagram']).toBeUndefined();
    expect(exported.diagrams['QuantumCircuitDiagram']).toBeUndefined();
    expect(exported.diagrams['KnowledgeGraphDiagram']).toBeUndefined();

    // 3. Import restores all diagram types
    const restored = await reimport(project);

    for (const type of ALL_DIAGRAM_TYPES) {
      expect(restored.diagrams[type]).toBeDefined();
      expect(Array.isArray(restored.diagrams[type])).toBe(true);
      expect(restored.diagrams[type].length).toBeGreaterThanOrEqual(1);
    }

    // 4. The original non-empty ClassDiagram content is preserved
    const classModel = restored.diagrams.ClassDiagram[0].model as any;
    expect(classModel.elements).toBeDefined();
    expect(Object.keys(classModel.elements).length).toBeGreaterThan(0);
  });

  it('fully empty project round-trips: export has no diagrams, import restores all empty', async () => {
    const project = createDefaultProject('Empty Project', '', 'owner');

    // Export: all empty -> no diagram types in payload
    const exported = buildExportableProjectPayload(project);
    expect(Object.keys(exported.diagrams)).toHaveLength(0);

    const restored = await reimport(project);

    for (const type of ALL_DIAGRAM_TYPES) {
      expect(restored.diagrams[type]).toBeDefined();
      expect(restored.diagrams[type]).toHaveLength(1);
    }
  });

  it('restores each non-UML type with its own kind of model', async () => {
    const restored = await reimport(createDefaultProject('Kinds', '', 'owner'));

    expect(restored.diagrams.GUINoCodeDiagram[0].model).toHaveProperty('pages');
    expect(restored.diagrams.QuantumCircuitDiagram[0].model).toHaveProperty('cols');
    expect(restored.diagrams.KnowledgeGraphDiagram[0].model).toMatchObject({ type: 'KnowledgeGraphDiagram', nodes: [], edges: [] });
  });
});

// ────────────────────────────────────────────────────────────────────────────
// buildProjectExportEnvelope
// ────────────────────────────────────────────────────────────────────────────

// ────────────────────────────────────────────────────────────────────────────
// buildProjectPayloadForBackend — lineage strip
// ────────────────────────────────────────────────────────────────────────────

describe('buildProjectPayloadForBackend lineage strip', () => {
  /** A project with one non-empty Component diagram carrying lineage. */
  const projectWithLineage = (): BesserProject => {
    const project = createDefaultProject('Lineage', 'desc', 'owner');
    const derived = createNonEmptyUMLDiagram('Component Diagram', UMLDiagramType.ComponentDiagram);
    derived.derivedFrom = {
      sourceDiagramId: 'bpmn-1',
      sourceDiagramType: 'BPMN',
      derivationKind: 'bpmn-to-component',
      derivedAt: '2026-06-06T00:00:00.000Z',
      sourceModelHash: 'deadbeef',
    };
    project.diagrams.ComponentDiagram = [derived];
    project.elementLineage = { [derived.id]: { 'derived-el': 'source-el' } };
    return project;
  };

  it('strips derivedFrom from every diagram in the backend payload', () => {
    const payload = buildProjectPayloadForBackend(projectWithLineage());
    for (const arr of Object.values(payload.diagrams as Record<string, ProjectDiagram[]>)) {
      for (const diagram of arr) {
        expect(diagram.derivedFrom).toBeUndefined();
      }
    }
  });

  it('strips elementLineage from the backend payload', () => {
    const payload = buildProjectPayloadForBackend(projectWithLineage());
    expect(payload.elementLineage).toBeUndefined();
  });

  it('keeps the assistant conversation in the project file but not in the backend payload (BESSER#745)', () => {
    const project = projectWithLineage();
    project.assistantConversation = {
      turns: [{ role: 'user', content: 'A library system' }],
      updatedAt: '2026-11-08T00:00:00Z',
    };
    expect(buildProjectPayloadForBackend(project).assistantConversation).toBeUndefined();
    expect(buildProjectExportEnvelope(project).project.assistantConversation).toEqual(project.assistantConversation);
  });

  it('does not mutate the source project (clone-only strip)', () => {
    const project = projectWithLineage();
    buildProjectPayloadForBackend(project);
    expect(project.elementLineage).toBeDefined();
    expect(project.diagrams.ComponentDiagram[0].derivedFrom).toBeDefined();
  });

  it('buildExportableProjectPayload KEEPS lineage (WME round-trip path)', () => {
    const payload = buildExportableProjectPayload(projectWithLineage());
    expect(payload.elementLineage).toBeDefined();
    expect(payload.diagrams.ComponentDiagram?.[0]?.derivedFrom).toBeDefined();
  });
});

// buildProjectExportEnvelope
// ────────────────────────────────────────────────────────────────────────────

describe('buildProjectExportEnvelope', () => {
  it('preserves Component binding and relationship IDs through export, import, and reopening', async () => {
    const project = createDefaultProject('Bound components', '', '');
    const diagram = createEmptyDiagram('Components', UMLDiagramType.ComponentDiagram);
    const model = diagram.model as UMLModel;
    const bounds = { x: 0, y: 0, width: 120, height: 80 };
    const component = { owner: null, bounds, type: 'Component' } as const;
    const socket = { owner: null, bounds, type: 'ComponentInterface' } as const;
    const agent = { ...component, id: 'agent', name: 'Agent', stereotype: 'solution' };
    const skill = { ...component, id: 'skill', name: 'Repository', stereotype: 'skill' };
    model.elements = {
      agent,
      skill,
      query: { ...socket, id: 'query', name: 'Query' },
      read: { ...socket, id: 'read', name: 'Read' },
      write: { ...socket, id: 'write', name: 'Write' },
    };
    const relationship = (id: string, type: UMLRelationship['type'], source: string, target: string): UMLRelationship => ({
      id, type, name: '', owner: null, bounds,
      source: { element: source, direction: 'Right' as UMLRelationship['source']['direction'] },
      target: { element: target, direction: 'Left' as UMLRelationship['target']['direction'] },
      path: [{ x: 0, y: 0 }, { x: 120, y: 0 }],
    });
    const dependency: UMLComponentDependency = {
      ...relationship('agent-knows-repository', 'ComponentDependency', agent.id, skill.id),
      stereotype: 'knows',
      interfaceBinding: { required: 'query', provided: 'read' },
    };
    model.relationships = {
      [dependency.id]: dependency,
      'require-query': relationship('require-query', 'ComponentInterfaceRequired', agent.id, 'query'),
      'provide-read': relationship('provide-read', 'ComponentInterfaceProvided', skill.id, 'read'),
      'provide-write': relationship('provide-write', 'ComponentInterfaceProvided', skill.id, 'write'),
    };
    project.diagrams.ComponentDiagram = [diagram];

    const backend = buildProjectPayloadForBackend(project, ['ComponentDiagram']) as ExportableProjectPayload;
    expect(backend.diagrams.ComponentDiagram[0].model).toEqual(model);

    const exported = buildProjectExportEnvelope(project, ['ComponentDiagram'], { includePersonalization: false });
    const imported = await importProjectFromJson(new File([JSON.stringify(exported)], 'project.json'));
    expect(imported.diagrams.ComponentDiagram[0].model).toEqual(model);
    const reopened = ProjectStorageRepository.loadProject(imported.id);
    expect(reopened?.diagrams.ComponentDiagram[0].model).toEqual(model);
  });

  it('round-trips configured Agent resources and derived element lineage through project JSON', async () => {
    const project = createDefaultProject('Configured resources', '', '');
    const agent = createEmptyDiagram('Agent', UMLDiagramType.AgentDiagram);
    (agent.model as any).components = {
      skill: { id: 'skill', type: 'AgentSkill', name: 'Review', owner: null },
      llm: { id: 'llm', type: 'AgentLLM', name: 'GPT model', owner: null },
    };
    agent.agentConfigForm = { db: { sqlDatabases: [{ name: 'Orders' }] } };
    project.diagrams.AgentDiagram = [agent];

    const bpmn = createNonEmptyUMLDiagram('Process', UMLDiagramType.BPMN);
    (bpmn.model as any).elements['element-1'].agentDiagramRef = agent.id;
    project.diagrams.BPMN = [bpmn];
    const derived = createNonEmptyUMLDiagram('Components', UMLDiagramType.ComponentDiagram);
    derived.derivedFrom = {
      sourceDiagramId: bpmn.id,
      sourceDiagramType: 'BPMN',
      derivationKind: 'bpmn-to-component',
      derivedAt: '2026-10-01T00:00:00.000Z',
      sourceModelHash: 'source-hash',
    };
    project.diagrams.ComponentDiagram = [derived];
    project.elementLineage = { [derived.id]: { 'element-1': 'element-1' } };

    const exported = buildProjectExportEnvelope(project, undefined, { includePersonalization: false });
    const file = new File([JSON.stringify(exported)], 'project.json', { type: 'application/json' });
    const imported = await importProjectFromJson(file);
    expect((imported.diagrams.AgentDiagram[0].model as any).components).toEqual((agent.model as any).components);
    expect(imported.diagrams.AgentDiagram[0].agentConfigForm).toEqual(agent.agentConfigForm);
    expect((imported.diagrams.BPMN[0].model as any).elements['element-1'].agentDiagramRef).toBe(agent.id);
    expect(imported.diagrams.ComponentDiagram[0].derivedFrom).toEqual(derived.derivedFrom);
    expect(imported.elementLineage?.[derived.id]).toEqual(project.elementLineage[derived.id]);
    const reloaded = ProjectStorageRepository.loadProject(imported.id);
    expect((reloaded?.diagrams.AgentDiagram[0].model as any).components).toEqual((agent.model as any).components);
    expect(reloaded?.diagrams.AgentDiagram[0].agentConfigForm).toEqual(agent.agentConfigForm);
    expect(reloaded?.elementLineage?.[derived.id]).toEqual(project.elementLineage[derived.id]);
  });

  it('pins the envelope version to the literal "2.0.0" (backend re-import contract)', () => {
    const project = createDefaultProject('Envelope Version', 'desc', 'owner');
    const env = buildProjectExportEnvelope(project);
    expect(env.version).toBe('2.0.0');
  });

  it('emits exportedAt as a valid ISO-8601 string issued within the last 5 seconds', () => {
    const project = createDefaultProject('Envelope Time', 'desc', 'owner');
    const before = Date.now();
    const env = buildProjectExportEnvelope(project);
    const after = Date.now();

    // Round-trip pins the canonical ISO format (guards against timezone bugs)
    expect(new Date(env.exportedAt).toISOString()).toBe(env.exportedAt);

    // Issued during this test (allow up to 5 s of slack on slow CI)
    const ts = new Date(env.exportedAt).getTime();
    expect(Math.abs(Date.now() - ts)).toBeLessThan(5000);
    expect(ts).toBeGreaterThanOrEqual(before - 1);
    expect(ts).toBeLessThanOrEqual(after + 1);
  });

  it('forwards (project, diagramTypes) to buildExportableProjectPayload', () => {
    const project = createDefaultProject('Envelope Forwarding', 'desc', 'owner');
    project.diagrams.ClassDiagram = [
      createNonEmptyUMLDiagram('Class', UMLDiagramType.ClassDiagram),
    ];
    project.diagrams.StateMachineDiagram = [
      createNonEmptyUMLDiagram('SM', UMLDiagramType.StateMachineDiagram),
    ];

    const diagramTypes: SupportedDiagramType[] = ['ClassDiagram'];

    const env = buildProjectExportEnvelope(project, diagramTypes);
    const direct = buildExportableProjectPayload(project, diagramTypes);

    // Composition is pinned: any future change that drops the diagramTypes
    // argument (or otherwise diverges from buildExportableProjectPayload)
    // will fail this assertion.
    expect(env.project).toEqual(direct);

    // Sanity: filter actually applied
    expect(env.project.diagrams['ClassDiagram']).toBeDefined();
    expect(env.project.diagrams['StateMachineDiagram']).toBeUndefined();
  });
});
