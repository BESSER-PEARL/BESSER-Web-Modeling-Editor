import { importProjectFromBUML, importProjectFromJson } from '../projectImport';
import { LocalStorageRepository } from '../../storage/local-storage-repository';
import { ProjectStorageRepository } from '../../storage/ProjectStorageRepository';
import { buildProjectExportEnvelope } from '../../../utils/projectExportUtils';
import {
  ALL_DIAGRAM_TYPES,
  PROJECT_SCHEMA_VERSION,
  createDefaultProject,
  isGrapesJSProjectData,
  isKnowledgeGraphData,
  isQuantumCircuitData,
  isUMLModel,
  type BesserProject,
  type KnowledgeGraphData,
} from '../../../types/project';
import {
  localStorageActiveAgentConfiguration,
  localStorageAgentBaseModels,
  localStorageAgentConfigurations,
  localStorageLatestProject,
  localStorageProjectPrefix,
  localStorageUserProfiles,
} from '../../../constants/constant';

// Mock react-toastify (imported transitively by ProjectStorageRepository's
// quota check and directly by projectImport's v3-migration notice). The
// factory is hoisted but the arrow defers the dereference to call time,
// so the const below is initialized first (same pattern as
// features/import/__tests__/useImportDiagram.test.ts).
const toastInfo = vi.fn();
const toastWarning = vi.fn();
vi.mock('react-toastify', () => ({
  toast: {
    warning: (...args: any[]) => toastWarning(...args),
    error: vi.fn(),
    success: vi.fn(),
    info: (...args: any[]) => toastInfo(...args),
  },
}));

vi.mock('../../../../features/assistant/hooks/useModelInjection', () => ({ centerEditorViewport: vi.fn() }));

type AnyModel = Record<string, any>;

/** Develop-era v3 AgentDiagram model with one flat transition. */
const v3AgentModel = (): AnyModel => ({
  version: '3.0.0',
  type: 'AgentDiagram',
  size: { width: 100, height: 100 },
  elements: {},
  interactive: { elements: {}, relationships: {} },
  relationships: {
    r1: {
      id: 'r1',
      name: '',
      type: 'AgentStateTransition',
      owner: null,
      bounds: { x: 0, y: 0, width: 1, height: 1 },
      source: { element: 'r1-src', direction: 'Right' },
      target: { element: 'r1-tgt', direction: 'Left' },
      path: [{ x: 0, y: 0 }],
      isManuallyLayouted: false,
      condition: 'when_intent_matched',
      conditionValue: 'Greeting_intent',
    },
  },
  assessments: {},
});

const v3UserModel = (): AnyModel => ({
  version: '3.0.0',
  type: 'UserDiagram',
  size: { width: 10, height: 10 },
  elements: {},
  relationships: {},
  interactive: { elements: {}, relationships: {} },
  assessments: {},
});

const envelopeFile = (envelope: Record<string, unknown>): File =>
  new File([JSON.stringify(envelope)], 'project.json', { type: 'application/json' });

const baseEnvelope = (): Record<string, unknown> => ({
  project: createDefaultProject('Imported', 'desc', 'owner'),
  exportedAt: new Date().toISOString(),
  version: '2.0.0',
});

