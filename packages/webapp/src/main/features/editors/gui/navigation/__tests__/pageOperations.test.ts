import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import grapesjs, { type Component, type Editor, type Page } from 'grapesjs';
import { buildNavigationGraph, linksLeftBy } from '../navigationGraph';
import { addPage, changeRoute, deletePage, duplicatePage, fillInShell, isInPageBand, movePage, renamePage, useOnAllPages } from '../pageOperations';
import { pageRoute, separateSharedRoutes, setStartPage, startPage } from '../../utils/pageUtils';
import assistantShop from './assistantShop.json';

const text = (content: string) => [{ type: 'textnode', content }];
const link = (label: string, href: string, classes: string[] = [], attributes = {}) =>
  ({ tagName: 'a', type: 'link', classes, attributes: { href, ...attributes }, components: text(label) });

/** A page as the default screens make it: the menu is inside `.screen-layout`, not directly on the page. */
const screen = (name: string, label = name) => ({
  tagName: 'div', classes: ['screen-layout'], components: [
    { tagName: 'nav', classes: ['screen-nav'], components: [
      { tagName: 'h2', type: 'text', classes: ['screen-app-name'], components: text('Shop') },
      { tagName: 'div', classes: ['screen-links'], components: ['Book', 'OrderLine', 'Author'].map((page) =>
        link(page === 'OrderLine' ? 'Order line' : page, `/${page.toLowerCase()}`, page === name ? ['screen-link', 'screen-link-current'] : ['screen-link'],
          page === name ? { 'aria-current': 'page' } : {})) },
    ] },
    { tagName: 'main', classes: ['screen-content'], components: [
      { tagName: 'h1', type: 'text', classes: ['screen-title'], components: text(label) },
      { tagName: 'section', attributes: { id: `table-${name.toLowerCase()}-0` } },
      { tagName: 'button', attributes: { id: `pay-${name.toLowerCase()}`, 'data-instance-source': `table-${name.toLowerCase()}-0` },
        'instance-source': `table-${name.toLowerCase()}-0`, components: text('Pay') },
    ] },
  ],
});

let editor: Editor;
const open = (pages: object[], styles: object[] = []) => {
  editor = grapesjs.init({ headless: true, storageManager: false });
  editor.loadProjectData({ pages, styles } as any);
};
const defaults = () => open(
  ['Book', 'OrderLine', 'Author'].map((name) => ({ id: `page-${name.toLowerCase()}`, name, route_path: `/${name.toLowerCase()}`, component: [screen(name)] })),
  [
    { selectors: ['#pay-book'], style: { color: 'red' } },
    { selectors: ['#pay-book'], style: { color: 'blue' }, state: 'hover' },
    { selectors: ['#pay-book'], style: { color: 'green' }, mediaText: '(max-width: 480px)', atRuleType: 'media' },
  ],
);

afterEach(() => editor.destroy());

const all = (c: Component): Component[] => [c, ...c.components().models.flatMap(all)];
const parts = (page: Page) => all(page.getMainComponent());
const textOf = (c: Component): string => all(c).filter((x) => x.get('type') === 'textnode').map((x) => x.get('content')).join('');
const links = (page: Page) => parts(page).filter((c) => c.get('tagName') === 'a');
const menu = (page: Page) => links(page).map((a) => [textOf(a), a.getAttributes().href]);
const current = (page: Page) => links(page).filter((a) => a.getClasses().includes('screen-link-current')).map(textOf);
const pages = () => editor.Pages.getAll();
const page = (name: string) => pages().find((p) => p.getName() === name)!;
const route = (p: Page) => p.get('route_path' as any);
const MENU = [['Book', '/book'], ['Order line', '/orderline'], ['Author', '/author']];

