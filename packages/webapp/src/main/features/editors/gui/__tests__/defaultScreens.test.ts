import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { buildDefaultScreens, descendants } from '../defaultScreens';
import { setProjectWithClasses, type ClassSpec } from './projectWithClasses';
import { contentOf, headlessEditor, menuOf, ofType, pageNamed, pageNames, shopEditor, texts, withClass } from './screens';

// react-toastify is pulled in transitively via localStorageQuota; stub it.
vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const PHONE = { atRuleType: 'media', atRuleParams: '(max-width: 768px)' };

let editor: Editor;
afterEach(() => editor.destroy());

/** Classes that have a name and nothing else. */
const named = (names: string[]): Record<string, ClassSpec> =>
  Object.fromEntries(names.map((name): [string, ClassSpec] => [name, { attributes: [['name', 'str']] }]));

const attributesOf = (page: string, type: string) => ofType(contentOf(editor, page), type).map((component) => component.getAttributes());

describe('default screens', () => {
  it('are an overview, a list and a record page per class, and a record page for a part or a link only if it has something to show', async () => {
    editor = await shopEditor();
    expect(pageNames(editor)).toEqual(['Overview', 'Purchase orders', 'Purchase order', 'Customers', 'Customer', 'Products', 'Product', 'Review']);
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
      // A review is on no list of the menu
      expect(texts(links.filter((link) => link.getAttributes()['aria-current'] === 'page'))).toHaveLength(name === 'Review' ? 0 : 1);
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
    expect(button.getAttributes()).toMatchObject({ 'data-confirmation': 'true', 'data-confirmation-message': 'Mark as paid: continue?' });

    const [form] = ofType(contentOf(editor, 'Purchase order'), 'gui-form');
    expect(form.getAttributes()).toMatchObject({ 'data-source': 'PurchaseOrder', 'data-mode': 'edit' });
    expect(descendants(form).map((field) => field.getAttributes()['data-field-name']).filter(Boolean)).toEqual(['orderDate', 'total_price', 'status', 'customer']);

    const [items] = attributesOf('Purchase order', 'table');
    expect(items).toMatchObject({ 'data-source': 'OrderItem', 'context-end': 'items', 'chart-title': 'Items' });
    // A line does not say again which order it is of
    expect(items.columns.map((column: any) => column.field)).toEqual(['quantity']);
  });

  it('show what a link of two records says on the pages of both', async () => {
    // The page of a customer listed the products reviewed, without the rating
    editor = await shopEditor();
    const columnsOf = (page: string) => attributesOf(page, 'table').at(-1)!.columns.map((column: any) => column.label);
    expect(attributesOf('Customer', 'table').at(-1)).toMatchObject({
      'data-source': 'Review', 'context-end': 'reviewed', 'chart-title': 'Reviewed', 'row-screen': 'page:page-review' });
    expect(columnsOf('Customer')).toEqual(['Product', 'Rating']);
    expect(columnsOf('Product')).toEqual(['Customer', 'Rating']);
    // A link without a word of its own: the other records themselves
    setProjectWithClasses({ Student: { attributes: [['name', 'str']] }, Course: { attributes: [['title', 'str']] }, Attends: {} },
      [[['Student', 'students', '0..*'], ['Course', 'courses', '0..*'], { linkClass: 'Attends' }]]);
    await buildDefaultScreens(editor, 'School');
    expect(attributesOf('Student', 'table')).toMatchObject([{ 'data-source': 'Course', 'context-end': 'courses' }]);
    expect(pageNames(editor)).not.toContain('Attends');
  });

  it('show both links between two records of one class, each with the other record', async () => {
    setProjectWithClasses({ Person: { attributes: [['name', 'str']] }, Friendship: { attributes: [['since', 'date']] } },
      [[['Person', 'friend_of', '0..*'], ['Person', 'friends', '0..*'], { linkClass: 'Friendship' }]]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Friends');
    expect(attributesOf('Person', 'table').map((table) => [table['context-end'], table.columns.map((column: any) => column.field)]))
      .toEqual([['friends', ['friends', 'since']], ['friend_of', ['friend_of', 'since']]]);
  });

  it('ask for everything a record stores in its edit form, but not for what the server sets or the other side stores', async () => {
    const texts = ['first_name', 'phone', 'street', 'city', 'country', 'notes', 'job'];
    setProjectWithClasses({
      Employee: { attributes: [['id', 'int'], ['created_at', 'datetime'], ['updated_at', 'datetime'], ['password', 'str'],
        ['age', 'int', { isDerived: true }], ...texts.map((name): [string, string] => [name, 'str'])] },
      Contract: { attributes: [['number', 'str'], ['code', 'int', { isId: true }]] }, Badge: { attributes: [['code', 'str']] }, Team: { attributes: [['name', 'str']] },
    }, [
      [['Employee', 'employee', '1'], ['Contract', 'contract', '1']], [['Badge', 'badge', '0..1'], ['Employee', 'holder', '1']],
      [['Team', 'team', '1'], ['Employee', 'members', '0..*']],
    ]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Staff');
    const fieldsOf = (page: string) => descendants(ofType(contentOf(editor, page), 'gui-form')[0])
      .map((field) => field.getAttributes()['data-field-name']).filter(Boolean);
    expect(fieldsOf('Employee')).toEqual([...texts, 'team']);
    expect(fieldsOf('Contract')).toEqual(['number', 'employee']);
    expect(fieldsOf('Badge')).toEqual(['code', 'holder']);
  });

  it('ask first for what a record cannot be saved without', async () => {
    setProjectWithClasses({
      Ticket: { attributes: [['subject', 'str'], ['body', 'str', { isOptional: true }], ['votes', 'int', { defaultValue: '0' }], ['opened', 'date']] },
      Queue: { attributes: [['name', 'str']] }, Agent: { attributes: [['name', 'str']] },
    }, [
      [['Ticket', 'tickets', '0..*'], ['Agent', 'assignee', '0..1']],
      [['Ticket', 'tickets', '0..*'], ['Queue', 'queue', '1']],
    ]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Helpdesk');
    const fields = descendants(ofType(contentOf(editor, 'Ticket'), 'gui-form')[0]).filter((field) => field.getAttributes()['data-field-name']);
    expect(fields.map((field) => [field.getAttributes()['data-field-name'], Boolean(field.get('required' as any))])).toEqual([
      ['subject', true], ['opened', true], ['queue', true], ['body', false], ['votes', false], ['assignee', false],
    ]);
  });

  it('let the edit form choose the records of a many-to-many relation, and lay its fields out beside each other', async () => {
    // The authors of a book could be added as new authors only, and 25 fields stood one below the other
    setProjectWithClasses({ Book: { attributes: [['title', 'str']] }, Author: { attributes: [['name', 'str']] }, Copy: { attributes: [['code', 'str']] } }, [
      [['Book', 'books', '0..*'], ['Author', 'authors', '1..*']],
      [['Copy', 'copies', '1..*'], ['Book', 'book', '1']],
    ]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Library');
    const fieldsOf = (page: string) => descendants(ofType(contentOf(editor, page), 'gui-form')[0])
      .filter((field) => field.getAttributes()['data-field-name'])
      .map((field) => [field.getAttributes()['data-field-name'], field.get('type'), Boolean(field.get('required' as any))]);
    // A copy belongs to one book: the copies of a book are made in their table on its page, not chosen
    expect(fieldsOf('Book')).toEqual([['title', 'gui-input-text', true], ['authors', 'gui-input-multi-select', true]]);
    expect(fieldsOf('Author')).toEqual([['name', 'gui-input-text', true], ['books', 'gui-input-multi-select', false]]);
    // The subcategories of a category each have one parent: they are not a choice either, also not of the category itself
    setProjectWithClasses({ Category: { attributes: [['name', 'str']] } }, [[['Category', 'children', '0..*'], ['Category', 'parent', '0..1']]]);
    await buildDefaultScreens(editor, 'Shop');
    expect(fieldsOf('Category')).toEqual([['name', 'gui-input-text', true], ['parent', 'gui-input-dropdown', false]]);
    const css = editor.getCss({ keepUnusedStyles: true })!;
    expect(css).toMatch(/\.screen-edit \.gui-form\s*\{[^}]*display:\s*grid/);
    // A list to choose several records from, the button and the message of the form take the whole width
    expect(css).toMatch(/\.screen-edit \.gui-form\s*>\s*\.gui-multi-select\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
    expect(css).toMatch(/\.screen-edit \.gui-form\s*>\s*:not\(\.gui-input-field\)\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });

  it('keep a menu of up to eight lists in the order of the classes', async () => {
    const names = ['Country', 'Region', 'City', 'Venue', 'Event', 'Artist', 'Ticket', 'Sponsor'];
    setProjectWithClasses(
      named(names),
      [[['Region', 'regions', '0..*'], ['Country', 'country', '1']]]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Events');
    expect(menuOf(editor, 'Overview')).toEqual(['Overview', 'Countries', 'Regions', 'Cities', 'Venues', 'Events', 'Artists', 'Tickets', 'Sponsors']);
    expect(withClass(contentOf(editor, 'Overview'), 'screen-link-below')).toEqual([]);
  });

  it('group a longer menu: a class that needs one other class is listed below it', async () => {
    // Twenty classes gave twenty links in the order they were drawn
    const names = ['Payment', 'Label', 'Invoice', 'Client', 'Contract', 'Project', 'Sprint', 'Loan', 'Book', 'Member', 'Left', 'Right'];
    setProjectWithClasses(named(names), [
      [['Payment', 'payments', '0..*'], ['Invoice', 'invoice', '1']],
      [['Invoice', 'invoices', '0..*'], ['Contract', 'contract', '1']],
      [['Contract', 'contracts', '0..*'], ['Client', 'client', '1']],
      [['Sprint', 'sprints', '0..*'], ['Project', 'project', '1']],
      // May be missing: no reason to list the projects below the clients
      [['Project', 'projects', '0..*'], ['Client', 'client', '0..1']],
      // Needs two classes: belongs below neither
      [['Loan', 'loans', '0..*'], ['Book', 'book', '1']], [['Loan', 'loans', '0..*'], ['Member', 'member', '1']],
      // Need each other: both stay on the first level
      [['Left', 'left', '1'], ['Right', 'right', '1']],
    ]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Office');
    const links = withClass(contentOf(editor, 'Overview'), 'screen-link');
    expect(links.map((link) => `${link.getClasses().includes('screen-link-below') ? '- ' : ''}${texts([link])[0]}`)).toEqual([
      'Overview', 'Labels', 'Clients', '- Contracts', '- Invoices', '- Payments', 'Projects', '- Sprints', 'Loans', 'Books', 'Members', 'Lefts', 'Rights',
    ]);
    // The pages are in the order of the menu, each list before the page of one of its records
    expect(pageNames(editor).slice(0, 7)).toEqual(['Overview', 'Labels', 'Label', 'Clients', 'Client', 'Contracts', 'Contract']);
    expect(pageNames(editor).filter((name) => menuOf(editor, 'Overview').includes(name))).toEqual(menuOf(editor, 'Overview'));
    // Every page has the same menu, and a list below another is still marked when it is open
    expect(menuOf(editor, 'Invoice')).toEqual(menuOf(editor, 'Overview'));
    expect(withClass(contentOf(editor, 'Invoices'), 'screen-link-current').map((link) => link.getClasses())).toEqual([
      ['screen-link', 'screen-link-below', 'screen-link-current'],
    ]);
    expect(editor.Css.getRule('.screen-link-below')?.getStyle()).toMatchObject({ 'margin-left': '16px' });
  }, 30_000);

  it('chart an enumeration a class inherits once, for the first class that has it', async () => {
    // The overview showed "Employees by kind" and "Managers by kind", and no chart of the teams
    setProjectWithClasses({
      Employee: { attributes: [['name', 'str'], ['kind', 'Kind']] },
      Manager: { attributes: [['level', 'int']], extends: 'Employee' },
      Team: { attributes: [['name', 'str'], ['size', 'Size']] },
    }, [], { Kind: ['permanent', 'freelance'], Size: ['small', 'large'] });
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Staff');
    expect(attributesOf('Overview', 'bar-chart').map((chart) => chart['chart-title'])).toEqual(['Employees by kind', 'Teams by size']);
  });

  it('call the records of a relation without a role by their class, several of them in the plural', async () => {
    setProjectWithClasses({ Room: { attributes: [['number', 'str']] }, Session: { attributes: [['title', 'str']] }, Equipment: { attributes: [['label', 'str']] } },
      [[['Room', '', '0..1'], ['Session', '', '0..*']], [['Room', '', '1'], ['Equipment', '', '0..*']]]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Club');
    expect(attributesOf('Room', 'table').map((table) => table['chart-title'])).toEqual(['Sessions', 'Equipment']);
    expect(pageNames(editor)).toEqual(['Overview', 'Rooms', 'Room', 'Sessions', 'Session', 'Equipment', 'Equipment details']);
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

  it('show a link the API requires on the class that needs it, also when the association points the other way', async () => {
    setProjectWithClasses(
      { Client: { attributes: [['name', 'str']] }, Invoice: { attributes: [['number', 'str']] } },
      [[['Invoice', 'invoices', '0..*'], ['Client', 'client', '1'], { hidden: 'client' }]]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Invoices');
    expect(attributesOf('Invoices', 'table')[0].columns.map((column: any) => [column.field, column.columnType, column.lookupEntity]))
      .toEqual([['number', 'field', undefined], ['client', 'lookup', 'Client']]);
  });

  it('give a table on the page of a record six columns besides the one that leads back to it', async () => {
    const attributes = ['number', 'a', 'b', 'c', 'd', 'e'].map((name): [string, string] => [name, 'int']);
    setProjectWithClasses({ Client: { attributes: [['name', 'str']] }, Invoice: { attributes } },
      [[['Invoice', 'invoices', '0..*'], ['Client', 'client', '1']]]);
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Invoices');
    const fields = (page: string) => attributesOf(page, 'table')[0].columns.map((column: any) => column.field);
    expect(fields('Invoices')).toEqual(['number', 'a', 'b', 'c', 'd', 'client']);
    expect(fields('Client')).toEqual(['number', 'a', 'b', 'c', 'd', 'e']);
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
