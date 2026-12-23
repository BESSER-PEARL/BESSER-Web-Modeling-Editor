import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { buildDefaultScreens, descendants } from '../defaultScreens';
import { setProjectWithClasses } from './projectWithClasses';
import { contentOf, headlessEditor, menuOf, ofType, pageNamed, pageNames, shopEditor, texts, withClass } from './screens';

// react-toastify is pulled in transitively via localStorageQuota; stub it.
vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const PHONE = { atRuleType: 'media', atRuleParams: '(max-width: 768px)' };

let editor: Editor;
afterEach(() => editor.destroy());

const attributesOf = (page: string, type: string) => ofType(contentOf(editor, page), type).map((component) => component.getAttributes());

describe('default screens', () => {
  it('are an overview, a list and a record page per class, and a record page for a part only if it has records of its own', async () => {
    editor = await shopEditor();
    expect(pageNames(editor)).toEqual(['Overview', 'Purchase orders', 'Purchase order', 'Customers', 'Customer', 'Products', 'Product']);
    expect(pageNamed(editor, 'Overview').get('is_main_page' as any)).toBe(true);
    expect(pageNamed(editor, 'Purchase order').get('record_class' as any)).toBe('PurchaseOrder');
    expect(pageNamed(editor, 'Purchase orders').get('record_class' as any)).toBeUndefined();
  });

  it('have the same menu everywhere, without parts, links between classes and record pages, and mark the current page', async () => {
    editor = await shopEditor();
    const routes = editor.Pages.getAll().map((page) => page.get('route_path' as any));
    for (const name of pageNames(editor)) {
      expect(menuOf(editor, name)).toEqual(['Overview', 'Purchase orders', 'Customers', 'Products']);
      const links = withClass(contentOf(editor, name), 'screen-link');
      links.forEach((link) => expect(routes).toContain(link.getAttributes().href));
      expect(texts(links.filter((link) => link.getAttributes()['aria-current'] === 'page'))).toHaveLength(1);
      expect(texts(withClass(contentOf(editor, name), 'screen-app-name'))).toEqual(['Online Shop']);
    }
    // A record page belongs to its list
    expect(texts(withClass(contentOf(editor, 'Customer'), 'screen-link-current'))).toEqual(['Customers']);
  });

  it('list every class when a class is chosen, or when all are parts of each other', async () => {
    editor = await shopEditor();
    await buildDefaultScreens(editor, 'Online Shop', ['Customer', 'Review']);
    expect(menuOf(editor, 'Overview')).toEqual(['Overview', 'Customers', 'Reviews']);

    setProjectWithClasses(
      { Folder: { attributes: [['name', 'str']] } }, [[['Folder', 'folders', '0..*'], ['Folder', 'parent', '0..1'], { type: 'ClassComposition' }]]);
    await buildDefaultScreens(editor, 'Files');
    expect(menuOf(editor, 'Overview')).toEqual(['Overview', 'Folders']);
  });

  it('count the records of each class and chart them by their enumerations on the overview', async () => {
    editor = await shopEditor();
    expect(attributesOf('Overview', 'metric-card').map((card) => [card['metric-title'], card['data-source'], card.aggregation])).toEqual([
      ['Purchase orders', 'PurchaseOrder', 'count'], ['Customers', 'Customer', 'count'], ['Products', 'Product', 'count'],
    ]);
    expect(withClass(contentOf(editor, 'Overview'), 'screen-card').map((card) => card.getAttributes().href))
      .toEqual(['/purchase-orders', '/customers', '/products']);
    const [chart] = attributesOf('Overview', 'bar-chart');
    expect(chart['chart-title']).toBe('Purchase orders by status');
    expect(JSON.parse(chart.series)).toMatchObject([{ 'data-source': 'PurchaseOrder', 'label-field': 'PurchaseOrder.status' }]);
  });

  it('list the records in a table that opens the record page', async () => {
    editor = await shopEditor();
    const [table] = attributesOf('Purchase orders', 'table');
    expect(table).toMatchObject({ 'data-source': 'PurchaseOrder', 'row-screen': 'page:page-purchase-order', 'chart-title': '', 'rows-per-page': '10' });
    expect(table.columns.map((column: any) => [column.label, column.columnType])).toEqual([
      ['Order date', 'field'], ['Total price', 'field'], ['Status', 'field'], ['Customer', 'lookup'],
    ]);
    // A method runs on the open record, so its button is on that page
    expect(attributesOf('Purchase orders', 'action-button')).toEqual([]);
  });

  it('show, edit and run the methods of one record, with the records that belong to it', async () => {
    editor = await shopEditor();
    expect(attributesOf('Purchase order', 'record-details')).toMatchObject([{ 'data-source': 'PurchaseOrder' }]);
    expect(texts(withClass(contentOf(editor, 'Purchase order'), 'screen-back'))).toEqual(['All purchase orders']);

    const [button] = ofType(contentOf(editor, 'Purchase order'), 'action-button');
    expect(button.get('button-label' as any)).toBe('Mark as paid');
    expect(button.getAttributes()).toMatchObject({ 'data-method': 'PurchaseOrder.markAsPaid', 'data-method-class': 'PurchaseOrder' });
    // It gives nothing back, so it is run for what it changes
    expect(button.getAttributes()).toMatchObject({ 'data-confirmation-required': 'true', 'data-confirmation-message': 'Mark as paid: continue?' });

    const [form] = ofType(contentOf(editor, 'Purchase order'), 'gui-form');
    expect(form.getAttributes()).toMatchObject({ 'data-source': 'PurchaseOrder', 'data-mode': 'edit' });
    expect(descendants(form).map((field) => field.getAttributes()['data-field-name']).filter(Boolean)).toEqual(['orderDate', 'total_price', 'status', 'customer']);

    const [items] = attributesOf('Purchase order', 'table');
    expect(items).toMatchObject({ 'data-source': 'OrderItem', 'context-end': 'items', 'chart-title': 'Items' });
    // A line does not say again which order it is of
    expect(items.columns.map((column: any) => column.field)).toEqual(['quantity']);
  });

  it('call the page of one record apart from its list where a class name has no plural', async () => {
    setProjectWithClasses({ Diagnosis: { attributes: [['title', 'str']] } });
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Clinic');
    expect(pageNames(editor)).toEqual(['Overview', 'Diagnosis', 'Diagnosis details']);
    expect(texts(withClass(contentOf(editor, 'Diagnosis details'), 'screen-edit-title'))).toEqual(['Edit diagnosis']);
  });

  it('leave out abstract classes and give their fields to the classes below them', async () => {
    setProjectWithClasses({
      Person: { abstract: true, attributes: [['name', 'str']] },
      Teacher: { extends: 'Person', attributes: [['subject', 'str']] },
    });
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'School');
    expect(menuOf(editor, 'Overview')).toEqual(['Overview', 'Teachers']);
    expect(attributesOf('Teachers', 'table')[0].columns.map((column: any) => column.field)).toEqual(['name', 'subject']);
  });

  it('stack the navigation above the content on a phone', async () => {
    editor = await shopEditor();
    const phone = (selector: string) => editor.Css.getRule(selector, PHONE)?.getStyle();
    expect(editor.Css.getRule('.screen-layout')?.getStyle()).toMatchObject({ display: 'flex' });
    expect(phone('.screen-layout')).toMatchObject({ 'flex-direction': 'column', height: 'auto' });
    expect(phone('.screen-nav')).toMatchObject({ width: '100%' });
  });

  it('put no layout in a rule of one element, which the generated app would inline over the phone rules', async () => {
    editor = await shopEditor();
    const shell = pageNames(editor).flatMap((name) => contentOf(editor, name))
      .filter((component) => component.getClasses().some((name: string) => name.startsWith('screen-')));
    expect(shell.length).toBeGreaterThan(10);
    for (const component of shell) {
      expect(editor.Css.getRule(`#${component.getId()}`)).toBeFalsy();
      expect(component.getAttributes().style).toBeUndefined();
    }
  });
});

