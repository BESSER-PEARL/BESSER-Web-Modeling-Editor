import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { toast } from 'react-toastify';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { autoGenerateGUIFromClassDiagram, runScreensRequest } from '../GraphicalUIEditor';
import { applyAdditions, fillPage, findAdditions, removePage } from '../screenAdditions';
import { canRestoreScreens, keepScreens, restoreScreens } from '../screensBackup';
import { buildDefaultScreens, descendants } from '../defaultScreens';
import { followModel } from '../followModel';
import { checkGuiModel } from '../utils/checkGuiModel';
import { storeSetting } from '../utils/componentSettings';
import { recordColumns } from '../utils/tableColumns';
import { addPage, deletePage, duplicatePage, renamePage, useOnAllPages } from '../navigation/pageOperations';
import libraryProject from '../../../../templates/pattern/project/library_full_stack.json';
import { setProjectWithClasses } from './projectWithClasses';
import { contentOf, menuOf, ofType, pageNames, pageNamed, setShop, shopEditor, SHOP_CLASSES, texts, withClass } from './screens';

vi.mock('../../../../shared/services/validation/validateDiagram', () => ({ validateDiagram: async () => ({ isValid: true, errors: [], warnings: [] }) }));
vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

let editor: Editor;
beforeEach(async () => {
  editor = await shopEditor();
});
afterEach(() => editor.destroy());

const PAGES = ['Overview', 'Purchase orders', 'Purchase order', 'Customers', 'Customer', 'Products', 'Product', 'Review'];
const suggested = () => findAdditions(editor).filter((addition) => addition.suggested);