describe('adding a page', () => {
  beforeEach(defaults);

  it('gives it the menu of the app, and a link in the menu of every page', () => {
    const added = addPage(editor, 'Reports & more');
    expect(route(added)).toBe('/reports-more');
    for (const p of pages()) expect(menu(p)).toEqual([...MENU, ['Reports & more', '/reports-more']]);
    expect(current(added)).toEqual(['Reports & more']);
    expect(current(page('Book'))).toEqual(['Book']);
    const content = parts(added).find((c) => c.getClasses().includes('screen-content'))!;
    // Its title alone: a hint to the user would be a text of the generated app
    expect(content.components().map(textOf)).toEqual(['Reports & more']);
    expect(parts(added).some((c) => c.getAttributes().id?.startsWith('table-'))).toBe(false);
  });

  it('is taken back by one undo, links included', () => {
    editor.UndoManager.clear();
    addPage(editor, 'Reports');
    editor.UndoManager.undo();
    expect(pages().map((p) => p.getName())).toEqual(['Book', 'OrderLine', 'Author']);
    for (const p of pages()) expect(menu(p)).toEqual(MENU);
  });

  // Two pages called "Author" both got /author, and the app opened the new, empty one from the menu.
  it('gets an address no other page has', () => {
    expect(route(addPage(editor, 'Author'))).toBe('/author-2');
    expect(route(addPage(editor, 'AUTHOR'))).toBe('/author-3');
    expect(menu(page('Book')).slice(2)).toEqual([['Author', '/author'], ['Author', '/author-2'], ['AUTHOR', '/author-3']]);
  });

  it('takes the menu of another page when the open one has none', () => {
    const blank = editor.Pages.add({ id: 'blank', name: 'Blank' })!;
    editor.Pages.select(blank);
    expect(menu(addPage(editor, 'Reports')).at(-1)).toEqual(['Reports', '/reports']);
  });
});

describe('adding a page to hand-made menus', () => {
  const nav = (...items: object[]) => ({ tagName: 'nav', classes: ['ds-nav'], components: [
    { tagName: 'strong', components: text('Shop') }, { tagName: 'div', components: items }] });
  const footer = { tagName: 'footer', classes: ['ds-footer'], components: text('(c) Shop') };

  it('adds the link after the pages the menu lists, inside its list items', () => {
    const item = (label: string, href: string) => ({ tagName: 'li', components: [link(label, href)] });
    const bar = { tagName: 'nav', components: [{ tagName: 'ul', components: [item('Home', '/home'), item('Shop', '/shop')] }, link('Docs', 'https://example.org')] };
    open([{ id: 'h', name: 'Home', component: [bar, footer] }, { id: 's', name: 'Shop', component: [bar] }]);
    const added = addPage(editor, 'News');
    expect(menu(page('Shop'))).toEqual([['Home', '/home'], ['Shop', '/shop'], ['News', '/news'], ['Docs', 'https://example.org']]);
    expect(added.getMainComponent().components().map((c: Component) => c.get('tagName'))).toEqual(['nav', 'section', 'footer']);
    expect(links(added)[2].parent()!.get('tagName')).toBe('li');
  });

  it('leaves a menu of task links alone', () => {
    open([{ id: 'h', name: 'Home', component: [nav(link('Book a room', '/rooms'), link('Staff sign in', '/staff'))] },
      { id: 'r', name: 'Rooms', component: [] }, { id: 's', name: 'Staff', component: [] }]);
    addPage(editor, 'News');
    expect(menu(page('Home'))).toEqual([['Book a room', '/rooms'], ['Staff sign in', '/staff']]);
  });

  it('gives the look of the open page to its link, and leaves a button that looks the same everywhere', () => {
    const bar = (open: string) => nav(...['Home', 'Shop', 'Contact'].map((label) =>
      link(label, `/${label.toLowerCase()}`, label === 'Contact' ? ['ds-btn', 'cta'] : label === open ? ['ds-btn', 'active'] : ['ds-btn'])));
    open(['Home', 'Shop', 'Contact'].map((name) => ({ id: name, name, component: [bar(name)] })));
    const looks = (p: Page) => links(p).map((a) => a.getClasses().at(-1));
    expect(looks(addPage(editor, 'News'))).toEqual(['ds-btn', 'ds-btn', 'cta', 'active']);
    editor.Pages.select(page('Contact'));
    expect(looks(addPage(editor, 'Team'))).toEqual(['ds-btn', 'ds-btn', 'cta', 'ds-btn', 'ds-btn']);
  });
});

