import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { setupPageSystem } from '../../setup/setupPageSystem';
import { markCurrentLinks, webAddress } from '../linkSettings';
import { addPage } from '../pageOperations';

vi.mock('../../../../../shared/services/confirm/globalConfirm', () => ({ globalAlert: vi.fn(), globalConfirm: vi.fn(async () => true), globalPrompt: vi.fn(async () => 'Our shop!') }));
import { globalConfirm } from '../../../../../shared/services/confirm/globalConfirm';

const link = (label: string, attributes: object, extra = {}) => ({ tagName: 'a', type: 'link', attributes, components: [{ type: 'textnode', content: label }], ...extra });

let editor: Editor;
beforeEach(() => {
  document.body.innerHTML = '<div id="gjs-pages-list"></div>';
  editor = grapesjs.init({ headless: true, storageManager: false });
  editor.loadProjectData({ pages: [
    { id: 'home', name: 'Home', component: [
      { tagName: 'nav', components: [link('Home', { href: '/home' }), link('Shop', { href: '/shop' })] },
      link('Site', { href: 'https://example.org' }), link('Assistant', { href: '/x', 'data-navigate-to': 'shop' }, { type: 'text' }), link('New', { href: '#' }),
    ] },
    { id: 'shop', name: 'Shop', component: [link('Back', { href: '/' })] },
  ] } as any);
  setupPageSystem(editor);
});
afterEach(() => { editor.destroy(); document.body.innerHTML = ''; });

const find = (label: string): Component => {
  const walk = (c: Component): Component[] => [c, ...c.components().models.flatMap(walk)];
  return walk(editor.Pages.getSelected()!.getMainComponent()).find((c) => c.get('tagName') === 'a' && c.components().at(0).get('content') === label)!;
};
const select = (label: string) => { const found = find(label); editor.select(found); return found; };
const setting = (c: Component, name: string) => c.getTrait(name)?.getValue();

describe('the settings of a link', () => {
  it('show the page it opens, also for a link of the assistant', () => {
    const shown = ['Shop', 'Site', 'Assistant', 'New'].map((label) => { const c = select(label); return [setting(c, 'goes-to'), setting(c, 'href')]; });
    expect(shown).toEqual([['page:shop', undefined], ['custom', 'https://example.org'], ['page:shop', undefined], ['', undefined]]);
    const options = find('New').getTrait('goes-to').getOptions();
    expect(options.map((option: any) => option.value)).toEqual(['', 'page:home', 'page:shop', 'custom']);
  });

  // The app has no page to show without a record: such a link led to the start page
  it('offers a page that shows one record only on a page of the same class', () => {
    editor.Pages.add({ id: 'book', name: 'Book', record_class: 'Book', component: [link('Edit', { href: '#' })] } as any);
    editor.Pages.add({ id: 'edit', name: 'Edit book', record_class: 'Book' } as any);
    editor.Pages.add({ id: 'author', name: 'Author', record_class: 'Author' } as any);
    const choices = (label: string) => select(label).getTrait('goes-to').getOptions().map((option: any) => option.value);

    expect(choices('New')).toEqual(['', 'page:home', 'page:shop', 'custom']);
    editor.Pages.select('book');
    expect(choices('Edit')).toEqual(['', 'page:home', 'page:shop', 'page:book', 'page:edit', 'custom']);
    // One that was chosen before still says where it goes
    find('Edit').addAttributes({ 'data-navigate-to': 'page:author' });
    editor.select();
    expect(choices('Edit')).toContain('page:author');
  });

  it('point it at a page, or at a web address, without leaving a setting in the project', () => {
    const chosen = select('New');
    chosen.getTrait('goes-to').setValue('page:shop');
    expect(chosen.getAttributes()).toMatchObject({ href: '/shop', 'data-navigate-to': 'page:shop' });
    chosen.getTrait('goes-to').setValue('custom');
    expect([setting(chosen, 'goes-to'), setting(chosen, 'href')]).toEqual(['custom', '']);
    chosen.getTrait('href').setValue('example.com/a');
    expect(chosen.getAttributes().href).toBe('https://example.com/a');
    expect(JSON.stringify(chosen)).not.toMatch(/goes-to|data-navigate-to/);
  });

  it('follow undo', () => {
    const chosen = select('Shop');
    editor.UndoManager.clear();
    chosen.getTrait('goes-to').setValue('page:home');
    editor.UndoManager.undo();
    expect(chosen.getAttributes().href).toBe('/shop');
    expect(setting(chosen, 'goes-to')).toBe('page:shop');
  });

  // The settings are made anew after each undo. That counted as a change, and redo had nothing left to bring back.
  it.each(['Shop', 'Home', 'menu'])('leave redo working with %s selected', (selected) => {
    const texts = () => find('Home').parent()!.components().map((c: Component) => [c.components().at(0).get('content'), c.getAttributes().href]);
    const changes = [
      () => find('Shop').getTrait('goes-to').setValue('page:home'),
      () => { find('Shop').remove(); },
      () => { addPage(editor, 'News'); },
    ];
    const before = texts();
    for (const change of changes) {
      select('Shop');
      if (selected !== 'Shop') editor.select(selected === 'menu' ? find('Home').parent()! : find(selected));
      editor.UndoManager.clear();
      change();
      const after = texts();
      expect(after).not.toEqual(before);
      for (let round = 0; round < 2; round++) {
        editor.runCommand('core:undo');
        expect(texts()).toEqual(before);
        editor.runCommand('core:redo');
        expect(texts()).toEqual(after);
      }
      editor.runCommand('core:undo');
    }
  });

  it('open it in the same or in a new tab', () => {
    const chosen = select('Site');
    chosen.getTrait('opens-in').setValue('_blank');
    expect(chosen.getAttributes().target).toBe('_blank');
    chosen.getTrait('opens-in').setValue('');
    expect(chosen.getAttributes()).not.toHaveProperty('target');
  });

  it('complete an address as a person types it', () => {
    expect(['example.com', 'me@example.com', 'mailto:a@b.c', 'tel:12', '#top', '/files/a.pdf', 'javascript:alert(1)', ' '].map(webAddress)).toEqual([
      'https://example.com', 'mailto:me@example.com', 'mailto:a@b.c', 'tel:12', '#top', '/files/a.pdf', 'https://javascript:alert(1)', '']);
  });
});

