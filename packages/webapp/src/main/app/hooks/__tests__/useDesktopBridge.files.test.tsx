import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const projects = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../../shared/services/storage/ProjectStorageRepository', () => ({
  ProjectStorageRepository: { loadProject: (id: string) => projects.get(id) ?? null },
}));
vi.mock('../../../shared/services/besserVersion', () => ({ loadBesserVersion: async () => '9.9.9' }));
vi.mock('../../../shared/utils/projectExportUtils', () => ({
  buildProjectExportEnvelope: (p: { id: string }) => ({ project: { id: p.id } }),
}));
vi.mock('../../../shared/services/project-import/projectImport', () => ({
  importProjectFromJson: async () => ({ id: 'imported', name: 'Imported' }),
}));
vi.mock('../../store/hooks', () => ({
  useAppDispatch: () => async () => ({ type: 'x/fulfilled' }),
  useAppSelector: () => null,
}));
vi.mock('../../store/workspaceSlice', () => ({
  selectProject: () => null,
  loadProjectThunk: Object.assign(() => ({}), { fulfilled: { match: () => true } }),
}));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), warn: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'de' } }) }));

import { useDesktopBridge } from '../useDesktopBridge';
import { projectFingerprint } from '../../../shared/utils/projectFingerprint';
import type { BesserProject } from '../../../shared/types/project';

const project = (id: string, name: string) =>
  ({ id, name, description: '', diagrams: {}, settings: {} }) as unknown as BesserProject;

function installDesktop() {
  const handlers: Record<string, (arg: unknown) => unknown> = {};
  const api = {
    isDesktop: true,
    runtime: { backendUrl: 'x', agentWsUrl: 'y', activeBackend: 'local' },
    getBackendStatus: vi.fn(),
    onBackendStatus: () => () => undefined,
    saveProjectFile: vi.fn(),
    onOpenProjectFile: (h: (arg: unknown) => unknown) => {
      handlers.open = h;
      return () => undefined;
    },
    onMenuCommand: () => () => undefined,
    openSettings: vi.fn(),
    associateProjectFile: vi.fn(async () => true),
    setLanguage: vi.fn(),
    onUnsavedQuery: (h: (arg: unknown) => unknown) => {
      handlers.unsaved = h;
      return () => undefined;
    },
  };
  (window as unknown as { besserDesktop?: unknown }).besserDesktop = api;
  return { api, handlers };
}

afterEach(() => {
  delete (window as unknown as { besserDesktop?: unknown }).besserDesktop;
  projects.clear();
});

describe('useDesktopBridge: project files', () => {
  it('ties an opened file to the imported project, with its fingerprint', async () => {
    const { api, handlers } = installDesktop();
    projects.set('imported', project('imported', 'Imported'));
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    await handlers.open({ filePath: '/x/a.besser', name: 'a.besser', content: '{}' });
    expect(api.associateProjectFile).toHaveBeenCalledWith({
      projectId: 'imported',
      filePath: '/x/a.besser',
      fingerprint: projectFingerprint(project('imported', 'Imported')),
    });
  });

  it('tells the app the editor language', () => {
    const { api } = installDesktop();
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    expect(api.setLanguage).toHaveBeenCalledWith('de');
  });

  it('answers the quit question with the projects that differ from their file', async () => {
    const { handlers } = installDesktop();
    const same = project('same', 'Same');
    projects.set('same', same);
    projects.set('edited', project('edited', 'Edited'));
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    const answer = (await handlers.unsaved({
      projects: [
        { projectId: 'same', savedFingerprint: projectFingerprint(same) },
        { projectId: 'edited', savedFingerprint: '0000000000000000' },
        { projectId: 'gone', savedFingerprint: 'x' },
      ],
    })) as Array<{ projectId: string; name: string; content: string }>;
    expect(answer.map((p) => p.projectId)).toEqual(['edited']);
    expect(answer[0].name).toBe('Edited');
    expect(JSON.parse(answer[0].content)).toEqual({ project: { id: 'edited' } });
  });
});