// The list and what holds it both counted as a menu of the page: every new link came twice.
describe('adding and duplicating in an app with one page', () => {
  const home = [link('Home', '/home')];
  it.each([
    ['the default screens', [{ tagName: 'h2', components: text('Shop') }, { tagName: 'div', classes: ['screen-links'], components: home }]],
    ['a list', [{ tagName: 'ul', components: [{ tagName: 'li', components: home }] }]],
    ['the assistant', [{ type: 'text', components: text('Shop') }, { tagName: 'div', components: home }]],
    ['bare links', home],
  ])('lists each page once in the menu of %s', (_name, components) => {
    open([{ id: 'home', name: 'Home', component: [{ tagName: 'nav', components }] }]);
    addPage(editor, 'News');
    duplicatePage(editor, page('Home'), 'Copy');
    for (const p of pages()) {
      expect(menu(p)).toEqual([['Home', '/home'], ['News', '/news'], ['Copy', '/copy']]);
      const places = links(p).map((a) => (a.parent()!.get('tagName') === 'li' ? a.parent()! : a).parent());
      expect(new Set(places).size).toBe(1);
    }
  });

  it('keeps the only link of the default menu apart from a link beside it', () => {
    open([{ id: 'home', name: 'Home', component: [{ tagName: 'nav', components: [{ tagName: 'div', classes: ['screen-links'], components: home }, link('Shop', '/shop')] }] },
      { id: 'shop', name: 'Shop', component: [] }]);
    addPage(editor, 'News');
    expect(menu(page('Home'))).toEqual([['Home', '/home'], ['News', '/news'], ['Shop', '/shop']]);
  });
});

// The assistant gives each menu link its look by its id; the open page was then marked wrongly on every new page.
describe('the menus of the assistant', () => {
  beforeEach(() => {
    editor = grapesjs.init({ headless: true, storageManager: false });
    editor.loadProjectData(structuredClone(assistantShop) as any);
  });
  const NAMES = ['Storefront', 'Products', 'Customers', 'Orders'];
  const linksWith = (p: Page, state: string, property: string, value: string) => links(p).filter((a) =>
    editor.Css.getRules(`#${a.getId()}`).some((rule) => rule.get('state') === state && rule.getStyle()[property] === value)).map(textOf);
  const highlighted = (p: Page) => linksWith(p, '', 'font-weight', '600');
  const nav = (p: Page) => parts(p).find((c) => c.get('tagName') === 'nav')!;

  it('highlight the page that is open after adding and duplicating', () => {
    editor.Css.setRule(`#${links(page('Storefront'))[0].getId()}:hover`, { color: 'red' });
    addPage(editor, 'Reports');
    editor.Pages.select(duplicatePage(editor, page('Storefront'), 'Copy page'));
    addPage(editor, 'News');
    for (const p of pages()) expect(highlighted(p)).toEqual([p.getName()]);
    expect([page('Copy page'), page('News')].map((p) => linksWith(p, 'hover', 'color', 'red'))).toEqual([['Copy page'], ['News']]);
  });

  it('highlight the page that is open after "Use on all pages", with one undo', () => {
    editor.UndoManager.clear();
    useOnAllPages(editor, nav(page('Storefront')));
    expect(pages().map(highlighted)).toEqual(NAMES.map((name) => [name]));
    editor.UndoManager.undo();
    expect(pages().map(highlighted)).toEqual(NAMES.map((name) => [name]));
    editor.UndoManager.redo();
    expect(pages().map(highlighted)).toEqual(NAMES.map((name) => [name]));
  });

  it('do so in an app with two pages too', () => {
    deletePage(editor, page('Customers'));
    deletePage(editor, page('Orders'));
    useOnAllPages(editor, nav(page('Products')));
    expect(pages().map(highlighted)).toEqual([['Storefront'], ['Products']]);
  });

  it('do so for a page added when only one page is left', () => {
    ['Products', 'Customers', 'Orders'].forEach((name) => deletePage(editor, page(name)));
    addPage(editor, 'Reports');
    expect(pages().map(highlighted)).toEqual([['Storefront'], ['Reports']]);
    useOnAllPages(editor, nav(page('Reports')));
    expect(pages().map(highlighted)).toEqual([['Storefront'], ['Reports']]);
  });

  it('keep the list highlighted on a page that shows one of its records', () => {
    const order = editor.Pages.add({ id: 'order', name: 'Order', record_class: 'c' } as any)!;
    fillInShell(editor, page('Orders'), order, () => []);
    useOnAllPages(editor, nav(page('Storefront')));
    editor.Pages.select(order);
    addPage(editor, 'News');
    duplicatePage(editor, order, 'Order 2');
    expect(['Order', 'Order 2', 'News', 'Orders'].map((name) => highlighted(page(name)))).toEqual([['Orders'], ['Orders'], ['News'], ['Orders']]);
  });

  it('follow the pages when their texts were translated', () => {
    for (const p of pages()) links(p).forEach((a, i) => a.components(['Accueil', 'Produits', 'Clients', 'Commandes'][i]));
    addPage(editor, 'Rapports');
    movePage(editor, page('Orders'), -1);
    for (const p of pages()) expect(menu(p).map(([label]) => label)).toEqual(['Accueil', 'Produits', 'Commandes', 'Clients', 'Rapports']);
  });
});