describe('adding what the pages do not show yet', () => {
  it('finds nothing new right after the pages were made, but offers the parts and links they left out', () => {
    expect(suggested()).toEqual([]);
    expect(findAdditions(editor).map(({ kind, label, names, isLink }) => [kind, label, names, isLink])).toEqual([
      ['screens', 'Order item', ['Purchase order'], false], ['screens', 'Review', [], true],
    ]);
  });

  it('adds the pages of a new class to the menu of every page and keeps the edits of the others', async () => {
    withClass(contentOf(editor, 'Customers'), 'screen-title')[0].components('Our clients');
    setShop({ Supplier: { attributes: [['name', 'str']] } });
    expect(suggested().map(({ id }) => id)).toEqual(['screens:Supplier']);

    expect(await applyAdditions(editor, suggested())).toEqual({ added: ['Suppliers', 'Supplier'], pagesWithoutMenu: [] });
    expect(pageNames(editor)).toEqual([...PAGES, 'Suppliers', 'Supplier']);
    for (const name of pageNames(editor)) {
      expect(menuOf(editor, name)).toEqual(['Overview', 'Purchase orders', 'Customers', 'Products', 'Suppliers']);
    }
    expect(texts(withClass(contentOf(editor, 'Suppliers'), 'screen-link-current'))).toEqual(['Suppliers']);
    // A record page belongs to its list
    expect(texts(withClass(contentOf(editor, 'Supplier'), 'screen-link-current'))).toEqual(['Suppliers']);
    expect(texts(withClass(contentOf(editor, 'Customers'), 'screen-title'))).toEqual(['Our clients']);
    expect(suggested()).toEqual([]);
  });

  it('links the new page itself, also in a menu whose links name their page', async () => {
    renamePage(editor, pageNamed(editor, 'Products'), 'Goods');
    setShop({ Supplier: { attributes: [['name', 'str']] } });
    await applyAdditions(editor, suggested());
    const link = withClass(contentOf(editor, 'Goods'), 'screen-link').at(-1)!;
    expect(link.getAttributes()).toMatchObject({ href: '/suppliers', 'data-navigate-to': 'page:page-suppliers' });
  });

  it('adds new fields to a table that is there, behind the columns it has', async () => {
    setShop({ Customer: { attributes: [...SHOP_CLASSES.Customer.attributes!, ['phone', 'str']] } });
    const columns = findAdditions(editor).filter(({ kind }) => kind === 'columns');
    expect(columns.map(({ label, names }) => [label, names])).toEqual([['Customers', ['Phone']], ['Customer', ['Phone']]]);
    await applyAdditions(editor, columns);
    expect(findAdditions(editor).filter(({ kind }) => kind === 'columns')).toEqual([]);
    const fields = contentOf(editor, 'Customer').map((component) => component.getAttributes()['data-field-name']).filter(Boolean);
    expect(fields).toEqual(['name', 'email', 'phone']);
    expect(ofType(contentOf(editor, 'Customers'), 'table')[0].getAttributes().columns.map((column: any) => column.label))
      .toEqual(['Name', 'Email', 'Phone']);
  });

  it('offers no column to a table that shows as many as a new one starts with', async () => {
    // Screens made before the columns were chosen by what every record has: the first six attributes
    const attributes = ['code', 'a', 'b', 'c', 'd', 'e'].map((name): [string, string] => [name, 'str']);
    setShop({ Parcel: { attributes: [...attributes, ['state', 'Status']] } });
    await applyAdditions(editor, suggested());
    const table = ofType(contentOf(editor, 'Parcels'), 'table')[0];
    expect(table.getAttributes().columns.map((column: any) => column.field)).toEqual(['code', 'a', 'b', 'c', 'd', 'state']);
    storeSetting(table, 'columns', recordColumns('Parcel').slice(0, 6));
    expect(table.getAttributes().columns.map((column: any) => column.field)).toEqual(['code', 'a', 'b', 'c', 'd', 'e']);
    // The class diagram did not change, so nothing is missing
    expect(findAdditions(editor).filter(({ kind }) => kind === 'columns')).toEqual([]);
    // A table with room is offered what a new one would show
    storeSetting(table, 'columns', recordColumns('Parcel').slice(0, 3));
    expect(findAdditions(editor).filter(({ kind }) => kind === 'columns').map(({ label, names }) => [label, names]))
      .toEqual([['Parcels', ['C', 'D', 'State']]]);
  });

  it('adds the list of a new class to a grouped menu on its first level', async () => {
    const names = ['Label', 'Client', 'Contract', 'Invoice', 'Payment', 'Project', 'Sprint', 'Book', 'Member'];
    const classes = (more: string[] = []) => Object.fromEntries([...names, ...more].map((name) => [name, { attributes: [['name', 'str'] as [string, string]] }]));
    const needs: Parameters<typeof setProjectWithClasses>[1] = [
      [['Contract', 'contracts', '0..*'], ['Client', 'client', '1']], [['Invoice', 'invoices', '0..*'], ['Contract', 'contract', '1']],
    ];
    setProjectWithClasses(classes(), needs);
    await buildDefaultScreens(editor, 'Office');
    expect(menuOf(editor, 'Overview').slice(2, 5)).toEqual(['Clients', 'Contracts', 'Invoices']);
    setProjectWithClasses(classes(['Tax']), needs);
    await applyAdditions(editor, suggested());
    for (const page of ['Overview', 'Invoices', 'Taxes']) {
      const links = withClass(contentOf(editor, page), 'screen-link');
      expect(texts(links).at(-1)).toBe('Taxes');
      expect(links.at(-1)!.getClasses().filter((name: string) => name !== 'screen-link-current')).toEqual(['screen-link']);
      // The lists that were below another stay there
      expect(texts(links.filter((link) => link.getClasses().includes('screen-link-below')))).toEqual(['Contracts', 'Invoices']);
    }
  }, 30_000);

  describe('in a grouped menu', () => {
    /** The links of the menu of a page: "- " before one that is set in, " *" behind the open one. */
    const groupedMenu = (name: string) => withClass(contentOf(editor, name), 'screen-link').map((link) => {
      const classes = link.getClasses();
      return `${classes.includes('screen-link-below') ? '- ' : ''}${texts([link])[0]}${classes.includes('screen-link-current') ? ' *' : ''}`;
    });
    const MENU = ['Overview', 'Labels', 'Clients', '- Contracts', '- Invoices', 'Projects', 'Sprints', 'Books', 'Members', 'Taxes'];
    const opened = (menu: string[], name: string) => menu.map((link) => (link.replace('- ', '') === name ? `${link} *` : link));

    beforeEach(async () => {
      setProjectWithClasses(
        Object.fromEntries(['Label', 'Client', 'Contract', 'Invoice', 'Project', 'Sprint', 'Book', 'Member', 'Tax']
          .map((name) => [name, { attributes: [['name', 'str'] as [string, string]] }])),
        [[['Contract', 'contracts', '0..*'], ['Client', 'client', '1']], [['Invoice', 'invoices', '0..*'], ['Contract', 'contract', '1']]]);
      await buildDefaultScreens(editor, 'Office');
    }, 30_000);

    it('a menu used on all pages keeps each list where it is set in', () => {
      useOnAllPages(editor, contentOf(editor, 'Overview').find((component) => component.get('tagName') === 'nav')!);
      expect(groupedMenu('Invoices')).toEqual(opened(MENU, 'Invoices'));
      expect(groupedMenu('Invoice')).toEqual(opened(MENU, 'Invoices'));
      expect(groupedMenu('Overview')).toEqual(opened(MENU, 'Overview'));
    });

    it('so does the page of a record that is deleted and added again', async () => {
      await removePage(editor, pageNamed(editor, 'Invoice'));
      await applyAdditions(editor, findAdditions(editor).filter(({ label }) => label === 'Invoice'));
      expect(groupedMenu('Invoice')).toEqual(opened(MENU, 'Invoices'));
    }, 30_000);

    it.each([
      ['added', () => addPage(editor, 'Reports')],
      ['copied', () => duplicatePage(editor, pageNamed(editor, 'Invoices'), 'Reports')],
    ])('a page %s while a list that is set in is open stands on the first level', (_, add) => {
      editor.Pages.select(pageNamed(editor, 'Invoices'));
      add();
      expect(groupedMenu('Reports')).toEqual([...MENU, 'Reports *']);
      expect(groupedMenu('Invoices')).toEqual([...opened(MENU, 'Invoices'), 'Reports']);
    });

    it('the lists below a page that is deleted go to the first level, not below the page before', () => {
      deletePage(editor, pageNamed(editor, 'Contracts'));
      expect(groupedMenu('Overview').slice(0, 5)).toEqual(['Overview *', 'Labels', 'Clients', '- Invoices', 'Projects']);
      deletePage(editor, pageNamed(editor, 'Clients'));
      expect(groupedMenu('Overview').slice(0, 4)).toEqual(['Overview *', 'Labels', 'Invoices', 'Projects']);
    });
  });

  it('says which pages have no menu to add the new page to', async () => {
    const landing = editor.Pages.add({ id: 'landing', name: 'Landing' })!;
    landing.getMainComponent().components('<h1>Welcome</h1>');
    setShop({ Supplier: { attributes: [['name', 'str']] } });
    expect((await applyAdditions(editor, suggested())).pagesWithoutMenu).toEqual(['Landing']);
  });

  it('fills an empty page with the records of a class and the menu of the others', async () => {
    const page = editor.Pages.add({ id: 'extra', name: 'Extra' })!;
    await fillPage(editor, page, 'Review');
    expect(ofType(contentOf(editor, 'Extra'), 'table')[0].getAttributes()['data-source']).toBe('Review');
    expect(menuOf(editor, 'Extra')).toEqual(['Overview', 'Purchase orders', 'Customers', 'Products']);
  });

  it('a page added while a record is open marks itself in its menu, not the list of the record', () => {
    editor.Pages.select(pageNamed(editor, 'Customer'));
    addPage(editor, 'Reports');
    expect(texts(withClass(contentOf(editor, 'Reports'), 'screen-link-current'))).toEqual(['Reports']);
  });

  it('a menu used on all pages still marks the list on the page of a record', () => {
    useOnAllPages(editor, contentOf(editor, 'Products').find((component) => component.get('tagName') === 'nav')!);
    expect(['Customer', 'Customers', 'Products'].map((name) => texts(withClass(contentOf(editor, name), 'screen-link-current'))))
      .toEqual([['Customers'], ['Customers'], ['Products']]);
  });

  it('removes a page and its menu links', async () => {
    await removePage(editor, pageNamed(editor, 'Customers'));
    expect(pageNames(editor)).not.toContain('Customers');
    expect(menuOf(editor, 'Overview')).toEqual(['Overview', 'Purchase orders', 'Products']);
  });
});

