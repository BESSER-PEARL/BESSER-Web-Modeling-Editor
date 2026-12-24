/**
 * The versions of a page for user profiles: what is on the canvas is the open version, the other ones are stored. Nothing
 * a person made in any of them may be lost, by an edit of the assistant, its undo, or the app that is generated.
 */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAssistantGui, saveToDiagram, type LoadedGui } from '../GraphicalUIEditor';
import { switchVariant } from '../setup/setupPageSystem';
import { buildVersionGuiModel } from '../../../../shared/utils/buildWebAppVersions';
import { setGlobalConfirmHandler } from '../../../../shared/services/confirm/globalConfirm';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../../shared/types/project';

const text = (content: string) => ({ tagName: 'p', type: 'text', content });
const page = (id: string, ...texts: string[]) => ({
  id, name: id, frames: [{ component: { type: 'wrapper', components: texts.map(text) } }],
});
const variant = (id: string, ...texts: string[]) => ({
  id, profileId: `profile-${id}`, profileName: id, snapshot: { components: texts.map(text), css: [] },
});
const gui = (...pages: object[]) => ({ pages, styles: [], assets: [], symbols: [], version: '1' }) as any;
/** Overview has a version for Ana; its base is open. */
const overview = (...texts: string[]) => ({
  ...page('Overview', ...texts),
  besserPageVariants: JSON.stringify([variant('ana', 'For Ana')]),
  besserBaseSnapshot: JSON.stringify({ components: texts.map(text), css: [] }),
});
const sent = gui(overview('For all'), page('Books', 'Our books'));

let editor: Editor;
let loaded: LoadedGui;
let project: ReturnType<typeof createDefaultProject>;
const ask = vi.fn();
const load = (request: object) => loadAssistantGui(editor, request as never, loaded);
const live = (id: string) => editor.Pages.get(id)!;
const texts = (id: string) => live(id).getMainComponent().components().map((c: any) => c.get('content'));
const type = (id: string, content: string) => live(id).getMainComponent().append(text(content));
const show = (id: string, variantId: string | null) => switchVariant(editor, live(id), variantId);
const stored = () => ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model as any;
/** The texts of a page in the app of a profile, or in the base app. */
const inApp = (id: string, profile: string | null) => {
  saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
  return buildVersionGuiModel(stored(), profile && `profile-${profile}`)
    .pages.find((p: any) => p.id === id)!.frames[0].component.components.map((c: any) => c.content);
};

beforeEach(async () => {
  localStorage.clear();
  project = createDefaultProject('P', '', 'me');
  ProjectStorageRepository.saveProject(project);
  editor = grapesjs.init({ headless: true, storageManager: false });
  editor.getModel().set('ready', true); // a headless editor never says so
  loaded = {};
  ask.mockReset();
  setGlobalConfirmHandler(ask);
  await load({ model: sent });
});
afterEach(() => {
  setGlobalConfirmHandler(null);
  editor.destroy();
});

describe('the versions of a page in the generated app', () => {
  it('have what the assistant changed, also when another page is open', async () => {
    await load({ model: gui(overview('For all', 'New'), page('Books', 'Our books')), base: sent, changedPages: ['Overview'] });
    editor.Pages.select('Books');
    expect(inApp('Overview', null)).toEqual(['For all', 'New']);
    expect(inApp('Overview', 'ana')).toEqual(['For Ana']);
  });

  it('have what a person changed before opening another page', () => {
    show('Overview', 'ana');
    type('Overview', 'Mine for Ana');
    editor.Pages.select('Books');
    expect(inApp('Overview', 'ana')).toEqual(['For Ana', 'Mine for Ana']);
    expect(inApp('Overview', null)).toEqual(['For all']);
  });
});

