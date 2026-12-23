import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { buildDefaultScreens } from '../defaultScreens';
import { getClassOptions } from '../diagram-helpers';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerTableComponent } from '../component-registrars/registerTableComponent';
import { getTableConfig } from '../configs/tableConfig';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../../shared/types/project';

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
  vi.useRealTimers();
});

const build = async (appName = 'Online Shop'): Promise<Component[]> => {
  vi.useFakeTimers();
  const done = buildDefaultScreens(editor, getClassOptions(), appName);
  await vi.runAllTimersAsync();
  expect(await done).toBe(2);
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
    expect(table.getAttributes()['rows-per-page']).toBe('10');
    // It gives nothing back, so it is run for what it changes
    expect(button.getAttributes()).toMatchObject({ 'data-confirmation-required': 'true', 'data-confirmation-message': 'Mark as paid: continue?' });
  });

  it('stack the navigation above the content on a phone', async () => {
    await build();
    const phone = (selector: string) => editor.Css.getRule(selector, PHONE)?.getStyle();
    expect(editor.Css.getRule('.screen-layout')?.getStyle()).toMatchObject({ display: 'flex', height: '100vh' });
    expect(phone('.screen-layout')).toMatchObject({ 'flex-direction': 'column', height: 'auto' });
    expect(phone('.screen-nav')).toMatchObject({ width: '100%' });
    expect(phone('.screen-links')).toMatchObject({ 'flex-wrap': 'wrap' });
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
