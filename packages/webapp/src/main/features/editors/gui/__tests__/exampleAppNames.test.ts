/** The apps of the bundled example projects show a new project name in their header, like the default screens. */
import { beforeEach, expect, it, vi } from 'vitest';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { importProjectFromJson } from '../../../../shared/services/project-import/projectImport';
import { renameAppInScreens } from '../defaultScreens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), info: vi.fn() } }));

const examples = import.meta.glob('../../../../templates/pattern/project/*.json', { eager: true, import: 'default' });
const withScreens = Object.entries(examples)
  .map(([path, file]) => [path.split('/').pop()!, file as any] as const)
  .filter(([, file]) => file.project.diagrams.GUINoCodeDiagram?.[0]?.model?.pages?.length);

const headers = (node: any): string[] =>
  node.classes?.includes('screen-app-name') ? [node.components[0].content] : (node.components ?? []).flatMap(headers);

beforeEach(() => localStorage.clear());

it('covers the examples that have screens', () => {
  expect(withScreens.map(([name]) => name)).toEqual(['library_full_stack.json', 'museum_agent_gui.json']);
});

it.each(withScreens)('%s', async (name, file) => {
  const project = await importProjectFromJson(new File([JSON.stringify(file)], name, { type: 'application/json' }));
  const renamed = { ...project, name: 'Corner_Bakery' };
  ProjectStorageRepository.saveProject(renamed);
  renameAppInScreens(project, renamed);
  const { pages } = ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model as any;
  for (const page of pages) expect(headers(page.frames[0].component)).toEqual(['Corner Bakery']);
});
