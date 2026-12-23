import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { setTheme } from '../theme-switcher';

/** The design tokens of styles.css, read as text: jsdom does not resolve custom properties. */
const webapp = path.resolve(__dirname, '../../../../..');
const read = (file: string) => readFileSync(path.resolve(webapp, file), 'utf8');
const css = read('src/main/styles.css');
const block = (selector: string): Record<string, string> => {
  const start = css.indexOf(`\n${selector} {`);
  const body = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1], m[2]]));
};
const light = block(':root');
const themes = { light, dark: { ...light, ...block("[data-theme='dark']") } };

const luminance = (triplet: string) => {
  const [h, s, l] = triplet.split(/\s+/).map(parseFloat);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - (s / 100) * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const SURFACES = ['background', 'card', 'popover', 'muted', 'secondary', 'accent'];
const INKS = ['foreground', 'muted-foreground', 'brand', 'primary', 'destructive', 'warning', 'success', 'info'];
const SOLIDS = ['primary', 'brand', 'destructive', 'warning', 'success', 'info'];

describe('design tokens', () => {
  it.each(Object.entries(themes))('give text at least 4.5:1, %s', (_, tokens) => {
    const pairs = [
      ...SURFACES.flatMap((surface) => INKS.map((ink) => [ink, surface])),
      ...SOLIDS.map((solid) => [`${solid}-foreground`, solid]),
    ];
    const low = pairs.filter(([ink, surface]) => !(contrast(tokens[`--${ink}`], tokens[`--${surface}`]) >= 4.5));
    expect(low).toEqual([]);
  });

  it('exist for every colour, size and shadow the code reads', () => {
    const files = (readdirSync(path.join(webapp, 'src'), { recursive: true }) as string[])
      .filter((file) => /\.(css|tsx?)$/.test(file) && !file.includes('__tests__'))
      .map((file) => read(path.join('src', file)).replace(/\/\*[\s\S]*?\*\//g, ''));
    const used = [...files, read('tailwind.config.ts')].flatMap((text) => [
      ...[...text.matchAll(/hsl\(var\((--[\w-]+)/g)].map((m) => m[1]),
      ...[...text.matchAll(/var\((--(?:text|shadow)-[\w-]+)/g)].map((m) => m[1]),
    ]);
    expect(used.length).toBeGreaterThan(50);
    expect([...new Set(used)].filter((name) => !(name in light))).toEqual([]);
  });
});

describe('setTheme', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('dark');
  });

  it('sets the flags the tokens key on, writes no colours, and ignores an unknown theme', () => {
    const root = document.documentElement;
    setTheme('dark');
    expect([root.getAttribute('data-theme'), root.classList.contains('dark')]).toEqual(['dark', true]);
    expect(root.getAttribute('style') ?? '').toBe('');
    setTheme('sepia');
    expect(root.getAttribute('data-theme')).toBe('dark');
    setTheme('light');
    expect([root.getAttribute('data-theme'), root.classList.contains('dark')]).toEqual(['light', false]);
  });
});