// What the assistant writes today (`_nav_header_component`): the look is in classes, also in an app with one page left.
describe('the newer menus of the assistant', () => {
  const NAMES = ['Home', 'Shop', 'Cart'];
  const header = (open: string) => ({ tagName: 'nav', attributes: { class: 'assistant-nav-header' }, components: [
    { type: 'text', attributes: { class: 'assistant-nav-brand' }, components: text('Kiln') },
    { attributes: { class: 'assistant-nav-links' }, components: NAMES.map((name) => ({
      type: 'link', components: text(name), attributes: {
        class: `assistant-nav-link${name === open ? ' assistant-nav-link-active' : ''}`, href: `/${name.toLowerCase()}`,
        'data-navigate-to': name.toLowerCase(), ...(name === open ? { 'aria-current': 'page' } : {}),
      } })) },
  ] });
  const active = (p: Page) => links(p).filter((a) => a.getClasses().includes('assistant-nav-link-active')).map(textOf);
  const marked = (p: Page) => links(p).filter((a) => a.getAttributes()['aria-current']).map(textOf);
  beforeEach(() => open(NAMES.map((name) => ({ id: `page-${name.toLowerCase()}`, name, component: [header(name)] }))));

  it.each([[[]], [['Shop', 'Cart']]])('list each page once and highlight the open one, without %j', (deleted) => {
    deleted.forEach((name) => deletePage(editor, page(name)));
    addPage(editor, 'News');
    duplicatePage(editor, page('Home'), 'Copy');
    useOnAllPages(editor, links(page('Home'))[0].parent()!.parent()!);
    const names = pages().map((p) => p.getName());
    for (const p of pages()) expect([menu(p).map(([label]) => label), active(p), marked(p)]).toEqual([names, [p.getName()], [p.getName()]]);
  });
});

describe('duplicating a page', () => {
  beforeEach(defaults);

  it('copies the content with ids, styles and references of its own', () => {
    const source = page('Book');
    source.getMainComponent().addClass('ds-page');
    const copy = duplicatePage(editor, source, 'Book copy');
    expect(parts(copy)).toHaveLength(parts(source).length);
    const ids = parts(copy).map((c) => c.getId());
    expect(ids.filter((id) => parts(source).some((c) => c.getId() === id))).toEqual([]);
    expect(copy.getMainComponent().getClasses()).toEqual(['ds-page']);

    const button = parts(copy).find((c) => c.get('tagName') === 'button')!;
    const table = parts(copy).find((c) => c.get('tagName') === 'section')!;
    expect(button.getAttributes()['data-instance-source']).toBe(table.getId());
    expect(button.get('instance-source')).toBe(table.getId());
    const rules = editor.Css.getRules(`#${button.getId()}`).map((rule) => [rule.getStyle().color, rule.get('state'), rule.get('mediaText')]);
    expect(rules).toEqual([['red', '', ''], ['blue', 'hover', ''], ['green', '', '(max-width: 480px)']]);
  });

  it('has its own address, and is listed and marked in the menus', () => {
    const copy = duplicatePage(editor, page('Book'), 'Book');
    expect(route(copy)).toBe('/book-2');
    expect(menu(page('Author'))).toEqual([...MENU, ['Book', '/book-2']]);
    expect(links(copy).filter((a) => a.getClasses().includes('screen-link-current')).map((a) => a.getAttributes().href)).toEqual(['/book-2']);
  });

  it('keeps a record page a record page, out of the menus and never the start page', () => {
    const source = page('Book');
    source.set({ record_class: 'c-book', is_main_page: true } as any);
    const copy = duplicatePage(editor, source, 'Book details');
    expect([copy.get('record_class' as any), copy.get('is_main_page' as any)]).toEqual(['c-book', undefined]);
    expect(menu(page('Author'))).toEqual(MENU);
    expect(startPage(pages())!.getName()).toBe('OrderLine');
  });
});