describe('Ctrl+Z after another version was opened', () => {
  // It brought the content of the former version back into the open one, whose own was gone at the next switch.
  it('stops at the version', () => {
    show('Overview', 'ana');
    editor.UndoManager.undo();
    show('Overview', null);
    show('Overview', 'ana');
    expect(texts('Overview')).toEqual(['For Ana']);
    type('Overview', 'Mine for Ana');
    editor.UndoManager.undo();
    editor.UndoManager.undo();
    expect(texts('Overview')).toEqual(['For Ana']);
    show('Overview', null);
    expect(texts('Overview')).toEqual(['For all']);
  });
});

describe('an edit of the assistant and the versions of a page', () => {
  const edited = gui(overview('Changed'), page('Books', 'Our books'));

  it('lands in the version it was made for when the user opened another one meanwhile', async () => {
    show('Overview', 'ana');
    await load({ model: edited, base: sent, changedPages: ['Overview'] });
    expect(ask).not.toHaveBeenCalled();
    expect(texts('Overview')).toEqual(['For Ana']);
    expect(inApp('Overview', null)).toEqual(['Changed']);
    show('Overview', null);
    expect(texts('Overview')).toEqual(['Changed']);
    show('Overview', 'ana');
    expect(texts('Overview')).toEqual(['For Ana']);
  });

  it('keeps what the user changed in the other versions meanwhile, and a version made meanwhile', async () => {
    show('Overview', 'ana');
    type('Overview', 'Mine for Ana');
    show('Overview', null);
    live('Overview').set('besserPageVariants' as never, JSON.stringify(
      [...JSON.parse(live('Overview').get('besserPageVariants' as never) as string), variant('ben', 'For Ben')]) as never);
    await load({ model: edited, base: sent, changedPages: ['Overview'] });
    expect(ask).not.toHaveBeenCalled();
    expect(texts('Overview')).toEqual(['Changed']);
    expect(inApp('Overview', 'ana')).toEqual(['For Ana', 'Mine for Ana']);
    expect(inApp('Overview', 'ben')).toEqual(['For Ben']);
  });

  it('is undone in its version only', async () => {
    const { undo } = await load({ model: edited, base: sent, changedPages: ['Overview'] });
    show('Overview', 'ana');
    type('Overview', 'Mine for Ana');
    await load({ ...undo!, source: 'user' });
    expect(ask).not.toHaveBeenCalled();
    expect(texts('Overview')).toEqual(['For Ana', 'Mine for Ana']);
    expect(inApp('Overview', null)).toEqual(['For all']);
    expect(inApp('Overview', 'ana')).toEqual(['For Ana', 'Mine for Ana']);
  });

  it('is left out when the user deleted its version', async () => {
    show('Overview', 'ana');
    const base = structuredClone(sent);
    base.pages[0] = { ...base.pages[0], besserActiveVariantId: 'ana', frames: page('Overview', 'For Ana').frames };
    const model = structuredClone(base);
    model.pages[0].frames = page('Overview', 'Changed for Ana').frames;
    show('Overview', null);
    live('Overview').set('besserPageVariants' as never, '[]' as never);
    await load({ model, base, changedPages: ['Overview'] });
    expect(texts('Overview')).toEqual(['For all']);
  });

  it('asks before it removes a page with a version the user changed meanwhile', async () => {
    show('Overview', 'ana');
    type('Overview', 'Mine for Ana');
    show('Overview', null);
    ask.mockResolvedValue(false);
    await load({ model: gui(page('Books', 'Our books')), base: sent, changedPages: [] });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(inApp('Overview', 'ana')).toEqual(['For Ana', 'Mine for Ana']);
  });
});

