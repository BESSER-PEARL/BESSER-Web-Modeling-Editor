/** Pages for the classes a GUI has none for: they are added next to pages the user has, which stay as they are. */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import libraryProject from '../../../../templates/pattern/project/library_full_stack.json';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerTableComponent } from '../component-registrars/registerTableComponent';
import { getTableConfig } from '../configs/tableConfig';
import { classesWithoutPage } from '../defaultScreens';
import { autoGenerateGUIFromClassDiagram } from '../GraphicalUIEditor';
import { addMissingPages, applyAdditions, findAdditions } from '../screenAdditions';
import { setProjectWithClasses } from './projectWithClasses';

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
const newClass = { id: 'c-new', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: {
  name: 'Class1', attributes: [{ id: 'c-new.name', name: 'name', attributeType: 'str' }], methods: [],
} };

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
  await addMissingPages(editor);
  return { before, after: dataOf(editor) };
};

const missingIn = (gui: any) => classesWithoutPage(gui).map(({ value }) => value);

describe('classes without a page', () => {
  it('are the one added to the example', () => {
    expect(missingIn(guiOf(project))).toEqual(['c-new']);
  });

  it('are not the abstract ones, those without anything to show, nor the parts that are on the pages of others', () => {
    setProjectWithClasses(
      { Person: { abstract: true, attributes: [['name', 'str']] }, Empty: {}, Order: { attributes: [['date', 'date']] },
        Item: { attributes: [['quantity', 'int']] } },
      [[['Item', 'items', '0..*'], ['Order', 'order', '1'], { type: 'ClassComposition' }]]);
    expect(missingIn({ pages: [] })).toEqual(['Order']);
    expect(missingIn({ pages: [null] })).toEqual(['Order']);
  });

  it('are not one that a page shows by its name, or on cards', () => {
    const showing = (component: object) => ({ pages: [{ frames: [{ component: { components: [component] } }] }] });
    expect(missingIn(showing({ type: 'table', attributes: { 'data-source': 'Class1' } }))).not.toContain('c-new');
    expect(missingIn(showing({ type: 'card-list', attributes: { 'data-source': 'c-new' } }))).not.toContain('c-new');
  });

  it('are not one with a form of the assistant, which has a tag instead of a type until the editor saves it', () => {
    const page = (component: object) => ({ pages: [{ frames: [{ component: { components: [component] } }] }] });
    expect(missingIn(page({ tagName: 'form', attributes: { 'data-source': 'c-new' } }))).not.toContain('c-new');
    expect(missingIn(page({ tagName: 'div', attributes: { 'data-source': 'c-new' } }))).toContain('c-new');
  });
});