describe('adding pages to a project with older default screens', () => {
  beforeEach(() => {
    setProjectWithClasses({ Book: { attributes: [['title', 'str']] }, Library: { attributes: [['name', 'str']] },
      Author: { attributes: [['name', 'str']] }, Member: { attributes: [['name', 'str']] } });
    editor.loadProjectData(structuredClone(libraryProject.project.diagrams.GUINoCodeDiagram[0].model) as any);
    ['Book', 'Library', 'Author'].forEach((name) => ofType(contentOf(editor, name), 'table')[0].addAttributes({ 'data-source': name }));
  });
  const main = (name: string) => contentOf(editor, name).find((component) => component.get('tagName') === 'main')!;

  it('puts their content in the layout of the others, once', async () => {
    await applyAdditions(editor, findAdditions(editor));
    for (const name of ['Members', 'Member', 'Book details']) {
      const [shell] = pageNamed(editor, name).getMainComponent().components().models;
      expect(shell.getClasses()).toEqual(['auto-page']);
      expect(shell.components().models.map((part) => part.getClasses())).toEqual([['auto-page-nav'], ['auto-page-main']]);
      // Another box with a padding of its own set the title further in than that of the page "Book"
      expect(withClass(contentOf(editor, name), 'screen-content')).toEqual([]);
    }
    expect(texts([main('Members').components().at(0)])).toEqual(['Members']);
  });

  it('calls the page of one book apart from the list "Book", which its link back names in the plural', async () => {
    await applyAdditions(editor, findAdditions(editor));
    expect(pageNames(editor)).toEqual(['Book', 'Library', 'Author', 'Book details', 'Library details', 'Author details', 'Members', 'Member']);
    expect(texts(withClass(contentOf(editor, 'Book details'), 'screen-back'))).toEqual(['All books']);
    expect(texts(withClass(contentOf(editor, 'Member'), 'screen-back'))).toEqual(['All members']);
  });

  it('adds a relation to a record page inside its layout', async () => {
    await applyAdditions(editor, findAdditions(editor));
    setProjectWithClasses({ Book: { attributes: [['title', 'str']] }, Library: { attributes: [['name', 'str']] } },
      [[['Library', 'library', '1'], ['Book', 'books', '0..*']]]);
    await applyAdditions(editor, findAdditions(editor).filter(({ kind }) => kind === 'related'));
    expect(withClass(descendants(main('Library details')), 'screen-related')).toHaveLength(1);
  });
});