describe('the menus of the stored versions', () => {
  const menu = (...names: string[]) => ({
    tagName: 'nav', classes: ['ds-nav'],
    components: names.map((name) => ({
      tagName: 'a', type: 'link', attributes: { href: `/${name.toLowerCase()}`, 'data-navigate-to': `page:${name}` }, components: [{ type: 'textnode', content: name }],
    })),
  });
  const withMenu = (id: string, ...names: string[]) => ({ ...page(id), route_path: `/${id.toLowerCase()}`, frames: [{ component: { type: 'wrapper', components: [menu(...names)] } }] });
  const versioned = (...names: string[]) => ({
    ...withMenu('Overview', ...names),
    besserPageVariants: JSON.stringify([{ ...variant('ana'), snapshot: { components: [menu('Overview', 'Books')], css: [] } }]),
    besserBaseSnapshot: JSON.stringify({ components: [menu('Overview', 'Books')], css: [] }),
  });
  const labels = (profile: string | null) => {
    saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    return buildVersionGuiModel(stored(), profile && `profile-${profile}`).pages.find((p: any) => p.id === 'Overview')!.frames[0].component.components[0].components
      .map((link: any) => link.components?.[0].content ?? link.content);
  };

  /** Every page with a version for Ana, all with the same menu; its first link has another text than the page it opens. */
  const versionedShop = (...names: string[]) => {
    const home = { tagName: 'a', type: 'link', attributes: { href: '/' }, components: [{ type: 'textnode', content: 'Acme' }] };
    const full = { ...menu(...names), components: [home, ...menu(...names).components] };
    return gui(...names.map((name) => ({
      ...withMenu(name), frames: [{ component: { type: 'wrapper', components: [full] } }],
      besserPageVariants: JSON.stringify([{ ...variant('ana'), snapshot: { components: [full], css: [] } }]),
      besserBaseSnapshot: JSON.stringify({ components: [full], css: [] }),
    })));
  };
  const menusOf = () => stored().pages.map((p: any) => [p.frames[0].component, JSON.parse(p.besserPageVariants)[0].snapshot]
    .map((root) => root.components[0].components.map((link: any) => `${link.components?.[0].content ?? link.content} ${link.attributes.href}`)));

  it.each([
    ['replaces all pages', () => gui(withMenu('Home', 'Home'))],
    // Another page at an address the former one had
    ['replaces all pages by some with the same names', () => {
      const other = gui(withMenu('Books', 'Books'), withMenu('Home', 'Home'));
      other.pages[0].id = 'new-books';
      return other;
    }],
    ['removes a page', () => {
      const other = versionedShop('Overview', 'Books');
      other.pages.pop();
      return other;
    }],
  ])('are as before when an edit that %s is undone, also twice', async (_edit, edited) => {
    const first = versionedShop('Overview', 'Books');
    editor.loadProjectData(structuredClone(first));
    saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    const before = menusOf();
    expect(before[1][1]).toEqual(['Acme /', 'Overview /overview', 'Books /books']);
    for (let round = 0; round < 2; round++) {
      const { undo } = await load({ model: edited() });
      await load({ ...undo!, source: 'user' });
      saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
      expect(menusOf()).toEqual(before);
    }
  });

  it('get no second link to a page they linked to before there was one', async () => {
    const all = ['Overview', 'Books', 'Reports'];
    const first = versionedShop(...all);
    first.pages.pop();
    editor.loadProjectData(structuredClone(first));
    const edited = structuredClone(first);
    edited.pages.push(withMenu('Reports', ...all));
    await load({ model: edited });
    expect(labels('ana')).toEqual(['Acme', ...all]);
  });

  it('list a new page the app opens with, though a link to "/" opens it too', async () => {
    const first = versionedShop('Overview', 'Books');
    editor.loadProjectData(structuredClone(first));
    const edited = structuredClone(first);
    edited.pages.push({ ...withMenu('Welcome', 'Overview', 'Books', 'Welcome'), is_main_page: true });
    await load({ model: edited });
    expect(labels('ana')).toEqual(['Acme', 'Overview', 'Books', 'Welcome']);
  });

  it('keep a link to "/" when the first page is removed and brought back', async () => {
    const first = versionedShop('Overview', 'Books', 'Reports');
    editor.loadProjectData(structuredClone(first));
    saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    const before = menusOf();
    const edited = structuredClone(first);
    edited.pages.shift();
    const { undo } = await load({ model: edited });
    await load({ ...undo!, source: 'user' });
    saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    expect(menusOf()).toEqual(before);
  });

  it('follow the pages the assistant adds, renames and removes, and an undo of it', async () => {
    const first = gui(versioned('Overview', 'Books'), withMenu('Books', 'Overview', 'Books'));
    editor.loadProjectData(structuredClone(first));
    loaded.gui = { given: [first], written: editor.getProjectData() as any };
    const all = ['Overview', 'Books', 'Reports'];
    const added = gui(versioned(...all), withMenu('Books', ...all), withMenu('Reports', ...all));
    const { undo, otherVersions } = await load({ model: added, base: first, changedPages: all });
    expect(otherVersions).toEqual([]);
    expect([labels(null), labels('ana')]).toEqual([all, all]);
    await load({ ...undo!, source: 'user' });
    expect([labels(null), labels('ana')]).toEqual([['Overview', 'Books'], ['Overview', 'Books']]);

    const now = stored();
    const renamed = structuredClone(now);
    renamed.pages[1].name = 'Library';
    for (const p of renamed.pages) p.frames[0].component.components[0].components[1].components[0].content = 'Library';
    await load({ model: renamed, base: now, changedPages: ['Overview', 'Books'] });
    expect([labels(null), labels('ana')]).toEqual([['Overview', 'Library'], ['Overview', 'Library']]);
  });
});

