/**
 * BESSER design-system baseline — the ds-* component stylesheet, DEFAULT theme.
 *
 * GENERATED from the modeling agent's design system
 * (modeling-agent/src/diagram_handlers/types/gui_design_system.py,
 * stylesheet_rules('default')) so palette blocks, agent-generated pages and
 * manually built pages all share ONE design language. If the agent's tokens
 * change, paste the output of
 * `python src/diagram_handlers/types/gui_design_system.py` (modeling-agent)
 * here rather than editing the CSS by hand.
 *
 * Only :root holds colours, fonts and the corner radius; the other rules read
 * them as var(--ds-*), which is what the Theme panel (theme/theme.ts) relies on.
 *
 * Agent-generated GUI models already carry their own (possibly domain-themed)
 * ds-* rules in styles[]; ensureDesignSystemStyles only injects this baseline
 * when a project has no ds-* rules yet (blank/manual projects), so it never
 * fights an agent theme.
 */
import type { CssRule, CssRuleJSON, Editor } from 'grapesjs';
import { holdsMainColor } from './theme/theme';

export const DS_BASELINE_CSS = `
* { box-sizing: border-box; }
:root { --ds-primary: #2563eb; --ds-on-primary: #ffffff; --ds-secondary: #475569; --ds-on-secondary: #ffffff; --ds-accent: #0ea5e9; --ds-surface: #ffffff; --ds-background: #f8fafc; --ds-text: #0f172a; --ds-muted: #64748b; --ds-border: #e2e8f0; --ds-radius: 8px; --ds-shadow: 0 2px 8px rgba(15, 23, 42, 0.08); --ds-space-md: 1rem; --ds-space-lg: 1.5rem; --ds-font: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; --ds-font-heading: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
.ds-page { margin: 0; background-color: var(--ds-background); color: var(--ds-text); font-family: var(--ds-font); font-size: 1rem; font-weight: 400; line-height: 1.6; min-height: 100vh; }
.ds-container { max-width: 1200px; margin: 0 auto; padding-left: 1rem; padding-right: 1rem; width: 100%; }
.ds-section { padding-top: 4rem; padding-bottom: 4rem; padding-left: 1rem; padding-right: 1rem; }
.assistant-main > .ds-section { padding-top: 1.5rem; padding-bottom: 1.5rem; }
.screen-content > .ds-section { padding: 0.5rem 0; }
.screen-content > .ds-section > .ds-container { padding: 0; }
.ds-nav { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-top: 0.5rem; padding-bottom: 0.5rem; padding-left: 1rem; padding-right: 1rem; background-color: var(--ds-surface); color: var(--ds-text); border-bottom: 1px solid var(--ds-border); }
.ds-nav a:not([class]) { color: inherit; }
.ds-nav a:not(.ds-btn)[aria-current="page"] { color: var(--ds-primary); font-weight: 600; }
.ds-hero { background: linear-gradient(135deg, var(--ds-primary) 0%, var(--ds-accent) 100%); color: var(--ds-on-primary); padding-top: 4rem; padding-bottom: 4rem; padding-left: 1rem; padding-right: 1rem; text-align: left; }
.ds-hero .ds-heading { color: var(--ds-on-primary); }
.ds-heading { margin: 0 0 0.5rem 0; font-family: var(--ds-font-heading); font-size: 1.875rem; font-weight: 650; line-height: 1.15; letter-spacing: -0.02em; color: var(--ds-text); }
.ds-hero h1.ds-heading, .ds-hero .ds-heading { font-size: 2.75rem; font-weight: 750; letter-spacing: -0.03em; line-height: 1.08; max-width: 22ch; }
.ds-card { background-color: var(--ds-surface); border: 1px solid var(--ds-border); border-radius: var(--ds-radius); padding: 1.5rem; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 4px 16px rgba(15, 23, 42, 0.06); transition: box-shadow .2s ease, transform .2s ease; }
.ds-card:hover { box-shadow: 0 2px 4px rgba(15, 23, 42, 0.06), 0 12px 32px rgba(15, 23, 42, 0.1); transform: translateY(-1px); }
.ds-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.5rem; }
.ds-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.5rem; }
@media (max-width: 768px) { .ds-grid-2 { grid-template-columns: 1fr; } }
@media (max-width: 768px) { .ds-grid-3 { grid-template-columns: 1fr; } }
.ds-kpi { display: flex; flex-direction: column; gap: 0.25rem; background-color: var(--ds-surface); border: 1px solid var(--ds-border); border-radius: var(--ds-radius); padding: 1.5rem; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 4px 16px rgba(15, 23, 42, 0.06); transition: box-shadow .2s ease, transform .2s ease; }
.ds-kpi:hover { box-shadow: 0 2px 4px rgba(15, 23, 42, 0.06), 0 12px 32px rgba(15, 23, 42, 0.1); transform: translateY(-1px); }
.ds-kpi-value { font-family: var(--ds-font-heading); font-size: 2.75rem; font-weight: 700; line-height: 1.05; letter-spacing: -0.02em; color: var(--ds-primary); }
.ds-kpi-label { font-size: 0.875rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ds-muted); }
.ds-table-wrap { overflow-x: auto; background-color: var(--ds-surface); border: 1px solid var(--ds-border); border-radius: var(--ds-radius); }
.ds-table { width: 100%; border-collapse: collapse; background-color: var(--ds-surface); border: 1px solid var(--ds-border); border-radius: var(--ds-radius); overflow: hidden; font-size: 1rem; color: var(--ds-text); }
.ds-table th { text-align: left; padding: 0.75rem 1rem; background-color: var(--ds-background); border-bottom: 2px solid var(--ds-border); font-weight: 600; font-size: 0.8125rem; letter-spacing: 0.02em; text-transform: uppercase; color: var(--ds-muted); }
.ds-table td { padding: 0.75rem 1rem; border-bottom: 1px solid var(--ds-border); }
.ds-table tbody tr:last-child td { border-bottom: none; }
.ds-btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.25rem; padding: 0.625rem 1.25rem; border: 1px solid var(--ds-border); border-radius: var(--ds-radius); background-color: var(--ds-surface); color: var(--ds-text); font-family: var(--ds-font); font-size: 1rem; font-weight: 600; text-decoration: none; cursor: pointer; transition: background-color .15s ease, border-color .15s ease, filter .15s ease, transform .15s ease; }
.ds-btn:hover { border-color: var(--ds-muted); background-color: var(--ds-background); }
.ds-btn-primary { background: var(--ds-primary); border-color: var(--ds-primary); color: var(--ds-on-primary); }
.ds-btn-primary:hover { filter: brightness(1.08); background: var(--ds-primary); border-color: var(--ds-primary); transform: translateY(-1px); }
.ds-hero .ds-btn { background-color: transparent; border-color: currentColor; color: var(--ds-on-primary); }
.ds-hero .ds-btn-primary { background: var(--ds-on-primary); border-color: var(--ds-on-primary); color: var(--ds-primary); }
.ds-notice { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 1rem; background-color: color-mix(in srgb, var(--ds-accent) 12%, transparent); border-left: 4px solid var(--ds-accent); border-radius: var(--ds-radius); color: var(--ds-text); font-size: 1rem; }
.ds-badge { display: inline-block; padding: 0.125rem 0.5rem; background-color: color-mix(in srgb, var(--ds-accent) 12%, transparent); border-radius: 999px; color: var(--ds-accent); font-size: 0.875rem; font-weight: 600; }
.ds-field { display: flex; flex-direction: column; gap: 0.25rem; margin-bottom: 1rem; }
.ds-label { font-size: 0.875rem; font-weight: 600; color: var(--ds-text); }
.ds-input { width: 100%; padding: 0.5rem 0.75rem; background-color: var(--ds-surface); border: 1px solid var(--ds-border); border-radius: var(--ds-radius); color: var(--ds-text); font-family: var(--ds-font); font-size: 1rem; }
.ds-input:focus { outline: none; border-color: var(--ds-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ds-primary) 15%, transparent); }
.ds-footer { background-color: var(--ds-secondary); color: var(--ds-on-secondary); padding: 2.5rem 1rem; font-size: 0.875rem; }
.ds-footer a:not([class]) { color: inherit; }
`;