describe('replacing every page', () => {
  it('can be taken back, and taken back again', async () => {
    withClass(contentOf(editor, 'Customers'), 'screen-title')[0].components('Our clients');
    keepScreens(editor);
    await buildDefaultScreens(editor, 'Online Shop', ['Review']);
    expect(pageNames(editor)).toContain('Reviews');

    expect(canRestoreScreens()).toBe(true);
    expect(await restoreScreens(editor)).toBe(true);
    expect(pageNames(editor)).toEqual(PAGES);
    expect(texts(withClass(contentOf(editor, 'Customers'), 'screen-title'))).toEqual(['Our clients']);
    await restoreScreens(editor);
    expect(pageNames(editor)).toContain('Reviews');
  });

  const clientsTitle = () => withClass(contentOf(editor, 'Customers'), 'screen-title')[0];
  const replaceAll = () => {
    editor.getModel().set('ready', true); // a headless editor never says so
    return autoGenerateGUIFromClassDiagram(editor);
  };
  const isByHand = () => pageNames(editor).includes('Customers') && texts([clientsTitle()])[0] === 'Our clients';

  it('twice brings the pages made by hand back, not those of the first time', async () => {
    clientsTitle().components('Our clients');
    await replaceAll();
    await replaceAll();
    expect(isByHand()).toBe(false);
    await restoreScreens(editor);
    expect(isByHand()).toBe(true);
  });

  it('keeps every version that was edited, and goes one further back each time', async () => {
    clientsTitle().components('Our clients');
    await replaceAll();
    clientsTitle().components('Edited');
    await replaceAll();
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await restoreScreens(editor);
      seen.push(...texts([clientsTitle()]));
    }
    expect(seen).toEqual(['Edited', 'Our clients', 'Customers', 'Edited']);
  });

  it('in another GUI diagram leaves what this one can restore', async () => {
    clientsTitle().components('Our clients');
    await replaceAll();
    const project = ProjectStorageRepository.getCurrentProject()!;
    project.diagrams.GUINoCodeDiagram.push({ ...structuredClone(project.diagrams.GUINoCodeDiagram[0]), id: 'gui2', title: 'Second' });
    const show = (index: number) => {
      project.currentDiagramIndices.GUINoCodeDiagram = index;
      ProjectStorageRepository.saveProject(project);
    };
    show(1);
    expect(canRestoreScreens()).toBe(false);
    clientsTitle().components('Edited');
    await replaceAll();
    show(0);
    await restoreScreens(editor);
    expect(isByHand()).toBe(true);
  });

  it('says that nothing was restored without an open editor or in another project, and keeps the pages', async () => {
    keepScreens(editor);
    expect(await restoreScreens(null)).toBe(false);
    const project = ProjectStorageRepository.getCurrentProject()!;
    // An imported copy of a project has the same diagram ids
    ProjectStorageRepository.saveProject({ ...project, id: 'copy' });
    expect(canRestoreScreens()).toBe(false);
    expect(await restoreScreens(editor)).toBe(false);
    ProjectStorageRepository.saveProject(project);
    expect(canRestoreScreens()).toBe(true);
  });

  it('is said to have worked only when the diagram is open', async () => {
    const said = vi.mocked(toast);
    keepScreens(editor);
    await runScreensRequest(editor, { kind: 'restore' });
    expect(said.success).not.toHaveBeenCalled();
    expect(said.info).toHaveBeenCalledWith(expect.stringMatching(/^Nothing was restored/));
  });
});

