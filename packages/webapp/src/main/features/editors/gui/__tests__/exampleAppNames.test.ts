/** The apps of the bundled example projects show the project's name in their header, like the default screens. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { importProjectFromJson } from '../../../../shared/services/project-import/projectImport';
import { appNameOf } from '../../../../shared/utils/appNameInScreens';
import { renameAppInScreens } from '../appNameInProject';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), info: vi.fn() } }));

const examples = import.meta.glob('../../../../templates/pattern/project/*.json', { eager: true, import: 'default' });
const withScreens = Object.entries(examples)
  .map(([path, file]) => [path.split('/').pop()!, (file as any).project] as const)
  .filter(([, project]) => project.diagrams.GUINoCodeDiagram?.[0]?.model?.pages?.length);

/** The components of a project's screens that `matches` finds. */
const inScreens = (project: any, matches: (component: any) => boolean): any[] => {
  const find = (node: any): any[] => (matches(node) ? [node] : (node.components ?? []).flatMap(find));
  return project.diagrams.GUINoCodeDiagram[0].model.pages.flatMap((page: any) => find(page.frames[0].component));
};
const headersOf = (project: any) => inScreens(project, (component) => component.classes?.includes('screen-app-name'));

beforeEach(() => localStorage.clear());

it('covers the examples that have screens', () => {
  expect(withScreens.map(([name]) => name)).toEqual(['library_full_stack.json', 'museum_agent_gui.json']);
});

describe.each(withScreens)('%s', (_file, example) => {
  const ids = headersOf(example).map((header) => header.attributes.id);
  const textsOf = (project: any) => inScreens(project, ({ attributes }) => ids.includes(attributes?.id)).map((header) => header.components[0].content);
  const everywhere = (name: string) => example.diagrams.GUINoCodeDiagram[0].model.pages.map(() => name);

  /** The header texts once the example is imported with `edit`, and renamed to "Corner Bakery". */
  const renamedAfter = async (edit: (project: any) => void) => {
    const content = structuredClone(example);
    edit(content);
    const project = await importProjectFromJson(new File([JSON.stringify({ project: content })], 'example.json', { type: 'application/json' }));
    const renamed = { ...project, name: 'Corner_Bakery' };
    ProjectStorageRepository.saveProject(renamed);
    renameAppInScreens(project, renamed);
    return textsOf(ProjectStorageRepository.loadProject(project.id));
  };
  /** As an earlier version stored the example: under another name, and with nothing on its headers. */
  const asBefore = (project: any) => {
    project.name = 'Example (Full Stack)';
    headersOf(project).forEach((header) => { delete header.appName; delete header.classes; });
  };

  it('shows the name of its project from the start', () => {
    expect(textsOf(example)).toEqual(everywhere(appNameOf(example, example.diagrams.GUINoCodeDiagram[0])));
  });

  it('follows a rename', async () => {
    expect(await renamedAfter(() => undefined)).toEqual(everywhere('Corner Bakery'));
  });

  it('follows it after a B-UML export and import, which drops the note of who wrote a header', async () => {
    expect(await renamedAfter((project) => headersOf(project).forEach((header) => { delete header.appName; }))).toEqual(everywhere('Corner Bakery'));
  });

  it('follows it in a copy opened with an earlier version, except in a header written by hand', async () => {
    expect(await renamedAfter(asBefore)).toEqual(everywhere('Corner Bakery'));
    const [, ...others] = everywhere('Corner Bakery');
    expect(await renamedAfter((project) => {
      headersOf(project)[0].components[0].content = 'My little shop';
      asBefore(project);
    })).toEqual(['My little shop', ...others]);
  });
});