describe('importProjectFromJson personalization merge', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores bundled develop-era (v3) personalization as v4 at rest', async () => {
    const envelope = {
      ...baseEnvelope(),
      agentConfigurations: [
        {
          id: 'config-1',
          name: 'CoolConfig',
          savedAt: new Date().toISOString(),
          config: {},
          baseAgentModel: v3AgentModel(),
          originalAgentModel: v3AgentModel(),
          personalizedAgentModel: v3AgentModel(),
        },
      ],
      userProfiles: [
        { id: 'profile-1', name: 'Teenager', savedAt: new Date().toISOString(), model: v3UserModel() },
      ],
      agentProfileMappings: [
        {
          id: 'mapping-1',
          userProfileId: 'profile-1',
          userProfileName: 'Teenager',
          agentConfigurationId: 'config-1',
          agentConfigurationName: 'CoolConfig',
          savedAt: new Date().toISOString(),
        },
      ],
      activeAgentConfigurationId: 'config-1',
      agentBaseModels: { 'agent-diagram-1': v3AgentModel() },
    };

    await importProjectFromJson(envelopeFile(envelope));

    const [config] = LocalStorageRepository.getAgentConfigurations();
    expect(config.id).toBe('config-1');
    expect(isUMLModel(config.baseAgentModel)).toBe(true);
    expect((config.baseAgentModel as AnyModel).version).toBe('4.0.0');
    expect((config.personalizedAgentModel as AnyModel).version).toBe('4.0.0');

    const [profile] = LocalStorageRepository.getUserProfiles();
    expect(profile.id).toBe('profile-1');
    expect(isUMLModel(profile.model)).toBe(true);

    const mappings = LocalStorageRepository.getAgentProfileConfigurationMappings();
    expect(mappings.map((m) => m.id)).toEqual(['mapping-1']);

    const base = LocalStorageRepository.getAgentBaseModel('agent-diagram-1') as AnyModel;
    expect(isUMLModel(base)).toBe(true);
    const edge = base.edges.find((e: AnyModel) => e.id === 'r1');
    expect(edge.data.transitionType).toBe('predefined');
    expect(edge.data.predefined.intentName).toBe('Greeting_intent');

    expect(LocalStorageRepository.getActiveAgentConfigurationId()).toBe('config-1');
  });

  it('keeps existing entries on id collision and existing active id', async () => {
    // Seed user state before importing.
    localStorage.setItem(
      localStorageUserProfiles,
      JSON.stringify([{ id: 'profile-1', name: 'Mine', savedAt: new Date().toISOString(), model: v3UserModel() }]),
    );
    LocalStorageRepository.setActiveAgentConfigurationId('mine-active');

    const envelope = {
      ...baseEnvelope(),
      userProfiles: [
        { id: 'profile-1', name: 'Imported', savedAt: new Date().toISOString(), model: v3UserModel() },
        { id: 'profile-2', name: 'New', savedAt: new Date().toISOString(), model: v3UserModel() },
      ],
      agentConfigurations: [
        {
          id: 'config-1',
          name: 'Imported',
          savedAt: new Date().toISOString(),
          config: {},
          baseAgentModel: null,
          originalAgentModel: null,
          personalizedAgentModel: null,
        },
      ],
      activeAgentConfigurationId: 'config-1',
    };

    await importProjectFromJson(envelopeFile(envelope));

    const profiles = LocalStorageRepository.getUserProfiles();
    expect(profiles).toHaveLength(2);
    expect(profiles.find((p) => p.id === 'profile-1')?.name).toBe('Mine');
    expect(profiles.find((p) => p.id === 'profile-2')?.name).toBe('New');

    // Importing never steals the active configuration pointer.
    expect(LocalStorageRepository.getActiveAgentConfigurationId()).toBe('mine-active');
  });

  it('does not touch personalization keys when the envelope carries none', async () => {
    await importProjectFromJson(envelopeFile(baseEnvelope()));

    expect(localStorage.getItem(localStorageAgentConfigurations)).toBeNull();
    expect(localStorage.getItem(localStorageUserProfiles)).toBeNull();
    expect(localStorage.getItem(localStorageAgentBaseModels)).toBeNull();
    expect(localStorage.getItem(localStorageActiveAgentConfiguration)).toBeNull();
  });

  it('treats a null activeAgentConfigurationId (gym template default) as absent', async () => {
    const envelope = {
      ...baseEnvelope(),
      activeAgentConfigurationId: null,
    };

    await importProjectFromJson(envelopeFile(envelope));

    expect(localStorage.getItem(localStorageActiveAgentConfiguration)).toBeNull();
  });

  it('does not apply an active id that resolves to no stored configuration', async () => {
    const envelope = {
      ...baseEnvelope(),
      activeAgentConfigurationId: 'ghost-config',
    };

    await importProjectFromJson(envelopeFile(envelope));

    expect(LocalStorageRepository.getActiveAgentConfigurationId()).toBeNull();
  });
});