describe('changing a page', () => {
  beforeEach(defaults);

  it('renames it in every menu, also where the menu shows a readable name, and keeps its address', () => {
    renamePage(editor, page('OrderLine'), 'Items');
    for (const p of pages()) expect(menu(p)).toEqual([['Book', '/book'], ['Items', '/orderline'], ['Author', '/author']]);
  });

  it('leaves a menu text of its own and the text of the page alone', () => {
    const own = links(page('Author'))[0];
    own.components().at(0).set('content', 'Our books');
    renamePage(editor, page('Book'), 'Tomes');
    expect(textOf(own)).toBe('Our books');
    expect(parts(page('Tomes')).filter((c) => c.get('tagName') === 'h1').map(textOf)).toEqual(['Book']);
  });

  it('keeps the address of a page that had none stored', () => {
    open([{ id: 'a', name: 'About us', component: [link('More', '/about-us')] }, { id: 'b', name: 'Home', component: [link('About', '/About us')] }]);
    renamePage(editor, page('About us'), 'Team');
    expect(route(page('Team'))).toBe('/about-us');
    expect(menu(page('Home'))).toEqual([['About', '/about-us']]);
  });

  it('keeps the section and the query of the links that lead to it', () => {
    open([{ id: 'a', name: 'About', route_path: '/about', component: [
      link('Team', '/about#team'), link('Map', '/about?view=map#top'), link('Old', '#/about#team'), link('Page', '/about#team', [], { 'data-navigate-to': 'page:a' }), link('Top', '/about'),
    ] }]);
    const found = () => links(page('Company')).map((a) => [a.getAttributes().href, a.getAttributes()['data-navigate-to']]);
    renamePage(editor, page('About'), 'Company');
    // The generated app opens the page that `data-navigate-to` names, at its top
    expect(found()).toEqual([['/about#team', undefined], ['/about?view=map#top', undefined], ['/about#team', undefined], ['/about#team', 'page:a'], ['/about', 'page:a']]);
    changeRoute(editor, page('Company'), '/company');
    expect(found().map(([href]) => href)).toEqual(['/company#team', '/company?view=map#top', '/company#team', '/company#team', '/company']);
  });

  it('gives it a new address that links follow, never one of another page', () => {
    changeRoute(editor, page('Book'), 'our books/all!');
    expect(route(page('Book'))).toBe('/our-books/all');
    for (const p of pages()) expect(menu(p)[0]).toEqual(['Book', '/our-books/all']);
    changeRoute(editor, page('Book'), '/Author');
    expect(route(page('Book'))).toBe('/author-2');
    changeRoute(editor, page('Book'), '/');
    expect(route(page('Book'))).toBe('/book');
  });

  it('moves it in the list and the menus, and leaves the start page', () => {
    movePage(editor, page('Author'), -1);
    movePage(editor, page('Author'), -1);
    movePage(editor, page('Author'), -1);
    expect(pages().map((p) => p.getName())).toEqual(['Author', 'Book', 'OrderLine']);
    for (const p of pages()) expect(menu(p).map(([label]) => label)).toEqual(['Author', 'Book', 'Order line']);
    expect(startPage(pages())!.getName()).toBe('Book');
    movePage(editor, page('Author'), 1);
    expect(menu(page('Book')).map(([label]) => label)).toEqual(['Book', 'Author', 'Order line']);
  });

  it('is taken back by one undo each', () => {
    page('Book').unset('route_path' as any);
    const state = () => [startPage(pages())!.getName(), ...pages().map((p) => [p.getName(), pageRoute(p), menu(p)])];
    const changes = [
      () => setStartPage(editor, page('Author')),
      () => movePage(editor, page('Author'), -1),
      () => renamePage(editor, page('Book'), 'Tomes'),
      () => changeRoute(editor, page('Book'), 'tomes'),
      () => deletePage(editor, page('Author')),
      () => duplicatePage(editor, page('Book'), 'Copy'),
    ];
    const before = state();
    for (const change of changes) {
      editor.UndoManager.clear();
      change();
      const after = state();
      expect(after).not.toEqual(before);
      editor.UndoManager.undo();
      expect(state()).toEqual(before);
      editor.UndoManager.redo();
      expect(state()).toEqual(after);
      editor.UndoManager.undo();
    }
  });

  it('keeps the open page open when it moves', () => {
    editor.Pages.select(page('Author'));
    movePage(editor, page('Author'), -1);
    expect(editor.Pages.getSelected()!.getName()).toBe('Author');
    expect(parts(page('Author')).length).toBeGreaterThan(10);
  });
});

