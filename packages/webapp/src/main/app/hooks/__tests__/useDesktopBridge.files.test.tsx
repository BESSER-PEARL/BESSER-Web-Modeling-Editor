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
const importer = vi.hoisted(() => ({
  importProjectFromJson: vi.fn(async () => ({ id: 'imported', name: 'Imported' })),
  storeRepoModelAsProject: vi.fn((_data: unknown, id: string) => ({ id, name: 'From file' })),
}));
vi.mock('../../../shared/services/project-import/projectImport', () => importer);
const confirm = vi.hoisted(() => ({ globalConfirm: vi.fn(async () => true) }));
vi.mock('../../../shared/services/confirm/globalConfirm', () => confirm);
const loaded = vi.hoisted(() => [] as string[]);
vi.mock('../../store/hooks', () => ({
  useAppDispatch: () => async () => ({ type: 'x/fulfilled' }),
  useAppSelector: () => null,
}));
vi.mock('../../store/workspaceSlice', () => ({
  selectProject: () => null,
  loadProjectThunk: Object.assign(
    (id: string) => {
      loaded.push(id);
      return {};
    },
    { fulfilled: { match: () => true } },
  ),
}));
const toasts = vi.hoisted(() => ({
  success: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
  isActive: vi.fn(() => true),
  update: vi.fn(),
}));
vi.mock('react-toastify', () => ({ toast: toasts }));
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
  loaded.length = 0;
  vi.clearAllMocks();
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

  it('switches to the project a reopened file belongs to, without importing a copy', async () => {
    const { api, handlers } = installDesktop();
    projects.set('p1', project('p1', 'Library'));
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    await handlers.open({
      filePath: '/x/Library.besser',
      name: 'Library.besser',
      content: '{}',
      linkedProject: { projectId: 'p1', fileChanged: false },
    });
    expect(loaded).toEqual(['p1']);
    expect(importer.importProjectFromJson).not.toHaveBeenCalled();
    expect(importer.storeRepoModelAsProject).not.toHaveBeenCalled();
    expect(confirm.globalConfirm).not.toHaveBeenCalled();
    expect(api.associateProjectFile).not.toHaveBeenCalled();
  });

  it('asks before loading a file that changed elsewhere into its project', async () => {
    const { api, handlers } = installDesktop();
    projects.set('p1', project('p1', 'Library'));
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    const file = { filePath: '/x/Library.besser', name: 'Library.besser', content: '{"project":{}}' };
    await handlers.open({ ...file, linkedProject: { projectId: 'p1', fileChanged: true } });
    expect(confirm.globalConfirm).toHaveBeenCalledTimes(1);
    expect(importer.storeRepoModelAsProject).toHaveBeenCalledWith({ project: {} }, 'p1');
    expect(importer.importProjectFromJson).not.toHaveBeenCalled();
    expect(loaded).toEqual(['p1']);
    expect(api.associateProjectFile).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1' }));

    // "Keep the app's version": switch, change nothing.
    confirm.globalConfirm.mockResolvedValueOnce(false);
    await handlers.open({ ...file, linkedProject: { projectId: 'p1', fileChanged: true } });
    expect(importer.storeRepoModelAsProject).toHaveBeenCalledTimes(1);
    expect(loaded).toEqual(['p1', 'p1']);
  });

  it('imports the file when its linked project was deleted', async () => {
    const { handlers } = installDesktop();
    projects.set('imported', project('imported', 'Imported'));
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    await handlers.open({
      filePath: '/x/a.besser',
      name: 'a.besser',
      content: '{}',
      linkedProject: { projectId: 'deleted', fileChanged: false },
    });
    expect(importer.importProjectFromJson).toHaveBeenCalledTimes(1);
    expect(loaded).toEqual(['imported']);
  });

  it("shows the assistant's notice, then asks the app for it in the editor's language", async () => {
    const { api } = installDesktop();
    Object.assign(api, {
      runtime: { ...api.runtime, assistantNotice: 'The assistant runs on this computer…' },
      getRuntimeInfo: vi.fn(async () => ({ assistantNotice: 'Der Assistent läuft auf diesem Computer…' })),
    });
    renderHook(() => useDesktopBridge({ openProjectHub: vi.fn(), openExportDialog: vi.fn() }));
    expect(toasts.info).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toastId: 'desktop-assistant-notice' }),
    );
    await vi.waitFor(() => expect(toasts.update).toHaveBeenCalled());
    const [id, { render }] = toasts.update.mock.calls[0] as [string, { render: React.ReactElement }];
    expect(id).toBe('desktop-assistant-notice');
    expect(JSON.stringify(render.props)).toContain('Der Assistent läuft auf diesem Computer');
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
