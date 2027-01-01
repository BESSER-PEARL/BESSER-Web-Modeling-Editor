/** The Theme panel changes one `:root` rule; every page, the default screens and older projects follow it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';
import { DS_BASELINE_CSS } from '../designSystem';
import { DEFAULT_SCREENS_CSS } from '../defaultScreens';
import { registerAgentComponent } from '../component-registrars/registerAgentComponent';
import { registerLayoutComponents } from '../component-registrars/registerLayoutComponents';
import libraryTemplate from '@/main/templates/pattern/project/library_full_stack.json';
import formerStyles from './former_project_styles.json';
import {
  DEFAULT_TOKENS, THEME_PRESETS, applyTheme, contrast, matchDarkTheme, readTheme, resolveTheme, shownTheme, tokensForBackground, tokensForPrimary,
} from '../theme/theme';

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = '';
});

const editorWith = (css: string): Editor => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  editor = grapesjs.init({ container, headless: true, storageManager: false });
  editor.Css.addRules(css);
  return editor;
};

const styleOf = (ed: Editor, selector: string): Record<string, unknown> =>
  ed.Css.getAll().find((rule: any) => rule.selectorsToString() === selector && !rule.get('mediaText'))!.getStyle();

const NAV = {
  'background-color': 'var(--ds-nav, var(--ds-primary, #4b3c82))', color: 'var(--ds-on-nav, var(--ds-on-primary, #ffffff))',
};

describe('theme', () => {
  it('starts from the same values as the generated stylesheet', () => {
    expect(readTheme(editorWith(DS_BASELINE_CSS))).toEqual(DEFAULT_TOKENS);
    expect(styleOf(editor!, ':root')).toMatchObject(DEFAULT_TOKENS);
  });

  it('keeps every colour of the design system in :root', () => {
    const others = DS_BASELINE_CSS.split('\n').filter((line) => line.startsWith('.ds-') && /#(?!ffffff)[0-9a-f]{6}/i.test(line));
    expect(others).toEqual([]);
  });

  it('the default screens read the theme', () => {
    const ed = editorWith(DEFAULT_SCREENS_CSS);
    expect(styleOf(ed, '.screen-nav')['background-color']).toMatch(/^var\(--ds-nav, var\(--ds-primary,/);
    expect(styleOf(ed, '.screen-content')['background-color']).toMatch(/^var\(--ds-background,/);
    expect(DEFAULT_SCREENS_CSS).not.toContain('gradient');
  });

  it('writes the chosen values to :root, and one undo takes them back', async () => {
    const ed = editorWith(DS_BASELINE_CSS);
    ed.UndoManager.clear();
    applyTheme(ed, THEME_PRESETS[1].tokens);
    expect(readTheme(ed)).toEqual(THEME_PRESETS[1].tokens);
    await new Promise((resolve) => setTimeout(resolve, 0));
    ed.UndoManager.undo();
    expect(readTheme(ed)).toEqual(DEFAULT_TOKENS);
  });

  it('creates the rule in a project without one', () => {
    const ed = editorWith('.box { color: red; }');
    applyTheme(ed, { '--ds-primary': '#112233' });
    expect(readTheme(ed)).toEqual({ ...DEFAULT_TOKENS, '--ds-primary': '#112233' });
  });
});

it('reaches a page that was built from blocks', () => {
  const ed = editorWith('.box { padding: 4px; }');
  applyTheme(ed, THEME_PRESETS[4].tokens);
  applyTheme(ed, THEME_PRESETS[0].tokens);
  expect(ed.Css.getAll().filter((rule: any) => rule.selectorsToString() === 'body')).toHaveLength(1);
  expect(styleOf(ed, 'body')).toMatchObject({ 'background-color': 'var(--ds-background)', color: 'var(--ds-text)' });
  expect(ed.getCss({ keepUnusedStyles: true })).toMatch(/h1, ?h2, ?h3 ?\{font-family:var\(--ds-font-heading\)/);
});

it('reaches such a page again after an undo', async () => {
  const ed = editorWith(DS_BASELINE_CSS);
  ed.UndoManager.clear();
  applyTheme(ed, THEME_PRESETS[4].tokens);
  await new Promise((resolve) => setTimeout(resolve, 0));
  ed.UndoManager.undo();
  await new Promise((resolve) => setTimeout(resolve, 0));
  applyTheme(ed, THEME_PRESETS[2].tokens);
  expect(styleOf(ed, 'body')).toMatchObject({ 'background-color': 'var(--ds-background)' });
  expect(ed.getCss({ keepUnusedStyles: true })).toContain('body{');
});

// The Night theme painted the whole side menu bright blue, and table heads nearly white.
describe('a dark theme', () => {
  const [blue, , , , night] = THEME_PRESETS.map(({ tokens }) => tokens);
  const look = (ed: Editor, selector: string, property: string) => resolveTheme(ed, String(styleOf(ed, selector)[property]));
  const head = (ed: Editor) => resolveTheme(ed, 'var(--ds-table-head, var(--ds-text, #1e293b))');

  it('has a dark menu with the main colour as accent, and dark table heads', () => {
    const ed = editorWith(DS_BASELINE_CSS + DEFAULT_SCREENS_CSS);
    applyTheme(ed, night);
    expect(look(ed, '.screen-nav', 'background-color')).toBe(night['--ds-surface']);
    expect([look(ed, '.screen-nav', 'color'), look(ed, '.screen-link', 'color')]).toEqual([night['--ds-text'], night['--ds-text']]);
    expect(look(ed, '.screen-link-current', 'color')).toBe(night['--ds-primary']);
    expect(head(ed)).toBe(`color-mix(in srgb, ${night['--ds-text']} 10%, ${night['--ds-surface']})`);
  });

  it('leaves nothing behind when a light one follows', () => {
    const ed = editorWith(DS_BASELINE_CSS + DEFAULT_SCREENS_CSS);
    const before = styleOf(ed, ':root');
    applyTheme(ed, night);
    applyTheme(ed, blue);
    expect(styleOf(ed, ':root')).toEqual(before);
    expect(look(ed, '.screen-nav', 'background-color')).toBe(blue['--ds-primary']);
    expect(look(ed, '.screen-link-current', 'color')).toBe('#ffffff');
    expect(head(ed)).toBe(blue['--ds-text']);
  });

  it('reaches a project saved with it, once: opening it again changes nothing', () => {
    const ed = editorWith(`:root { ${Object.entries(night).map(([name, value]) => `${name}: ${value};`).join(' ')} }
      .screen-nav { background-color: var(--ds-primary, #4b3c82); color: var(--ds-on-primary, #ffffff); }
      .screen-link { color: var(--ds-on-primary, #ffffff); }
      .screen-link-current { background-color: color-mix(in srgb, currentColor 20%, transparent); }`);
    matchDarkTheme(ed);
    expect(look(ed, '.screen-nav', 'background-color')).toBe(night['--ds-surface']);
    expect(look(ed, '.screen-link-current', 'color')).toBe(night['--ds-primary']);
    const saved = JSON.stringify(ed.Css.getAll());
    matchDarkTheme(ed);
    expect(JSON.stringify(ed.Css.getAll())).toBe(saved);
  });

  it('keeps the menu colour someone chose', () => {
    const ed = editorWith(DS_BASELINE_CSS + '.screen-nav { background-color: #14532d; color: #ffffff; }');
    applyTheme(ed, night);
    expect(styleOf(ed, '.screen-nav')['background-color']).toBe('#14532d');
    expect(contrast('#14532d', look(ed, '.screen-nav', 'color'))).toBeGreaterThan(4.5);
  });

  it('marks the open page with the text colour when the main colour is too dark for the menu', () => {
    const ed = editorWith(DS_BASELINE_CSS + DEFAULT_SCREENS_CSS);
    applyTheme(ed, { ...night, ...tokensForPrimary('#1e3a8a') });
    expect(look(ed, '.screen-link-current', 'color')).toBe(night['--ds-text']);
  });
});

describe('projects saved with literal colours', () => {
  const OLD = `
    :root { --ds-primary: #2563eb; --ds-text: #0f172a; --ds-surface: #ffffff; --ds-background: #f8fafc; --ds-border: #e2e8f0; }
    .ds-card { background-color: #ffffff; border: 1px solid #e2e8f0; color: #0f172a; }
    .ds-btn-primary { background: #2563eb; border-color: #2563eb; color: #ffffff; }
    .promo { background-color: #ffcc00; }
    #hero { background-color: #2563eb; }
    .screen-nav { background: linear-gradient(135deg, #4b3c82 0%, #5a3d91 100%); color: white; }
    #btn { background: linear-gradient(90deg, #2563eb 0%, #1e40af 100%); color: #fff; }
  `;

  it('follow the theme where they repeat its values', () => {
    const ed = editorWith(OLD);
    applyTheme(ed, THEME_PRESETS[4].tokens);
    expect(styleOf(ed, '.ds-card')).toMatchObject({ 'background-color': 'var(--ds-surface)', color: 'var(--ds-text)' });
    expect(JSON.stringify(styleOf(ed, '.ds-card'))).toContain('var(--ds-border)');
    expect(styleOf(ed, '.ds-btn-primary')).toMatchObject({ background: 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
    expect(styleOf(ed, '.screen-nav')).toEqual(NAV);
    expect(styleOf(ed, '#btn')).toEqual({ 'background-color': 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
  });

  it('keep the colours someone chose', () => {
    const ed = editorWith(OLD);
    applyTheme(ed, THEME_PRESETS[4].tokens);
    expect(styleOf(ed, '.promo')['background-color']).toBe('#ffcc00');
    expect(styleOf(ed, '#hero')['background-color']).toBe('#2563eb');
  });

  it('change only what the new value is about', () => {
    const ed = editorWith(OLD);
    applyTheme(ed, { '--ds-radius': '0px' });
    expect(styleOf(ed, '.ds-card')['background-color']).toBe('#ffffff');
    expect(styleOf(ed, '.screen-nav').background).toContain('gradient');
  });
});

/** `former_project_styles.json`: rules as the editor stored them before the theme panel, written by a real browser. */
describe('a project that the former editor saved', () => {
  const former = (): Editor => {
    const ed = editorWith('');
    ed.loadProjectData({ styles: structuredClone(formerStyles), pages: [{ frames: [{ component: { type: 'wrapper' } }] }] });
    return ed;
  };

  it('follows the theme with its menu, pages, titles, cards and buttons', () => {
    const ed = former();
    applyTheme(ed, THEME_PRESETS[4].tokens);
    expect(styleOf(ed, '.screen-nav')).toMatchObject(NAV);
    expect(JSON.stringify(styleOf(ed, '.screen-nav'))).not.toContain('gradient');
    expect(styleOf(ed, '.screen-link').color).toBe(NAV.color);
    expect(styleOf(ed, '.screen-layout')['font-family']).toBe('var(--ds-font)');
    expect(styleOf(ed, '.screen-content')['background-color']).toBe('var(--ds-background)');
    expect(styleOf(ed, '.screen-title').color).toBe('var(--ds-text)');
    expect(styleOf(ed, '.screen-intro').color).toBe('var(--ds-muted)');
    expect(styleOf(ed, '.ds-card')).toMatchObject({
      'background-color': 'var(--ds-surface)', 'border-top-color': 'var(--ds-border)', 'border-top-left-radius': 'var(--ds-radius)',
    });
    expect(styleOf(ed, '.ds-btn-primary')).toMatchObject({ 'background-color': 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
    expect(styleOf(ed, '.ds-hero')['background-image']).toBe('linear-gradient(135deg, var(--ds-primary) 0%, var(--ds-accent) 100%)');
    expect(styleOf(ed, '.ds-kpi-value')).toMatchObject({ color: 'var(--ds-primary)', 'font-family': 'var(--ds-font-heading)' });
    expect(styleOf(ed, '#ifdtt')).toMatchObject({ 'background-color': 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
  });

  it('shows its own colours in the panel, not those of a theme it does not follow', () => {
    const ed = former();
    expect(shownTheme(ed)).toMatchObject({ '--ds-primary': '#4b3c82', '--ds-background': '#f5f5f5', '--ds-text': '#333333' });
    applyTheme(ed, THEME_PRESETS[0].tokens);
    expect(shownTheme(ed)).toEqual(THEME_PRESETS[0].tokens);
  });

  it('follows the theme in the Library template, whose screens hold their look by id', () => {
    const ed = editorWith('');
    ed.loadProjectData(structuredClone(libraryTemplate.project.diagrams.GUINoCodeDiagram[0].model) as any);
    expect(shownTheme(ed)).toMatchObject({ '--ds-primary': '#4b3c82', '--ds-background': '#f5f5f5', '--ds-text': '#333333' });
    applyTheme(ed, THEME_PRESETS[4].tokens);
    const [shell] = ed.Pages.getAll()[1].getMainComponent().components().models;
    const [nav, main] = shell.components().models;
    expect(shell.getStyle()['font-family']).toBe('var(--ds-font)');
    expect(nav.getStyle()).toMatchObject(NAV);
    expect(nav.findType('link')[0].getStyle().color).toBe(NAV.color);
    expect(main.getStyle()['background-color']).toBe('var(--ds-background)');
    expect(main.components().models.slice(0, 2).map((part) => part.getStyle().color)).toEqual(['var(--ds-text)', 'var(--ds-muted)']);
    expect(shownTheme(ed)).toEqual(THEME_PRESETS[4].tokens);
  });
});

it('a page the assistant made follows with its ground and its menu bar', () => {
  const ed = editorWith(':root { --ds-primary: #9a3412; --ds-surface: #ffffff; --ds-background: #fffaf3; --ds-text: #292017; --ds-border: #eadfce; }');
  ed.setComponents([
    {
      tagName: 'nav', classes: ['assistant-nav-header'], attributes: { id: 'bar' }, style: { 'background-color': '#ffffff', 'border-bottom': '1px solid #eadfce' },
      components: [{ attributes: { id: 'open' }, style: { color: '#9a3412', 'background-color': 'rgba(154, 52, 18, 0.1)' } }],
    },
    { attributes: { id: 'mine' }, style: { 'background-color': '#ffffff' } },
  ] as any);
  ed.getWrapper()!.setStyle({ 'background-color': '#fffaf3', color: '#292017' });
  applyTheme(ed, THEME_PRESETS[4].tokens);
  const look = (id: string) => ed.Components.getById(id).getStyle();
  expect(ed.getWrapper()!.getStyle()).toMatchObject({ 'background-color': 'var(--ds-background)', color: 'var(--ds-text)' });
  expect(look('bar')).toMatchObject({ 'background-color': 'var(--ds-surface)' });
  expect(JSON.stringify(look('bar'))).toContain('var(--ds-border)');
  expect(look('open')).toEqual({ color: 'var(--ds-primary)', 'background-color': 'color-mix(in srgb, var(--ds-primary) 10%, transparent)' });
  expect(look('mine')).toEqual({ 'background-color': '#ffffff' });
});

// Live: on a cream hero the label of one button became the near-white text of the Night theme.
it('a rule of a page\'s own design follows as a whole or not at all', () => {
  const ed = editorWith(`:root { --ds-primary: #9a3412; --ds-on-primary: #ffffff; --ds-surface: #ffffff; --ds-text: #292017; --ds-border: #eadfce; }
    .offer { background-color: #f3e3cd; color: #292017; }
    .outline { background-color: transparent; color: #292017; border-color: #292017; }
    .plan { background-color: #ffffff; color: #292017; }
    .order { background-color: #9a3412; color: #ffffff; }`);
  applyTheme(ed, THEME_PRESETS[4].tokens);
  expect(styleOf(ed, '.offer')).toEqual({ 'background-color': '#f3e3cd', color: '#292017' });
  expect(styleOf(ed, '.outline').color).toBe('#292017');
  expect(styleOf(ed, '.plan')).toEqual({ 'background-color': 'var(--ds-surface)', color: 'var(--ds-text)' });
  expect(styleOf(ed, '.order')).toEqual({ 'background-color': 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
});

// Live: the title in a dark band became the dark text of the Forest theme.
it('a band that keeps its background keeps the text in it', () => {
  const ed = editorWith(`:root { --ds-surface: #111a2e; --ds-background: #0b1220; --ds-text: #e6edf7; --ds-muted: #8fa3bf; }
    .topline { background-image: radial-gradient(circle, #17335c 0%, #0f1a30 60%); }
    .topline p { color: #8fa3bf; }
    .note { color: #8fa3bf; }`);
  applyTheme(ed, THEME_PRESETS[1].tokens);
  expect(styleOf(ed, '.topline').color).toBe('#e6edf7');
  expect(styleOf(ed, '.topline p').color).toBe('#8fa3bf');
  expect(styleOf(ed, '.note').color).toBe('var(--ds-muted)');
});

describe('colours picked by hand stay readable', () => {
  it.each(['#ffe600', '#7cb0ff', '#1f2937', '#dc2626', '#ffffff', '#000000'])('label on a main colour %s', (color) => {
    const tokens = tokensForPrimary(color);
    expect(contrast(color, tokens['--ds-on-primary']!)).toBeGreaterThanOrEqual(3.5);
  });

  it.each(['#0b1120', '#808080', '#fff7d6', '#ffffff', '#1f6b47'])('text on a background %s', (color) => {
    const tokens = { ...DEFAULT_TOKENS, ...tokensForBackground(color, DEFAULT_TOKENS) };
    expect(contrast(color, tokens['--ds-text'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens['--ds-surface'], tokens['--ds-text'])).toBeGreaterThanOrEqual(4.5);
  });

  it('a light background keeps the rest of the theme', () => {
    expect(tokensForBackground('#fffdf5', DEFAULT_TOKENS)).toEqual({ '--ds-background': '#fffdf5' });
  });

  it.each(THEME_PRESETS)('preset $id', ({ tokens }) => {
    expect(contrast(tokens['--ds-primary'], tokens['--ds-on-primary'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens['--ds-secondary'], tokens['--ds-on-secondary'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens['--ds-background'], tokens['--ds-text'])).toBeGreaterThanOrEqual(7);
    expect(contrast(tokens['--ds-surface'], tokens['--ds-muted'])).toBeGreaterThanOrEqual(4.5);
  });
});

// On the Night theme the chat with an agent was a white box, and so was a card with a header and a footer.
describe('parts with colours of their own', () => {
  /** Colours outside a `var(--ds-…, today's colour)`; shadows keep theirs. */
  const fixedColors = (css: string) => css.replace(/var\([^)]*\)/g, '').match(/#[0-9a-f]{3,6}\b|rgb\([^)]*\)/gi) ?? [];

  it('a card takes them from the theme', () => {
    const ed = editorWith('');
    registerLayoutComponents(ed);
    ed.setComponents([{ type: 'card-component' }] as any);
    const css: string[] = ed.Css.getAll().map((rule: any) => JSON.stringify({ ...rule.getStyle(), 'box-shadow': '' }));
    expect(css.length).toBeGreaterThan(2);
    expect(fixedColors(css.join())).toEqual([]);
  });

  it('the chat with an agent takes them from the theme', async () => {
    const ed = editorWith('');
    registerAgentComponent(ed);
    const view = ed.Components.getType('agent-component')!.view.prototype;
    const el = document.createElement('div');
    const model = { get: () => ({ 'agent-name': 'Helper', 'agent-title': 'Helper' }) };
    view.onRender.call({}, { el, model });
    await vi.waitFor(() => expect(el.textContent).toContain('Helper'));
    expect(fixedColors(el.innerHTML)).toEqual([]);
  });
});
