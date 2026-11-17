import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultProject,
  diagramHasContent,
  findHiddenReferencedPerspectives,
  getActiveDiagram,
  type BesserProject,
} from '../../shared/types/project';
import { buildExportableProjectPayload, buildProjectPayloadForBackend } from '../../shared/utils/projectExportUtils';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { importProjectFromJson } from '../../shared/services/project-import/projectImport';
import { updateDiagramModelThunk, workspaceReducer, type WorkspaceState } from '../store/workspaceSlice';
import { useModelInjection } from '../../features/assistant/hooks/useModelInjection';
import { useGitHubRepo } from '../../features/github/hooks/useGitHubRepo';

const deployToGitHub = vi.hoisted(() => vi.fn());
vi.mock('../../shared/api/github', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  deployToGitHub,
}));

// A v3 model marked `failMe` makes the migrator throw, standing in for any
// v3 data the converter still cannot lift.
const failedAttempts = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../shared/services/storage/migrate-uml-v3-to-v4', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/services/storage/migrate-uml-v3-to-v4')>();
  return {
    ...actual,
    migrateUMLModelV3ToV4: (model: any, ...rest: any[]) => {
      if (model?.failMe) {
        failedAttempts.count += 1;
        throw new Error('cannot migrate');
      }
      return (actual.migrateUMLModelV3ToV4 as any)(model, ...rest);
    },
  };
});