describe('deleting a page', () => {
  beforeEach(defaults);

  // The menu link stayed, and the generated app sent it to the first page.
  it('removes its links from the menus and names the links that stay', () => {
    page('Book').getMainComponent().append(link('See authors', '/author'));
    expect(linksLeftBy(buildNavigationGraph(pages()), page('Author').getId()).map((l) => [l.fromPageId, l.label])).toEqual([['page-book', 'See authors']]);
    editor.Pages.select(page('Author'));
    deletePage(editor, page('Author'));
    expect(pages().map(menu)).toEqual([[...MENU.slice(0, 2), ['See authors', '/author']], MENU.slice(0, 2)]);
    expect(editor.Pages.getSelected()!.getName()).toBe('OrderLine');
  });

  it('lets the first page start the app when the start page is deleted', () => {
    setStartPage(editor, page('Author'));
    expect(startPage(pages())!.getName()).toBe('Author');
    deletePage(editor, page('Author'));
    expect(startPage(pages())!.getName()).toBe('Book');
  });

  // The name of the app opens "/", whichever page that is: it went with the start page, on every page
  it.each([
    ['keeps the name of the app, which opens the start page', 'Shop', [['Shop', '/'], ['Books', '/books'], ['Loans', '/loans']]],
    ['removes a link to the start page that is named like the page', 'Home', [['Books', '/books'], ['Loans', '/loans']]],
  ])('%s, when the start page is deleted', (_name, first, left) => {
    const bar = { tagName: 'nav', components: [link(first, '/'), link('Home', '/home'), link('Books', '/books'), link('Loans', '/loans')] };
    open(['Home', 'Books', 'Loans'].map((name) => ({ id: name, name, route_path: `/${name.toLowerCase()}`, component: [bar] })));
    deletePage(editor, page('Home'));
    for (const p of pages()) expect(menu(p)).toEqual(left);
  });
});

describe('pages with personalized variants', () => {
  it('get every change of the menus in their stored versions too', () => {
    defaults();
    const stored = { components: [screen('Book')], css: [{ selectors: ['#go'], style: { color: 'red' } }] };
    stored.components[0].components[0].components[1].components!.forEach((entry: any, i: number) => { if (i === 1) entry.attributes.id = 'go'; });
    page('Book').set({ besserBaseSnapshot: JSON.stringify(stored), besserPageVariants: JSON.stringify([{ id: 'v', profileId: 'p', profileName: 'P', snapshot: stored }]) } as any);
    const versions = () => {
      const [base, variants] = ['besserBaseSnapshot', 'besserPageVariants'].map((f) => JSON.parse(page('Book').get(f as any) as string));
      return [base, variants[0].snapshot];
    };
    const labels = (snapshot: any) => snapshot.components[0].components[0].components[1].components.map((a: any) => [a.components[0].content, a.attributes.href]);

    addPage(editor, 'Reports');
    renamePage(editor, page('Author'), 'Writers');
    movePage(editor, page('Writers'), -1);
    for (const version of versions()) {
      expect(labels(version)).toEqual([['Book', '/book'], ['Writers', '/author'], ['Order line', '/orderline'], ['Reports', '/reports']]);
      const id = version.components[0].components[0].components[1].components[3].attributes.id;
      expect(id).not.toBe('go');
      expect(version.css).toContainEqual({ selectors: [`#${id}`], style: { color: 'red' } });
    }
    deletePage(editor, page('Reports'));
    for (const version of versions()) expect(labels(version)).toHaveLength(3);
  });
});

