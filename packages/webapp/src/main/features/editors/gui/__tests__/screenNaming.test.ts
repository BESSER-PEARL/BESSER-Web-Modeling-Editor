import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { applyAdditions, findAdditions } from '../screenAdditions';
import { buildDefaultScreens } from '../defaultScreens';
import { inheritedNaming, NO_NAMING, pageNamesOf } from '../screenNames';
import { pagesOfClasses, renamePages } from '../screenRenames';
import { getScreenClasses } from '../diagram-helpers';
import { contentOf, headlessEditor, menuOf, ofType, pageNamed, pageNames, setShop, shopEditor, texts, withClass } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn(), success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

let editor: Editor;
// Some tests never make an editor
afterEach(() => {
  editor?.destroy();
  editor = undefined as unknown as Editor;
});

const prefix = (text: string, custom: Record<string, string> = {}) => ({ mode: 'prefix' as const, text, custom });
const suffix = (text: string, custom: Record<string, string> = {}) => ({ mode: 'suffix' as const, text, custom });
const classOf = (id: string) => getScreenClasses().find(({ value }) => value === id)!;
const STANDALONE = ['PurchaseOrder', 'Customer', 'Product'];

describe('the names of the pages of a class', () => {
  beforeEach(() => setShop());

  it('are the class\'s own unless the user chose others', () => {
    expect(pageNamesOf(classOf('Customer'))).toMatchObject({ list: 'Customers', record: ['Customer', 'Customer details'], label: 'Customer' });
    expect(pageNamesOf(classOf('Customer')).naming).toBeUndefined();
    expect(pageNamesOf(classOf('Customer'), prefix('  '))).toEqual(pageNamesOf(classOf('Customer')));
  });

  it('are joined to the word as typed: an underscore or a space is the user\'s to type, none is added', () => {
    expect(pageNamesOf(classOf('Customer'), prefix('Shop_'))).toMatchObject({ list: 'Shop_Customers', record: ['Shop_Customer', 'Shop_Customer details'] });
    expect(pageNamesOf(classOf('Customer'), suffix('_page'))).toMatchObject({ list: 'Customers_page', naming: { how: 'suffix', text: '_page' } });
    expect(pageNamesOf(classOf('Customer'), prefix('Shop')).list).toBe('ShopCustomers');
  });

  it('get a word before or after, on the pages of the table and of a record', () => {
    expect(pageNamesOf(classOf('Customer'), prefix('Our '))).toMatchObject({
      list: 'Our Customers', record: ['Our Customer', 'Our Customer details'], label: 'Customer',
      naming: { classId: 'Customer', how: 'prefix', text: 'Our ' },
    });
    expect(pageNamesOf(classOf('Customer'), suffix(' admin'))).toMatchObject({
      list: 'Customers admin', record: ['Customer admin', 'Customer details admin'], naming: { classId: 'Customer', how: 'suffix', text: ' admin' },
    });
  });

  it('are the name the user typed for the table, which is used as it is, and a record page that does not repeat it', () => {
    const names = pageNamesOf(classOf('Customer'), prefix('Our ', { Customer: '  Your details ' }));
    expect(names).toMatchObject({ list: 'Your details', record: ['Your details record'], label: 'Your details', naming: { classId: 'Customer', how: 'custom', text: '' } });
    expect(pageNamesOf(classOf('Customer'), { ...NO_NAMING, custom: { Customer: 'Account' } }).record).toEqual(['Account details']);
    // A blank name is none
    expect(pageNamesOf(classOf('Customer'), { ...NO_NAMING, custom: { Customer: '   ' } }).list).toBe('Customers');
  });
});

describe('default screens with chosen names', () => {
  beforeEach(() => setShop());

  it('are called by the word, in their menu, their route and the text that names the class, and keep the class diagram as it is', async () => {
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Online Shop', STANDALONE, prefix('My '));
    expect(pageNames(editor)).toEqual(['Overview', 'My Purchase orders', 'My Purchase order', 'My Customers', 'My Customer', 'My Products', 'My Product', 'My Review']);
    expect(menuOf(editor, 'Overview')).toEqual(['Overview', 'My Purchase orders', 'My Customers', 'My Products']);
    expect(pageNamed(editor, 'My Customers').get('route_path' as any)).toBe('/my-customers');
    // The pages are still the pages of the classes
    expect(pageNamed(editor, 'My Customer').get('record_class' as any)).toBe('Customer');
    expect(pageNamed(editor, 'My Customer').get('page_naming' as any)).toEqual({ classId: 'Customer', how: 'prefix', text: 'My ' });
    expect(pageNamed(editor, 'Overview').get('page_naming' as any)).toBeUndefined();
    expect(getScreenClasses().map(({ label }) => label)).toContain('Customer');
  });

  it('are called by the name the user gave, for that class only', async () => {
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Online Shop', STANDALONE, { ...suffix(' page'), custom: { Customer: 'Your details' } });
    expect(pageNames(editor)).toEqual([
      'Overview', 'Purchase orders page', 'Purchase order page', 'Your details', 'Your details record', 'Products page', 'Product page', 'Review page',
    ]);
    expect(menuOf(editor, 'Overview')).toContain('Your details');
    expect(pageNamed(editor, 'Your details').get('page_naming' as any)).toEqual({ classId: 'Customer', how: 'custom', text: '' });
    expect(pageNamed(editor, 'Your details record').get('record_class' as any)).toBe('Customer');
    expect(pageNamed(editor, 'Products page').get('page_naming' as any)).toMatchObject({ classId: 'Product', how: 'suffix' });
  });

  it('stay as before when no names are chosen', async () => {
    editor = await shopEditor();
    expect(pageNames(editor)).toEqual(['Overview', 'Purchase orders', 'Purchase order', 'Customers', 'Customer', 'Products', 'Product', 'Review']);
    expect(editor.Pages.getAll().every((page) => page.get('page_naming' as any) === undefined)).toBe(true);
  });

  it('keep a page name unique when two classes would get the same', async () => {
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Online Shop', STANDALONE, { ...NO_NAMING, custom: { Customer: 'Shared', Product: 'Shared' } });
    const names = pageNames(editor);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(editor.Pages.getAll().map((page) => page.get('route_path' as any))).size).toBe(names.length);
  });
});

