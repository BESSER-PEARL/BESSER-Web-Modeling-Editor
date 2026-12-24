/**
 * The baseline ds-* stylesheet is only for projects that have none. GrapesJS
 * `getCss()` drops rules no component on the page uses, so an agent-themed
 * project whose open page has no `.ds-card` looked unthemed and got its own
 * `.ds-*` rules overwritten by the baseline on every load.
 */
import { afterEach, describe, expect, it } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';

import { addMissingRules } from '../defaultScreens';
import { ensureDesignSystemStyles, hasDesignSystemStyles } from '../designSystem';

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const makeEditor = (): Editor => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  editor = grapesjs.init({ container, headless: true, storageManager: false });
  return editor;
};

describe('design system baseline', () => {
  it('sees an agent theme even when the open page uses no .ds-card', () => {
    const ed = makeEditor();
    ed.setComponents('<div class="ds-btn">Go</div>');
    ed.Css.addRules('.ds-card { background-color: #111111; } .ds-btn { color: #ff0000; }');

    expect(hasDesignSystemStyles(ed)).toBe(true);
  });

  it('keeps the project\'s own ds-* rules on load', () => {
    const ed = makeEditor();
    ed.setComponents('<div class="ds-btn">Go</div>');
    ed.Css.addRules('.ds-card { background-color: #111111; } .ds-btn { color: #ff0000; }');

    ensureDesignSystemStyles(ed);

    expect(ed.Css.getRule('.ds-btn')?.getStyle()).toEqual({ color: '#ff0000' });
  });

  it('injects the baseline into a project without one', () => {
    const ed = makeEditor();
    ed.setComponents('<div>plain</div>');

    ensureDesignSystemStyles(ed);

    expect(ed.Css.getRule('.ds-card')).toBeTruthy();
  });

  it('gives a menu the text colour of the page, also in a hero with white text', () => {
    const ed = makeEditor();
    ensureDesignSystemStyles(ed);
    expect(ed.Css.getRule('.ds-nav')?.getStyle()).toMatchObject({ color: 'var(--ds-text)', 'background-color': 'var(--ds-surface)' });
  });

  it('gives the menu of a project that has the former rule its text colour too, and keeps a chosen one', () => {
    const load = (nav: string): Editor => {
      const ed = makeEditor();
      ed.Css.addRules(`.ds-card { padding: 1rem; } .ds-hero { color: var(--ds-on-primary); } .ds-nav { ${nav} }`);
      ed.UndoManager.clear();
      ensureDesignSystemStyles(ed);
      return ed;
    };
    const former = load('background-color: var(--ds-surface);');
    expect(former.Css.getRule('.ds-nav')?.getStyle()).toEqual({ color: 'var(--ds-text)', 'background-color': 'var(--ds-surface)' });
    expect(former.UndoManager.hasUndo()).toBe(false);
    expect(load('color: #ff0000;').Css.getRule('.ds-nav')?.getStyle()).toEqual({ color: '#ff0000' });
  });

  it('keeps the values a browser cannot read from the text: shorthands that hold a variable', () => {
    const ed = makeEditor();
    // jsdom keeps them, a browser gives no value
    const { parseCss } = ed.Parser;
    ed.Parser.parseCss = (css) => parseCss.call(ed.Parser, css).map((rule) => ({
      ...rule,
      style: Object.fromEntries(Object.entries(rule.style ?? {})
        .filter(([name, value]) => !(/^(background|border|border-(color|radius|left|bottom))$/.test(name) && String(value).includes('var(')))),
    }));

    ensureDesignSystemStyles(ed);
    addMissingRules(ed);

    const styleOf = (...rule: Parameters<typeof ed.Css.getRule>) => ed.Css.getRule(...rule)?.getStyle();
    expect(styleOf('.ds-btn-primary')).toMatchObject({ background: 'var(--ds-primary)', color: 'var(--ds-on-primary)' });
    expect(styleOf('.ds-btn-primary:hover')).toMatchObject({ background: 'var(--ds-primary)' });
    expect(styleOf('.ds-card')).toMatchObject({ border: '1px solid var(--ds-border)', 'border-radius': 'var(--ds-radius)', padding: '1.5rem' });
    expect(styleOf('.ds-table tbody tr:last-child td')).toEqual({ 'border-bottom': 'none' });
    expect(styleOf('.screen-link')).toMatchObject({ 'border-radius': 'var(--ds-radius, 4px)' });
    expect(styleOf('.screen-link', { atRuleType: 'media', atRuleParams: '(max-width: 768px)' })).toEqual({ padding: '10px 12px' });
  });

  it('gives a main button its colour under the mouse in a project that stored the old rule', () => {
    const ed = makeEditor();
    const old = `.ds-card { padding: 1rem; } .ds-btn-primary { background-color: #14532d; }
      .ds-btn-primary:hover { filter: brightness(1.08); background-color: transparent; transform: translateY(-1px); }`;
    ed.Css.addRules(old);
    ed.UndoManager.clear();
    ensureDesignSystemStyles(ed);

    const hover = { filter: 'brightness(1.08)', transform: 'translateY(-1px)', background: '#14532d' };
    expect(ed.Css.getRule('.ds-btn-primary:hover')?.getStyle()).toEqual(hover);
    expect(ed.UndoManager.hasUndo()).toBe(false);

    // A look that somebody chose stays
    ed.Css.getRule('.ds-btn-primary:hover')?.setStyle({ 'background-color': 'transparent', color: '#14532d' });
    ensureDesignSystemStyles(ed);
    expect(ed.Css.getRule('.ds-btn-primary:hover')?.getStyle()).toEqual({ 'background-color': 'transparent', color: '#14532d' });
  });

  it('keeps the injected baseline off the undo stack', () => {
    const ed = makeEditor();
    ed.setComponents('<div>plain</div>');
    ed.UndoManager.clear();

    ensureDesignSystemStyles(ed);

    expect(ed.Css.getRule('.ds-card')).toBeTruthy();
    // Ctrl+Z must not strip the design system as if it were a user edit.
    expect(ed.UndoManager.hasUndo()).toBe(false);
  });

  // Live: the main button of a hero had nearly the colour of the hero.
  describe('the buttons of a hero', () => {
    const [HERO, BUTTON] = ['.ds-hero .ds-btn-primary', '.ds-hero .ds-btn'];
    const load = (css: string): Editor => {
      const ed = makeEditor();
      if (css) ed.Css.addRules(`:root { --ds-primary: #2563eb; } .ds-card { padding: 1rem; } ${css}`);
      ed.UndoManager.clear();
      ensureDesignSystemStyles(ed);
      return ed;
    };

    it('stand out from it in new projects, and in those that have the former rules', () => {
      expect(load('').Css.getRule(HERO)?.getStyle()).toMatchObject({ background: 'var(--ds-on-primary)', color: 'var(--ds-primary)' });
      const former = load(`.ds-hero { background-image: linear-gradient(135deg, rgb(37, 99, 235) 0%, rgb(14, 165, 233) 100%); }
        .ds-btn-primary { background-color: rgb(37, 99, 235); color: #ffffff; }`);
      expect(former.Css.getRule(HERO)?.getStyle()).toMatchObject({ background: 'var(--ds-on-primary, #ffffff)', color: 'var(--ds-primary)' });
      expect(former.Css.getRule(BUTTON)?.getStyle()).toMatchObject({ 'background-color': 'transparent' });
      expect(former.UndoManager.hasUndo()).toBe(false);
    });

    it('keep the colour someone chose for them or for the hero', () => {
      expect(load('.ds-hero { background: #2563eb; } .ds-btn-primary { background: #f59e0b; }').Css.getRule(HERO)).toBeFalsy();
      expect(load('.ds-hero { background: #e8f7f6; } .ds-btn-primary { background: #2563eb; }').Css.getRule(HERO)).toBeFalsy();
    });
  });
});
