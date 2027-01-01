/**
 * The model overview showed the raw text `assistant.modelOverview.showInDiagram`
 * as a tooltip: the key was in no locale file and the call gave no default. The
 * parity test compares the locale files with each other and cannot see that.
 */
import { expect, it } from 'vitest';

import en from '../../../../../../i18n/en/webapp.json';

const sources = import.meta.glob('../../../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

const keysOf = (tree: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    value && typeof value === 'object' ? keysOf(value as Record<string, unknown>, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
const known = new Set(keysOf(en).flatMap((key) => [key, key.replace(PLURAL_SUFFIX, '')]));

/** The rest of a call's arguments, from just after the key to the closing parenthesis. */
const restOfCall = (text: string, from: number): string => {
  let depth = 1;
  let end = from;
  while (end < text.length && depth > 0) {
    if (text[end] === '(') depth += 1;
    if (text[end] === ')') depth -= 1;
    end += 1;
  }
  return text.slice(from, end - 1);
};

it('every static t() key is in the English file or has a default text', () => {
  const missing: string[] = [];
  let calls = 0;
  for (const [file, text] of Object.entries(sources)) {
    if (file.includes('__tests__')) continue;
    // A file may shorten its keys: const t = (key: string) => i18n.t(`editors.gui.traits.${key}`)
    const prefix = /const t = \(key[^=]*\)[^=]*=> i18n\.t\(`([\w.]+\.)\$\{key\}`/.exec(text)?.[1];
    const key = prefix ? /(?<![\w$])t\(\s*(['"])([\w-]+(?:\.[\w-]+)*)\1/g : /(?<![\w$])t\(\s*(['"])([\w-]+(?:\.[\w-]+)+)\1/g;
    for (const match of text.matchAll(key)) {
      calls += 1;
      const rest = restOfCall(text, match.index + match[0].length);
      const hasDefault = /^\s*,\s*['"`]/.test(rest) || /\bdefaultValue\b/.test(rest);
      if (!known.has(match[2]) && !known.has(`${prefix}${match[2]}`) && !hasDefault) missing.push(`${match[2]} (${file})`);
    }
  }
  expect(calls).toBeGreaterThan(500);
  expect(missing).toEqual([]);
});
