/** The frame around the canvas: palette, side panels, page bin, preview and the style defaults of the widgets. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';
import gjsStyleBg from 'grapesjs-style-bg';
import i18n from '@/main/shared/i18n';
import { globalConfirm } from '../../../../shared/services/confirm/globalConfirm';
import { setupDataBindingTraits } from '../GraphicalUIEditor';
import { registerAgentComponent } from '../component-registrars/registerAgentComponent';
import * as diagramHelpers from '../diagram-helpers';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { hasContent } from '../screenAdditions';
import { registerLayoutComponents } from '../component-registrars/registerLayoutComponents';
import { setupLayoutBlocks } from '../setup/setupLayoutBlocks';
import { setupInputBlocks } from '../setup/setupInputBlocks';
import { addBlockToPage, arrangePalette } from '../setup/setupPalette';
import { setupAutoOpenSettings, setupBackgroundColor, setupColorFields, setupDialogs, setupEmptyPage, nameBackgroundKinds, panelNames, styleSectors } from '../setup/setupPanels';
import { pageBehind, setupPreview } from '../setup/setupPreview';
import { setupButtonText } from '../setup/setupButtonText';

vi.mock('../../../../shared/services/confirm/globalConfirm', () => ({ globalConfirm: vi.fn(), globalAlert: vi.fn() }));

let editor: Editor;

beforeEach(() => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  editor = grapesjs.init({
    container,
    headless: true,
    storageManager: false,
    selectorManager: { componentFirst: true },
    styleManager: { sectors: styleSectors() as any },
  });
});

afterEach(() => {
  editor.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

/** Undo takes back what happened since the last pause. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
const add = (content: any) => editor.getWrapper()!.append(content)[0];

it('names the groups of the Style panel in its own words, not in those of GrapesJS', () => {
  panelNames(editor);
  const names = editor.StyleManager.getSectors().map((sector: any) => sector.getName());
  expect(names).toEqual(styleSectors().map(({ name }) => name));
  expect(names[0]).toBe('Text');
});

it('names an opened background, its buttons and its labels in the language of the editor', async () => {
  await i18n.changeLanguage('de');
  const german = grapesjs.init({
    container: document.createElement('div'),
    headless: true,
    storageManager: false,
    i18n: { locale: 'de', detectLocale: false },
    plugins: [panelNames, (ed) => gjsStyleBg(ed, { propExtender: nameBackgroundKinds })],
    styleManager: { sectors: styleSectors() as any },
  });
  const background = german.StyleManager.getProperty('decorations', 'background') as any;
  const names = ['Bild', 'Farbe', 'Verlauf'];
  expect(background.getProperty('__background-type').getOptions().map(({ title }: any) => title)).toEqual(names);
  ['image', 'color', 'grad'].forEach((kind) => background.addLayer({ '__background-type': kind }));
  expect(background.getLayers().map((layer: any) => layer.getLabel()).sort()).toEqual(names);
  expect(background.getProperty('background-image-color').getLabel()).toBe('Farbe');
  german.destroy();
  await i18n.changeLanguage('en');
});

describe('button', () => {
  beforeEach(() => registerButtonComponent(editor));

  it('has a plain background that the Style panel can replace', () => {
    const style = add({ type: 'action-button' }).getStyle();
    expect(style['background-color']).toMatch(/^var\(--ds-primary/);
    expect(JSON.stringify(style)).not.toContain('gradient');
  });

  it('keeps a colour set by hand when its label changes', () => {
    const button = add({ type: 'action-button' });
    button.addStyle({ 'background-color': '#ff0000', color: '#000000' });
    button.set('button-label', 'Save');
    expect(button.getStyle()).toMatchObject({ 'background-color': '#ff0000', color: '#000000' });
  });

  it('takes the colours of a style chosen in the settings, over an older gradient too', () => {
    const button = add({ type: 'action-button' });
    button.addStyle({ background: 'linear-gradient(90deg, #2563eb 0%, #1e40af 100%)' });
    button.set('button-style', 'danger');
    expect(button.getStyle()).toMatchObject({ 'background-color': '#dc2626' });
    expect(button.getStyle().background).toBeUndefined();
  });
});

describe('card and containers', () => {
  it('keep their own look when a setting changes', () => {
    registerLayoutComponents(editor);
    const card = add({ type: 'card-component' });
    card.addStyle({ 'background-color': '#ffeeaa' });
    const header = card.components().at(0);
    header.addStyle({ color: '#aa0000' });
    card.set('card-elevation', 'high');
    card.set('card-padding', '30px');
    expect(card.getStyle()['background-color']).toBe('#ffeeaa');
    expect(header.getStyle()).toMatchObject({ color: '#aa0000', padding: '30px' });
  });

  it('are in the Blocks panel once', () => {
    setupLayoutBlocks(editor);
    registerLayoutComponents(editor);
    expect(editor.Blocks.getAll().filter((block: any) => block.getLabel() === 'Card')).toHaveLength(1);
  });
});

describe('Style panel', () => {
  it('changes only the selected element of a class', () => {
    editor.setComponents('<div class="ds-card" id="one">1</div><div class="ds-card" id="two">2</div>');
    editor.Css.addRules('.ds-card { color: #111111; }');
    editor.StyleManager.select(editor.getWrapper()!.components().at(0) as any);
    editor.StyleManager.getProperty('typography', 'color')!.upValue('#ff0000');
    expect(editor.getWrapper()!.components().at(0).getStyle().color).toBe('#ff0000');
    expect(editor.Css.getRule('.ds-card')!.getStyle().color).toBe('#111111');
  });

  it('shows a picked background colour on an element that had a gradient', () => {
    setupBackgroundColor(editor);
    const button = add({ tagName: 'div', style: { 'background-image': 'linear-gradient(90deg, #2563eb 0%, #1e40af 100%)', padding: '4px' } });
    editor.StyleManager.select(button as any);
    editor.StyleManager.getProperty('decorations', 'background-color')!.upValue('#00ff00');
    expect(button.getStyle()['background-color']).toBe('#00ff00');
    expect(button.getStyle()['background-image']).toBeUndefined();
    expect(button.getStyle().padding).toBe('4px');
  });

  // Live: the purple menu of an older project stayed purple, because its gradient is in the rule of a class.
  it('shows it over the gradient of a class too, and clearing the colour brings that back', () => {
    setupBackgroundColor(editor);
    editor.setComponents('<nav class="screen-nav"></nav>');
    editor.Css.addRules('.screen-nav { background-image: linear-gradient(135deg, #4b3c82 0%, #5a3d91 100%); }');
    const menu = editor.getWrapper()!.components().at(0);
    editor.StyleManager.select(menu as any);
    const color = editor.StyleManager.getProperty('decorations', 'background-color')!;
    color.upValue('#00aa00');
    expect(menu.getStyle()).toEqual({ 'background-color': '#00aa00', 'background-image': 'none' });
    color.clear();
    expect(menu.getStyle()).toEqual({});
  });

  // Live: opening the picker on a themed colour and leaving it made the element black.
  describe('a colour of the theme', () => {
    const field = () => {
      setupColorFields(editor);
      editor.Css.addRules(':root { --ds-primary: #1f6b47; }');
      const button = add({ tagName: 'div', style: { color: 'var(--ds-primary, #2563eb)' } });
      editor.StyleManager.select(button as any);
      const property = editor.StyleManager.getProperty('typography', 'color')!;
      const { view: View } = editor.StyleManager.getType('color') as any;
      const view = new View({ model: property, config: { ...editor.StyleManager.getConfig(), em: editor.getModel() } });
      view.render();
      return { button, view, input: view.el.querySelector('input') as HTMLInputElement };
    };

    it('is shown as the colour it is now', () => {
      const { view, input } = field();
      view.setValue('var(--ds-primary, #2563eb)');
      expect(input.value).toBe('#1f6b47');
    });

    it('stays when nothing was picked, and gives way to a picked colour', () => {
      const { button, view } = field();
      view.__handleChange('#1f6b47', false);
      expect(button.getStyle().color).toBe('var(--ds-primary, #2563eb)');
      view.__handleChange('#cc3300', true);
      view.__handleChange('var(--ds-primary, #2563eb)', true);
      view.__handleChange('#1f6b47', false);
      expect(button.getStyle().color).toBe('var(--ds-primary, #2563eb)');
      view.__handleChange('#cc3300', true);
      view.__handleChange('#cc3300', false);
      expect(button.getStyle().color).toBe('#cc3300');
    });

    it('is not made black by looking at the picker of an element without a colour', () => {
      const { button, view, input } = field();
      button.setStyle({});
      view.model.clear();
      view.setValue('');
      view.__handleChange('#000000', false);
      expect(button.getStyle()).toEqual({});
      input.value = 'black';
      view.__handleChange('#000000', false);
      expect(button.getStyle().color).toBe('#000000');
      input.value = '';
      view.__handleChange('', false);
      expect(button.getStyle()).toEqual({});
    });
  });
});

describe('side panels', () => {
  const open = (id: string) => {
    editor.Panels.getPanel('views')!.buttons.forEach((button: any) => button.set('active', button.id === id));
    editor.select(add('<p>Hello</p>'));
    vi.runAllTimers();
    return editor.Panels.getPanel('views')!.buttons.filter((button: any) => button.get('active')).map((button: any) => button.id);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    editor.Panels.getPanels().reset([
      { id: 'views', buttons: ['open-sm', 'open-tm', 'open-layers', 'open-blocks', 'open-pages-tab', 'open-theme'].map((id) => ({ id })) } as any,
    ]);
    setupAutoOpenSettings(editor);
  });
  afterEach(() => vi.useRealTimers());

  it.each(['open-sm', 'open-layers'])('%s stays open when another element is selected', (id) => {
    expect(open(id)).toEqual([id]);
  });

  it.each(['open-blocks', 'open-pages-tab', 'open-theme'])('%s gives way to the settings', (id) => {
    expect(open(id)).toContain('open-tm');
  });
});

describe('page bin', () => {
  beforeEach(() => {
    setupEmptyPage(editor);
    editor.setComponents('<h1 class="title">Hello</h1>');
    editor.Css.addRules('.title { color: #123456; } .on-another-page { color: #654321; }');
  });

  it('empties the open page and leaves every style, after a question that names the page', async () => {
    editor.Pages.getSelected()!.setName('Orders');
    await pause();
    vi.mocked(globalConfirm).mockResolvedValue(true);
    await editor.runCommand('canvas-clear');
    expect(vi.mocked(globalConfirm).mock.calls[0][0].title).toContain('Orders');
    expect(editor.getWrapper()!.components()).toHaveLength(0);
    expect(editor.getCss({ keepUnusedStyles: true })).toContain('#654321');
    await pause();
    editor.UndoManager.undo();
    expect(editor.getHtml()).toContain('Hello');
  });

  it('does nothing when the question is answered with no', async () => {
    vi.mocked(globalConfirm).mockResolvedValue(false);
    await editor.runCommand('canvas-clear');
    expect(editor.getWrapper()!.components()).toHaveLength(1);
  });
});

it('sees whether generating pages would throw work away', () => {
  expect(editor.Pages.getAll().some(hasContent)).toBe(false);
  editor.Pages.add({ id: 'two', component: '<p>Hello</p>' });
  expect(editor.Pages.getAll().some(hasContent)).toBe(true);
});

describe('Blocks panel', () => {
  beforeEach(() => {
    setupLayoutBlocks(editor);
    setupInputBlocks(editor);
    registerButtonComponent(editor);
    editor.Blocks.add('link', { label: 'Link', content: { type: 'link', content: 'Link', style: { color: '#d983a6' } } });
    editor.Blocks.add('made-elsewhere', { label: 'Made elsewhere', category: 'Charts', content: '<b>x</b>' });
    arrangePalette(editor);
  });

  it('groups every block under a translated name, with only the first group open', () => {
    const groups = Object.fromEntries(editor.Blocks.getAll().map((block: any) => [block.get('category').id, block.get('category').open]) as [string, boolean][]);
    expect(groups).toEqual({ basic: true, layout: false, charts: false, fields: false, templates: false });
    expect(editor.Blocks.get('gui-input-text').getLabel()).toBe('Text field');
    expect(editor.Blocks.get('made-elsewhere').getCategoryLabel()).toBe('Charts and numbers');
  });

  it('adds a link in the colour of the theme', () => {
    addBlockToPage(editor.Blocks.get('link'), editor);
    expect(editor.getSelected()!.getStyle().color).toBe('var(--ds-primary, #2563eb)');
  });

  it('offers no two blocks with the same name', () => {
    const labels = editor.Blocks.getAll().map((block: any) => block.getLabel());
    expect(labels).toEqual([...new Set(labels)]);
  });

  it('adds a clicked block after the selected element', () => {
    editor.setComponents('<p id="a">A</p><p id="b">B</p>');
    editor.select(editor.getWrapper()!.components().at(0));
    addBlockToPage(editor.Blocks.get('divider'), editor);
    expect(editor.getWrapper()!.components().map((c: any) => c.get('tagName'))).toEqual(['p', 'hr', 'p']);
    expect(editor.getSelected()!.get('tagName')).toBe('hr');
  });

  // Live: Card, Card, Image put the second card into the first and the picture into the second.
  it('adds blocks clicked one after the other below each other, and into one the user selected', () => {
    const click = (id: string) => addBlockToPage(editor.Blocks.get(id), editor);
    click('card');
    click('card');
    click('divider');
    const page = editor.getWrapper()!.components();
    expect(page.map((c: any) => c.get('tagName') === 'hr' || c.getClasses().includes('ds-card'))).toEqual([true, true, true]);
    editor.select(page.at(2));
    editor.select(page.at(1));
    click('divider');
    expect(page.at(1).components().last().get('tagName')).toBe('hr');
  });

  it('adds a field clicked after a new form into the form', async () => {
    for (const id of ['gui-form', 'gui-input-text', 'gui-input-number']) {
      addBlockToPage(editor.Blocks.get(id), editor);
      await pause();
    }
    const page = editor.getWrapper()!.components();
    expect(page).toHaveLength(1);
    expect(page.at(0).components().map((c: any) => c.get('type') || c.get('tagName'))).toEqual(['gui-input-text', 'gui-input-number', 'button']);
  });

  it('adds a block that is made from the class diagram', () => {
    addBlockToPage(editor.Blocks.get('kpi-row'), editor);
    expect(editor.getHtml()).toContain('ds-grid-3');
  });

  it('adds it to the content of a default screen when nothing is selected', () => {
    editor.setComponents('<div class="screen-layout"><nav></nav><main class="screen-content"><h1>Books</h1></main></div>');
    addBlockToPage(editor.Blocks.get('divider'), editor);
    expect(editor.getHtml()).toMatch(/<\/h1><hr[^>]*\/?><\/main>/);
  });

  // Live: a new chart stayed below the edge. A default screen scrolls its content, and GrapesJS moves only the window
  // unless the scroll is smooth.
  it('scrolls to it on a page that scrolls its content', () => {
    const select = vi.spyOn(editor, 'select');
    addBlockToPage(editor.Blocks.get('divider'), editor);
    expect(select).toHaveBeenCalledWith(expect.anything(), { scroll: expect.objectContaining({ behavior: 'smooth', force: true }) });
  });
});

it('preview follows the links and buttons that open a page', () => {
  registerButtonComponent(editor);
  editor.Pages.add({ id: 'author', name: 'Author' });
  editor.setComponents('<a id="menu" href="/author"><span id="word">Author</span></a><a id="out" href="https://example.org">Out</a>');
  const at = (id: string, parent?: Element) => {
    const el = document.createElement('div');
    el.id = id;
    parent?.appendChild(el);
    return el;
  };
  expect(pageBehind(editor, at('word', at('menu')))?.getId()).toBe('author');
  expect(pageBehind(editor, at('out'))).toBeUndefined();
  expect(pageBehind(editor, at('nothing'))).toBeUndefined();
});

it('preview keeps following links after the first one', () => {
  editor.Pages.add({ id: 'orders', name: 'Orders' });
  editor.Pages.add({ id: 'items', name: 'Items' });
  const [home, orders, items] = editor.Pages.getAll();
  home.getMainComponent().append({ tagName: 'a', type: 'link', attributes: { id: 'go', href: '/orders' } });
  orders.getMainComponent().append({ tagName: 'a', type: 'link', attributes: { id: 'on', href: '/items' } });
  const canvasOf = (id: string) => {
    const canvas = document.implementation.createHTMLDocument();
    canvas.body.innerHTML = `<a id="${id}" href="#">x</a>`;
    return canvas;
  };
  const [first, second] = [canvasOf('go'), canvasOf('on')];
  // GrapesJS says that the canvas of the new page is loaded while its document is still the one of the old page
  let shown = first;
  vi.spyOn(editor.Canvas, 'getDocument').mockImplementation(() => shown);
  vi.spyOn(editor.Commands, 'isActive').mockReturnValue(true);
  editor.on('page:select:before', () => {
    editor.trigger('canvas:frame:load:body');
    shown = second;
  });
  setupPreview(editor);

  editor.trigger('command:run:preview');
  first.getElementById('go')!.click();
  expect(editor.Pages.getSelected()).toBe(orders);
  second.getElementById('on')!.click();
  expect(editor.Pages.getSelected()).toBe(items);
});

it('preview follows a form from its button and a table from a row, as the app does', () => {
  editor.Pages.add({ id: 'orders', name: 'Orders' });
  editor.setComponents([
    { tagName: 'form', attributes: { id: 'form', 'data-success-screen': 'page:orders' } },
    { tagName: 'section', attributes: { id: 'table', 'row-screen': 'page:orders' } },
  ]);
  document.body.insertAdjacentHTML('beforeend', `
    <form id="form"><input class="field"><button class="save">Save</button></form>
    <section id="table"><input class="search"><table><thead><tr><th class="head"></th></tr></thead><tbody><tr><td class="cell"></td></tr></tbody></table></section>`);
  const opened = (part: string) => pageBehind(editor, document.querySelector(`.${part}`)!)?.getId();
  expect(['field', 'save', 'search', 'head', 'cell'].map(opened)).toEqual([undefined, 'orders', undefined, undefined, 'orders']);
});

it('the text of a plain button can be changed in its settings', () => {
  setupButtonText(editor);
  const button = add({ tagName: 'button', components: [{ type: 'textnode', content: 'Choose Ridge' }] });
  editor.select(button);
  const trait = button.getTrait('button-text')!;
  expect(trait.getValue()).toBe('Choose Ridge');
  trait.setValue('Book now');
  expect(button.getInnerHTML()).toBe('Book now');
  // Not the HTML code of the text, which the next change would store
  trait.setValue('Save & close <now>');
  expect(trait.getValue()).toBe('Save & close <now>');
});

// Removing a field while the panel is open makes GrapesJS drop it from the panel.
it('the data fields stay in the panel when a class is picked', () => {
  vi.spyOn(diagramHelpers, 'getClassMetadata').mockReturnValue({ attributes: [{ name: 'title' }, { name: 'pages' }] } as any);
  setupDataBindingTraits(editor);
  const list = add({ tagName: 'ul' });
  editor.select(list);
  const field = list.getTrait('label-field')!;
  list.set('data-source', 'book');
  expect(list.getTrait('label-field')).toBe(field);
  expect(field.get('options')!.map((option: any) => option.value)).toEqual(['', 'title', 'pages']);
});

describe('agent widget', () => {
  const agents = (...names: string[]) =>
    vi.spyOn(diagramHelpers, 'getAgentOptions').mockReturnValue(names.map((name) => ({ value: name, label: name })));

  it('starts with the first agent, and keeps the name of a lost one unless only one agent can be meant', () => {
    agents('Greeter', 'Planner');
    registerAgentComponent(editor);
    expect(add({ type: 'agent-component' }).getAttributes()['agent-name']).toBe('Greeter');
    expect(add({ type: 'agent-component', attributes: { 'agent-name': 'Planner' } }).getAttributes()['agent-name']).toBe('Planner');
    const lost = () => add({ type: 'agent-component', attributes: { 'agent-name': 'Deleted' } }).getAttributes()['agent-name'];
    expect(lost()).toBe('Deleted');
    agents('Greeter');
    expect(lost()).toBe('Greeter');
    agents();
    expect(lost()).toBe('Deleted');
  });

  it('says so when the project has no agent', () => {
    agents();
    registerAgentComponent(editor);
    const options = add({ type: 'agent-component' }).getTrait('agent-name')!.get('options')!;
    expect(options.map((option: any) => option.label)).toEqual([expect.stringContaining('No agent')]);
  });
});

it('Esc closes the picture and code dialogs of GrapesJS', () => {
  setupDialogs(editor);
  editor.Modal.open({ title: 'Pictures', content: 'x' });
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(editor.Modal.isOpen()).toBe(false);
});
