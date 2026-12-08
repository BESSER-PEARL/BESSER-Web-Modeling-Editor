import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildProjectsBackup,
  deleteResetRecoveryCopy,
  hasResetRecoveryCopy,
  resetAppLocalStorage,
  restoreResetRecoveryCopy,
} from '../resetStorage';
import { ProjectStorageRepository } from '../ProjectStorageRepository';
import { importProjectFromJson } from '../../project-import/projectImport';
import { createDefaultProject } from '../../../types/project';
import { localStorageResetRecoveryCopy } from '../../../constants/constant';

vi.mock('../../../../features/assistant/hooks/useModelInjection', () => ({ centerEditorViewport: vi.fn() }));

const asFile = (value: unknown) => new File([JSON.stringify(value)], 'backup.json', { type: 'application/json' });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('buildProjectsBackup (the crash screen download)', () => {
  it('holds every stored project and keeps one that does not parse as raw text', () => {
    ProjectStorageRepository.saveProject(createDefaultProject('Shop', 'a shop', 'me'));
    ProjectStorageRepository.saveProject(createDefaultProject('Library', '', 'me'));
    localStorage.setItem('besser_project_broken', '{"name": "Half written');

    const backup = buildProjectsBackup();

    expect(backup.projects.map((entry) => (entry.project as { name: string }).name).sort()).toEqual([
      'Library',
      'Shop',
    ]);
    expect(backup.unreadable).toEqual({ besser_project_broken: '{"name": "Half written' });
  });

  it('leaves out the pre-migration copies, so a restore does not list a project twice', () => {
    const shop = createDefaultProject('Shop', '', 'me');
    ProjectStorageRepository.saveProject(shop);
    localStorage.setItem(`besser_project_${shop.id}_v3backup`, localStorage.getItem(`besser_project_${shop.id}`)!);

    const backup = buildProjectsBackup();

    expect(backup.projects).toHaveLength(1);
    expect(backup.unreadable).toEqual({});
  });

  it('imports back into the editor with the same projects after the storage is emptied', async () => {
    const shop = createDefaultProject('Shop', 'a shop', 'me');
    shop.diagrams.ClassDiagram[0].title = 'Orders';
    ProjectStorageRepository.saveProject(shop);
    ProjectStorageRepository.saveProject(createDefaultProject('Library', '', 'me'));
    const file = asFile(buildProjectsBackup());

    localStorage.clear();
    await importProjectFromJson(file);

    const restored = ProjectStorageRepository.getAllProjects();
    expect(restored.map((p) => p.name).sort()).toEqual(['Library', 'Shop']);
    const restoredShop = ProjectStorageRepository.loadProject(restored.find((p) => p.name === 'Shop')!.id)!;
    expect(restoredShop.description).toBe('a shop');
    expect(restoredShop.diagrams.ClassDiagram[0].title).toBe('Orders');
  });
});

describe('reset with a safety copy', () => {
  const fillStorage = () => {
    ProjectStorageRepository.saveProject(createDefaultProject('Shop', '', 'me'));
    localStorage.setItem('besser_assistant_conversation_v2_p1', '{"messages":[]}');
    localStorage.setItem('besser_project_broken', 'not json');
    localStorage.setItem('github_username', 'octocat');
  };
  const snapshot = () =>
    Object.fromEntries(
      [...Array(localStorage.length).keys()]
        .map((i) => localStorage.key(i)!)
        .filter((k) => k !== localStorageResetRecoveryCopy)
        .map((k) => [k, localStorage.getItem(k)]),
    );

  it('keeps every removed key under a recovery key the reset does not clear, and restores it', () => {
    fillStorage();
    localStorage.setItem('unrelated', 'x');
    const before = snapshot();

    expect(resetAppLocalStorage()).toBe(true);
    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(0);
    expect(localStorageResetRecoveryCopy.startsWith('besser_')).toBe(false);
    expect(hasResetRecoveryCopy()).toBe(true);

    expect(restoreResetRecoveryCopy()).toBe(true);
    expect(snapshot()).toEqual(before);
    expect(hasResetRecoveryCopy()).toBe(false);
  });

  it('a restore keeps a project made after the reset', () => {
    fillStorage();
    resetAppLocalStorage();
    ProjectStorageRepository.saveProject(createDefaultProject('Made after the reset', '', 'me'));

    restoreResetRecoveryCopy();

    expect(
      ProjectStorageRepository.getAllProjects()
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Made after the reset', 'Shop']);
  });

  it('a second reset does not drop what the first copy holds', () => {
    fillStorage();
    resetAppLocalStorage();
    ProjectStorageRepository.saveProject(createDefaultProject('Second', '', 'me'));
    resetAppLocalStorage();

    restoreResetRecoveryCopy();

    expect(
      ProjectStorageRepository.getAllProjects()
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Second', 'Shop']);
  });

  it('deletes nothing when the copy does not fit, unless told to go on without it', () => {
    fillStorage();
    const realSetItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === localStorageResetRecoveryCopy) throw new DOMException('full', 'QuotaExceededError');
      realSetItem(key, value);
    });

    expect(resetAppLocalStorage()).toBe(false);
    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(1);

    expect(resetAppLocalStorage(true)).toBe(true);
    expect(ProjectStorageRepository.getAllProjects()).toHaveLength(0);
    expect(hasResetRecoveryCopy()).toBe(false);
    vi.restoreAllMocks();
  });

  it('keeps the copy when the restore does not fit, so it can be tried again', () => {
    fillStorage();
    resetAppLocalStorage();
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    expect(restoreResetRecoveryCopy()).toBe(false);
    vi.restoreAllMocks();
    expect(hasResetRecoveryCopy()).toBe(true);
    expect(restoreResetRecoveryCopy()).toBe(true);
  });

  it('deletes the copy on request', () => {
    fillStorage();
    resetAppLocalStorage();
    deleteResetRecoveryCopy();
    expect(hasResetRecoveryCopy()).toBe(false);
  });
});
