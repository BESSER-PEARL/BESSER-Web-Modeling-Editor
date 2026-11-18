import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The page system builds its modals and page list with innerHTML, and the app's i18next does not
 * escape interpolations (escapeValue: false, for React). A page or profile name is user content
 * (and arrives with imported or pulled projects), so it must go through escapeHtml before it
 * reaches a translated string or a template that becomes HTML.
 */
const source = fs.readFileSync(path.resolve(__dirname, '..', 'setupPageSystem.ts'), 'utf8');

describe('setupPageSystem: names are escaped before they become HTML', () => {
  it('passes no raw page or profile name into a translation that becomes a modal', () => {
    for (const key of ['deleteVariantDescription', 'createVariantDescription', 'personalizingDescription']) {
      const call = source.slice(source.indexOf(`'editors.gui.pages.${key}'`)).split(')')[0] + ')';
      expect(call, key).toContain('escapeHtml(');
      expect(call, key).not.toMatch(/:\s*(?:page\.getName\(|profile\.name)/);
    }
  });

  it('escapes the fallback page label', () => {
    expect(source).toContain('${escapeHtml(label)}');
    expect(source).not.toMatch(/gjs-page-name">\$\{label\}/);
  });
});
