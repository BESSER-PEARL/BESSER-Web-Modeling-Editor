import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildProjectsBackup } from '../resetStorage';
import { ProjectStorageRepository } from '../ProjectStorageRepository';
import { importProjectFromJson } from '../../project-import/projectImport';
import { createDefaultProject } from '../../../types/project';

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

    expect(backup.projects.map((entry) => (entry.project as { name: string }).name).sort()).toEqual(['Library', 'Shop']);
    expect(backup.unreadable).toEqual({ besser_project_broken: '{"name": "Half written' });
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