describe('two associations between the same classes, without role names', () => {
  const twice = () => setProjectWithClasses({ Airport: { attributes: [['name', 'str']] }, Flight: { attributes: [['number', 'str']] } },
    [[['Airport', '', '1'], ['Flight', '', '0..*']], [['Airport', '', '1'], ['Flight', '', '0..*']]]);

  it('are told apart on the pages', async () => {
    twice();
    await buildDefaultScreens(editor, 'Air');
    expect(ofType(contentOf(editor, 'Airport'), 'table').map((table) => [table.getAttributes()['chart-title'], table.getAttributes()['context-end']]))
      .toEqual([['Flights', 'flight'], ['Flight 1', 'flight_1']]);
    expect(ofType(contentOf(editor, 'Flights'), 'table')[0].getAttributes().columns).toMatchObject([
      { field: 'number' }, { field: 'airport', label: 'Airport' }, { field: 'airport_1', label: 'Airport 1' }]);
    const fields = contentOf(editor, 'Flight').map((component) => component.getAttributes()['data-field-name']).filter(Boolean);
    expect(fields).toEqual(['number', 'airport', 'airport_1']);
    expect(checkGuiModel(editor.getProjectData())).toEqual([]);
    expect(suggested()).toEqual([]);
  });

  it('take over what was stored under the class name when there was only one', async () => {
    setProjectWithClasses({ Airport: { attributes: [['name', 'str']] }, Flight: { attributes: [['number', 'str']] } }, [[['Airport', '', '1'], ['Flight', '', '0..*']]]);
    await buildDefaultScreens(editor, 'Air');
    twice();
    followModel(editor);
    expect(ofType(contentOf(editor, 'Airport'), 'table').map((table) => table.getAttributes()['context-end'])).toEqual(['flight']);
    expect(ofType(contentOf(editor, 'Flights'), 'table')[0].getAttributes().columns.map((column: any) => column.field)).toEqual(['number', 'airport']);
    expect(contentOf(editor, 'Flight').map((component) => component.getAttributes()['data-field-name']).filter(Boolean)).toEqual(['number', 'airport']);
    expect(checkGuiModel(editor.getProjectData())).toEqual([]);
    expect(findAdditions(editor).filter(({ kind }) => kind === 'related')).toHaveLength(1);
  });
});