/** Minimal develop-era v3 ClassDiagram model with one class. */
const v3ClassModel = (): AnyModel => ({
  version: '3.0.0',
  type: 'ClassDiagram',
  size: { width: 100, height: 100 },
  interactive: { elements: {}, relationships: {} },
  elements: {
    'el-1': {
      id: 'el-1',
      type: 'Class',
      name: 'Foo',
      owner: null,
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      attributes: [],
      methods: [],
    },
  },
  relationships: {},
  assessments: {},
});

/** Canonical v4 ClassDiagram model. */
const v4ClassModel = (): AnyModel => ({
  version: '4.0.0',
  id: 'm-1',
  title: 'Modern Class',
  type: 'ClassDiagram',
  nodes: [],
  edges: [],
});

/** Old-webapp export: per-type single diagram objects, not arrays. */
const oldWebappEnvelope = (model: AnyModel): Record<string, unknown> => ({
  project: {
    name: 'Legacy Project',
    description: 'old webapp export',
    owner: 'owner',
    diagrams: {
      ClassDiagram: {
        title: 'Legacy Class',
        model,
        lastUpdate: '2024-01-01T00:00:00.000Z',
      },
    },
  },
});

describe('importProjectFromJson legacy format migration', () => {
  beforeEach(() => {
    localStorage.clear();
    toastInfo.mockClear();
    toastWarning.mockClear();
  });

  it('migrates v3 models in old-webapp exports to v4 before stamping the current schema version', async () => {
    const project = await importProjectFromJson(envelopeFile(oldWebappEnvelope(v3ClassModel())));

    expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(Array.isArray(project.diagrams.ClassDiagram)).toBe(true);
    expect(project.diagrams.ClassDiagram).toHaveLength(1);

    const model = project.diagrams.ClassDiagram[0].model as AnyModel;
    expect(isUMLModel(model)).toBe(true);
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0].data.name).toBe('Foo');

    // Missing types are filled as empty arrays, not objects.
    expect(Array.isArray(project.diagrams.ObjectDiagram)).toBe(true);
    expect(Array.isArray(project.diagrams.AgentDiagram)).toBe(true);

    // The user is told their file was lifted from the v3 schema.
    expect(toastInfo).toHaveBeenCalledTimes(1);
    expect(String(toastInfo.mock.calls[0]?.[0])).toMatch(/v3 schema/i);
  });

  it('migrates raw bare v3 diagram imports to v4', async () => {
    const bare = {
      id: 'bare-1',
      title: 'Bare v3 Diagram',
      model: v3ClassModel(),
    };

    const project = await importProjectFromJson(envelopeFile(bare));

    expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(Array.isArray(project.diagrams.ClassDiagram)).toBe(true);
    const model = project.diagrams.ClassDiagram[0].model as AnyModel;
    expect(isUMLModel(model)).toBe(true);
    expect(model.nodes).toHaveLength(1);
    expect(toastInfo).toHaveBeenCalledTimes(1);
  });

  it('passes raw bare v4 diagram imports through untouched', async () => {
    const bare = {
      id: 'bare-2',
      title: 'Bare v4 Diagram',
      model: v4ClassModel(),
    };

    const project = await importProjectFromJson(envelopeFile(bare));

    expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(project.diagrams.ClassDiagram[0].model).toEqual(v4ClassModel());
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it('imports an old-webapp project whose v3 model fails migration, keeping that diagram v3 (read-only)', async () => {
    // A model of another diagram kind still throws in the converter
    // (malformed rows it can recognise are skipped or repaired instead).
    const corrupt = v3ClassModel();
    corrupt.type = 'StateMachineDiagram';

    const project = await importProjectFromJson(envelopeFile(oldWebappEnvelope(corrupt)));

    const stored = ProjectStorageRepository.loadProject(project.id)!;
    expect(stored.diagrams.ClassDiagram[0].model).toMatchObject({ elements: corrupt.elements });
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(String(toastWarning.mock.calls[0]?.[0])).toContain('Legacy Class');
  });

  // An imported v3 project used to stay stored as v3 (and get a _v3backup on
  // the next load) until its first edit.
  it('stores a V2 envelope with v3 models migrated, without a pre-migration backup', async () => {
    const project = createDefaultProject('V2 Era', 'desc', 'owner');
    (project as AnyModel).schemaVersion = 2;
    project.diagrams.ClassDiagram = [
      {
        id: 'cd-1',
        title: 'Legacy Class',
        model: v3ClassModel() as any,
        lastUpdate: '2024-01-01T00:00:00.000Z',
      },
    ];

    const envelope = { project, exportedAt: new Date().toISOString(), version: '2.0.0' };
    const imported = await importProjectFromJson(envelopeFile(envelope));
    expect(imported.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(isUMLModel(imported.diagrams.ClassDiagram[0].model)).toBe(true);

    const key = `${localStorageProjectPrefix}${imported.id}`;
    const raw = JSON.parse(localStorage.getItem(key)!);
    expect(raw.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(isUMLModel(raw.diagrams.ClassDiagram[0].model)).toBe(true);

    expect(ProjectStorageRepository.loadProject(imported.id)).not.toBeNull();
    expect(localStorage.getItem(`${key}_v3backup`)).toBeNull();
  });
});

// Live report: importing a .py project whose name already exists created a
// second, indistinguishable project; and the backend's buml->json emitted v3
// direction names ("Right", "Up") as v4 edge handles, so React Flow dropped
// every edge of the imported diagrams.
describe('importProjectFromBUML', () => {
  const bumlFile = () => new File(['# buml'], 'library.py', { type: 'text/x-python' });
  const backendProject = () => {
    const project = createDefaultProject('Library', '', '') as any;
    project.diagrams.ClassDiagram[0].model = {
      ...project.diagrams.ClassDiagram[0].model,
      nodes: [
        { id: 'a', type: 'class', position: { x: 0, y: 0 }, width: 100, height: 60, measured: { width: 100, height: 60 }, data: { name: 'A' } },
        { id: 'b', type: 'class', position: { x: 300, y: 0 }, width: 100, height: 60, measured: { width: 100, height: 60 }, data: { name: 'B' } },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b', type: 'ClassBidirectional', sourceHandle: 'Right', targetHandle: 'Left', data: { points: [] } },
        { id: 'e2', source: 'a', target: 'b', type: 'ClassBidirectional', sourceHandle: 'Up', targetHandle: 'Bottomleft', data: { points: [] } },
        { id: 'e3', source: 'a', target: 'e1', type: 'ClassLinkRel', sourceHandle: 'Center', targetHandle: 'top-left', data: { points: [] } },
      ],
    };
    return { project, exportedAt: new Date().toISOString(), version: '2.0.0' };
  };

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => backendProject() })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('suffixes the name when a project with the same name already exists', async () => {
    const first = await importProjectFromBUML(bumlFile());
    const second = await importProjectFromBUML(bumlFile());
    const third = await importProjectFromBUML(bumlFile());
    expect(first.name).toBe('Library');
    expect(second.name).toBe('Library (2)');
    expect(third.name).toBe('Library (3)');
    const stored = JSON.parse(localStorage.getItem(`${localStorageProjectPrefix}${second.id}`)!);
    expect(stored.name).toBe('Library (2)');
  });

  it('normalises v3 direction handles on imported v4 edges, keeping valid ids', async () => {
    const imported = await importProjectFromBUML(bumlFile());
    const edges = (imported.diagrams.ClassDiagram[0].model as any).edges;
    expect(edges.map((e: any) => [e.sourceHandle, e.targetHandle])).toEqual([
      ['right', 'left'],
      ['top', 'bottom-left'],
      ['Center', 'top-left'],
    ]);
  });
});