const toastError = vi.fn();
const toastWarning = vi.fn();
vi.mock('react-toastify', () => ({
  toast: {
    error: (...a: unknown[]) => toastError(...a),
    warning: (...a: unknown[]) => toastWarning(...a),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

const v3ClassModel = () => ({
  version: '3.0.0',
  type: 'ClassDiagram',
  failMe: true,
  size: { width: 100, height: 100 },
  interactive: { elements: {}, relationships: {} },
  elements: {
    c1: {
      id: 'c1',
      name: 'Ship',
      type: 'Class',
      owner: null,
      bounds: { x: 0, y: 0, width: 100, height: 60 },
      attributes: [],
      methods: [],
    },
  },
  relationships: {},
  assessments: {},
});

const v4ClassModel = () => ({
  version: '4.0.0',
  id: '',
  title: '',
  type: 'ClassDiagram',
  nodes: [{ id: 'n1', type: 'class', position: { x: 0, y: 0 }, data: { name: 'New', attributes: [], methods: [] } }],
  edges: [],
  assessments: {},
});

const projectWithV3Class = (): BesserProject => {
  const project = createDefaultProject('P', '', '');
  const diagram = getActiveDiagram(project, 'ClassDiagram')!;
  diagram.title = 'Library';
  diagram.model = v3ClassModel() as any;
  return project;
};

describe('a v3 diagram that fails to migrate is never overwritten', () => {
  beforeEach(() => {
    localStorage.clear();
    toastError.mockClear();
    toastWarning.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('updateDiagramModelThunk refuses to replace the v3 model', async () => {
    const project = projectWithV3Class();
    const updateDiagram = vi.spyOn(ProjectStorageRepository, 'updateDiagram');
    const initial = workspaceReducer(undefined, { type: '@@init' });
    const workspace: WorkspaceState = {
      ...initial,
      project,
      activeDiagramType: 'ClassDiagram',
      activeDiagramIndex: 0,
      activeDiagram: getActiveDiagram(project, 'ClassDiagram')!,
    };
    const store = configureStore({ reducer: { workspace: workspaceReducer }, preloadedState: { workspace } });

    const result = await store.dispatch(updateDiagramModelThunk({ model: v4ClassModel() as any }));

    expect(updateDiagramModelThunk.rejected.match(result)).toBe(true);
    expect((result as any).error.message).toContain('Library');
    expect(updateDiagram).not.toHaveBeenCalled();
    expect((store.getState().workspace.activeDiagram!.model as any).elements).toBeDefined();
  });

  // Like a local load: the project is imported, the diagram stays v3
  // (read-only) and a warning names it, instead of rejecting the project.
  it('importing a project whose diagram cannot migrate keeps that diagram read-only and names it', async () => {
    const envelope = { project: projectWithV3Class(), exportedAt: new Date().toISOString(), version: '2.0.0' };
    const file = new File([JSON.stringify(envelope)], 'project.json', { type: 'application/json' });

    const imported = await importProjectFromJson(file);

    const stored = ProjectStorageRepository.loadProject(imported.id)!;
    expect((getActiveDiagram(stored, 'ClassDiagram')!.model as any).elements).toBeDefined();
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(String(toastWarning.mock.calls[0]?.[0])).toContain('Library');
  });

  it('importing a genuinely invalid file is still rejected and nothing is stored', async () => {
    const file = new File([JSON.stringify({ hello: 'world' })], 'project.json', { type: 'application/json' });

    await expect(importProjectFromJson(file)).rejects.toThrow();
    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(0);
  });

  it('the assistant refuses to modify the v3 diagram', async () => {
    const project = projectWithV3Class();
    const dispatched: Array<{ type: string }> = [];
    const dispatch = vi.fn((action: { type: string }) => {
      dispatched.push(action);
      return { unwrap: () => Promise.resolve(action) };
    });
    const setMessages = vi.fn();
    const { result } = renderHook(() =>
      useModelInjection({
        dispatch: dispatch as any,
        editor: null,
        modelingServiceRef: { current: null },
        currentModelRef: { current: getActiveDiagram(project, 'ClassDiagram')!.model },
        currentProjectRef: { current: project },
        currentDiagramTypeRef: { current: 'ClassDiagram' },
        switchDiagramRef: { current: () => Promise.resolve(true) },
        setMessages,
        setMessageMeta: vi.fn(),
        setProgressMessage: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleInjection({
        action: 'inject_complete_system',
        message: 'Done.',
        diagramType: 'ClassDiagram',
        systemSpec: { classes: [{ className: 'Port', attributes: [], methods: [] }], relationships: [] },
      } as any);
    });

    expect(dispatched).toEqual([]);
    expect(String(toastError.mock.calls[0]?.[0])).toContain('Library');
    // Live: "cannot be changed.. Try rephrasing your request." Rephrasing
    // cannot help with a read-only diagram.
    const chat = setMessages.mock.calls
      .map(([update]) => (typeof update === 'function' ? update([]) : update))
      .flat()
      .map((m: { content: string }) => m.content)
      .join(' ');
    expect(chat).toContain('Library');
    expect(chat).not.toMatch(/\.\./);
    expect(chat).not.toMatch(/rephras/i);
  });

  // Live: the read-only diagram counted as empty, so the hidden-perspective
  // banner did not offer it and re-exporting the project silently dropped it.
  it('counts as content: offered when hidden and exported unchanged', () => {
    const project = projectWithV3Class();
    const diagram = getActiveDiagram(project, 'ClassDiagram')!;
    expect(diagramHasContent(diagram)).toBe(true);

    project.settings.perspectives = { ...project.settings.perspectives, ClassDiagram: false };
    expect(findHiddenReferencedPerspectives(project)).toContain('ClassDiagram');

    const exported = buildExportableProjectPayload(project);
    expect(exported.diagrams.ClassDiagram?.map((d) => d.model)).toEqual([v3ClassModel()]);
  });

  it('is left out of backend requests, which read v4 only', () => {
    const project = projectWithV3Class();
    const payload = buildProjectPayloadForBackend(project) as { diagrams: Record<string, unknown[]> };
    expect(payload.diagrams.ClassDiagram).toBeUndefined();
  });

  // The diagram was dropped silently, so the generated result looked complete.
  it('is named in a warning when it is left out of a backend request', () => {
    toastWarning.mockClear();
    buildProjectPayloadForBackend(projectWithV3Class());
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(String(toastWarning.mock.calls[0][0])).toContain('Library');

    toastWarning.mockClear();
    buildProjectPayloadForBackend(createDefaultProject('P', '', ''));
    expect(toastWarning).not.toHaveBeenCalled();
  });

  // Deploy posted the raw project and the backend answered 400 on the v3 model.
  it('is left out of the deploy request but kept in the project file pushed to the repository', async () => {
    deployToGitHub.mockResolvedValue({
      success: true,
      repo_url: 'https://github.com/o/r',
      repo_name: 'r',
      owner: 'o',
      files_uploaded: 1,
      message: '',
      deployment_urls: {},
      is_first_deploy: true,
      deployment_type: 'webapp',
    });
    const { result } = renderHook(() => useGitHubRepo());
    await act(async () => {
      await result.current.createRepo(projectWithV3Class(), {
        repoName: 'r',
        description: '',
        isPrivate: true,
        githubSession: 'session',
      });
    });

    const body = deployToGitHub.mock.calls[0][1] as {
      diagrams: Record<string, unknown[]>;
      projectExport: { project: { diagrams: Record<string, { model: unknown }[]> } };
    };
    expect(body.diagrams.ClassDiagram).toBeUndefined();
    expect(body.projectExport.project.diagrams.ClassDiagram.map((d) => d.model)).toEqual([v3ClassModel()]);
  });

  it('an empty v3 model is still empty', () => {
    const project = projectWithV3Class();
    const diagram = getActiveDiagram(project, 'ClassDiagram')!;
    diagram.model = { ...v3ClassModel(), elements: {}, relationships: {} } as any;
    expect(diagramHasContent(diagram)).toBe(false);
  });

  // Live: ~1,000 identical "Failed to migrate" warnings in 2 s, because every
  // loadProject (called on most renders) retried the same failing diagram.
  it('a failing diagram is attempted and logged once per session, not on every load', () => {
    const project = projectWithV3Class();
    localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(project));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    failedAttempts.count = 0;

    for (let i = 0; i < 50; i++) {
      const loaded = ProjectStorageRepository.loadProject(project.id)!;
      expect((getActiveDiagram(loaded, 'ClassDiagram')!.model as any).elements).toBeDefined();
    }

    expect(failedAttempts.count).toBe(1);
    expect(warn.mock.calls.filter(([m]) => String(m).includes('Failed to migrate'))).toHaveLength(1);
  });
});