describe('a renamed attribute', () => {
  const rename = () => setProjectWithClasses({ Customer: { attributes: [['fullName', 'str', { id: 'Customer.name' }], ['email', 'str']] } });

  it('keeps its column and its form field under the new name', () => {
    followModel(editor);
    rename();
    followModel(editor);
    const [table] = ofType(contentOf(editor, 'Customers'), 'table');
    expect(table.getAttributes().columns[0]).toMatchObject({ field: 'fullName', fieldId: 'Customer.name', label: 'Full name' });
    const names = contentOf(editor, 'Customer').map((component) => component.getAttributes()['data-field-name']).filter(Boolean);
    expect(names).toEqual(['fullName', 'email']);
  });

  it('is followed by the inputs of a form when the project is opened after the rename', () => {
    const saved = editor.getProjectData();
    rename();
    editor.loadProjectData(saved);
    followModel(editor);
    const [form] = ofType(contentOf(editor, 'Customer'), 'gui-form');
    const input = descendants(form).find((component) => component.getAttributes()['data-field-id'] === 'Customer.name')!;
    expect(input.getAttributes()['data-field-name']).toBe('fullName');
    expect(texts(descendants(input).filter((part) => part.get('tagName') === 'label'))).toEqual(['Full name']);
  });

  it('does not undo the choice of another field', () => {
    followModel(editor);
    const input = contentOf(editor, 'Customer').find((component) => component.getAttributes()['data-field-name'] === 'name')!;
    input.set('field-name' as any, 'email');
    expect(input.getAttributes()['data-field-id']).toBe('Customer.email');
    followModel(editor);
    expect(input.getAttributes()['data-field-name']).toBe('email');
  });

  it('is followed by the conditions and formulas that name it, also of related records', () => {
    setProjectWithClasses({ Product: { attributes: [['price', 'float'], ['qty', 'int']] }, Sale: { attributes: [['day', 'date']] } },
      [[['Product', 'product', '1'], ['Sale', 'sales', '0..*']]]);
    const [table, sales, card, chart] = pageNamed(editor, 'Overview').getMainComponent().append([
      { type: 'table', attributes: { 'data-source': 'Product', filter: 'price > 10 and qty < 5', 'sort-field': 'price', columns: JSON.stringify([
        { field: 'price', label: 'Price', columnType: 'field' }, { field: 'qty', fieldId: 'Product.qty', label: 'Qty', columnType: 'field' },
        { label: 'Total', columnType: 'expression', expression: 'price * qty + pricey' }]) } },
      { type: 'table', attributes: { 'data-source': 'Sale', filter: 'product.price > 10', columns: [
        { field: 'product', label: 'Product', columnType: 'lookup', lookupEntity: 'Product', lookupField: 'price' }] } },
      { type: 'metric-card', attributes: { 'data-source': 'Product', filter: 'qty > 1' } },
      { type: 'bar-chart', attributes: { series: JSON.stringify([{ name: 'price', 'data-source': 'Product', filter: 'price > 1' }]) } },
    ] as any);
    followModel(editor);
    // The two names change places: one after the other would make both the same
    setProjectWithClasses({ Product: { attributes: [['qty', 'float', { id: 'Product.price' }], ['price', 'int', { id: 'Product.qty' }]] }, Sale: { attributes: [['day', 'date']] } },
      [[['Product', 'product', '1'], ['Sale', 'sales', '0..*']]]);
    followModel(editor);
    expect(table.getAttributes()).toMatchObject({ filter: 'qty > 10 and price < 5', 'sort-field': 'qty' });
    expect(table.getAttributes().columns).toMatchObject([
      { field: 'qty', label: 'Qty' }, { field: 'price', label: 'Price' }, { expression: 'qty * price + pricey' }]);
    expect(sales.getAttributes().filter).toBe('product.qty > 10');
    expect(card.getAttributes().filter).toBe('price > 1');
    expect(JSON.parse(chart.getAttributes().series as string)).toMatchObject([{ name: 'price', filter: 'qty > 1' }]);
  });

  // A trip through B-UML stores a field of a related record as a path beside the empty field
  it('is followed by the paths to it that a chart and a metric card store', () => {
    const classes = (price: string) => setProjectWithClasses(
      { Product: { attributes: [[price, 'float', { id: 'Product.price' }]] }, Sale: { attributes: [['day', 'date']] } },
      [[['Product', 'product', '1'], ['Sale', 'sales', '0..*']]]);
    classes('price');
    const [, card, chart] = pageNamed(editor, 'Overview').getMainComponent().append([
      { type: 'table', attributes: { 'data-source': 'Product', columns: [{ field: 'price', fieldId: 'Product.price', label: 'Price', columnType: 'field' }] } },
      { type: 'metric-card', attributes: { 'data-source': 'Sale', 'data-field-path': 'product.price' } },
      { type: 'bar-chart', attributes: { series: JSON.stringify([{ name: 'S', 'data-source': 'Sale', 'label-field-path': 'product.price', 'data-field-path': 'product.price' }]) } },
    ] as any);
    followModel(editor);
    classes('cost');
    followModel(editor);
    expect(card.getAttributes()['data-field-path']).toBe('product.cost');
    expect(JSON.parse(chart.getAttributes().series as string)).toMatchObject([{ 'label-field-path': 'product.cost', 'data-field-path': 'product.cost' }]);
  });

  it('is followed in a project that stored names only, once it was opened before the rename', () => {
    const [table] = ofType(contentOf(editor, 'Customers'), 'table');
    table.addAttributes({ columns: [{ field: 'name', label: 'Client', columnType: 'field' }] });
    followModel(editor);
    rename();
    followModel(editor);
    expect(table.getAttributes().columns).toEqual([{ field: 'fullName', fieldId: 'Customer.name', label: 'Client', columnType: 'field' }]);
  });
});

