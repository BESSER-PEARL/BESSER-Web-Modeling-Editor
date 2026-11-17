import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setTheme } from '../theme-switcher';

const root = document.documentElement;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
  root.removeAttribute('style');
});

describe('setTheme', () => {
  it('flips the theme flags and writes no colours inline', () => {
    setTheme('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.getAttribute('style') ?? '').toBe('');

    setTheme('light');
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
  });

  it('ignores an unknown theme', () => {
    setTheme('sepia');
    expect(root.hasAttribute('data-theme')).toBe(false);
  });
});

describe('the token stylesheet', () => {
  const css = readFileSync(path.resolve(__dirname, '../../../styles.css'), 'utf8');
  const library = readFileSync(path.resolve(__dirname, '../../../../../../library/lib/styles/theme.ts'), 'utf8');

  it('defines every --besser-* colour the diagram library reads', () => {
    const libraryVars = new Set(library.match(/--besser-[a-z-]+/g));
    const libraryFallbacks = readFileSync(
      path.resolve(__dirname, '../../../../../../library/lib/styles/app.css'),
      'utf8',
    );
    const missing = [...libraryVars].filter(
      (name) => !new RegExp(`${name}:`).test(css) && !new RegExp(`${name}:`).test(libraryFallbacks),
    );
    expect(missing).toEqual([]);
  });

  it('keeps colour tokens as full colour values', () => {
    expect(css).not.toMatch(/hsl\(var\(--/);
    expect(css).toMatch(/--brand: hsl\(193 45% 38%\);/);
  });
});