/**
 * Add a stylesheet of the editor's own. GrapesJS reads CSS text with the browser's parser, which gives no value for a
 * shorthand that holds a variable, such as `background: var(--ds-primary)`: that parser only reads the selectors here.
 */
export function addStylesheet(editor: Editor, css: string): void {
  const rulesOf = (text: string, media = ''): CssRuleJSON[] =>
    [...text.matchAll(/(@media[^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}]+)\{([^{}]*)\}/g)].flatMap(([, condition, inner, selector, body]) => {
      if (condition) return rulesOf(inner, condition);
      const style = Object.fromEntries(body.split(';').filter((line) => line.trim()).map((line) => {
        const colon = line.indexOf(':');
        return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
      }));
      const rule = `${selector} { top: 0; }`;
      return editor.Parser.parseCss(media ? `${media} { ${rule} }` : rule).map((parsed) => ({ ...parsed, style }));
    });
  editor.Css.addCollection(rulesOf(css));
}

/** True when the project already defines ds-* component rules. */
export function hasDesignSystemStyles(editor: Editor): boolean {
  try {
    // keepUnusedStyles: without it getCss() drops rules no component on the
    // open page uses, and an agent theme would look absent.
    return (editor.getCss({ keepUnusedStyles: true }) || '').includes('.ds-card');
  } catch {
    return false;
  }
}

