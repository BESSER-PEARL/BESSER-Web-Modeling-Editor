/** The Theme panel changes one `:root` rule; every page, the default screens and older projects follow it. */
import { afterEach, describe, expect, it } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';
import { DS_BASELINE_CSS } from '../designSystem';
import { DEFAULT_SCREENS_CSS } from '../defaultScreens';
import {
  DEFAULT_TOKENS, THEME_PRESETS, applyTheme, contrast, readTheme, tokensForBackground, tokensForPrimary,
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
    expect(styleOf(ed, '.screen-nav')['background-color']).toMatch(/^var\(--ds-primary,/);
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
    expect(styleOf(ed, '.screen-nav')).toMatchObject({ background: 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
    expect(styleOf(ed, '#btn').background).toBe('var(--ds-primary)');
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
    expect(contrast(tokens['--ds-background'], tokens['--ds-text'])).toBeGreaterThanOrEqual(7);
    expect(contrast(tokens['--ds-surface'], tokens['--ds-muted'])).toBeGreaterThanOrEqual(4.5);
  });
});
