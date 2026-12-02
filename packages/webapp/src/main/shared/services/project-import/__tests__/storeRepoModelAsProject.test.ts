import { beforeEach, describe, expect, it } from 'vitest';

import { ALL_DIAGRAM_TYPES, createDefaultProject } from '../../../types/project';
import { ProjectStorageRepository } from '../../storage/ProjectStorageRepository';
import { storeRepoModelAsProject } from '../projectImport';
import { loadProjectTrace, recordAssistantRequest, setTraceStorage } from '../../../traceability/traceStore';
import { memoryTraceStorage } from '../../../traceability/traceDatabase';
import { buildProjectExportEnvelope } from '../../../utils/projectExportUtils';

const agentDiagram = (key: string, language: string) => ({
  id: 'agent-1',
  title: 'Helper',
  model: { elements: {}, relationships: {} },
  lastUpdate: '2026-10-28T00:00:00Z',
  agentConfigForm: { nlp: { openai_api_key: key, language } },
});

const project = (key: string, language: string) => ({
  id: 'p1',
  type: 'Project',
  name: 'Library',
  description: '',
  owner: 'me',
  createdAt: '2026-10-28T00:00:00Z',
  currentDiagramType: 'AgentDiagram',
  currentDiagramIndices: { AgentDiagram: 0 },
  // A stored project lists every diagram type (isProject).
  diagrams: {
    ...Object.fromEntries(ALL_DIAGRAM_TYPES.map((type) => [type, []])),
    AgentDiagram: [agentDiagram(key, language)],
  },
  settings: {},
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

describe('storeRepoModelAsProject', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the agent API key entered here when the repo holds it redacted', () => {
    ProjectStorageRepository.saveProject(project('sk-local-key', 'en') as never);

    const stored = storeRepoModelAsProject(project('[REDACTED]', 'fr'), 'p1');

    const form = (stored.diagrams.AgentDiagram[0] as { agentConfigForm?: { nlp: Record<string, string> } })
      .agentConfigForm;
    expect(form?.nlp).toEqual({ openai_api_key: 'sk-local-key', language: 'fr' });
  });

  it('keeps the project name when it pulls the repo into the project it replaces', () => {
    ProjectStorageRepository.saveProject(project('sk-local-key', 'en') as never);

    const stored = storeRepoModelAsProject(project('[REDACTED]', 'en'), 'p1');

    expect(stored.name).toBe('Library');
    expect(ProjectStorageRepository.loadProject('p1')?.name).toBe('Library');
  });

  it('returns the project as stored, its models lifted to v4', () => {
    const stored = storeRepoModelAsProject(project('[REDACTED]', 'en'), 'p1');

    const model = stored.diagrams.AgentDiagram[0].model as { version?: string; nodes?: unknown[] };
    expect(model.version).toMatch(/^4\./);
    expect(Array.isArray(model.nodes)).toBe(true);
  });

  it('leaves the local project openable when the repo holds an invalid model', () => {
    ProjectStorageRepository.saveProject(project('sk-local-key', 'en') as never);

    expect(() => storeRepoModelAsProject(invalidProject, 'p1')).toThrow('not a valid BESSER project');

    const local = ProjectStorageRepository.loadProject('p1');
    expect(local?.name).toBe('Library');
  });

  it("keeps this copy's assistant usage and takes the other copies' usage from the repo", () => {
    // One running total on the project made two copies' pushes conflict in the backend's three-way merge
    // (MergeConflict at project.assistantUsage.turns), and a pull replaced the local total with the repo's.
    const usage = (turns: number) => ({
      turns,
      inputTokens: turns * 100,
      outputTokens: 0,
      cachedTokens: 0,
      costUsd: 0,
      unpricedTurns: 0,
      byModel: {},
      updatedAt: '',
    });
    ProjectStorageRepository.saveProject({ ...project('k', 'en'), assistantUsage: { p1: usage(3) } } as never);

    const stored = storeRepoModelAsProject(
      { ...project('k', 'en'), id: 'other', assistantUsage: { p1: usage(1), q7: usage(2) } },
      'p1',
    );

    expect(stored.assistantUsage).toEqual({ p1: usage(3), q7: usage(2) });
  });

  it("merges the repo's trace into the project trace, so a later push keeps the operations others recorded", async () => {
    // A pull read only data.project: the next push of a trace without the repo's operations deleted them in the
    // backend's three-way merge (base [o1], ours [o9], theirs [o1, o2] -> [o2, o9]).
    setTraceStorage(memoryTraceStorage());
    const local = createDefaultProject('Shop', '', 'me');
    local.settings.traceabilityEnabled = true;
    ProjectStorageRepository.saveProject(local);
    await recordAssistantRequest(local, 'Mine');
    const repo = createDefaultProject('Shop', '', 'them');
    repo.settings.traceabilityEnabled = true;
    await recordAssistantRequest(repo, 'Theirs');
    const envelope = buildProjectExportEnvelope(repo, undefined, { includePersonalization: false, includeTrace: true });
    const repoOps = envelope.trace!.operations.map((o) => o.id);
    const localOps = (await loadProjectTrace(local.id)).operations.map((o) => o.id);

    storeRepoModelAsProject(envelope, local.id);

    const merged = (await loadProjectTrace(local.id)).operations.map((o) => o.id);
    expect(merged).toEqual(expect.arrayContaining([...localOps, ...repoOps]));
  });

  it('does not bring a trace back into a project that does not record one', async () => {
    // "Clear trace", recording off, then "Get latest": the merge re-added every operation of the repo's trace.
    setTraceStorage(memoryTraceStorage());
    const local = createDefaultProject('Shop', '', 'me');
    ProjectStorageRepository.saveProject(local);
    const repo = createDefaultProject('Shop', '', 'them');
    repo.settings.traceabilityEnabled = true;
    await recordAssistantRequest(repo, 'A shop for my cousin');
    const envelope = buildProjectExportEnvelope(repo, undefined, { includePersonalization: false, includeTrace: true });
    envelope.project.settings.traceabilityEnabled = false;

    storeRepoModelAsProject(envelope, local.id);

    expect((await loadProjectTrace(local.id)).operations).toEqual([]);
  });
});
