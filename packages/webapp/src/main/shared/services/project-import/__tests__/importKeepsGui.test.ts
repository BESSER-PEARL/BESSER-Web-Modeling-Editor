/**
 * An import without screens took the active GUI diagram of whichever project was open: the imported project then
 * showed another project's screens. Restoring a version from before the screens existed kept the current ones.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultProject, getActiveDiagram, type BesserProject } from '../../../types/project';
import { buildProjectExportEnvelope } from '../../../utils/projectExportUtils';
import { ProjectStorageRepository } from '../../storage/ProjectStorageRepository';
import { importProjectFromJson, storeRepoModelAsProject } from '../projectImport';
import { withRunClassDiagram } from '../runClassDiagram';

const screens = (text: string) => ({
  pages: [{ id: 'home', name: 'Home', frames: [{ component: { type: 'wrapper', components: [{ type: 'text', content: text }] } }] }],
  styles: [],
  assets: [],
  symbols: [],
});

const projectWithScreens = (name: string): BesserProject => {
  const project = createDefaultProject(name, '', 'me');
  project.diagrams.GUINoCodeDiagram[0].model = screens(`${name} screen`) as never;
  return project;
};

const shownScreens = (project: BesserProject) => JSON.stringify(getActiveDiagram(project, 'GUINoCodeDiagram')?.model ?? null);

describe('importing a project and its GUI diagram', () => {
  beforeEach(() => localStorage.clear());

  it('does not give an imported project the screens of the open one', async () => {
    ProjectStorageRepository.saveProject(projectWithScreens('Shop'));
    const file = JSON.stringify(buildProjectExportEnvelope(createDefaultProject('Library', '', 'me')));

    const imported = await importProjectFromJson(new File([file], 'library.json', { type: 'application/json' }));

    expect(shownScreens(imported)).not.toContain('Shop screen');
  });

  it('restores a version from before the screens without them', () => {
    const project = projectWithScreens('Shop');
    ProjectStorageRepository.saveProject(project);
    const older = { ...createDefaultProject('Shop', '', 'me'), id: project.id };

    const restored = storeRepoModelAsProject(buildProjectExportEnvelope(older), project.id);

    expect(shownScreens(restored)).not.toContain('Shop screen');
  });

  it('keeps the screens a file holds', () => {
    const project = projectWithScreens('Shop');
    ProjectStorageRepository.saveProject(project);

    const pulled = storeRepoModelAsProject(buildProjectExportEnvelope(project), project.id);

    expect(shownScreens(pulled)).toContain('Shop screen');
  });

  it("keeps the screens when a run's class diagram is taken", () => {
    const project = projectWithScreens('Shop');
    ProjectStorageRepository.saveProject(project);
    const runExport = { ...project, diagrams: { ...project.diagrams, GUINoCodeDiagram: [] } };

    const updated = storeRepoModelAsProject(withRunClassDiagram(project, runExport), project.id);

    expect(shownScreens(updated)).toContain('Shop screen');
  });
});
