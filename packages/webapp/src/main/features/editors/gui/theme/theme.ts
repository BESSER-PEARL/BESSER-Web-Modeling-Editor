/**
 * The look of the whole app: the `--ds-*` variables of the project's `:root` rule. Default screens, palette blocks,
 * widgets and agent-made pages read them, on the canvas and in the generated app's design.css.
 */
import type { Component, CssRule, Editor } from 'grapesjs';

const INTER = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FRAUNCES = "'Fraunces', Georgia, Cambria, 'Times New Roman', Times, serif";

/** Same values as the `:root` rule of DS_BASELINE_CSS (designSystem.ts). */
export const DEFAULT_TOKENS = {
  '--ds-primary': '#2563eb',
  '--ds-on-primary': '#ffffff',
  '--ds-secondary': '#475569',
  '--ds-on-secondary': '#ffffff',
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
      '--ds-primary': '#1f6b47', '--ds-on-primary': '#ffffff', '--ds-secondary': '#22382d', '--ds-on-secondary': '#ffffff',
      '--ds-accent': '#0f766e', '--ds-surface': '#ffffff', '--ds-background': '#f4f7f4', '--ds-text': '#17251d', '--ds-muted': '#56685d',
      '--ds-border': '#d8e2db', '--ds-radius': '4px', '--ds-font': INTER, '--ds-font-heading': INTER,
    },
  },
  {
    id: 'plum',
    tokens: {
      '--ds-primary': '#7c3aed', '--ds-on-primary': '#ffffff', '--ds-secondary': '#3b2a63', '--ds-on-secondary': '#ffffff',
      '--ds-accent': '#be185d', '--ds-surface': '#ffffff', '--ds-background': '#faf8ff', '--ds-text': '#1e1433', '--ds-muted': '#6a6180',
      '--ds-border': '#e6e0f4', '--ds-radius': '16px', '--ds-font': INTER, '--ds-font-heading': INTER,
    },
  },
  {
    id: 'clay',
    tokens: {
      '--ds-primary': '#a8432a', '--ds-on-primary': '#ffffff', '--ds-secondary': '#4a342a', '--ds-on-secondary': '#ffffff',
      '--ds-accent': '#9a5b0b', '--ds-surface': '#fffdfa', '--ds-background': '#faf5ee', '--ds-text': '#2b1d16', '--ds-muted': '#75614f',
      '--ds-border': '#e8dccd', '--ds-radius': '4px', '--ds-font': INTER, '--ds-font-heading': FRAUNCES,
    },
  },
  {
    id: 'night',
    tokens: {
      '--ds-primary': '#7cb0ff', '--ds-on-primary': '#0f172a', '--ds-secondary': '#0a0f19', '--ds-on-secondary': '#ffffff',
      '--ds-accent': '#5eead4', '--ds-surface': '#1a2333', '--ds-background': '#101624', '--ds-text': '#e8edf6', '--ds-muted': '#a3b0c6',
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

const VARIABLE = /var\((--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g;

/** A style value as it looks: with the values of the theme in the place of its variables. */
export function resolveTheme(editor: Editor, value: string): string {
  const root = (rootRule(editor)?.getStyle() ?? {}) as Record<string, string>;
  const resolved = value.replace(VARIABLE, (_, name, fallback) => root[name] ?? fallback ?? '');
  return resolved !== value && resolved.includes('var(') ? resolveTheme(editor, resolved) : resolved;
}

/** Whether two style values are the same colour, however they are written. */
export const sameColor = (a: string, b: string): boolean => plain(a) === plain(b);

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
  matchDarkTheme(editor);
}

// ---------------------------------------------------------------------------
// Dark themes
// ---------------------------------------------------------------------------

/** What a dark theme adds to `:root`: its menu and table heads are dark surfaces, not the bright main colour and text. */
const DARK_TOKENS = {
  '--ds-nav': 'var(--ds-surface)',
  '--ds-on-nav': 'var(--ds-text)',
  '--ds-nav-accent': 'var(--ds-primary)',
  '--ds-table-head': 'color-mix(in srgb, var(--ds-text) 10%, var(--ds-surface))',
  '--ds-on-table-head': 'var(--ds-text)',
};

/** The default menu in both kinds of theme; the rules of older projects read the main colour alone. */
const NAV_STYLES: [part: string, property: string, before: RegExp, value: string][] = [
  ['.screen-nav', 'background-color', /^var\(--ds-primary\b/, 'var(--ds-nav, var(--ds-primary, #4b3c82))'],
  ['.screen-nav', 'color', /^var\(--ds-on-primary\b/, 'var(--ds-on-nav, var(--ds-on-primary, #ffffff))'],
  ['.screen-link', 'color', /^var\(--ds-on-primary\b/, 'var(--ds-on-nav, var(--ds-on-primary, #ffffff))'],
];

/** Whether the text of a theme is lighter than its cards. */
export function isDark(theme: ThemeTokens): boolean {
  const [text, surface] = [theme['--ds-text'], theme['--ds-surface']].map((color) => plain(color));
  return isHex(text) && isHex(surface) && contrast(text, '#000000') > contrast(surface, '#000000');
}

/** Gives `:root` the tokens of a dark theme, or takes them away. Also after loading: the assistant changes themes too. */
export function matchDarkTheme(editor: Editor): void {
  const root = rootRule(editor);
  if (!root) return;
  const theme = readTheme(editor);
  const [accent, surface] = [plain(theme['--ds-primary']), plain(theme['--ds-surface'])];
  const readable = isHex(accent) && isHex(surface) && contrast(accent, surface) >= 4.5;
  const wanted: Record<string, string> = isDark(theme)
    ? { ...DARK_TOKENS, '--ds-nav-accent': readable ? 'var(--ds-primary)' : 'var(--ds-text)' } : {};
  const { ...style } = root.getStyle() as Record<string, string>;
  const names = Object.keys(DARK_TOKENS);
  if (names.some((name) => style[name] !== wanted[name])) {
    names.forEach((name) => delete style[name]);
    root.setStyle({ ...style, ...wanted });
  }
  if (!isDark(theme)) return;
  const parts = formerParts(editor);
  eachStyle(editor, (rule, selector, property, value) => {
    const part = parts.get(selector) ?? selector;
    const next = NAV_STYLES.find(([name, prop, before]) => name === part && prop === property && before.test(value))?.[3];
    if (next) rule.addStyle({ [property]: next });
  });
  const current = editor.Css.getRule('.screen-link-current') as CssRule | null;
  if (current && !current.getStyle().color) addRules(editor, CURRENT_LINK_CSS);
}

/** The open page in the default menu: a tint of the menu's text, in a dark theme of the accent. */
export const CURRENT_LINK_CSS =
  '.screen-link-current { background-color: color-mix(in srgb, var(--ds-nav-accent, currentColor) 20%, transparent); color: var(--ds-nav-accent, var(--ds-on-primary, #ffffff)); }';

// ---------------------------------------------------------------------------
// Projects saved before the rules read the variables
// ---------------------------------------------------------------------------

/**
 * What the default screens and buttons wrote before they read the theme, as `plain` spells it. A page that still has
 * the colours of the former default screens looks like them, whatever `:root` says.
 */
const FORMER_VALUES: [selector: RegExp, property: string, value: string, token: ThemeToken, color?: string][] = [
  [/^\.screen-layout$/, 'font-family', 'arial,sans-serif', '--ds-font', 'Arial, sans-serif'],
  [/^\.screen-nav$/, 'background', 'linear-gradient(135deg,#4b3c820%,#5a3d91100%)', '--ds-primary', '#4b3c82'],
  [/^\.screen-(nav|link)$/, 'color', '#ffffff', '--ds-on-primary'],
  [/^\.screen-content$/, 'background', '#f5f5f5', '--ds-background', '#f5f5f5'],
  [/^\.screen-title$/, 'color', '#333333', '--ds-text', '#333333'],
  [/^\.screen-intro$/, 'color', '#666666', '--ds-muted', '#666666'],
  [/^#/, 'background', 'linear-gradient(90deg,#2563eb0%,#1e40af100%)', '--ds-primary'],
];

/** Which theme colour a literal stands for, by the kind of property, most likely first. */
const COLOR_TOKENS: [property: RegExp, tokens: ThemeToken[]][] = [
  [/^background/, ['--ds-surface', '--ds-background', '--ds-primary', '--ds-accent', '--ds-secondary']],
  [/^border.*(?<!radius)$/, ['--ds-border', '--ds-primary', '--ds-accent', '--ds-muted']],
  [/^(color|fill|stroke)$/, ['--ds-text', '--ds-primary', '--ds-muted', '--ds-accent', '--ds-secondary']],
];

/** Rules whose text stands on the main colour. */
const ON_PRIMARY = /\.ds-(btn-primary|hero)\b/;

const COLOR = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|\bwhite\b|rgba?\([^)]*\)/gi;

/** A colour as `#rrggbb` and its opacity. The editor stores what the browser makes of a rule: `rgb(37, 99, 235)`. */
function readColor(color: string): [hex: string, alpha: number] {
  const text = color.toLowerCase();
  if (text === 'white') return ['#ffffff', 1];
  if (text.length === 4 && text.startsWith('#')) return [`#${[...text.slice(1)].map((digit) => digit + digit).join('')}`, 1];
  if (text.startsWith('#')) return [text, 1];
  const [red, green, blue, alpha = 1] = (text.match(/[\d.]+/g) ?? []).map(Number);
  return ['#' + [red, green, blue].map((v) => Math.round(v || 0).toString(16).padStart(2, '0')).join(''), alpha];
}

/** A value in one spelling, whether it was typed or written by the browser. */
const plain = (value: string): string =>
  value.replace(COLOR, (color) => {
    const [hex, alpha] = readColor(color);
    return alpha === 1 ? hex : color;
  }).replace(/[\s"']/g, '').toLowerCase();

/** Whether a style value has the main colour in it, by its variable or written out. */
export const holdsMainColor = (editor: Editor, value: string): boolean =>
  plain(resolveTheme(editor, value)).includes(plain(readTheme(editor)['--ds-primary']));

const formerValue = (selector: string, property: string, value: string) =>
  FORMER_VALUES.find(([s, p, v]) => p === property.replace(/^background-(image|color)$/, 'background') && s.test(selector) && v === plain(value));

/** The oldest default screens (the Library template) hold their look by id: the class each part would have today. */
function formerParts(editor: Editor): Map<string, string> {
  const parts = new Map<string, string>();
  const add = (part: Component, name: string) => parts.set(`#${part.getId()}`, name);
  editor.Pages.getAll().forEach((page) => page.getMainComponent().components().forEach((shell: Component) => {
    if (!shell.getClasses().includes('auto-page')) return;
    add(shell, '.screen-layout');
    shell.components().forEach((part: Component) => {
      if (part.getClasses().includes('auto-page-nav')) {
        add(part, '.screen-nav');
        part.findType('link').forEach((link) => add(link, '.screen-link'));
      } else if (part.getClasses().includes('auto-page-main')) {
        add(part, '.screen-content');
        part.components().forEach((child: Component) => {
          const name = { h1: '.screen-title', p: '.screen-intro' }[child.get('tagName') ?? ''];
          if (name) add(child, name);
        });
      }
    });
  }));
  return parts;
}

/** Every style of the project that the theme can reach, one property at a time. */
function eachStyle(editor: Editor, visit: (rule: CssRule, selector: string, property: string, value: string) => void): void {
  editor.Css.getAll().forEach((rule: CssRule) => {
    const selector = rule.selectorsToString();
    if (selector === ':root') return;
    Object.entries(rule.getStyle()).forEach(([property, value]) => {
      if (typeof value === 'string') visit(rule, selector, property, value);
    });
  });
}

/** The theme a user sees: that of `:root`, with the colours of former default screens that do not read it yet. */
export function shownTheme(editor: Editor): ThemeTokens {
  const shown = readTheme(editor);
  const parts = formerParts(editor);
  eachStyle(editor, (_rule, selector, property, value) => {
    const [, , , token, look] = formerValue(parts.get(selector) ?? selector, property, value) ?? [];
    if (token && look) shown[token] = look;
  });
  return shown;
}

/** The page itself and the assistant's menu bar: their colours are the theme's, although older pages hold them by id. */
function themedElements(editor: Editor): Set<string> {
  const ids = new Set<string>();
  editor.Pages.getAll().forEach((page) => {
    const wrapper = page.getMainComponent();
    ids.add(`#${wrapper.getId()}`);
    wrapper.components().forEach((part: Component) => {
      if (part.getClasses().includes('assistant-nav-header')) part.onAll((inner: Component) => ids.add(`#${inner.getId()}`));
    });
  });
  return ids;
}

/** Rules of the design system, the default screens and the assistant's menu; the others belong to a design of its own. */
const OWN_RULE = /^#|\.(ds|screen|assistant)-/;

/**
 * Rules of older and agent-made projects repeat the theme's values instead of reading the variables, so a change of
 * `:root` alone would not show. Where a class rule holds the present value of a token that is about to change, it gets
 * the variable. Any other value was chosen by someone and stays, and so do the styles of a single element (`#id`).
 * A rule of a design of its own follows as a whole or not at all: its text was chosen for its background. A part that
 * keeps its background keeps the text in it too, also the text it had from the page.
 */
function adoptVariables(editor: Editor, current: ThemeTokens, changes: Partial<ThemeTokens>): void {
  const elements = themedElements(editor);
  const parts = formerParts(editor);
  const themed = new Map<CssRule, Record<string, string>>();
  const mixed = new Set<CssRule>();
  const bands = new Map<string, CssRule>();
  eachStyle(editor, (rule, selector, property, value) => {
    const set = (style: Record<string, string>) => themed.set(rule, { ...themed.get(rule), ...style });
    const token = formerValue(parts.get(selector) ?? selector, property, value)?.[3];
    if (token) {
      if (!(token in changes)) return;
      if (!property.startsWith('background')) return set({ [property]: `var(${token})` });
      set({ [property]: '', 'background-color': `var(${token})` });
      if (plain(String(rule.getStyle().color)) === '#ffffff') set({ color: 'var(--ds-on-primary)' });
    } else if (!selector.startsWith('#') || elements.has(selector)) {
      const next = themedValue(selector, property, value, current, changes, rule.getStyle());
      if (next === undefined) {
        mixed.add(rule);
        if (property.startsWith('background')) bands.set(selector, rule);
      } else if (next !== value) set({ [property]: next });
    }
  });
  const inBand = (selector: string) => [...bands.keys()].some((band) => selector.startsWith(`${band} `));
  themed.forEach((style, rule) => mixed.has(rule) || inBand(rule.selectorsToString()) || rule.addStyle(style));
  if (!('--ds-text' in changes)) return;
  bands.forEach((rule) => {
    if (!rule.getStyle().color) rule.addStyle({ color: current['--ds-text'] });
  });
}

/** The value with variables for the theme's own values; undefined when it holds a colour that is not the theme's. */
function themedValue(
  selector: string, property: string, value: string, current: ThemeTokens, changes: Partial<ThemeTokens>, style: Record<string, unknown>,
): string | undefined {
  if (value.includes('var(')) return value;
  const same = (token: ThemeToken) => plain(value) === plain(current[token]);
  const read = (token: ThemeToken) => (same(token) && token in changes ? `var(${token})` : value);

  if (property.endsWith('radius')) return read('--ds-radius');
  if (property === 'font-family') return read(/heading|kpi-value/.test(selector) ? '--ds-font-heading' : '--ds-font');
  const background = String(style['background-color'] ?? style.background ?? '');
  if (property === 'color' && same('--ds-on-primary') && (ON_PRIMARY.test(selector) || sameColor(background, current['--ds-primary']))) {
    return read('--ds-on-primary');
  }

  const tokens = COLOR_TOKENS.find(([pattern]) => pattern.test(property))?.[1];
  if (!tokens) return value;
  let foreign = false;
  const next = value.replace(COLOR, (color) => {
    const [hex, alpha] = readColor(color);
    const token = tokens.find((name) => plain(current[name]) === hex);
    if (!token) foreign ||= alpha === 1;
    if (!token || !(token in changes)) return color;
    if (alpha === 1) return `var(${token})`;
    // A tint of the main colour or accent; a see-through white is no tint of the cards
    return /primary|accent/.test(token) ? `color-mix(in srgb, var(${token}) ${Math.round(alpha * 100)}%, transparent)` : color;
  });
  return foreign && !OWN_RULE.test(selector) ? undefined : next;
}
