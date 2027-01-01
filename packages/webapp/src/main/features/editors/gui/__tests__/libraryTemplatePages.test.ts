/** The pages of the bundled library project: their phone layout, heading and Style Manager edits. */
import { describe, expect, it } from 'vitest';

import libraryProject from '../../../../templates/pattern/project/library_full_stack.json';

const data = libraryProject.project.diagrams.GUINoCodeDiagram[0].model as any;
const PHONE = '(max-width: 640px)';

const find = (node: any, tagName: string): any =>
  node?.tagName === tagName ? node : (node?.components ?? []).map((child: any) => find(child, tagName)).find(Boolean);
const rootOf = (page: any) => page.frames[0].component;
const classNames = (component: any) => (component.classes ?? []).map((c: any) => (typeof c === 'string' ? c : c.name));
const layoutOf = (page: any) => {
  const root = rootOf(page).components[0];
  const nav = find(root, 'nav');
  return { root, nav, links: nav.components[1], main: find(root, 'main') };
};
/** The style of the rule on one selector (`#id` or a class name), without media or for a phone. */
const styleOf = (selector: string, mediaText = '') =>
  data.styles.find((rule: any) => (rule.mediaText ?? '') === mediaText && classNames({ classes: rule.selectors })[0] === selector)?.style;

describe('pages of the bundled library project', () => {
  // The 250px sidebar stayed next to the content at 390px, so 140px were left for the table and its buttons.
  it('stack the sidebar above the content on a phone', () => {
    for (const page of data.pages) {
      const { root, nav, links, main } = layoutOf(page);
      expect(styleOf(classNames(root)[0], PHONE)).toMatchObject({ 'flex-direction': 'column', height: 'auto' });
      expect(styleOf(classNames(nav)[0], PHONE)).toMatchObject({ width: 'auto' });
      expect(styleOf(classNames(links)[0], PHONE)).toMatchObject({ 'flex-direction': 'row' });
      expect(styleOf(classNames(main)[0], PHONE)).toMatchObject({ padding: '16px' });
    }
  });

  // An `#id` rule and an inline style beat a class rule, and `!important` beats both.
  it('let the Style Manager change the phone layout', () => {
    for (const page of data.pages) {
      for (const element of Object.values(layoutOf(page))) {
        const phoneStyle = styleOf(classNames(element)[0], PHONE);
        const ownStyle = { ...styleOf(`#${element.attributes?.id}`), ...element.style };
        expect(Object.keys(phoneStyle).filter((property) => property in ownStyle)).toEqual([]);
        expect(JSON.stringify(phoneStyle)).not.toContain('!important');
      }
    }
  });

  it('carry no BESSER heading or copyright line', () => {
    for (const page of data.pages) {
      expect(find(rootOf(page), 'h2').components[0].content).toBe('Library');
      // A rename of the project reaches this header too (defaultScreens.ts).
      expect(find(rootOf(page), 'h2')).toMatchObject({ classes: ['screen-app-name'], appName: 'Library' });
      expect(JSON.stringify(page)).not.toContain('All rights reserved');
    }
  });
});
