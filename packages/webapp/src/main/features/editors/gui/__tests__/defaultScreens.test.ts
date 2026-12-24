import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { addScreens, buildDefaultScreens, classesWithoutPage, followAppName, renameAppInScreens } from '../defaultScreens';
import { getClassOptions } from '../diagram-helpers';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerTableComponent } from '../component-registrars/registerTableComponent';
import { getTableConfig } from '../configs/tableConfig';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';

// react-toastify is pulled in transitively via localStorageQuota; stub it.
vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const PHONE = { atRuleType: 'media', atRuleParams: '(max-width: 768px)' };

const attribute = (name: string, attributeType = 'str') => ({ id: `a-${name}`, name, attributeType, visibility: 'public' });
const classNode = (id: string, name: string, attributes: object[], methods: object[] = []) => ({
  id, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name, attributes, methods },
});

let editor: Editor;

beforeEach(() => {
  localStorage.clear();
  const project = createDefaultProject('Online_Shop', '', 'user');
  project.diagrams.ClassDiagram[0].model = {
    version: '4.0.0', id: 'cd', title: 'Shop', type: 'ClassDiagram',
    nodes: [
      classNode('c-order', 'PurchaseOrder', [attribute('orderDate', 'date'), attribute('total_price', 'float')],
        [{ id: 'm-pay', name: 'markAsPaid', visibility: 'public', attributeType: 'any', parameters: [] }]),
      classNode('c-item', 'OrderItem', [attribute('SKU')]),
    ],
    edges: [{
      id: 'e1', type: 'ClassBidirectional', source: 'c-order', target: 'c-item',
      data: { sourceRole: 'partOf', targetRole: 'orderItems', sourceMultiplicity: '1', targetMultiplicity: '0..*' },
    }],
    assessments: {},
  } as any;
  ProjectStorageRepository.saveProject(project);

  editor = grapesjs.init({ headless: true, storageManager: false });
  // A headless editor has no canvas to refresh.
  vi.spyOn(editor, 'refresh').mockImplementation(() => editor);
  registerButtonComponent(editor);
  registerTableComponent(editor, getTableConfig());
});