// Live: "Import failed: Failed to import project: Unexpected token ..." —
// a doubled prefix and a raw parser error in the toast.
describe('importProjectFromJson failure messages', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['not JSON', '{"project": ', 'The file is not valid JSON.'],
    ['an unknown structure', '{"hello": "world"}', 'The file is not a BESSER project or diagram export.'],
  ])('%s: one clear sentence, details only in the console', async (_label, content, message) => {
    const file = new File([content], 'project.json', { type: 'application/json' });
    await expect(importProjectFromJson(file)).rejects.toThrow(new Error(message));
    expect(console.error).toHaveBeenCalled();
  });
});

const asFile = (value: unknown) => new File([JSON.stringify(value)], 'project.json', { type: 'application/json' });

const kgModel = (): KnowledgeGraphData => ({
  type: 'KnowledgeGraphDiagram',
  version: '1.0.0',
  nodes: [{ id: 'n1', nodeType: 'class', label: 'Person', iri: 'http://ex.org/onto#Person' }],
  edges: [],
});

// The model file of a real repo (written by a test script, not the editor): the import
// accepted it, and opening the project then failed with "Project not found".
const invalidProject = {
  id: 'live659',
  type: 'BesserProject',
  name: 'Live659',
  createdAt: '2026-11-02T00:00:00Z',
  diagrams: { ClassDiagram: [{ id: 'c1', title: 'Class Diagram', model: { elements: {}, relationships: {} } }] },
  currentDiagramIndices: { ClassDiagram: 0 },
};