it('offers to use a menu on all pages, once, and does it', () => {
  const nav = find('Home').parent()!;
  editor.select(nav);
  editor.select(find('New'));
  editor.select(nav);
  const offers = nav.getTraits().filter((trait) => trait.getName() === 'use-on-all-pages');
  expect(offers.map((trait) => trait.get('text' as any))).toEqual(['Use on all pages']);
  offers[0].runCommand();
  expect(editor.Pages.get('shop')!.getMainComponent().components().map((c: Component) => c.get('tagName'))).toEqual(['nav', 'a']);
});

it('marks the menu link of the open page in the canvas only', () => {
  const elements = new Map(['Home', 'Shop', 'Site'].map((label) => [label, document.createElement('a')]));
  elements.forEach((el, label) => { find(label).getEl = () => el; });
  markCurrentLinks(editor);
  expect([...elements.values()].map((el) => el.getAttribute('aria-current'))).toEqual(['page', null, null]);
  expect(JSON.stringify(editor.getProjectData())).not.toContain('aria-current');
});

describe('the pages list', () => {
  const rows = async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return [...document.querySelectorAll('.gjs-page-item')];
  };
  const press = async (row: number, action: string) => (((await rows())[row].querySelector(`.${action}-btn`)) as HTMLElement).click();
  beforeEach(() => { editor.trigger('page:update'); });

  it('names what can be done with each page', async () => {
    const [home, shop] = await rows();
    expect(home.textContent).toContain('Start page');
    const actions = (row: Element) => [...row.querySelectorAll('.gjs-page-actions button')].map((b) => b.textContent);
    expect(actions(home)).toEqual(['Move down', 'Rename page', 'Change address', 'Duplicate page', 'Enable read aloud', 'Delete page']);
    expect(actions(shop).slice(0, 2)).toEqual(['Set as start page', 'Move up']);
  });

  it('sets the start page', async () => {
    await press(1, 'start-page');
    expect((await rows()).map((row) => row.querySelector('.gjs-page-start') !== null)).toEqual([false, true]);
    expect(editor.Pages.getAll().map((p) => p.get('is_main_page' as any))).toEqual([false, true]);
  });

  it('says which links a deleted page leaves without a target', async () => {
    await press(1, 'delete-page');
    await vi.waitFor(() => expect(editor.Pages.getAll()).toHaveLength(1));
    expect(vi.mocked(globalConfirm).mock.calls[0][0].description).toContain('“Assistant” on Home');
    expect(find('Shop')).toBeUndefined();
  });

  it('cleans an address and says so', async () => {
    await press(1, 'route-page');
    expect((await rows())[1].querySelector('.gjs-page-route')!.textContent).toBe('/our-shop');
    expect(find('Shop').getAttributes().href).toBe('/our-shop');
  });
});