describe('a project saved with the previous default screens', () => {
  it('opens with the texts, styles and columns it was saved with', () => {
    setProjectWithClasses({ PurchaseOrder: { attributes: [['orderDate', 'date']] } });
    editor = headlessEditor();
    const columns = [{ field: 'orderDate', label: 'OrderDate', columnType: 'field', _expanded: false }];
    editor.loadProjectData({
      pages: [{ id: 'page-purchaseorder-0', name: 'PurchaseOrder', frames: [{ component: { type: 'wrapper', components: [
        { tagName: 'nav', attributes: { id: 'nav1' }, components: [{ tagName: 'h2', type: 'text', components: [{ type: 'textnode', content: 'BESSER' }] }] },
        { type: 'table', attributes: { class: 'table-component', id: 't1', 'data-source': 'PurchaseOrder', 'chart-title': 'PurchaseOrder List', columns }, 'data-source': 'PurchaseOrder', columns },
      ] } }] }],
      styles: [{ selectors: ['#nav1'], style: { width: '250px' } }],
    });
    const content = contentOf(editor, 'PurchaseOrder');
    expect(texts(content.filter((component) => component.get('tagName') === 'h2'))).toEqual(['BESSER']);
    const [table] = ofType(content, 'table');
    expect(table.get('columns' as any)).toEqual(columns);
    expect(table.get('chart-title' as any)).toBe('PurchaseOrder List');
    expect(editor.Css.getRule('#nav1')?.getStyle()).toEqual({ width: '250px' });
    expect(editor.Css.getRule('.screen-layout')).toBeFalsy();
  });
});
