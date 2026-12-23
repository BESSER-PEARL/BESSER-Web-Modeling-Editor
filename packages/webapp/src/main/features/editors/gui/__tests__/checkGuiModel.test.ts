import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { checkGuiModel } from '../utils/checkGuiModel';
import { problemText } from '../utils/problemText';
import { setProjectWithClasses } from './projectWithClasses';
import { setShop, shopEditor, SHOP_ASSOCIATIONS, SHOP_CLASSES, SHOP_ENUMS } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

const page = (...components: object[]) => ({ pages: [{ id: 'p', name: 'Orders', frames: [{ component: { type: 'wrapper', components } }] }] });
const check = (...components: object[]) => checkGuiModel(page(...components)).map(({ widget, missing, name }) => [widget, missing, name]);

describe('the check for lost classes and fields', () => {
  it('finds nothing in the pages made from the classes', async () => {
    editor = await shopEditor();
    expect(checkGuiModel(editor.getProjectData())).toEqual([]);
  });

  it('finds every part that showed a deleted class', async () => {
    editor = await shopEditor();
    const { Customer: _, ...rest } = SHOP_CLASSES;
    setProjectWithClasses(rest, [SHOP_ASSOCIATIONS[0]], SHOP_ENUMS);
    const problems = checkGuiModel(editor.getProjectData());
    expect(new Set(problems.map((problem) => `${problem.page}: ${problem.missing}`))).toEqual(new Set([
      'Overview: class', 'Purchase orders: field', 'Purchase order: field', 'Customers: class', 'Customer: class',
      // The reviews of a customer no longer link two records
      'Customer: field', 'Product: field', 'Product: relation',
    ]));
    // The details, the edit form and the page itself show the same lost class
    expect(problems.filter(({ page: name, missing }) => name === 'Customer' && missing === 'class')).toHaveLength(1);
    expect(problems.map(problemText)).toContain('Page Overview: "Customers" shows a class that was deleted.');
    expect(problems.map(problemText)).toContain('Page Customer opens a record of a class that was deleted.');
  });

  it('finds lost columns, fields of charts and forms, and methods', () => {
    setShop();
    expect(check(
      { type: 'table', attributes: { 'chart-title': 'All', 'data-source': 'Customer', columns: [
        { field: 'name', label: 'Name', columnType: 'field' }, { field: 'age', label: 'Age', columnType: 'field' },
        { field: 'spouse', label: 'Spouse', columnType: 'lookup', lookupEntity: 'Person', lookupField: 'name' },
        { label: 'Sum', columnType: 'expression', expression: 'a + b' }] } },
      { type: 'bar-chart', attributes: { 'chart-title': 'Ages', series: JSON.stringify([{ 'data-source': 'Customer', 'label-field': 'Customer.age' }]) } },
      { type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'Customer' }, components: [
        { attributes: { 'data-field-name': 'email', 'data-label': 'Email' } }, { attributes: { 'data-field-name': 'age', 'data-label': 'Age' } }] },
      { type: 'action-button', attributes: { 'data-button-label': 'Ship', 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder', 'data-method': 'gone' } },
    )).toEqual([['All', 'field', 'Age'], ['All', 'field', 'Spouse'], ['Ages', 'field', ''], ['Age', 'field', 'Age'], ['Ship', 'method', '']]);
  });

  it('accepts the mandatory end of a form that is not navigable', () => {
    setProjectWithClasses({ Review: {}, Book: {} }, [[['Review', 'reviews', '0..*'], ['Book', 'book', '1'], { hidden: 'book' }]]);
    expect(check({ type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'Review' }, components: [
      { attributes: { 'data-field-name': 'book', 'data-label': 'Book' } }] })).toEqual([]);
  });

  it('accepts names instead of ids, association ends, fields of related records and settings that are still empty', () => {
    setShop();
    expect(check(
      { type: 'table', attributes: { 'data-source': 'PurchaseOrder', columns: [
        { field: 'customer', label: 'Customer', columnType: 'lookup', lookupEntity: 'Customer', lookupField: 'name' },
        { field: 'items', label: 'Items', columnType: 'lookup' }] } },
      { type: 'pie-chart', attributes: { series: JSON.stringify([
        { 'data-source': 'PurchaseOrder', 'label-field': 'customer.Customer.name', 'data-field': '' }, { name: 'New' }]) } },
      { type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'PurchaseOrder' }, components: [
        { attributes: { 'data-field-name': 'customer_id' } }] },
      { type: 'action-button', attributes: { 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder', 'data-method': 'PurchaseOrder.markAsPaid' } },
      { type: 'metric-card', attributes: {} },
    )).toEqual([]);
  });

  it('finds the table of a relation that was renamed, and offers the relations there are', async () => {
    // The table of the orders of a customer showed those of every customer
    editor = await shopEditor();
    const renamed = [...SHOP_ASSOCIATIONS];
    renamed[1] = [['Customer', 'customer', '1'], ['PurchaseOrder', 'purchases', '0..*']];
    setProjectWithClasses(SHOP_CLASSES, renamed, SHOP_ENUMS);
    const problems = checkGuiModel(editor.getProjectData());
    expect(problems).toMatchObject([
      { page: 'Customer', widget: 'Orders', missing: 'relation', setting: 'context-end', choices: [{ value: 'purchases', label: 'Purchases' }] },
    ]);
    expect(problems.map(problemText)).toEqual(['Page Customer: "Orders" lists the records of a relation that no longer exists.']);
  });

  it('accepts a relation as the generator reads it: by its role, or without one by the class it leads to', () => {
    setProjectWithClasses(
      { Author: { attributes: [['name', 'str']] }, Writer: { extends: 'Author' }, Book: { attributes: [['title', 'str']] }, Stand: { attributes: [['rent', 'int']] } },
      [[['Author', 'author', '1'], ['Book', '', '0..*']], [['Author', 'tenants', '0..*'], ['Book', 'shelves', '0..*'], { linkClass: 'Stand' }]]);
    const lost = (source: string, end: string, recordClass: string | undefined = 'Writer') => {
      const gui = page({ type: 'table', attributes: { 'data-source': source, 'context-end': end } });
      return checkGuiModel({ pages: [{ ...gui.pages[0], record_class: recordClass }] }).length;
    };
    expect(['Book', 'book', 'shelves'].map((end) => lost('Book', end))).toEqual([0, 0, 0]);
    expect(lost('Stand', 'shelves')).toBe(0);
    expect(lost('Book', 'novels')).toBe(1);
    // It counts only on the page of a record
    expect(lost('Book', 'novels', '')).toBe(0);
  });

  it('finds what opens a deleted page, and offers the pages that fit', async () => {
    editor = await shopEditor();
    editor.Pages.remove('page-customer');
    editor.Pages.remove('page-products');
    const problems = checkGuiModel(editor.getProjectData());
    const found = problems.map(({ page: name, widget, missing, setting }) => [name, widget, missing, setting]);
    expect(found).toContainEqual(['Customers', '', 'page', 'row-screen']);
    expect(found).toContainEqual(['Overview', 'Products', 'page', 'data-navigate-to']);
    expect(found).toContainEqual(['Product', 'All products', 'page', 'data-navigate-to']);
    expect(problems.find(({ setting }) => setting === 'row-screen')!.choices).toEqual([]);
    expect(problems.find(({ page: name }) => name === 'Product')!.choices!.map(({ label }) => label)).toEqual(['Overview', 'Purchase orders', 'Customers']);
  });

  it('accepts a page named by its id, address or name, and a link that opens a web address', () => {
    setShop();
    const link = (attributes: object) => ({ type: 'link', attributes });
    const gui = page(
      link({ 'data-navigate-to': 'page:p' }), link({ 'data-navigate-to': '/orders' }), link({ 'data-navigate-to': 'Orders' }), link({ href: '/elsewhere' }),
      link({ 'data-navigate-to': 'page:gone', href: 'https://example.com' }), link({ 'data-navigate-to': 'page:gone', href: '/orders' }),
      { type: 'action-button', attributes: { 'data-target-screen': 'p' } }, { type: 'action-button', attributes: { 'data-target-screen': 'custom' } });
    expect(checkGuiModel(gui)).toEqual([]);
    expect(check({ type: 'action-button', attributes: { 'data-button-label': 'Go', 'data-target-screen': 'gone' } })).toEqual([['Go', 'page', '']]);
  });
});
