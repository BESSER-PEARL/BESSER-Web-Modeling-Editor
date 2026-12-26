import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import * as diagramHelpers from '../diagram-helpers';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { ACTIVE_VARIANT_FIELD, BASE_SNAPSHOT_FIELD, VARIANT_FIELD } from '../../../../shared/utils/buildWebAppVersions';
import { checkGuiModel } from '../utils/checkGuiModel';
import { groupProblems, groupText, problemText } from '../utils/problemText';
import { setProjectWithClasses } from './projectWithClasses';
import { headlessEditor, setShop, shopEditor, SHOP_ASSOCIATIONS, SHOP_CLASSES, SHOP_ENUMS } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
  vi.restoreAllMocks();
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
    )).toEqual([['All', 'field', 'Age'], ['All', 'field', 'Spouse'], ['All', 'field', 'a'], ['Ages', 'field', ''], ['Age', 'field', 'Age'], ['Ship', 'method', '']]);
  });

  it('finds a button whose class was deleted before a method of it was chosen', () => {
    setShop();
    expect(check(
      { type: 'action-button', attributes: { 'data-button-label': 'Refund', 'data-action-type': 'run-method', 'data-method-class': 'Refund' } },
      { type: 'action-button', attributes: { 'data-button-label': 'Later', 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder' } },
    )).toEqual([['Refund', 'method', '']]);
  });

  it('finds a lost attribute in the conditions of tables, cards and series, and in a formula', () => {
    setShop();
    const filter = 'price > 10 and status = OPEN';
    const formula = { label: 'Sum', columnType: 'expression', expression: 'total_price * 2 + price' };
    expect(check(
      { type: 'table', attributes: { 'chart-title': 'Orders', 'data-source': 'PurchaseOrder', filter, columns: [formula] } },
      { type: 'card-list', attributes: { 'chart-title': 'Cards', 'data-source': 'PurchaseOrder', filter } },
      { type: 'metric-card', attributes: { 'metric-title': 'Count', 'data-source': 'PurchaseOrder', filter } },
      { type: 'bar-chart', attributes: { 'chart-title': 'Bars', series: JSON.stringify([{ 'data-source': 'PurchaseOrder', filter }, { 'data-source': 'PurchaseOrder', filter }]) } },
    )).toEqual([['Orders', 'field', 'price'], ['Orders', 'field', 'price'], ['Cards', 'field', 'price'], ['Count', 'field', 'price'], ['Bars', 'field', 'price']]);
  });

  it.each([
    ['(price > 10) and (total_price > 1)', ['price']],
    ['total_price > 5 or price > 10', ['price']],
    ['price not in (1, 2) and (customer.name contains Ada)', ['price']],
    ["(total_price > 1) and (customer.name = 'price = 3')", []],
    ['total_price > 1 and customer.name = https://example.org', []],
  ])('finds a lost attribute in a filter that rows cannot show: %s', (filter, lost) => {
    setShop();
    expect(check({ type: 'table', attributes: { 'chart-title': 'Orders', 'data-source': 'PurchaseOrder', filter } }))
      .toEqual(lost.map((name) => ['Orders', 'field', name]));
  });

  it('accepts what conditions and formulas can name, and rows that do not come from the class', () => {
    setShop();
    expect(check(
      { type: 'table', attributes: { 'data-source': 'PurchaseOrder', filter: 'id > 3 and customer.name = Ada and customer_id = 4 and total_price > 1',
        columns: [{ label: 'Sum', columnType: 'expression', expression: 'id * total_price' }, { label: '', field: '', columnType: 'field' }] } },
      { type: 'table', attributes: { 'data-source': 'PurchaseOrder', filter: 'not a condition' } },
      { type: 'bar-chart', attributes: { series: JSON.stringify([{ 'data-source': 'PurchaseOrder', 'data-endpoint': '/top', filter: 'score > 1' }]) } },
    )).toEqual([]);
  });

  it('finds the fields a card list lost', () => {
    setShop();
    const cards = { type: 'card-list', attributes: { 'data-source': 'Customer',
      'title-field': 'Customer.name', 'subtitle-field': 'Customer.a', 'badge-field': 'Customer.b', 'image-field': 'Customer.c', 'sort-field': 'Customer.d' } };
    expect(checkGuiModel(page(cards)).map(({ setting }) => setting)).toEqual(['sort-field', 'subtitle-field', 'badge-field', 'image-field']);
  });

  it('finds the deleted method of a button set up in its settings, before and after the project is opened again', () => {
    setShop();
    editor = headlessEditor();
    const [button] = editor.getWrapper()!.append({ type: 'action-button' } as any) as any[];
    button.set({ 'action-type': 'run-method', 'method-class': 'PurchaseOrder' });
    button.set('method', 'PurchaseOrder.markAsPaid');
    const saved = JSON.parse(JSON.stringify(editor.getProjectData()));
    expect(checkGuiModel(saved)).toEqual([]);

    setProjectWithClasses({ ...SHOP_CLASSES, PurchaseOrder: { attributes: [] } }, SHOP_ASSOCIATIONS, SHOP_ENUMS);
    expect(checkGuiModel(saved)).toMatchObject([{ missing: 'method' }]);
    editor.loadProjectData(saved);
    expect(checkGuiModel(editor.getProjectData())).toMatchObject([{ missing: 'method' }]);
  });

  it('finds a chat widget whose agent is gone, also in a project without classes', () => {
    vi.spyOn(diagramHelpers, 'getAgentOptions').mockReturnValue(['Sales', 'Help desk'].map((name) => ({ value: name, label: name })));
    setProjectWithClasses({});
    const chat = (name: string) => ({ type: 'agent-component', attributes: { 'agent-name': name, 'agent-title': 'Ask us' } });
    const problems = checkGuiModel(page(chat('Support'), chat('Sales'), chat('Help_desk'), chat('')));
    expect(problems).toMatchObject([
      { widget: 'Ask us', missing: 'agent', name: 'Support', setting: 'agent-name', choices: [{ value: 'Sales' }, { value: 'Help desk' }] }]);
    expect(problems.map(problemText)).toEqual(['Page Orders: "Ask us" talks to the agent "Support", which no longer exists.']);
  });

  it('accepts the mandatory end of a form that is not navigable', () => {
    setProjectWithClasses({ Review: {}, Book: {} }, [[['Review', 'reviews', '0..*'], ['Book', 'book', '1'], { hidden: 'book' }]]);
    expect(check({ type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'Review' }, components: [
      { attributes: { 'data-field-name': 'book', 'data-label': 'Book' } }] })).toEqual([]);
  });

  // A trip through B-UML stores these as text: after a rename the chart, the card and the layer had no data, unreported
  it('finds a lost path to a field of a related record, and the layer of a map that lost its class or a field', () => {
    setShop();
    const map = (...layers: object[]) => ({ type: 'map', attributes: { 'chart-title': 'Map', 'map-layers': JSON.stringify(layers) } });
    expect(check(
      { type: 'bar-chart', attributes: { 'chart-title': 'Chart', series: JSON.stringify([{ 'data-source': 'PurchaseOrder', 'label-field-path': 'customer.fullName' }]) } },
      { type: 'metric-card', attributes: { 'metric-title': 'Card', 'data-source': 'PurchaseOrder', 'data-field-path': 'buyer.name' } },
      map({ name: 'Clients', type: 'points', dataSource: 'Customer', latitudeField: 'lat', labelField: 'name' }, { name: 'Towns', type: 'points', dataSource: 'Town' }),
    )).toEqual([['Chart', 'field', ''], ['Card', 'field', ''], ['Map', 'field', ''], ['Map', 'class', '']]);
    expect(check(
      { type: 'bar-chart', attributes: { series: JSON.stringify([{ 'data-source': 'PurchaseOrder', 'label-field-path': 'customer.name', 'data-field-path': 'total_price' }]) } },
      map({ name: 'Clients', type: 'points', dataSource: 'Customer', latitudeField: '', labelField: 'name' }, { name: 'New', type: 'points' }),
    )).toEqual([]);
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

it.each(['status != null', "status != ''", 'status = null or total > 1'])('has no lost value in %s', (filter) => {
  setProjectWithClasses({ Order: { attributes: [['total', 'float'], ['status', 'Status']] } }, [], { Status: ['OPEN'] });
  expect(check({ type: 'table', attributes: { 'data-source': 'Order', filter } })).toEqual([]);
});

it('looks into the versions of a page that the editor does not show', () => {
  setShop();
  const content = (field: string) => ({ components: [{ type: 'table', attributes: { 'data-source': 'Customer', columns: [{ field, label: field, columnType: 'field' }] } }], css: [] });
  const gui: any = page(...content('name').components);
  gui.pages[0][VARIANT_FIELD] = JSON.stringify([{ id: 'v', profileId: 'u', profileName: 'Ana', snapshot: content('age') }]);
  gui.pages[0][BASE_SNAPSHOT_FIELD] = JSON.stringify(content('old'));
  expect(checkGuiModel(gui).map(({ page: name, version, name: field }) => [name, version, field])).toEqual([['Orders (Ana)', 'v', 'age']]);
  // The version that is open is the content of the page itself
  gui.pages[0][ACTIVE_VARIANT_FIELD] = 'v';
  expect(checkGuiModel(gui).map(({ page: name, version, name: field }) => [name, version, field])).toEqual([['Orders (Base page)', null, 'old']]);
});

it('tells once of a relation that a column and an input lost', () => {
  setShop();
  // The input of a relation is stored with an empty id
  const input = { type: 'gui-input-dropdown', attributes: { 'data-field-id': '', 'data-field-name': 'seller', 'data-label': 'Seller' } };
  const groups = groupProblems(checkGuiModel(page(
    { type: 'table', attributes: { 'data-source': 'PurchaseOrder', columns: [{ field: 'seller', label: 'Seller', columnType: 'lookup', lookupEntity: 'Product', lookupField: 'title' }] } },
    { type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'PurchaseOrder' }, components: [input] })));
  expect(groups.map(groupText)).toEqual(['The field "Seller" no longer exists. It is used on: Orders.']);
});

it('reads the stored project no more often for a page of many components', () => {
  setShop();
  const link = { tagName: 'a', type: 'link', attributes: { href: '/orders' } };
  const read = vi.spyOn(ProjectStorageRepository, 'getCurrentProject');
  const readsFor = (count: number) => {
    read.mockClear();
    checkGuiModel(page(...Array.from({ length: count }, () => link)));
    return read.mock.calls.length;
  };
  expect(readsFor(50)).toBe(readsFor(1));
});
