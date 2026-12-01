import { beforeEach, describe, expect, it } from 'vitest';

import { ALL_DIAGRAM_TYPES } from '../../../types/project';
import { ProjectStorageRepository } from '../../storage/ProjectStorageRepository';
import { storeRepoModelAsProject } from '../projectImport';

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
  diagrams: { ...Object.fromEntries(ALL_DIAGRAM_TYPES.map((type) => [type, []])), AgentDiagram: [agentDiagram(key, language)] },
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

    const form = (stored.diagrams.AgentDiagram[0] as { agentConfigForm?: { nlp: Record<string, string> } }).agentConfigForm;
    expect(form?.nlp).toEqual({ openai_api_key: 'sk-local-key', language: 'fr' });
  });

  it('leaves the local project openable when the repo holds an invalid model', () => {
    ProjectStorageRepository.saveProject(project('sk-local-key', 'en') as never);

    expect(() => storeRepoModelAsProject(invalidProject, 'p1')).toThrow('not a valid BESSER project');

    const local = ProjectStorageRepository.loadProject('p1');
    expect(local?.name).toBe('Library');
  });

  it('keeps this copy\'s assistant usage and takes the other copies\' usage from the repo', () => {
    // One running total on the project made two copies' pushes conflict in the backend's three-way merge
    // (MergeConflict at project.assistantUsage.turns), and a pull replaced the local total with the repo's.
    const usage = (turns: number) => ({ turns, inputTokens: turns * 100, outputTokens: 0, cachedTokens: 0, costUsd: 0, unpricedTurns: 0, byModel: {}, updatedAt: '' });
    ProjectStorageRepository.saveProject({ ...project('k', 'en'), assistantUsage: { p1: usage(3) } } as never);

    const stored = storeRepoModelAsProject({ ...project('k', 'en'), id: 'other', assistantUsage: { p1: usage(1), q7: usage(2) } }, 'p1');

    expect(stored.assistantUsage).toEqual({ p1: usage(3), q7: usage(2) });
  });
});
