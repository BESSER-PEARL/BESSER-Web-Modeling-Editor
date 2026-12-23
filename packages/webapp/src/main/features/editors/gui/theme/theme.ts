/**
 * The look of the whole app: the `--ds-*` variables of the project's `:root` rule. Default screens, palette blocks,
 * widgets and agent-made pages read them, on the canvas and in the generated app's design.css.
 */
import type { CssRule, Editor } from 'grapesjs';

const INTER = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FRAUNCES = "'Fraunces', Georgia, Cambria, 'Times New Roman', Times, serif";

/** Same values as the `:root` rule of DS_BASELINE_CSS (designSystem.ts). */
export const DEFAULT_TOKENS = {
  '--ds-primary': '#2563eb',
  '--ds-on-primary': '#ffffff',
  '--ds-secondary': '#475569',
  '--ds-accent': '#0ea5e9',
  '--ds-surface': '#ffffff',
  '--ds-background': '#f8fafc',
  '--ds-text': '#0f172a',
  '--ds-muted': '#64748b',
  '--ds-border': '#e2e8f0',
  '--ds-radius': '8px',
  '--ds-font': INTER,
  '--ds-font-heading': INTER,
};

export type ThemeToken = keyof typeof DEFAULT_TOKENS;
export type ThemeTokens = Record<ThemeToken, string>;

export const THEME_PRESETS: { id: 'blue' | 'forest' | 'plum' | 'clay' | 'night'; tokens: ThemeTokens }[] = [
  { id: 'blue', tokens: DEFAULT_TOKENS },
  {
    id: 'forest',
    tokens: {
      '--ds-primary': '#1f6b47', '--ds-on-primary': '#ffffff', '--ds-secondary': '#22382d', '--ds-accent': '#0f766e',
      '--ds-surface': '#ffffff', '--ds-background': '#f4f7f4', '--ds-text': '#17251d', '--ds-muted': '#56685d',
      '--ds-border': '#d8e2db', '--ds-radius': '4px', '--ds-font': INTER, '--ds-font-heading': INTER,
    },
  },
  {
    id: 'plum',
    tokens: {
      '--ds-primary': '#7c3aed', '--ds-on-primary': '#ffffff', '--ds-secondary': '#3b2a63', '--ds-accent': '#be185d',
      '--ds-surface': '#ffffff', '--ds-background': '#faf8ff', '--ds-text': '#1e1433', '--ds-muted': '#6a6180',
      '--ds-border': '#e6e0f4', '--ds-radius': '16px', '--ds-font': INTER, '--ds-font-heading': INTER,
    },
  },
  {
    id: 'clay',
    tokens: {
      '--ds-primary': '#a8432a', '--ds-on-primary': '#ffffff', '--ds-secondary': '#4a342a', '--ds-accent': '#9a5b0b',
      '--ds-surface': '#fffdfa', '--ds-background': '#faf5ee', '--ds-text': '#2b1d16', '--ds-muted': '#75614f',
      '--ds-border': '#e8dccd', '--ds-radius': '4px', '--ds-font': INTER, '--ds-font-heading': FRAUNCES,
    },
  },
  {
    id: 'night',
    tokens: {
      '--ds-primary': '#7cb0ff', '--ds-on-primary': '#0f172a', '--ds-secondary': '#0a0f19', '--ds-accent': '#5eead4',
      '--ds-surface': '#1a2333', '--ds-background': '#101624', '--ds-text': '#e8edf6', '--ds-muted': '#a3b0c6',
      '--ds-border': '#324059', '--ds-radius': '8px', '--ds-font': INTER, '--ds-font-heading': INTER,
    },
  },
];