describe('importProjectFromJson: empty diagrams are re-created with the right model', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  // Export strips empty diagrams, so every re-imported project goes through the
  // "fill the missing ones" step for the types the user never touched.
  const exportedAndReimported = async (project: BesserProject): Promise<BesserProject> =>
    importProjectFromJson(asFile(buildProjectExportEnvelope(project, undefined, { includePersonalization: false })));

  it('gives the Knowledge Graph slot a knowledge-graph model, not a GrapesJS one', async () => {
    const imported = await exportedAndReimported(createDefaultProject('P', '', 'me'));

    const model = imported.diagrams.KnowledgeGraphDiagram[0].model;
    expect(isKnowledgeGraphData(model)).toBe(true);
    expect(isGrapesJSProjectData(model)).toBe(false);
    expect(model).toMatchObject({ type: 'KnowledgeGraphDiagram', nodes: [], edges: [] });
  });

  it('still gives the GUI and Quantum slots their own models', async () => {
    const imported = await exportedAndReimported(createDefaultProject('P', '', 'me'));

    expect(isGrapesJSProjectData(imported.diagrams.GUINoCodeDiagram[0].model)).toBe(true);
    expect(isQuantumCircuitData(imported.diagrams.QuantumCircuitDiagram[0].model)).toBe(true);
  });

  it('keeps a Knowledge Graph diagram that has content', async () => {
    const project = createDefaultProject('P', '', 'me');
    project.diagrams.KnowledgeGraphDiagram[0] = { ...project.diagrams.KnowledgeGraphDiagram[0], model: kgModel() };

    const imported = await exportedAndReimported(project);

    expect(imported.diagrams.KnowledgeGraphDiagram[0].model).toEqual(kgModel());
  });

  it('persists the filled project, so the editor loads the same thing', async () => {
    const imported = await exportedAndReimported(createDefaultProject('P', '', 'me'));

    const stored = ProjectStorageRepository.loadProject(imported.id)!;
    expect(isKnowledgeGraphData(stored.diagrams.KnowledgeGraphDiagram[0].model)).toBe(true);
  });

  it('imports a bare project, as "Share as gist" and the old GitHub sidebar write it', async () => {
    // Shaped like a real gist/sidebar file: the stored project itself, no export
    // envelope, written before the Knowledge Graph slot existed.
    const project = createDefaultProject('OCL_Gen', '', 'Fitash');
    const classDiagram = project.diagrams.ClassDiagram[0];
    // A v3 class model, as the editor saved it then (a new project here is already v4).
    classDiagram.model = {
      version: '3.0.0',
      type: 'ClassDiagram',
      size: { width: 1400, height: 740 },
      elements: { g1: { id: 'g1', name: 'Generator', type: 'Class', owner: null, attributes: [], methods: [] } },
      relationships: {},
      interactive: { elements: {}, relationships: {} },
      assessments: {},
    } as unknown as typeof classDiagram.model;
    const { KnowledgeGraphDiagram: _kg, ...diagramsWithoutKg } = project.diagrams;
    const bare = { ...project, schemaVersion: 5, diagrams: diagramsWithoutKg };

    const imported = await importProjectFromJson(asFile(bare));

    expect(imported.name).toBe('OCL_Gen');
    expect(imported.id).not.toBe(project.id);
    // Its v3 class model is lifted to v4 on import.
    expect((imported.diagrams.ClassDiagram[0].model as { nodes: Array<{ id: string }> }).nodes.map((node) => node.id)).toEqual(['g1']);
    expect(isKnowledgeGraphData(imported.diagrams.KnowledgeGraphDiagram[0].model)).toBe(true);
    expect(ProjectStorageRepository.loadProject(imported.id)?.name).toBe('OCL_Gen');
  });

  it('refuses a project the editor could not open, and stores nothing', async () => {
    await expect(importProjectFromJson(asFile(invalidProject))).rejects.toThrow('not a valid BESSER project');
    await expect(importProjectFromJson(asFile({ project: invalidProject }))).rejects.toThrow('not a valid BESSER project');
    expect(ProjectStorageRepository.getAllProjects()).toEqual([]);
  });

  it('says the file is not valid JSON only for a file that is not JSON', async () => {
    await expect(importProjectFromJson(new File(['{ not json'], 'x.json'))).rejects.toThrow(/not valid JSON/);
    await expect(importProjectFromJson(asFile({ hello: 'world' }))).rejects.toThrow(/not a BESSER project/);
    await expect(importProjectFromJson(asFile({ hello: 'world' }))).rejects.not.toThrow(/valid JSON/);
  });

  it('fills every other type of a single-diagram file too', async () => {
    const single = { title: 'Solo', model: { type: 'ClassDiagram', elements: {}, relationships: {} } };

    const imported = await importProjectFromJson(asFile(single));

    for (const type of ALL_DIAGRAM_TYPES) expect(imported.diagrams[type].length).toBeGreaterThanOrEqual(1);
    expect(isKnowledgeGraphData(imported.diagrams.KnowledgeGraphDiagram[0].model)).toBe(true);
  });
});

