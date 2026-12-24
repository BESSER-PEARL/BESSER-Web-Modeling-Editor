import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';
import { menusToFold, setupMenuButtons } from '../menuButton';
import { liveContent } from '../pageLinks';

// On a phone the menu of an app with ten pages filled the top third of every page. The cases are those of
// test_menu_button.py in BESSER: canvas and app fold the same menus at the same place.

const link = (id: string, ...classes: string[]) => ({ tagName: 'a', type: 'link', classes, attributes: { id, href: `/${id}` } });
const box = (tagName: string, id: string, components: object[], classes: string[] = []) => ({ tagName, classes, attributes: { id }, components });
const LINKS = [link('one'), link('two'), link('three')];
const ITEMS = LINKS.map((entry) => box('li', `item-${entry.attributes.id}`, [entry]));
const TITLE = { tagName: 'h2', type: 'text', attributes: { id: 'title' }, components: [{ type: 'textnode', content: 'Shop' }] };

let editor: Editor;

beforeEach(() => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  editor = grapesjs.init({ container, headless: true, storageManager: false });
});

afterEach(() => {
  editor.destroy();
  document.body.innerHTML = '';
});

describe('the menu button of a phone', () => {
  it.each<[string, object, string[]]>([
    ['a panel with a title', box('nav', 'nav', [TITLE, box('div', 'links', LINKS)]), ['links']],
    ['a bar of links', box('nav', 'nav', [link('home', 'ds-brand'), ...LINKS]), ['one']],
    ['a list in a box', box('nav', 'nav', [box('div', 'box', [TITLE, box('ul', 'list', ITEMS)])]), ['list']],
    ['links and a button at the right', box('nav', 'nav', [TITLE, box('div', 'right', [box('ul', 'list', ITEMS), link('start', 'ds-btn')])]), ['right']],
    ['a menu by its class', box('div', 'bar', [TITLE, box('div', 'links', LINKS)], ['assistant-nav-header']), ['links']],
    ['a menu in a page header', box('header', 'header', [box('div', 'row', [TITLE, box('nav', 'nav', LINKS)])]), ['nav']],
    ['a menu before the page title', box('header', 'header', [box('nav', 'nav', LINKS), TITLE]), ['one']],
    ['a boxed menu before the page title', box('header', 'header', [box('div', 'row', [box('nav', 'nav', LINKS)]), TITLE]), ['nav']],
    ['a menu between a name and the page title', box('header', 'header', [box('p', 'name', []), box('nav', 'nav', [box('ul', 'list', ITEMS)]), TITLE]), ['list']],
    ['a menu that begins with a name', box('header', 'header', [box('nav', 'nav', [box('strong', 'name', []), ...LINKS]), TITLE]), ['one']],
    ['a menu between a name and a button', box('header', 'header', [TITLE, box('nav', 'nav', LINKS), box('div', 'right', [{ tagName: 'button', type: 'button', attributes: { id: 'start' } }])]), ['nav']],
    // The text went behind the button with its link: <header><nav>..</nav><p>WELCOME to Acme, <a>read more</a></p></header>
    ['a menu before a text that holds a link', box('header', 'header', [box('nav', 'nav', LINKS), box('p', 'welcome', [{ type: 'textnode', content: 'WELCOME to Acme, ' }, link('more')])]), ['one']],
    ['a menu before a box of links with blanks between them', box('header', 'header', [box('nav', 'nav', LINKS), box('div', 'right', [{ type: 'textnode', content: ' ' }, link('start', 'ds-btn')])]), ['nav']],
    ['a menu in a box with a text of its own', box('header', 'header', [box('div', 'row', [box('nav', 'nav', LINKS), { type: 'textnode', content: 'Welcome' }])]), ['one']],
    ['a menu that begins with a loose name', box('header', 'header', [box('nav', 'nav', [{ type: 'textnode', content: 'Shop' }, ...LINKS])]), ['one']],
    ['two links', box('nav', 'nav', [TITLE, box('div', 'links', LINKS.slice(0, 2))]), []],
    ['links in the content', box('main', 'main', [box('nav', 'nav', LINKS)]), []],
    ['links in a footer', box('div', 'end', [box('nav', 'nav', LINKS)], ['ds-footer']), []],
    ['a menu that folds itself', box('details', 'fold', [box('nav', 'nav', LINKS)]), []],
  ])('stands before the links of %s', (_name, menu, first) => {
    editor.setComponents([menu] as never);
    expect(menusToFold(liveContent(editor.Pages.getSelected()!).root).map(({ raw }) => raw.getId())).toEqual(first);
  });

  it('is on the canvas, not in the project', async () => {
    editor.setComponents([box('nav', 'nav', [TITLE, box('div', 'links', LINKS)])] as never);
    const nav = editor.getWrapper()!.components().at(0) as any;
    // Headless, GrapesJS draws nothing: these are the elements of its views
    const draw = (component: any): HTMLElement => {
      const element = document.createElement(component.get('tagName') || 'span');
      component.getEl = () => element;
      element.append(...component.components().models.map(draw));
      return element;
    };
    document.body.append(draw(nav));
    editor.Canvas.getDocument = () => document;
    setupMenuButtons(editor);
    editor.trigger('component:mount');
    await new Promise((resolve) => setTimeout(resolve, 80));

    const [, button, links] = nav.getEl().children;
    expect([button.getAttribute('aria-label'), button.getAttribute('aria-expanded'), links]).toEqual(['Menu', 'false', nav.components().at(1).getEl()]);
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(editor.getHtml()).not.toContain('button');

    nav.components().at(1).remove();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(document.querySelector('.bsr-menu-button')).toBeNull();
  });

  it('are not placed in an editor that was closed meanwhile', () => {
    vi.useFakeTimers();
    const closed = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
    setupMenuButtons(closed);
    closed.destroy();
    closed.trigger('component:remove'); // the screens go after the editor
    expect(() => vi.runOnlyPendingTimers()).not.toThrow();
    vi.useRealTimers();
  });
});
