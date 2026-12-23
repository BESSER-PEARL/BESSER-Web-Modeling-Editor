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

  it('keeps the injected baseline off the undo stack', () => {
    const ed = makeEditor();
    ed.setComponents('<div>plain</div>');
    ed.UndoManager.clear();

    ensureDesignSystemStyles(ed);

    expect(ed.Css.getRule('.ds-card')).toBeTruthy();
    // Ctrl+Z must not strip the design system as if it were a user edit.
    expect(ed.UndoManager.hasUndo()).toBe(false);
  });
});