describe('the pages whose other versions stay as they were', () => {
  it('are named, also when the edit adds a page', async () => {
    const one = gui(overview('Changed'), page('Books', 'Our books'));
    expect((await load({ model: one, base: sent, changedPages: ['Overview'] })).otherVersions).toEqual(['Overview']);
    const two = gui(overview('Again'), page('Books', 'Our books'), page('Reports', 'New'));
    expect((await load({ model: two, base: one, changedPages: ['Overview', 'Reports'] })).otherVersions).toEqual(['Overview']);
    const now = stored();
    const three = structuredClone(now);
    three.pages[1].frames[0].component.components[0].content = 'Changed';
    expect((await load({ model: three, base: now, changedPages: ['Books'] })).otherVersions).toEqual([]);
  });
});

describe('what a page stores', () => {
  it('has no second copy when the page has no versions, also in a project that has one', () => {
    live('Books').set('besserBaseSnapshot' as never, '{"components":[],"css":[]}' as never);
    saveToDiagram(editor, project.id, project.diagrams.GUINoCodeDiagram[0].id);
    const [withVersions, without] = stored().pages;
    expect(without).not.toHaveProperty('besserBaseSnapshot');
    expect(withVersions).toHaveProperty('besserBaseSnapshot');
  });

  it('keeps the measured font sizes of a version when the page is not on the canvas', () => {
    const sizes = { '#a': 12 };
    live('Overview').set('besserBaseSnapshot' as never, JSON.stringify({ components: [text('For all')], css: [], fontSizes: sizes }) as never);
    show('Overview', 'ana');
    expect(JSON.parse(live('Overview').get('besserBaseSnapshot' as never) as string).fontSizes).toEqual(sizes);
  });
});

describe('two edits of one turn', () => {
  it('leave what the user changed between them when they are undone, newest first', async () => {
    const one = gui(overview('One'), page('Books', 'Our books'));
    const first = (await load({ model: one, base: sent, changedPages: ['Overview'] })).undo!;
    type('Books', 'Mine');
    const second = (await load({ model: gui(overview('Two'), page('Books', 'Our books')), base: one, changedPages: ['Overview'] })).undo!;
    await load({ ...second, source: 'user' });
    await load({ ...first, source: 'user' });
    expect(ask).not.toHaveBeenCalled();
    expect([texts('Overview'), texts('Books')]).toEqual([['For all'], ['Our books', 'Mine']]);
  });
});
