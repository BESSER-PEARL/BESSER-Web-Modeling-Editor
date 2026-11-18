import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { DESKTOP_LANGUAGES, desktopStrings, interpolate, resolveLanguage, translate } from '../src/i18n/desktopI18n';
import { normalizeSettings } from '../src/settings/settings';

const staticDir = path.join(__dirname, '..', 'static');

describe('desktop translations', () => {
  it('follows the editor language, else the system one, else English', () => {
    expect(resolveLanguage('de', 'fr-FR')).toBe('de');
    expect(resolveLanguage('', 'fr-FR')).toBe('fr');
    expect(resolveLanguage(undefined, 'pt_BR')).toBe('en');
    expect(resolveLanguage('xx', 'lb-LU')).toBe('lb');
  });

  it('has every English key in every language', () => {
    const keys = Object.keys(desktopStrings('en'));
    for (const language of DESKTOP_LANGUAGES) expect(Object.keys(desktopStrings(language))).toEqual(keys);
  });

  it('fills placeholders and falls back to the key', () => {
    expect(interpolate('{{a}} and {{b}}', { a: 1 })).toBe('1 and {{b}}');
    expect(translate('fr', 'about.version', { version: '9' })).toBe('Version 9');
    expect(translate('es', 'no.such.key')).toBe('no.such.key');
  });

  it('every key the pages use exists', () => {
    const known = new Set(Object.keys(desktopStrings('en')));
    const used = new Set<string>();
    for (const file of fs.readdirSync(staticDir)) {
      const text = fs.readFileSync(path.join(staticDir, file), 'utf8');
      if (file.endsWith('.html')) {
        for (const m of text.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)) used.add(m[1]);
      } else if (file.endsWith('.js')) {
        for (const m of text.matchAll(/\bt\('([\w.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
      }
    }
    expect(used.size).toBeGreaterThan(40);
    expect([...used].filter((key) => !known.has(key))).toEqual([]);
  });

  it('keeps only a supported language in settings', () => {
    expect(normalizeSettings({ language: 'ca' }).language).toBe('ca');
    expect(normalizeSettings({ language: 'klingon' }).language).toBe('');
  });
});
