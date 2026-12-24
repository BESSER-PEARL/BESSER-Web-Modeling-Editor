/** Pages for the classes a GUI has none for: they are added next to pages the user has, which stay as they are. */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import libraryProject from '../../../../templates/pattern/project/library_full_stack.json';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerTableComponent } from '../component-registrars/registerTableComponent';
import { getTableConfig } from '../configs/tableConfig';
import { addScreens, classesWithoutPage } from '../defaultScreens';
import { autoGenerateGUIFromClassDiagram } from '../GraphicalUIEditor';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));
const validation = vi.hoisted(() => ({ duringIt: () => undefined as void }));
vi.mock('../../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: async () => {
    validation.duringIt();
    return { isValid: true, errors: [], warnings: [] };
  },
}));

const library = libraryProject.project as unknown as BesserProject;
const guiOf = (project: BesserProject): any => project.diagrams.GUINoCodeDiagram[0].model;
const classesOf = (project: BesserProject): any => project.diagrams.ClassDiagram[0].model;
const newClass = { id: 'c-new', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name: 'Class1', attributes: [], methods: [] } };

const open = (gui: any): Editor => {
  const editor = grapesjs.init({ headless: true, storageManager: false });
  vi.spyOn(editor, 'refresh').mockImplementation(() => editor);
  registerButtonComponent(editor);
  registerTableComponent(editor, getTableConfig());
  editor.loadProjectData(structuredClone(gui));
  return editor;
};
const dataOf = (editor: Editor): any => JSON.parse(JSON.stringify(editor.getProjectData()));

const all = (component: any): any[] => [component, ...(component.components ?? []).flatMap(all)];
const rootOf = (page: any) => page.frames[0].component;
const linksOf = (root: any) => all(root).filter(({ attributes }) => attributes?.href?.startsWith('/'));
const menuOf = (root: any) => linksOf(root).map((link) => [link.attributes.href, link.components[0].content]);
/** The page without its links to `route`. */
const without = (route: string, page: any) => {
  const copy = structuredClone(page);
  all(rootOf(copy)).forEach((component) => {
    component.components = component.components?.filter((child: any) => child.attributes?.href !== route);
  });
  return copy;
};

let project: BesserProject;
let editor: Editor;

beforeEach(() => {
  // Each component that is loaded sets timers for the button's settings: thousands in this file, dropped unrun.
  vi.useFakeTimers();
  localStorage.clear();
  project = createDefaultProject('Library', '', '');
  Object.assign(project.diagrams, structuredClone(library.diagrams)); // it has none of the types that came later
  classesOf(project).nodes.push(newClass);
  ProjectStorageRepository.saveProject(project);
  editor = open(guiOf(project));
});
afterEach(() => {
  validation.duringIt = () => undefined;
  if (!editor.getModel().destroyed) editor.destroy();
  vi.useRealTimers();
});

const add = async (gui?: any): Promise<any> => {
  if (gui) editor.loadProjectData(structuredClone(gui));
  const before = dataOf(editor);
  await addScreens(editor, classesWithoutPage(classesOf(project), before), 'Library');
  return { before, after: dataOf(editor) };
};

describe('classes without a page', () => {
  it('are none in the example, and the one added to it', () => {
    expect(classesWithoutPage(classesOf(library), guiOf(library))).toEqual([]);
    expect(classesWithoutPage(classesOf(project), guiOf(project))).toEqual([{ value: 'c-new', label: 'Class1' }]);
  });

  it('are not the abstract ones, which have no records of their own', () => {
    const model = { ...classesOf(library), nodes: [{ ...newClass, data: { ...newClass.data, stereotype: 'Abstract' } }] };
    expect(classesWithoutPage(model, { pages: [] })).toEqual([]);
  });

  it('are not one that a page shows by its name', () => {
    const gui = { pages: [{ frames: [{ component: { components: [{ type: 'table', attributes: { 'data-source': 'Class1' } }] } }] }] };
    expect(classesWithoutPage({ ...classesOf(library), nodes: [newClass] }, gui)).toEqual([]);
  });
});