it('a button refreshes its choices once for a whole new page, and not at all when it is gone', () => {
  vi.useFakeTimers();
  try {
    const [button, removed] = editor.getWrapper()!.append([{ type: 'action-button' }, { type: 'action-button' }]) as any[];
    vi.runAllTimers();
    const refresh = [button, removed].map((one) => vi.spyOn(one, 'updateTraitVisibility'));
    addPage(editor, 'Reports');
    removed.remove();
    vi.runAllTimers();
    expect(refresh.map((calls) => calls.mock.calls.length)).toEqual([1, 0]);
  } finally {
    vi.useRealTimers();
  }
});

describe('a button that runs a method', () => {
  const buttonOf = (one: Editor) => ofType(contentOf(one, 'Purchase order'), 'action-button')[0] as any;

  it('stops asking for confirmation when that is turned off, also on pages that stored it twice', () => {
    buttonOf(editor).set('confirmation-required', false);
    expect(buttonOf(editor).getAttributes()).toMatchObject({ 'data-confirmation': 'false' });
    expect(buttonOf(editor).getAttributes()).not.toHaveProperty('data-confirmation-required');

    const parent = buttonOf(editor).parent();
    const stored = { 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder', 'data-confirmation-required': 'true' };
    const [untouched, turnedOff] = parent.append([
      { type: 'action-button', attributes: stored }, { type: 'action-button', attributes: { ...stored, 'data-confirmation': 'false' } }]);
    expect([untouched, turnedOff].map((button) => button.get('confirmation-required'))).toEqual([true, false]);
    [untouched, turnedOff].forEach((button) => expect(button.getAttributes()).not.toHaveProperty('data-confirmation-required'));
    expect(untouched.getAttributes()['data-confirmation']).toBe('true');
  });

  it('keeps a method that was stored by its name', () => {
    const [button] = buttonOf(editor).parent().append({ type: 'action-button',
      attributes: { 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder', 'data-method-name': 'markAsPaid' } });
    expect(button.get('method')).toBe('PurchaseOrder.markAsPaid');
    expect(button.getAttributes()['data-method-name']).toBeTruthy();
  });
});