afterEach(() => {
  editor.destroy();
  // GrapesJS ends an undo step with a timer, for all its editors: a lost one would join all later steps.
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

const build = async (appName = 'Online Shop'): Promise<Component[]> => {
  vi.useFakeTimers();
  expect(await buildDefaultScreens(editor, getClassOptions(), appName)).toBe(2);
  return editor.Pages.getAll().map((page) => page.getMainComponent());
};

/** `root` and everything in it. `Component.find` needs rendered views, which a headless editor has none of. */
const all = (root: Component): Component[] => [root, ...root.components().models.flatMap(all)];
const withClass = (root: Component, name: string) => all(root).filter((c) => c.getClasses().includes(name));
const ofType = (root: Component, type: string) => all(root).filter((c) => c.get('type') === type);
const texts = (components: Component[]): string[] =>
  components.map((c) => all(c).filter((child) => child.get('type') === 'textnode').map((child) => child.get('content')).join(''));

describe('default screens', () => {
  it('show the app name on every page and no BESSER branding', async () => {
    const screens = await build();
    for (const screen of screens) {
      expect(texts(withClass(screen, 'screen-app-name'))).toEqual(['Online Shop']);
      expect(screen.toHTML()).not.toMatch(/besser|©|&copy;|rights reserved/i);
    }
  });

  it('link every page to a route that exists and mark the current one', async () => {
    const [order, item] = await build();
    const routes = editor.Pages.getAll().map((page) => (page as any).get('route_path'));
    expect(routes).toEqual(['/purchaseorder', '/orderitem']);
    for (const [index, screen] of [order, item].entries()) {
      const links = withClass(screen, 'screen-link');
      expect(links.map((link) => link.getAttributes().href)).toEqual(routes);
      expect(links.map((link) => link.getAttributes()['aria-current'])).toEqual([0, 1].map((i) => (i === index ? 'page' : undefined)));
    }
  });

  it('write readable words, keeping code names only where they are references', async () => {
    const [order] = await build();
    expect(texts(withClass(order, 'screen-link'))).toEqual(['Purchase order', 'Order item']);
    expect(texts(withClass(order, 'screen-title'))).toEqual(['Purchase order']);
    expect(texts(withClass(order, 'screen-intro'))).toEqual(['Manage purchase order data']);

    const [table] = ofType(order, 'table');
    expect(table.get('chart-title')).toBe('Purchase order list');
    // The table sets its columns again when its data source is: they must be readable then too.
    expect(table.get('columns').map((c: any) => [c.field, c.label])).toEqual([
      ['orderDate', 'Order date'], ['total_price', 'Total price'], ['orderItems', 'Order items'],
    ]);

    const [button] = ofType(order, 'action-button');
    expect(button.get('button-label')).toBe('Mark as paid');
    expect(button.get('method')).toBe('m-pay');
    expect(button.get('instance-source')).toBe(table.getId());
  });

  it('show a link the API requires on the class that needs it, also when the association points the other way', async () => {
    const project = ProjectStorageRepository.getCurrentProject()!;
    (project.diagrams.ClassDiagram[0].model as any).edges[0].data.sourceNavigable = false;
    ProjectStorageRepository.saveProject(project);
    const [, item] = await build();
    expect(ofType(item, 'table')[0].get('columns').map((c: any) => [c.field, c.columnType, c.lookupEntity])).toEqual([
      ['SKU', 'field', undefined], ['partOf', 'lookup', 'c-order'],
    ]);
  });

  it('stack the navigation above the content on a phone', async () => {
    await build();
    const phone = (selector: string) => editor.Css.getRule(selector, PHONE)?.getStyle();
    expect(editor.Css.getRule('.screen-layout')?.getStyle()).toMatchObject({ display: 'flex', height: '100vh' });
    expect(phone('.screen-layout')).toMatchObject({ 'flex-direction': 'column', height: 'auto' });
    expect(phone('.screen-nav')).toMatchObject({ width: '100%' });
    expect(phone('.screen-links')).toMatchObject({ 'flex-wrap': 'wrap' });
  });

  it('are all there at once: whatever saves the editor meanwhile finds no empty page', async () => {
    const done = buildDefaultScreens(editor, getClassOptions(), 'Online Shop');
    expect(editor.Pages.getAll().map((page) => ofType(page.getMainComponent(), 'table').length)).toEqual([1, 1]);
    await done;
  });

  it('keep the method buttons on their own table when they are built again', async () => {
    await build();
    const [order] = await build();
    const [table] = ofType(order, 'table');
    expect(table.getId()).toBe('table-purchaseorder-0');
    expect(ofType(order, 'action-button').map((button) => button.get('instance-source'))).toEqual([table.getId()]);
  });

  it('put no layout in a rule of one element, which the generated app would inline over the phone rules', async () => {
    const screens = await build();
    const shell = screens.flatMap((screen) => all(screen).filter((c) => c.getClasses().some((name: string) => name.startsWith('screen-'))));
    expect(shell.length).toBeGreaterThan(10);
    for (const component of shell) {
      expect(editor.Css.getRule(`#${component.getId()}`)).toBeFalsy();
      expect(component.getAttributes().style).toBeUndefined();
    }
  });
});

describe('renaming the project', () => {
  const projectId = () => ProjectStorageRepository.getLatestProjectId()!;
  const stored = () => ProjectStorageRepository.loadProject(projectId())!;
  /** Save what the editor holds, as the GUI editor does. */
  const save = (change: (gui: any) => void = () => undefined) => {
    const project = stored();
    const gui = project.diagrams.GUINoCodeDiagram[0];
    gui.model = JSON.parse(JSON.stringify(editor.getProjectData()));
    change(gui.model);
    ProjectStorageRepository.saveProject(project);
  };
  /** Change the project, and have its screens follow as `useAppNameInScreens` does. */
  const change = (edit: (project: BesserProject) => void) => {
    const before = stored();
    const after = structuredClone(before);
    edit(after);
    ProjectStorageRepository.saveProject(after);
    renameAppInScreens(before, after);
  };
  const rename = (name: string) => change((project) => { project.name = name; });
  /** Header texts of the stored GUI, which is what the code generator gets. */
  const storedHeaders = () => {
    const reader = grapesjs.init({ headless: true, storageManager: false });
    registerTableComponent(reader, getTableConfig());
    reader.loadProjectData(stored().diagrams.GUINoCodeDiagram[0].model as any);
    const headers = reader.Pages.getAll().flatMap((page) => texts(withClass(page.getMainComponent(), 'screen-app-name')));
    reader.destroy();
    return headers;
  };
  const liveHeaders = () => editor.Pages.getAll().flatMap((page) => texts(withClass(page.getMainComponent(), 'screen-app-name')));
  const headerOf = (page: any): any => {
    const find = (node: any): any => (node.classes?.includes('screen-app-name') ? node : (node.components ?? []).map(find).find(Boolean));
    return find(page.frames[0].component);
  };

  it('puts the new name in the header of every stored page, each time', async () => {
    await build();
    save();
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Corner Bakery']);
    rename('Bakery_&_Co');
    expect(storedHeaders()).toEqual(['Bakery & Co', 'Bakery & Co']);
  });

  it('replaces the neutral name of a project that had none, even if the class diagram was named since', async () => {
    ProjectStorageRepository.saveProject({ ...stored(), name: 'New_Project' });
    await build('Generated app');
    save();
    const project = stored();
    project.diagrams.ClassDiagram[0].title = 'Orders';
    ProjectStorageRepository.saveProject(project);
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Corner Bakery']);
  });

  it('shows the new title of the class diagram while the project has no name of its own', async () => {
    ProjectStorageRepository.saveProject({ ...stored(), name: 'New_Project' });
    await build('Generated app');
    save();
    const retitle = (title: string) => change((project) => { project.diagrams.ClassDiagram[0].title = title; });
    retitle('Library');
    expect(storedHeaders()).toEqual(['Library', 'Library']);
    retitle('Corner Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Corner Bakery']);
    rename('Online_Shop');
    retitle('Orders');
    expect(storedHeaders()).toEqual(['Online Shop', 'Online Shop']);
  });

  it('leaves a header the user edited as it is, and only that one', async () => {
    await build();
    save((gui) => { headerOf(gui.pages[0]).components = [{ type: 'textnode', content: 'My little shop' }]; });
    rename('Corner_Bakery');
    rename('Corner_Shop');
    expect(storedHeaders()).toEqual(['My little shop', 'Corner Shop']);
  });

  /** Screens built before the header kept the name it was given; a B-UML file does not keep it either. */
  const saveUnmarked = (secondHeader: string) => save((gui) => {
    gui.pages.forEach((page: any) => { delete headerOf(page).appName; });
    headerOf(gui.pages[1]).components[0].content = secondHeader;
  });

  it('follows in screens built before the header kept the name it was given', async () => {
    await build();
    saveUnmarked('My little shop');
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'My little shop']);
  });

  it('never takes a header the user wrote for its own when a later name matches it', async () => {
    await build();
    saveUnmarked('Shop');
    for (const typed of ['S', 'Sh', 'Sho', 'Shop', 'Shopl', 'Shoply']) rename(typed);
    expect(storedHeaders()).toEqual(['Shoply', 'Shop']);
  });

  it('follows in a B-UML file imported next to its original, whose name got a number', async () => {
    await build();
    saveUnmarked('My little shop');
    ProjectStorageRepository.saveProject({ ...stored(), name: 'Online_Shop (2)' });
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'My little shop']);
  });

  it('follows in a B-UML file of such a numbered project, imported next to it', async () => {
    await build('Online Shop (2)');
    saveUnmarked('My little shop');
    ProjectStorageRepository.saveProject({ ...stored(), name: 'Online_Shop (3)' });
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'My little shop']);
  });

  it('follows in the personalized versions of a page', async () => {
    await build();
    save((gui) => {
      const snapshot = { components: gui.pages[0].frames[0].component.components, css: [] };
      gui.pages[0].besserBaseSnapshot = JSON.stringify(snapshot);
      gui.pages[0].besserPageVariants = JSON.stringify([{ id: 'v1', snapshot }]);
    });
    rename('Corner_Bakery');
    const [page] = (stored().diagrams.GUINoCodeDiagram[0].model as any).pages;
    for (const versions of [page.besserBaseSnapshot, page.besserPageVariants]) {
      expect(versions).toContain('"content":"Corner Bakery"');
      expect(versions).not.toContain('Online Shop');
    }
  });

  it('changes the open editor too, which would otherwise save the old name back', async () => {
    await build();
    save();
    const stop = followAppName(editor, stored().diagrams.GUINoCodeDiagram[0].id);
    withClass(editor.Pages.getAll()[1].getMainComponent(), 'screen-app-name')[0].components('My little shop');
    rename('Corner_Bakery');
    expect(liveHeaders()).toEqual(['Corner Bakery', 'My little shop']);
    editor.UndoManager.undo();
    expect(liveHeaders()[0]).toBe('Corner Bakery');

    // The undo took back the user's text: that header follows again.
    expect(liveHeaders()[1]).toBe('Corner Bakery');
    rename('Bakery');
    expect(liveHeaders()).toEqual(['Bakery', 'Bakery']);

    stop();
    rename('Corner_Shop');
    expect(liveHeaders()[0]).toBe('Bakery');
  });

  describe('and undoing older steps', () => {
    let stop: () => void;
    beforeEach(async () => {
      await build();
      save();
      stop = followAppName(editor, stored().diagrams.GUINoCodeDiagram[0].id);
    });
    afterEach(() => stop());
    const header = () => withClass(editor.Pages.getAll()[0].getMainComponent(), 'screen-app-name')[0];
    /** One undo step, as the text editor of the canvas makes it. */
    const type = async (text: string) => {
      header().components().resetFromString(text);
      await vi.advanceTimersByTimeAsync(50);
    };
    const undo = () => { editor.UndoManager.undo(); return liveHeaders()[0]; };
    const redo = () => { editor.UndoManager.redo(); return liveHeaders()[0]; };

    it('brings back the header with the current name, not the one it had', async () => {
      rename('First_Name');
      await type('Typed by hand');
      rename('Second_Name');
      expect(liveHeaders()).toEqual(['Typed by hand', 'Second Name']);
      expect(undo()).toBe('Second Name');
      expect(redo()).toBe('Typed by hand');
      rename('Third_Name');
      expect(liveHeaders()).toEqual(['Typed by hand', 'Third Name']);
      expect(undo()).toBe('Third Name');
      rename('Fourth_Name'); // the header is the editor's again
      expect(liveHeaders()).toEqual(['Fourth Name', 'Fourth Name']);
      save();
      expect(storedHeaders()).toEqual(['Fourth Name', 'Fourth Name']);
    });

    it('does so through several texts, one of them the old name typed again', async () => {
      await type('Typed by hand');
      await type('Online Shop');
      rename('Corner_Bakery');
      expect(undo()).toBe('Typed by hand');
      expect(undo()).toBe('Corner Bakery');
    });

    it('does so for a header that nothing says who wrote', async () => {
      header().unset('appName');
      editor.UndoManager.clear();
      await type('Typed by hand');
      rename('Corner_Bakery');
      rename('Corner_Shop');
      expect(undo()).toBe('Corner Shop');
    });

    it('keeps following when the step was another change of the header', async () => {
      header().addAttributes({ title: 'Home' });
      await vi.advanceTimersByTimeAsync(50);
      rename('Corner_Bakery');
      expect(undo()).toBe('Corner Bakery');
      expect(header().getAttributes().title).toBeUndefined();
      rename('Corner_Shop');
      expect(liveHeaders()[0]).toBe('Corner Shop');
    });

    it('does so for a header that was deleted', async () => {
      header().remove();
      await vi.advanceTimersByTimeAsync(50);
      rename('Corner_Bakery');
      expect(liveHeaders()).toEqual(['Corner Bakery']); // the other page's
      expect(undo()).toBe('Corner Bakery');
    });

    it('leaves an old name the user chose for the header', async () => {
      rename('Corner_Bakery');
      await type('Online Shop');
      header().addAttributes({ title: 'Home' });
      await vi.advanceTimersByTimeAsync(50);
      expect(undo()).toBe('Online Shop');
      rename('Corner_Shop');
      expect(liveHeaders()[0]).toBe('Online Shop');
    });
  });

  it('keeps the user\'s text in an open editor too, also where nothing says who wrote it', async () => {
    await build();
    saveUnmarked('Shop');
    editor.loadProjectData(stored().diagrams.GUINoCodeDiagram[0].model as any);
    const stop = followAppName(editor, stored().diagrams.GUINoCodeDiagram[0].id);
    for (const typed of ['Sho', 'Shop', 'Shoply']) rename(typed);
    expect(liveHeaders()).toEqual(['Shoply', 'Shop']);
    save();
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Shop']);
    stop();
  });

  it('does not touch another project, or an editor open on another diagram', async () => {
    await build();
    save();
    const stop = followAppName(editor, 'another-diagram');
    const bakery = stored();
    ProjectStorageRepository.saveProject(createDefaultProject('Online_Shop', '', 'user')); // now the latest one
    rename('Corner_Bakery');
    expect(ProjectStorageRepository.loadProject(bakery.id)!.diagrams.GUINoCodeDiagram).toEqual(bakery.diagrams.GUINoCodeDiagram);
    expect(liveHeaders()).toEqual(['Online Shop', 'Online Shop']);
    stop();
  });
});