describe('what the trace reads of named pages', () => {
  it('is kept in the project data of the pages, with the class each name belongs to', async () => {
    setShop();
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Online Shop', STANDALONE, { ...prefix('My '), custom: { Customer: 'Your details' } });
    const pages = (editor.getProjectData() as { pages: { name: string; page_naming?: unknown }[] }).pages;
    expect(pages.filter((page) => page.page_naming).map((page) => [page.name, page.page_naming])).toEqual([
      ['My Purchase orders', { classId: 'PurchaseOrder', how: 'prefix', text: 'My ' }],
      ['My Purchase order', { classId: 'PurchaseOrder', how: 'prefix', text: 'My ' }],
      ['Your details', { classId: 'Customer', how: 'custom', text: '' }],
      ['Your details record', { classId: 'Customer', how: 'custom', text: '' }],
      ['My Products', { classId: 'Product', how: 'prefix', text: 'My ' }],
      ['My Product', { classId: 'Product', how: 'prefix', text: 'My ' }],
      ['My Review', { classId: 'Review', how: 'prefix', text: 'My ' }],
    ]);
  });
});

describe('screens added later', () => {
  beforeEach(async () => {
    setShop();
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Online Shop', STANDALONE, prefix('My '));
    setShop({ Supplier: { attributes: [['name', 'str']] } });
  });

  it('are named as the pages there are, unless the user says otherwise', async () => {
    expect(inheritedNaming(editor.Pages.getAll())).toEqual(prefix('My '));
    await applyAdditions(editor, findAdditions(editor).filter(({ id }) => id === 'screens:Supplier'));
    expect(pageNames(editor)).toContain('My Suppliers');
    expect(menuOf(editor, 'Overview')).toContain('My Suppliers');
  });

  it('get the name the user gave', async () => {
    await applyAdditions(editor, findAdditions(editor).filter(({ id }) => id === 'screens:Supplier'), { ...prefix('My '), custom: { Supplier: 'Vendors' } });
    expect(pageNames(editor)).toContain('Vendors');
    expect(pageNamed(editor, 'Vendors').get('page_naming' as any)).toEqual({ classId: 'Supplier', how: 'custom', text: '' });
    expect(texts(withClass(contentOf(editor, 'Vendors'), 'screen-title'))).toEqual(expect.arrayContaining([expect.stringContaining('Vendors')]));
  });

  it('are called as their class when the pages there were', async () => {
    editor.destroy();
    setShop();
    editor = headlessEditor();
    await buildDefaultScreens(editor, 'Online Shop', STANDALONE);
    expect(inheritedNaming(editor.Pages.getAll())).toEqual(NO_NAMING);
    setShop({ Supplier: { attributes: [['name', 'str']] } });
    await applyAdditions(editor, findAdditions(editor).filter(({ id }) => id === 'screens:Supplier'));
    expect(pageNames(editor)).toContain('Suppliers');
  });
});