describe('importProjectFromJson: element and diagram locks', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps the locks of an exported project', async () => {
    const project = createDefaultProject('P', '', 'me');
    const model: AnyModel = {
      version: '4.0.0',
      id: 'm',
      title: 'Class Diagram',
      type: 'ClassDiagram',
      locked: true,
      nodes: [
        {
          id: 'A',
          type: 'class',
          position: { x: 0, y: 0 },
          width: 160,
          height: 100,
          measured: { width: 160, height: 100 },
          data: { name: 'A', attributes: [], methods: [] },
          locked: true,
        },
      ],
      edges: [],
      assessments: {},
    };
    project.diagrams.ClassDiagram[0] = { ...project.diagrams.ClassDiagram[0], model: model as any };

    const imported = await importProjectFromJson(
      asFile(buildProjectExportEnvelope(project, undefined, { includePersonalization: false })),
    );

    const stored = ProjectStorageRepository.loadProject(imported.id)!.diagrams.ClassDiagram[0].model as AnyModel;
    expect(stored.locked).toBe(true);
    expect(stored.nodes[0].locked).toBe(true);
  });
});

it('keeps the generator options of an exported project', async () => {
  localStorage.clear();
  const project = createDefaultProject('P', '', 'me');
  project.settings.generatorOptions = { sql: { sql_dialect: 'postgresql' } };

  const imported = await importProjectFromJson(asFile(buildProjectExportEnvelope(project, undefined, { includePersonalization: false })));

  expect(ProjectStorageRepository.loadProject(imported.id)!.settings.generatorOptions).toEqual({ sql: { sql_dialect: 'postgresql' } });
});