/** Inter and Fraunces come with the editor and the generated app; the others are on every computer. */
export const THEME_FONTS: { id: 'inter' | 'fraunces' | 'system' | 'arial' | 'georgia' | 'mono'; body: string; heading: string }[] = [
  { id: 'inter', body: INTER, heading: INTER },
  { id: 'fraunces', body: INTER, heading: FRAUNCES },
  { id: 'system', body: 'system-ui, sans-serif', heading: 'system-ui, sans-serif' },
  { id: 'arial', body: 'Arial, Helvetica, sans-serif', heading: 'Arial, Helvetica, sans-serif' },
  { id: 'georgia', body: "Georgia, 'Times New Roman', serif", heading: "Georgia, 'Times New Roman', serif" },
  { id: 'mono', body: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace", heading: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
];

export const THEME_RADII = [
  { id: 'square', radius: '0px' },
  { id: 'small', radius: '4px' },
  { id: 'medium', radius: '8px' },
  { id: 'large', radius: '16px' },
];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const isHex = (color: string) => /^#[0-9a-f]{6}$/i.test(color);

const mix = (color: string, other: string, share: number) => {
  const b = rgb(other);
  return '#' + rgb(color).map((v, i) => Math.round(v * (1 - share) + b[i] * share).toString(16).padStart(2, '0')).join('');
};

/** Contrast ratio of two hex colours (WCAG 2). */
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The colours that go with a main colour picked by hand: a label that can be read on it, and a deeper accent. */
export const tokensForPrimary = (primary: string): Partial<ThemeTokens> => ({
  '--ds-primary': primary,
  '--ds-on-primary': contrast(primary, '#ffffff') >= 3.5 ? '#ffffff' : '#0f172a',
  '--ds-accent': mix(primary, '#000000', 0.25),
});

/** The page colour picked by hand. Cards, text and lines change with it only when they could not be read any more. */
export function tokensForBackground(background: string, current: ThemeTokens): Partial<ThemeTokens> {
  const readable = isHex(current['--ds-text']) && isHex(current['--ds-muted'])
    && contrast(background, current['--ds-text']) >= 7 && contrast(background, current['--ds-muted']) >= 4;
  if (readable) return { '--ds-background': background };
  const dark = contrast(background, '#ffffff') > contrast(background, '#0f172a');
  const ink = dark ? '#ffffff' : '#0f172a';
  return {
    '--ds-background': background,
    '--ds-surface': dark ? mix(background, '#ffffff', 0.07) : '#ffffff',
    '--ds-text': dark ? '#f1f5f9' : '#0f172a',
    '--ds-muted': mix(background, ink, 0.68),
    '--ds-border': mix(background, ink, 0.18),
  };
}

const rootRule = (editor: Editor): CssRule | undefined =>
  editor.Css.getAll().find((rule: CssRule) => rule.selectorsToString() === ':root' && !rule.get('mediaText'));

export function readTheme(editor: Editor): ThemeTokens {
  const stored = (rootRule(editor)?.getStyle() ?? {}) as Partial<ThemeTokens>;
  const known = Object.keys(DEFAULT_TOKENS) as ThemeToken[];
  return Object.fromEntries(known.map((name) => [name, stored[name] || DEFAULT_TOKENS[name]])) as ThemeTokens;
}

/** Show theme values on the open page without storing them, while a colour is dragged. */
export function previewTheme(editor: Editor, changes: Partial<ThemeTokens>): void {
  const root = editor.Canvas.getDocument()?.documentElement;
  Object.entries(changes).forEach(([name, value]) => root?.style.setProperty(name, value));
}

/** GrapesJS answers with its cached rule when an undo has removed it, and does not put it back. */
function addRules(editor: Editor, css: string): void {
  const all = editor.Css.getAll();
  editor.Css.addRules(css).forEach((rule) => all.includes(rule) || all.add(rule));
}

/** Set theme values. One undo step takes them back. */
export function applyTheme(editor: Editor, changes: Partial<ThemeTokens>): void {
  const root = editor.Canvas.getDocument()?.documentElement;
  Object.keys(DEFAULT_TOKENS).forEach((name) => root?.style.removeProperty(name)); // left by previewTheme
  adoptVariables(editor, readTheme(editor), changes);
  const rule = rootRule(editor);
  if (rule) rule.addStyle(changes);
  else addRules(editor, `:root { ${Object.entries({ ...DEFAULT_TOKENS, ...changes }).map(([k, v]) => `${k}: ${v};`).join(' ')} }`);
  // For pages built from blocks, which have no class rules for the page and its headings.
  if (!editor.Css.getAll().some((r: CssRule) => r.selectorsToString() === 'body')) {
    addRules(editor, `body { background-color: var(--ds-background); color: var(--ds-text); font-family: var(--ds-font); }
      h1, h2, h3 { font-family: var(--ds-font-heading); }`);
  }
}

// ---------------------------------------------------------------------------
// Projects saved before the rules read the variables
// ---------------------------------------------------------------------------

/** What the default screens and buttons wrote before they read the theme. */
const FORMER_VALUES: [selector: RegExp, property: string, value: string, token: ThemeToken][] = [
  [/^\.screen-layout$/, 'font-family', 'Arial, sans-serif', '--ds-font'],
  [/^\.screen-nav$/, 'background', 'linear-gradient(135deg, #4b3c82 0%, #5a3d91 100%)', '--ds-primary'],
  [/^\.screen-(nav|link)$/, 'color', 'white', '--ds-on-primary'],
  [/^\.screen-content$/, 'background-color', '#f5f5f5', '--ds-background'],
  [/^\.screen-title$/, 'color', '#333', '--ds-text'],
  [/^\.screen-intro$/, 'color', '#666', '--ds-muted'],
  [/^#/, 'background', 'linear-gradient(90deg, #2563eb 0%, #1e40af 100%)', '--ds-primary'],
];

/** Which theme colour a literal stands for, by the kind of property, most likely first. */
const COLOR_TOKENS: [property: RegExp, tokens: ThemeToken[]][] = [
  [/^background/, ['--ds-surface', '--ds-background', '--ds-primary', '--ds-accent', '--ds-secondary']],
  [/^border.*(?<!radius)$/, ['--ds-border', '--ds-primary', '--ds-accent', '--ds-muted']],
  [/^(color|fill|stroke)$/, ['--ds-text', '--ds-primary', '--ds-muted', '--ds-accent', '--ds-secondary']],
];

/** Rules whose text stands on the main colour. */
const ON_PRIMARY = /\.ds-(btn-primary|hero)\b/;

/**
 * Rules of older and agent-made projects repeat the theme's values instead of reading the variables, so a change of
 * `:root` alone would not show. Where a class rule holds the present value of a token that is about to change, it gets
 * the variable. Any other value was chosen by someone and stays, and so do the styles of a single element (`#id`).
 */
function adoptVariables(editor: Editor, current: ThemeTokens, changes: Partial<ThemeTokens>): void {
  editor.Css.getAll().forEach((rule: CssRule) => {
    const selector = rule.selectorsToString();
    if (selector === ':root') return;
    const style = rule.getStyle() as Record<string, unknown>;
    const themed: Record<string, string> = {};
    Object.entries(style).forEach(([property, value]) => {
      if (typeof value !== 'string') return;
      const next = themedValue(selector, property, value, current, changes);
      if (next !== value) themed[property] = next;
    });
    if (Object.keys(themed).length) rule.addStyle(themed);
  });
}

function themedValue(selector: string, property: string, value: string, current: ThemeTokens, changes: Partial<ThemeTokens>): string {
  const former = FORMER_VALUES.find(([s, p, v]) => p === property && v === value && s.test(selector));
  if (former) return former[3] in changes ? `var(${former[3]})` : value;
  if (selector.startsWith('#')) return value;

  if (property === 'border-radius') {
    return value === current['--ds-radius'] && '--ds-radius' in changes ? 'var(--ds-radius)' : value;
  }
  if (property === 'font-family') {
    const token = /heading|kpi-value/.test(selector) ? '--ds-font-heading' : '--ds-font';
    return value === current[token] && token in changes ? `var(${token})` : value;
  }
  if (property === 'color' && ON_PRIMARY.test(selector)) {
    return value === current['--ds-on-primary'] && '--ds-on-primary' in changes ? 'var(--ds-on-primary)' : value;
  }
  const tokens = COLOR_TOKENS.find(([pattern]) => pattern.test(property))?.[1] ?? [];
  return value.replace(/#[0-9a-f]{6}\b/gi, (hex) => {
    const token = tokens.find((name) => current[name].toLowerCase() === hex.toLowerCase());
    return token && token in changes ? `var(${token})` : hex;
  });
}