describe('adding their pages', () => {
  it('gives the class a page with its table, one for a record, and the menu of all pages', async () => {
    const { after } = await add();
    const page = after.pages[3];
    expect(after.pages.slice(3).map(({ name, route_path }: any) => [name, route_path])).toEqual([['Class1s', '/class1s'], ['Class1', '/class1']]);
    expect(all(rootOf(page)).filter(({ type }) => type === 'table').map((table) => table.attributes['data-source'])).toEqual(['c-new']);
    expect(menuOf(rootOf(page))).toEqual([['/book', 'Book'], ['/library', 'Library'], ['/author', 'Author'], ['/class1s', 'Class1s']]);
    expect(classesWithoutPage(after)).toEqual([]);
  });

  it('changes nothing on the other pages but a link in their menu, which looks like the others', async () => {
    const { before, after } = await add();
    expect(after.pages.slice(0, 3).map((page: any) => without('/class1s', page))).toEqual(before.pages);
    expect(after.styles).toEqual(expect.arrayContaining(before.styles));
    // The example has a header of this class too, with a look of its own
    expect(editor.Css.getRule('.screen-app-name')).toBeFalsy();

    const styleOf = (id: string) => after.styles.filter((rule: any) => rule.selectors.includes(`#${id}`)).map(({ selectors: _, ...rule }: any) => rule);
    for (const page of after.pages.slice(0, 3)) {
      const links = linksOf(rootOf(page));
      expect(menuOf(rootOf(page)).at(-1)).toEqual(['/class1s', 'Class1s']);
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
    expect(after.pages.slice(2).map(({ name, route_path }: any) => [name, route_path])).toEqual([
      ['Class1', '/class1'], ['Class1s', '/class1s'], ['Class1 details', '/class1-details'],
    ]);
    expect(without('/class1s', after.pages[2])).toEqual(before.pages[2]);
  });

  it('opens the new page from a menu whose links name their page, in every version of the page', async () => {
    const gui = structuredClone(guiOf(project));
    const pageAt = new Map(gui.pages.map((page: any) => [page.route_path, page.id]));
    gui.pages.forEach((page: any) => linksOf(rootOf(page)).forEach((link) => {
      link.attributes['data-navigate-to'] = `page:${pageAt.get(link.attributes.href)}`;
    }));
    gui.pages[0].besserBaseSnapshot = JSON.stringify({ ...structuredClone(rootOf(gui.pages[0])), css: [] });
    const { after } = await add(gui);
    const opened = `page:${after.pages[3].id}`;
    for (const root of [...after.pages.slice(0, 4).map(rootOf), JSON.parse(after.pages[0].besserBaseSnapshot)]) {
      expect(linksOf(root).filter(({ attributes }) => attributes['data-navigate-to'] === opened).map(({ attributes }) => attributes.href))
        .toEqual(['/class1s']);
    }
  });

  it('gives Book and Book2 pages of their own beside a page "Book" that the user made', async () => {
    setProjectWithClasses({ Book: { attributes: [['title', 'str']] }, Book2: { attributes: [['title', 'str']] } });
    const mine = { id: 'mine', name: 'Book', route_path: '/book', frames: [{ component: { type: 'wrapper', components: [{ tagName: 'p', type: 'text', content: 'Mine' }] } }] };
    const { after } = await add({ pages: [mine] });
    const shown = after.pages.map((page: any) => [page.name, page.record_class
      ?? all(rootOf(page)).filter(({ type }) => type === 'table').map(({ attributes }) => attributes['data-source']).join()]);
    expect(shown).toEqual([['Book', ''], ['Books', 'Book'], ['Book details', 'Book'], ['Book2s', 'Book2'], ['Book2', 'Book2']]);
    expect(new Set(after.pages.map((page: any) => page.route_path)).size).toBe(5);
    expect(new Set(after.pages.map((page: any) => page.id)).size).toBe(5);
  });

  it.each(['{', '7', '[{}]', '[null]'])('goes on when the stored versions of a page cannot be read: %s', async (unreadable) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const gui = structuredClone(guiOf(project));
    Object.assign(gui.pages[0], { besserPageVariants: unreadable, besserBaseSnapshot: '{' });
    const { after } = await add(gui);
    expect(after.pages.map(({ name }: any) => name)).toEqual(['Book', 'Library', 'Author', 'Class1s', 'Class1']);
    expect(menuOf(rootOf(after.pages[0])).at(-1)).toEqual(['/class1s', 'Class1s']);
    expect(after.pages[0]).toMatchObject({ besserPageVariants: unreadable, besserBaseSnapshot: '{' });
  });

  it('links to the page in the personalized versions of a page too', async () => {
    const gui = structuredClone(guiOf(project));
    const snapshot = { ...structuredClone(rootOf(gui.pages[0])), css: [] };
    gui.pages[0].besserBaseSnapshot = JSON.stringify(snapshot);
    gui.pages[0].besserPageVariants = JSON.stringify([{ id: 'v1', snapshot }]);
    const { after } = await add(gui);
    const { besserBaseSnapshot: base, besserPageVariants: variants } = after.pages[0];
    for (const root of [JSON.parse(base), JSON.parse(variants)[0].snapshot]) {
      expect(menuOf(root).at(-1)).toEqual(['/class1s', 'Class1s']);
    }
  });
});