describe('Use on all pages', () => {
  it('replaces the menu of the other pages, marks each page in its own, and adds a footer', () => {
    defaults();
    const nav = parts(page('Book')).find((c) => c.get('tagName') === 'nav')!;
    // Also at a link in it: that is what a user changes, and then it is offered for the whole menu
    const outside = parts(page('Book')).find((c) => c.get('tagName') === 'main')!;
    expect([nav, nav.components().at(0), outside].map(isInPageBand)).toEqual([true, true, false]);
    nav.append(link('Help', 'https://example.org/help'));
    editor.UndoManager.clear();
    useOnAllPages(editor, nav);
    for (const p of pages()) {
      expect(menu(p)).toEqual([...MENU, ['Help', 'https://example.org/help']]);
      expect(p.getMainComponent().components().map((c: Component) => c.getClasses().join())).toEqual(['screen-layout']);
    }
    expect(['Book', 'OrderLine', 'Author'].map((name) => current(page(name)))).toEqual([['Book'], ['Order line'], ['Author']]);
    editor.UndoManager.undo();
    expect(menu(page('Author'))).toEqual(MENU);

    const content = parts(page('Book')).find((c) => c.get('tagName') === 'main')!;
    const [footer] = content.append({ tagName: 'footer', components: text('(c) Shop') });
    useOnAllPages(editor, footer);
    useOnAllPages(editor, footer);
    expect(pages().map((p) => parts(p).filter((c) => c.get('tagName') === 'footer').map((c) => c.parent()!.get('tagName')))).toEqual([['main'], ['main'], ['main']]);
    expect(parts(addPage(editor, 'News')).filter((c) => c.get('tagName') === 'footer').map(textOf)).toEqual(['(c) Shop']);
  });
});

// The second menu replaced the first one on every page.
it('"Use on all pages" keeps a menu at the top and one at the side apart', () => {
  const bar = (tagName: string, name: string) => ({ tagName, classes: [name], components: [{ tagName: 'nav', components: [link('Home', '/home'), link('Shop', '/shop')] }] });
  open([{ id: 'home', name: 'Home', component: [bar('header', 'top'), { tagName: 'nav', classes: ['side'], components: [link('Home', '/home'), link('Shop', '/shop')] }, { tagName: 'section' }] },
    { id: 'shop', name: 'Shop', component: [{ tagName: 'section' }] }]);
  const bands = (name: string) => page(name).getMainComponent().components().map((c: Component) => c.getClasses().join() || c.get('tagName'));
  const [top, side] = page('Home').getMainComponent().components().models;
  useOnAllPages(editor, side);
  expect(bands('Shop')).toEqual(['side', 'section']);
  useOnAllPages(editor, top);
  expect(bands('Shop')).toEqual(['top', 'side', 'section']);
  side.addClass('wide');
  useOnAllPages(editor, side);
  expect(bands('Shop')).toEqual(['top', 'side,wide', 'section']);
});

it('separates pages of a loaded project that share an address; the first keeps it', () => {
  open([{ id: 'page-author-2', name: 'Author', route_path: '/author' }, { id: 'author-17', name: 'Author', route_path: '/author' }, { id: 'x', name: 'author' }]);
  separateSharedRoutes(editor);
  expect(pages().map((p) => route(p))).toEqual(['/author', '/author-2', '/author-3']);
});