describe('a project saved with the previous default screens', () => {
  it('opens with the texts, styles and columns it was saved with', () => {
    const columns = [{ field: 'orderDate', label: 'OrderDate', columnType: 'field', _expanded: false }];
    editor.loadProjectData({
      pages: [{ id: 'page-purchaseorder-0', name: 'PurchaseOrder', frames: [{ component: { type: 'wrapper', components: [
        { tagName: 'nav', attributes: { id: 'nav1' }, components: [{ tagName: 'h2', type: 'text', components: [{ type: 'textnode', content: 'BESSER' }] }] },
        { type: 'table', attributes: { class: 'table-component', id: 't1', 'data-source': 'c-order', 'chart-title': 'PurchaseOrder List', columns }, 'data-source': 'c-order', columns },
      ] } }] }],
      styles: [{ selectors: ['#nav1'], style: { width: '250px' } }],
    });
    const root = editor.Pages.getAll()[0].getMainComponent();
    expect(texts(all(root).filter((c) => c.get('tagName') === 'h2'))).toEqual(['BESSER']);
    const [table] = ofType(root, 'table');
    expect(table.get('columns')).toEqual(columns);
    expect(table.get('chart-title')).toBe('PurchaseOrder List');
    expect(editor.Css.getRule('#nav1')?.getStyle()).toEqual({ width: '250px' });
    expect(editor.Css.getRule('.screen-layout')).toBeFalsy();
  });
});