describe('adding their pages', () => {
  it('gives the class a page with its table and the menu of all pages', async () => {
    const { after } = await add();
    const page = after.pages[3];
    expect(page).toMatchObject({ name: 'Class1', route_path: '/class1' });
    expect(all(rootOf(page)).filter(({ type }) => type === 'table').map((table) => table.attributes['data-source'])).toEqual(['c-new']);
    expect(menuOf(rootOf(page))).toEqual([['/book', 'Book'], ['/library', 'Library'], ['/author', 'Author'], ['/class1', 'Class1']]);
    expect(classesWithoutPage(classesOf(project), after)).toEqual([]);
  });

  it('changes nothing on the other pages but a link in their menu, which looks like the others', async () => {
    const { before, after } = await add();
    expect(after.pages.slice(0, 3).map((page: any) => without('/class1', page))).toEqual(before.pages);
    expect(after.styles).toEqual(expect.arrayContaining(before.styles));

    const styleOf = (id: string) => after.styles.filter((rule: any) => rule.selectors.includes(`#${id}`)).map(({ selectors: _, ...rule }: any) => rule);
    for (const page of after.pages.slice(0, 3)) {
      const links = linksOf(rootOf(page));
      expect(menuOf(rootOf(page)).at(-1)).toEqual(['/class1', 'Class1']);
      const added = links.at(-1);
      const other = links.find((link) => link.attributes.href !== page.route_path && link !== added);
      expect(styleOf(added.attributes.id)).toEqual(styleOf(other.attributes.id));
      expect(styleOf(added.attributes.id).length).toBeGreaterThan(0);
    }
  });

  it('adds nothing the second time', async () => {
    const { after } = await add();
    expect((await add()).after.pages).toEqual(after.pages);
  });

  it('leaves a menu without links to pages alone', async () => {
    const gui = structuredClone(guiOf(project));
    const nav = all(rootOf(gui.pages[0])).find(({ tagName }) => tagName === 'nav');
    nav.components = [{ tagName: 'p', type: 'text', components: [{ type: 'textnode', content: 'Mine' }] }];
    const { before, after } = await add(gui);
    expect(after.pages[0]).toEqual(before.pages[0]);
  });

  it('fills an empty page of that name, which an interrupted build of an earlier version left', async () => {
    const gui = structuredClone(guiOf(project));
    gui.pages.push({ id: 'page-class1', name: 'Class1', route_path: '/class1', frames: [{ component: { type: 'wrapper' } }] });
    const { after } = await add(gui);
    expect(after.pages.map(({ name }: any) => name)).toEqual(['Book', 'Library', 'Author', 'Class1']);
    expect(all(rootOf(after.pages[3])).some(({ type }) => type === 'table')).toBe(true);
  });

  it('gives a page of its own to a class whose name another page has', async () => {
    const gui = structuredClone(guiOf(project));
    Object.assign(gui.pages[2], { name: 'Class1', route_path: '/class1' });
    const { before, after } = await add(gui);
    expect(after.pages.slice(2).map(({ name, route_path }: any) => [name, route_path])).toEqual([['Class1', '/class1'], ['Class12', '/class1-2']]);
    expect(without('/class1-2', after.pages[2])).toEqual(before.pages[2]);
  });

  it('links to the page in the personalized versions of a page too', async () => {
    const gui = structuredClone(guiOf(project));
    const snapshot = { ...structuredClone(rootOf(gui.pages[0])), css: [] };
    gui.pages[0].besserBaseSnapshot = JSON.stringify(snapshot);
    gui.pages[0].besserPageVariants = JSON.stringify([{ id: 'v1', snapshot }]);
    const { after } = await add(gui);
    const { besserBaseSnapshot: base, besserPageVariants: variants } = after.pages[0];
    for (const root of [JSON.parse(base), JSON.parse(variants)[0].snapshot]) {
      expect(menuOf(root).at(-1)).toEqual(['/class1', 'Class1']);
    }
  });
});

describe('the page editor asked for screens', () => {
  it('adds only the missing ones when asked for those', async () => {
    // A headless editor has no canvas that gets ready.
    vi.spyOn(editor, 'onReady').mockImplementation((ready) => ready(editor));
    expect(await autoGenerateGUIFromClassDiagram(editor, { onlyMissing: true })).toBe(1);
    expect(dataOf(editor).pages.map(({ name }: any) => name)).toEqual(['Book', 'Library', 'Author', 'Class1']);
    expect(await autoGenerateGUIFromClassDiagram(editor, { onlyMissing: true })).toBe(0);
  });

  it('says so when it is closed while the class diagram is checked, and changes nothing', async () => {
    validation.duringIt = () => editor.destroy();
    const stored = () => ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0];
    const before = structuredClone(stored());
    await expect(autoGenerateGUIFromClassDiagram(editor)).rejects.toThrow(/^You left the page editor/);
    expect(stored()).toEqual(before);
  });
});