describe('renaming the pages there are', () => {
  beforeEach(async () => {
    setShop();
    editor = await shopEditor();
  });

  it('lists the classes that have a page with the name the page has', () => {
    expect(pagesOfClasses(editor)).toEqual([
      { classId: 'PurchaseOrder', className: 'PurchaseOrder', pageName: 'Purchase orders', hasTable: true, isCustom: false },
      { classId: 'Customer', className: 'Customer', pageName: 'Customers', hasTable: true, isCustom: false },
      { classId: 'Product', className: 'Product', pageName: 'Products', hasTable: true, isCustom: false },
      { classId: 'Review', className: 'Review', pageName: 'Review', hasTable: false, isCustom: false },
    ]);
  });

  it('gives the page, its record page, its menu entries, its title, the links back and its card the new name', () => {
    const { renamed, recordsKept } = renamePages(editor, [{ classId: 'Customer', name: ' Your details ' }]);
    expect(renamed).toEqual(['Your details', 'Your details record']);
    expect(recordsKept).toEqual([]);
    expect(pageNames(editor)).toEqual(['Overview', 'Purchase orders', 'Purchase order', 'Your details', 'Your details record', 'Products', 'Product', 'Review']);
    expect(menuOf(editor, 'Overview')).toContain('Your details');
    expect(menuOf(editor, 'Products')).toContain('Your details');
    expect(texts(withClass(contentOf(editor, 'Your details'), 'screen-title'))).toEqual(['Your details']);
    expect(texts(withClass(contentOf(editor, 'Your details record'), 'screen-back'))).toEqual(['All your details']);
    expect(ofType(contentOf(editor, 'Overview'), 'metric-card').map((card) => card.getAttributes()['metric-title'])).toContain('Your details');
    expect(ofType(contentOf(editor, 'Overview'), 'metric-card').map((card) => card.getAttributes()['metric-title'])).not.toContain('Customers');
    // The class diagram keeps its name; the pages keep the class by id
    expect(pageNamed(editor, 'Your details').get('page_naming' as any)).toEqual({ classId: 'Customer', how: 'custom', text: '' });
    expect(pageNamed(editor, 'Your details record').get('page_naming' as any)).toEqual({ classId: 'Customer', how: 'custom', text: '' });
    expect(pageNamed(editor, 'Your details record').get('record_class' as any)).toBe('Customer');
    expect(pagesOfClasses(editor).find(({ classId }) => classId === 'Customer')).toMatchObject({ className: 'Customer', pageName: 'Your details' });
  });

  it('leaves a record page that the user called otherwise, and the address of every page', () => {
    editor.Pages.getAll().find((page) => page.getName() === 'Customer')!.set('name', 'Client file');
    const route = pageNamed(editor, 'Customers').get('route_path' as any);
    expect(renamePages(editor, [{ classId: 'Customer', name: 'Clients' }])).toEqual({ renamed: ['Clients'], recordsKept: [] });
    expect(pageNames(editor)).toContain('Client file');
    expect(pageNamed(editor, 'Clients').get('route_path' as any)).toBe(route);
  });

  it('renames the record page of a class that has no table of its own', () => {
    expect(renamePages(editor, [{ classId: 'Review', name: 'Feedback' }])).toEqual({ renamed: ['Feedback'], recordsKept: [] });
    expect(pageNamed(editor, 'Feedback').get('page_naming' as any)).toEqual({ classId: 'Review', how: 'custom', text: '' });
    expect(pageNamed(editor, 'Feedback').get('record_class' as any)).toBe('Review');
  });

  it('puts a word before or after the name of the class, and records it as that word, not as a name of the user', () => {
    const word = { mode: 'prefix' as const, text: 'My ' };
    const { renamed } = renamePages(editor, [
      { classId: 'Customer', name: 'My Customers', word },
      { classId: 'Review', name: 'My Review', word },
      { classId: 'Product', name: 'Goods', word },
    ]);
    expect(renamed).toEqual(['My Customers', 'My Customer', 'My Review', 'Goods', 'Goods details']);
    expect(pageNamed(editor, 'My Customers').get('page_naming' as any)).toEqual({ classId: 'Customer', how: 'prefix', text: 'My ' });
    expect(pageNamed(editor, 'My Customer').get('page_naming' as any)).toEqual({ classId: 'Customer', how: 'prefix', text: 'My ' });
    expect(pageNamed(editor, 'My Review').get('page_naming' as any)).toEqual({ classId: 'Review', how: 'prefix', text: 'My ' });
    // A name that is not the class's with the word is the user's own
    expect(pageNamed(editor, 'Goods').get('page_naming' as any)).toEqual({ classId: 'Product', how: 'custom', text: '' });
    expect(inheritedNaming(editor.Pages.getAll())).toEqual({ mode: 'prefix', text: 'My ', custom: {} });
  });

  it('forgets the naming of a page that has the name of its class again', () => {
    renamePages(editor, [{ classId: 'Customer', name: 'Your details' }]);
    renamePages(editor, [{ classId: 'Customer', name: 'Customers' }]);
    expect(pageNames(editor)).toEqual(['Overview', 'Purchase orders', 'Purchase order', 'Customers', 'Customer', 'Products', 'Product', 'Review']);
    expect(editor.Pages.getAll().every((page) => page.get('page_naming' as any) === undefined)).toBe(true);
  });

  it('changes nothing when a name is taken by another page, or when nothing is new', () => {
    expect(() => renamePages(editor, [{ classId: 'Customer', name: 'products' }])).toThrow('"products"');
    expect(renamePages(editor, [{ classId: 'Customer', name: 'Customers' }, { classId: 'Product', name: '  ' }])).toEqual({ renamed: [], recordsKept: [] });
    expect(pageNames(editor)).toEqual(['Overview', 'Purchase orders', 'Purchase order', 'Customers', 'Customer', 'Products', 'Product', 'Review']);
  });
});
