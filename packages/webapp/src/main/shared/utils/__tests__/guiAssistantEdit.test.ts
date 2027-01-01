import { describe, expect, it } from 'vitest';
import { mergeGuiEdit, pageToShow } from '../guiAssistantEdit';
import type { GrapesJSProjectData } from '../../types/project';

const page = (id: string, text: string, extra: object = {}) => ({
  id, name: id, frames: [{ component: { type: 'wrapper', components: [{ tagName: 'h1', content: text }] } }], ...extra,
});
const gui = (pages: object[], styles: object[] = [], extra: object = {}) =>
  ({ pages, styles, assets: [], symbols: [], version: '1', ...extra }) as GrapesJSProjectData;
const texts = (model: GrapesJSProjectData) =>
  Object.fromEntries(model.pages.map((p: any) => [p.id, p.frames[0].component.components[0].content]));

const base = gui([page('Books', 'Books'), page('Authors', 'Authors')]);

describe('pageToShow', () => {
  it('stays on the open page unless the change is elsewhere', () => {
    const pages = ['Books', 'Authors'];
    expect(pageToShow('Authors', ['Authors'], [], false, pages)).toBe('Authors');
    expect(pageToShow('Authors', [], [], false, pages)).toBe('Authors');
    expect(pageToShow('Authors', ['Books'], [], false, pages)).toBe('Books');
    expect(pageToShow('Authors', ['Books'], [], true, pages)).toBe('Authors');
    expect(pageToShow('Gone', ['Gone'], [], false, pages)).toBeUndefined();
  });

  it('opens a page the change added, although the menu of the open page changed too', () => {
    const pages = ['Books', 'Authors', 'Reviews'];
    expect(pageToShow('Books', pages, ['Reviews'], false, pages)).toBe('Reviews');
    expect(pageToShow('Books', pages, ['Reviews'], true, pages)).toBe('Books');
  });
});

describe('mergeGuiEdit', () => {
  it('keeps what the user typed on another page while the assistant answered', () => {
    const reply = gui([page('Books', 'Books'), page('Authors', 'Our authors')]);
    const live = gui([page('Books', 'Typed while waiting'), page('Authors', 'Authors')]);
    for (const changedPages of [['Authors'], undefined]) {
      const merged = mergeGuiEdit({ reply, base, live, changedPages });
      expect(texts(merged.model)).toEqual({ Books: 'Typed while waiting', Authors: 'Our authors' });
      expect(merged).toMatchObject({ changed: ['Authors'], clashes: [] });
    }
  });

  it('names a page both changed, and keeps the version of the user when asked to', () => {
    const reply = gui([page('Books', 'Our books'), page('Authors', 'Authors')]);
    const live = gui([page('Books', 'Typed while waiting'), page('Authors', 'Authors')]);
    const merged = mergeGuiEdit({ reply, base, live, changedPages: ['Books'] });
    expect(merged.clashes).toEqual([{ id: 'Books', name: 'Books' }]);
    expect(texts(merged.model).Books).toBe('Our books');
    const kept = mergeGuiEdit({ reply, base, live, changedPages: ['Books'], keep: ['Books'] });
    expect(texts(kept.model).Books).toBe('Typed while waiting');
    expect(kept.changed).toEqual([]);
  });

  it('does not take the method buttons an older agent writes on every page for a change', () => {
    const table = (buttons?: string) => ({ type: 'table', attributes: { id: 't', 'data-method-buttons': buttons } });
    const withTable = (id: string, buttons?: string) => page(id, id, { widgets: [table(buttons)] });
    const merged = mergeGuiEdit({
      base: gui([withTable('Books')]), live: gui([withTable('Books')]), reply: gui([withTable('Books', '[]')]),
    });
    expect(merged.changed).toEqual([]);
  });

  it('adds, removes and orders the pages of both sides', () => {
    const reply = gui([page('Authors', 'Authors'), page('Books', 'Books'), page('Loans', 'Loans')]);
    const live = gui([page('Books', 'Books'), page('Authors', 'Authors'), page('Mine', 'Mine')]);
    const added = mergeGuiEdit({ reply, base, live, changedPages: ['Loans'] });
    expect(added.model.pages.map((p: any) => p.id)).toEqual(['Authors', 'Books', 'Loans', 'Mine']);
    const removed = mergeGuiEdit({ reply: gui([page('Books', 'Books')]), base, live, changedPages: [] });
    expect(removed.model.pages.map((p: any) => p.id)).toEqual(['Books', 'Mine']);
    expect(removed.changed).toEqual(['Authors']);
    // The user moved a page and deleted one: neither comes back.
    const moved = gui([page('Authors', 'Authors'), page('Books', 'Books')]);
    expect(mergeGuiEdit({ reply: base, base, live: moved, changedPages: [] }).model.pages[0].id).toBe('Authors');
    const deleted = gui([page('Books', 'Books')]);
    expect(mergeGuiEdit({ reply: base, base, live: deleted, changedPages: ['Authors'] }).model.pages).toHaveLength(1);
  });

  it('merges style rules per property and keeps the rules of the user', () => {
    const rule = (name: string, style: object) => ({ selectors: [{ name }], style });
    const before = gui([], [rule('ds-page', { color: 'black', margin: '0' }), rule('old', { color: 'red' })]);
    const live = gui([], [
      { selectors: ['ds-page'], style: { color: 'black', margin: '9px' } }, rule('old', { color: 'red' }), { selectors: ['#i1'], style: { width: '1px' } },
    ]);
    const reply = gui([], [rule('ds-page', { color: 'blue', margin: '0' }), rule('new', { color: 'green' })]);
    expect(mergeGuiEdit({ reply, base: before, live, changedPages: [] }).model.styles).toEqual([
      { selectors: ['ds-page'], style: { margin: '9px', color: 'blue' } },
      rule('new', { color: 'green' }),
      { selectors: ['#i1'], style: { width: '1px' } },
    ]);
  });

  it('undoes an edit without losing what came after it', () => {
    const edited = gui([page('Books', 'Books'), page('Authors', 'Our authors')]);
    const live = gui([page('Books', 'Typed later'), page('Authors', 'Our authors')]);
    const undone = mergeGuiEdit({ reply: base, base: edited, live });
    expect(texts(undone.model)).toEqual({ Books: 'Typed later', Authors: 'Authors' });
  });

  it('replaces the blank page a new GUI opens with', () => {
    const blank = (id?: string) => ({ id, name: 'Home', frames: [{ component: { type: 'wrapper', components: [] } }] });
    for (const sent of [gui([]), gui([blank()])]) {
      const merged = mergeGuiEdit({ reply: base, base: sent, live: gui([blank('x1')]), changedPages: undefined });
      expect(merged.model.pages.map((p: any) => p.id)).toEqual(['Books', 'Authors']);
      expect(merged.clashes).toEqual([]);
    }
  });

  it('takes the reply over when nothing is known of what was sent', () => {
    const reply = gui([page('Home', 'Home')]);
    expect(mergeGuiEdit({ reply, live: base }).model.pages.map((p: any) => p.id)).toEqual(['Home']);
  });
});