/**
 * The design system once cleared the background of a main button under the mouse, which left white text on white.
 * Projects keep that rule: give it the background of the button.
 */
function repairButtonHover(editor: Editor): void {
  const ruleOf = (selector: string) => editor.Css.getAll().find((rule: CssRule) => rule.selectorsToString() === selector && !rule.get('mediaText'));
  const hover = ruleOf('.ds-btn-primary:hover');
  const { 'background-color': background, ...style } = (hover?.getStyle() ?? {}) as Record<string, string>;
  if (background !== 'transparent' || style.filter !== 'brightness(1.08)') return;
  const button = (ruleOf('.ds-btn-primary')?.getStyle() ?? {}) as Record<string, string>;
  hover?.setStyle({ ...style, background: button.background || button['background-color'] || 'var(--ds-primary, #2563eb)' });
}

/**
 * Projects keep the design system as it was when they got it: add the rules it has got since. The buttons of a hero only
 * where hero and main button are both in the main colour, so that a colour someone chose for either stays.
 */
function addLaterRules(editor: Editor): void {
  const inMainColor = (selector: string) => Object.entries(editor.Css.getRule(selector)?.getStyle() ?? {})
    .some(([name, value]) => name.startsWith('background') && holdsMainColor(editor, String(value)));
  const lines = DS_BASELINE_CSS.split('\n').filter((line) => line.startsWith('.screen-content > .ds-section')
    || (line.startsWith('.ds-hero .ds-btn') && inMainColor('.ds-hero') && inMainColor('.ds-btn-primary')));
  const present = new Set(editor.Css.getAll().map((rule: CssRule) => rule.selectorsToString()));
  const missing = lines.filter((line) => !present.has(line.split(' {')[0])).join('\n');
  addStylesheet(editor, missing.replaceAll('var(--ds-on-primary)', 'var(--ds-on-primary, #ffffff)')); // younger than some projects
  // A menu without a colour of its own took the white text of a hero around it
  const menu = editor.Css.getRule('.ds-nav');
  if (menu && !menu.getStyle().color) menu.addStyle({ color: 'var(--ds-text)' });
}

/**
 * Inject the baseline ds-* stylesheet into projects that lack one, so palette
 * blocks render designed instead of unstyled. Rules land in the CssComposer
 * and persist through the normal storage path like any user-authored style.
 */
export function ensureDesignSystemStyles(editor: Editor): void {
  try {
    // Setup, not a user edit: keep it off the undo stack.
    editor.UndoManager.skip(() => {
      if (!hasDesignSystemStyles(editor)) return addStylesheet(editor, DS_BASELINE_CSS);
      repairButtonHover(editor);
      addLaterRules(editor);
    });
  } catch (error) {
    console.warn('[DesignSystem] Could not inject baseline stylesheet:', error);
  }
}