describe('beside pages made by hand without a menu', () => {
  const page = (id: string, name: string, components: object[]) =>
    ({ id, name, route_path: `/${id}`, frames: [{ component: { type: 'wrapper', components } }] });
  const books = { type: 'table', attributes: { 'data-source': 'Book' } };
  const greeting = { tagName: 'p', type: 'text', components: [{ type: 'textnode', content: 'Hello' }] };
  const MENU = [['/home', 'Home'], ['/loans', 'Loans'], ['/members', 'Members']];
  const pageAt = (gui: any, route: string) => gui.pages.find((one: any) => one.route_path === route);

  beforeEach(() => setProjectWithClasses(
    { Book: { attributes: [['title', 'str']] }, Loan: { attributes: [['day', 'date']] }, Member: { attributes: [['name', 'str']] } }));

  it('puts a menu on each page that leads to the added pages and back, above what the user made', async () => {
    const { before, after } = await add({ pages: [page('home', 'Home', [greeting, books])] });
    expect(after.pages.map(({ name }: any) => name)).toEqual(['Home', 'Loans', 'Loan', 'Members', 'Member']);
    for (const one of after.pages) expect(menuOf(all(rootOf(one)).find(({ tagName }) => tagName === 'nav')), one.name).toEqual(MENU);
    const opened = (one: any) => linksOf(rootOf(one)).filter(({ attributes }) => attributes['aria-current']).map(({ attributes }) => attributes['data-navigate-to']);
    expect(after.pages.map(opened)).toEqual(['home', 'page-loans', 'page-loans', 'page-members', 'page-members'].map((id) => [`page:${id}`]));
    expect(rootOf(after.pages[0]).components.slice(1)).toEqual(rootOf(before.pages[0]).components);
  });

  it('lists all of them, and leads there from each', async () => {
    const { after } = await add({ pages: [page('home', 'Home', [books]), page('about', 'About', [greeting]), page('unnamed', '', [greeting])] });
    const menu = [MENU[0], ['/about', 'About'], ['/unnamed', 'unnamed'], ...MENU.slice(1)];
    expect(['/home', '/about', '/loans'].map((route) => menuOf(rootOf(pageAt(after, route))).slice(0, 5))).toEqual([menu, menu, menu]);
  });

  it('does so in the personalized versions of a page too', async () => {
    const snapshot = { type: 'wrapper', components: [greeting], css: [] };
    const home = { ...page('home', 'Home', [books]), besserBaseSnapshot: JSON.stringify(snapshot), besserPageVariants: JSON.stringify([{ id: 'v1', snapshot }]) };
    const { besserBaseSnapshot: base, besserPageVariants: variants } = (await add({ pages: [home] })).after.pages[0];
    for (const root of [JSON.parse(base), JSON.parse(variants)[0].snapshot]) {
      expect(menuOf(root)).toEqual(MENU);
      expect(root.components.slice(1)).toEqual([greeting]);
    }
  });

  const styled = (style: object, more: object = {}) => {
    const home = page('home', 'Home', [greeting, books]);
    Object.assign(home.frames[0].component, { style, ...more });
    return home;
  };
  const row = [{ selectors: ['.row'], style: { display: 'flex' } }];
  it.each([
    ['in a row', { pages: [styled({ display: 'flex', 'align-items': 'center' })] }],
    ['in a grid', { pages: [styled({ display: 'grid', 'grid-template-columns': '1fr 1fr' })] }],
    ['in a row by a class', { pages: [styled({}, { classes: ['row'] })], styles: row }],
  ])('leaves a page alone that has its content %s, where a menu would be one more column, and names it', async (_layout, gui) => {
    editor.loadProjectData(structuredClone(gui));
    const [before] = dataOf(editor).pages;
    const { pagesWithoutMenu } = await applyAdditions(editor, findAdditions(editor).filter(({ kind }) => kind === 'screens'));
    const { pages } = dataOf(editor);
    expect(pagesWithoutMenu).toEqual(['Home']);
    expect(pages[0]).toEqual(before);
    expect(menuOf(rootOf(pageAt({ pages }, '/loans'))).slice(0, 3)).toEqual(MENU);
  });

  it.each([
    ['one below the other', { pages: [styled({ display: 'flex', 'flex-direction': 'column' })] }],
    ['so on top of a class that has it in a row', { pages: [styled({ 'flex-direction': 'column' }, { classes: ['row'] })], styles: row }],
  ])('puts the menu on a page that has its content %s', async (_layout, gui) => {
    editor.loadProjectData(structuredClone(gui));
    const { pagesWithoutMenu } = await applyAdditions(editor, findAdditions(editor).filter(({ kind }) => kind === 'screens'));
    expect(pagesWithoutMenu).toEqual([]);
    expect(menuOf(rootOf(dataOf(editor).pages[0]))).toEqual(MENU);
  });

  it('does not list an empty page: it gets no menu, so nothing there would lead back', async () => {
    const { before, after } = await add({ pages: [page('home', 'Home', [books]), page('blank', 'Blank', [])] });
    expect(after.pages[1]).toEqual(before.pages[1]);
    for (const route of ['/home', '/loans', '/member']) expect(menuOf(rootOf(pageAt(after, route))).slice(0, 3), route).toEqual(MENU);
  });

  it('fills an empty page of the class with that menu', async () => {
    const { after } = await add({ pages: [page('home', 'Home', [books]), page('loan', 'Loan', [])] });
    const menu = [MENU[0], ['/loan', 'Loan'], MENU[2]];
    expect(['/home', '/loan', '/members'].map((route) => menuOf(rootOf(pageAt(after, route))).slice(0, 3))).toEqual([menu, menu, menu]);
  });

  const nav = (...links: [string, string][]) => ({ tagName: 'nav', components: links.map(([href, name]) => (
    { tagName: 'a', type: 'link', attributes: { href }, components: [{ type: 'textnode', content: name }] })) });

  const barBlock = {
    tagName: 'nav', classes: ['ds-nav'],
    components: [{ tagName: 'strong', type: 'text', components: [{ type: 'textnode', content: 'Your App' }] }, { components: nav(['#', 'Home'], ['#', 'Sign in']).components }],
  };
  const linkRow = { classes: ['links'], components: nav(['/home', 'Start here'], ['/about', 'Who we are']).components };
  const personalized = { type: 'wrapper', components: [barBlock], css: [] };
  it.each([
    ['the Navigation Bar block', [barBlock], {}],
    ['a menu that lists no pages', [nav(['/home', 'Start here'], ['#', 'Sign in'])], {}],
    ['a row of links to pages', [linkRow], {}],
    ['a menu in a personalized version only', [], { besserPageVariants: JSON.stringify([{ id: 'v1', snapshot: personalized }]) }],
  ])('leaves %s the only menu, and the pages as they are', async (_menu, components, fields) => {
    const pages = [{ ...page('home', 'Home', [...components, books]), ...fields }, page('about', 'About', [greeting])];
    const { before, after } = await add({ pages });
    expect(after.pages.map(({ name }: any) => name)).toEqual(['Home', 'About', 'Loans', 'Loan', 'Members', 'Member']);
    expect(after.pages.slice(0, 2)).toEqual(before.pages);
    for (const one of after.pages) expect(all(rootOf(one)).filter(({ classes }) => classes?.includes('screen-links')), one.name).toEqual([]);
  });

  it('does not take a link in the text, or those of a footer, for a menu', async () => {
    const footer = { tagName: 'footer', components: nav(['/home', 'Home'], ['/about', 'About']).components };
    const hint = { tagName: 'p', components: nav(['/about', 'Who we are']).components };
    const { after } = await add({ pages: [page('home', 'Home', [hint, books, footer]), page('about', 'About', [greeting])] });
    const menu = [MENU[0], ['/about', 'About'], ...MENU.slice(1)];
    expect(['/home', '/about', '/loans'].map((route) => menuOf(rootOf(pageAt(after, route))).slice(0, 4))).toEqual([menu, menu, menu]);
  });

  it('leaves a page without one alone when the menu of another lists the pages: that leads to the added ones', async () => {
    const pages = [page('home', 'Home', [nav(['/home', 'Home'], ['/landing', 'Landing']), books]), page('landing', 'Landing', [greeting])];
    const { before, after } = await add({ pages });
    expect(menuOf(rootOf(after.pages[0]))).toEqual([MENU[0], ['/landing', 'Landing'], ...MENU.slice(1)]);
    expect(after.pages[1]).toEqual(before.pages[1]);
  });
});

describe('the page editor asked for screens', () => {
  it('adds only the missing ones when asked for those', async () => {
    // A headless editor has no canvas that gets ready.
    vi.spyOn(editor, 'onReady').mockImplementation((ready) => ready(editor));
    expect(await autoGenerateGUIFromClassDiagram(editor, { onlyMissing: true })).toBe(2);
    expect(dataOf(editor).pages.map(({ name }: any) => name)).toEqual(['Book', 'Library', 'Author', 'Class1s', 'Class1']);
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
