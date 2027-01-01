import type { Component, Editor, Page } from 'grapesjs';
import { isRecordPage, pageRoute, routeFromName, setStartPage, startPage, uniqueRoute } from '../utils/pageUtils';
import {
  BELOW_LINK_CLASS, addToMenus, descendants, editPages, isInShell, isLink, isPageName, isShell, linkResolver, liveContent, markedEntry, moveCurrentLook, nodeOf,
  opensStart, orderInMenus, pageOf, pointLinkAt, routeKey, type PageNode,
} from './pageLinks';

/**
 * Adding, copying, renaming, moving and deleting pages. Each keeps the menus of all pages in step, and runs in one go, so
 * that one undo takes all of it back.
 */

// ---- Copies of components ---------------------------------------------------

/** Gives `to` copies of the style rules of the element id `from`, for phones and hover too. */
function copyIdRules(editor: Editor, from: string, to: string): void {
  editor.Css.getRules(`#${from}`).forEach((rule: any) => {
    const copy = rule.clone();
    copy.set('selectors', [`#${to}`]);
    editor.Css.getAll().add(copy);
  });
}

/** An empty container that looks like `component`. */
function appendEmptyCopy(editor: Editor, component: Component, to: Component): Component {
  const { id: _id, ...attributes } = component.getAttributes({ noClass: true, noStyle: true });
  const [copy] = to.append({ tagName: component.get('tagName'), classes: component.getClasses(), attributes });
  copyIdRules(editor, component.getId(), copy.getId());
  return copy;
}

/** Settings that hold the id of another element of the page. */
const ID_SETTINGS = ['instance-source', 'data-instance-source', 'target-form', 'data-target-form', 'for', 'aria-labelledby', 'aria-describedby', 'aria-controls'];

/** Makes the settings of copied components name the copies: a method button works on the table of its own page. */
function pointAtCopies(sources: Component[], copies: Component[], page: Page, editor: Editor): void {
  const walk = (list: Component[]): Component[] => list.flatMap((c) => [c, ...walk(c.components().models)]);
  const all = walk(copies);
  const idOfCopy = new Map(walk(sources).map((source, index) => [source.getId(), all[index].getId()]));
  all.forEach((copy) => {
    const attributes = copy.getAttributes({ noClass: true, noStyle: true });
    const changed = ID_SETTINGS.filter((name) => idOfCopy.has(attributes[name]));
    if (changed.length) copy.addAttributes(Object.fromEntries(changed.map((name) => [name, idOfCopy.get(attributes[name])!])));
    ID_SETTINGS.filter((name) => idOfCopy.has(copy.get(name))).forEach((name) => copy.set(name, idOfCopy.get(copy.get(name))));
    // Rules of a page with personalized variants name their page.
    editor.Css.getRules(`#${copy.getId()}`).forEach((rule: any) => rule.get('pageId') && rule.set('pageId', page.getId()));
  });
}

/** Makes copies made together inside a page name what was copied with them. A button copied alone keeps its table. */
export function pointAtCopy(editor: Editor, sources: Component[], copies: Component[]): void {
  const page = editor.Pages.getSelected();
  if (page && copies.length) pointAtCopies(sources, copies, page, editor);
}

/**
 * Pasted components (Ctrl+V and the Duplicate icon of an element) name the copies made with them, not the
 * originals: the buttons of a copied section work on the table of the copy.
 */
export function keepCopiesTogether(editor: Editor): void {
  const pasteAsBefore = editor.Commands.get('core:paste')?.run;
  if (!pasteAsBefore) return;
  editor.Commands.extend('core:paste', {
    run(ed: Editor, sender: any, options: any) {
      // A component tells of each copy made of it; the paste command names what it added
      const sourceOf = new Map<Component, Component>();
      const copied: Component[] = ed.getModel().get('clipboard') ?? [];
      const listeners = copied.map((source) => [source, (copy: Component) => sourceOf.set(copy, source)] as const);
      const pasted: Component[] = [];
      const note = (copy: Component) => pasted.push(copy);
      listeners.forEach(([source, listener]) => source.on('component:clone', listener));
      ed.on('component:paste', note);
      try {
        return pasteAsBefore.call(this, ed, sender, options);
      } finally {
        ed.off('component:paste', note);
        listeners.forEach(([source, listener]) => source.off('component:clone', listener));
        // What was pasted together is one set: a table and its button selected as two elements. A component
        // that comes again starts the next set: the same clipboard pasted into a second place.
        let [sources, copies]: Component[][] = [[], []];
        pasted.filter((copy) => sourceOf.has(copy)).forEach((copy) => {
          const source = sourceOf.get(copy)!;
          if (sources.includes(source)) {
            pointAtCopy(ed, sources, copies);
            [sources, copies] = [[], []];
          }
          sources.push(source);
          copies.push(copy);
        });
        pointAtCopy(ed, sources, copies);
      }
    },
  });
}

// ---- Adding and duplicating -------------------------------------------------

function createPage(editor: Editor, name: string): Page {
  const route = uniqueRoute(editor, routeFromName(name));
  const page = editor.Pages.add({ id: `${route.slice(1).replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`, name }) as Page;
  page.set('route_path' as any, route);
  return page;
}

/** Copies the background and the classes of a page. */
function copyPageLook(editor: Editor, source: Page, page: Page): void {
  const [from, to] = [source.getMainComponent(), page.getMainComponent()];
  to.setClass(from.getClasses());
  copyIdRules(editor, from.getId(), to.getId());
}

const isFooter = (node: PageNode) => node.tag === 'footer' || node.classes.some((name) => name === 'ds-footer' || name === 'assistant-footer');
const isNav = (node: PageNode) => node.tag === 'nav' || node.classes.some((name) => name === 'ds-nav' || name === 'assistant-nav-header');
const isContentArea = (node: PageNode) => node.tag === 'main' || node.classes.includes('screen-content');
const isInContentArea = (node?: PageNode): boolean => !!node && (isContentArea(node) || isInContentArea(node.parent));

/** A menu, a footer, or a header that holds a menu: what "Use on all pages" copies, and what a new page starts with. */
const isBand = (node: PageNode): boolean =>
  isNav(node) || isFooter(node) || (node.tag === 'header' && node.children.flatMap(descendants).some(isNav));

const holdsBand = (node: PageNode): boolean =>
  isBand(node) || (node.tag === 'div' && !isContentArea(node) && node.children.some(holdsBand));

const starterSection = (name: string) => ({
  tagName: 'section',
  classes: ['ds-section'],
  components: [{ tagName: 'div', classes: ['ds-container'], components: [pageTitle(name, 'h2', 'ds-heading')] }],
});

const pageTitle = (name: string, tagName: string, titleClass: string) =>
  ({ tagName, type: 'text', classes: [titleClass], components: [{ type: 'textnode', content: name }] });

/** Fills an empty page with the menu and footer of `source`, and with `content` where the content goes. */
export function fillInShell(editor: Editor, source: Page, page: Page, content: (area: Component) => object): void {
  let hasContent = false;
  const addContent = (into: Component) => {
    if (!hasContent) into.append(content(into));
    hasContent = true;
  };
  const copyLevel = (node: PageNode, into: Component) => {
    node.children.forEach((child) => {
      if (isBand(child)) {
        if (isFooter(child)) addContent(into);
        into.append(child.raw.clone());
      } else if (holdsBand(child)) {
        copyLevel(child, appendEmptyCopy(editor, child.raw, into));
      } else if (isContentArea(child) && !hasContent) {
        const area = appendEmptyCopy(editor, child.raw, into);
        addContent(area);
        child.children.filter(isFooter).forEach((footer) => area.append(footer.raw.clone()));
      } else addContent(into);
    });
  };
  copyPageLook(editor, source, page);
  copyLevel(liveContent(source).root, page.getMainComponent());
  addContent(page.getMainComponent());
}

/** Lists a page that was just made in all menus; in its own menu it is the open one. */
export function listNewPage(editor: Editor, page: Page, source: Page): void {
  if (!isRecordPage(page)) editPages(editor, (contents) => addToMenus(contents, editor.Pages.getAll(), page, source));
  // The copy of a page that shows a record belongs to the same list
  if (isRecordPage(page) && isRecordPage(source)) return;
  moveCurrentLook(liveContent(page).root, editor.Pages.getAll(), source, page);
}

export const hasShell = (page: Page): boolean => liveContent(page).root.children.some(holdsBand);

/** Adds a page that looks like the rest of the app: with the menu and footer of the open page, else of the first with one. */
export function addPage(editor: Editor, name: string): Page {
  const open = editor.Pages.getSelected()!;
  const source = [open, ...editor.Pages.getAll()].find(hasShell) ?? open;
  const page = createPage(editor, name);
  fillInShell(editor, source, page, (area) => (
    area.getClasses().includes('screen-content') ? pageTitle(name, 'h1', 'screen-title') : starterSection(name)));
  listNewPage(editor, page, source);
  return page;
}

/** Adds a copy of a page. Its personalized variants are not copied: the copy is what the page shows now. */
export function duplicatePage(editor: Editor, source: Page, name: string): Page {
  const page = createPage(editor, name);
  if (isRecordPage(source)) page.set('record_class' as any, source.get('record_class' as any));
  copyPageLook(editor, source, page);
  const components = source.getMainComponent().components().models;
  const copies = page.getMainComponent().append(components.map((component) => component.clone()));
  pointAtCopies(components, copies, page, editor);
  listNewPage(editor, page, source);
  return page;
}

// ---- Changing ---------------------------------------------------------------

/** Points a link at its page again, at the same section or with the same query ("/about#team"). */
function followPage(link: PageNode, page: Page): void {
  const { href, 'data-navigate-to': opens } = link.attributes;
  const [rest = ''] = String(href ?? '').replace(/^#(?=\/)/, '').match(/[?#].*/) ?? [];
  pointLinkAt(link, page);
  if (!rest) return;
  // The generated app opens the page `data-navigate-to` names, at its top
  link.attributes = { ...link.attributes, href: pageRoute(page) + rest, 'data-navigate-to': opens && link.attributes['data-navigate-to'] };
}

/** Changes a page, then points every link that opened it at it again: by address, or by name when that was its text. */
function changePage(editor: Editor, page: Page, change: () => void): void {
  const oldName = page.getName();
  editPages(editor, (contents) => {
    const pageOfLink = linkResolver(editor.Pages.getAll());
    const links = contents.flatMap(({ root }) => descendants(root)).filter((node) => isLink(node) && pageOfLink(node.attributes) === page);
    change();
    links.forEach((link) => {
      // "/" stays: it opens the start page, whichever that is.
      if (link.attributes['data-navigate-to'] || routeKey(link.attributes.href) !== '/') followPage(link, page);
      if (page.getName() !== oldName && isInShell(link) && isPageName(link.text, oldName)) link.setText(page.getName());
    });
  });
}

/** Renames a page. Its address stays, so that links from outside the app keep working. */
export const renamePage = (editor: Editor, page: Page, name: string): void =>
  changePage(editor, page, () => page.set({ route_path: pageRoute(page), name } as any));

/** Gives a page the address `wanted`, or the nearest free one. Characters that no address can have become "-". */
export function changeRoute(editor: Editor, page: Page, wanted: string): void {
  const route = '/' + wanted.split('/').map((part) => routeFromName(part).slice(1)).filter(Boolean).join('/');
  const free = uniqueRoute(editor, route === '/' ? routeFromName(page.getName()) : route, page);
  // Undo removes no setting: a page without a stored address needs one to go back to.
  page.set('route_path' as any, pageRoute(page) as any, { silent: true });
  changePage(editor, page, () => page.set('route_path' as any, free));
}

/** Moves a page one place up (-1) or down (1) in the page list and in the menus. The start page stays the start page. */
export function movePage(editor: Editor, page: Page, by: -1 | 1): void {
  const pages = editor.Pages.getAll();
  const at = pages.indexOf(page) + by;
  const neighbour = pages[at];
  if (!neighbour) return;
  setStartPage(editor, startPage(pages)!);
  editor.Pages.move(page, { at });
  const [first, second] = by < 0 ? [page, neighbour] : [neighbour, page];
  editPages(editor, (contents) => orderInMenus(contents, editor.Pages.getAll(), first, second));
}

// ---- Deleting ---------------------------------------------------------------

const isBelow = (node: PageNode): boolean => node.classes.includes(BELOW_LINK_CLASS);

const removeLink = (link: PageNode): void => {
  const wrapper = link.parent;
  // The links set in below it would look as if they belonged to the one before it
  if (wrapper && !isBelow(link)) {
    const siblings = wrapper.children;
    const following = siblings.slice(siblings.findIndex((node) => node.raw === link.raw) + 1);
    const end = following.findIndex((node) => !isBelow(node));
    following.slice(0, end < 0 ? undefined : end)
      .forEach((node) => { node.classes = node.classes.filter((name) => name !== BELOW_LINK_CLASS); });
  }
  (wrapper?.tag === 'li' && wrapper.children.length === 1 ? wrapper : link).remove();
};

/**
 * Deletes a page and its links in the menus, headers and footers of the others. A link that opens "/" stays unless it
 * is named like the page: it is the name of the app, and opens the page that starts the app from then on.
 */
export function deletePage(editor: Editor, page: Page): void {
  editPages(editor, (contents) => {
    const pageOfLink = linkResolver(editor.Pages.getAll());
    contents.filter((content) => content.page !== page).forEach(({ root }) =>
      descendants(root)
        .filter((node) => isLink(node) && isInShell(node) && pageOfLink(node.attributes) === page)
        .filter((link) => isPageName(link.text, page.getName()) || !opensStart(link))
        .forEach(removeLink));
  });
  const pages = editor.Pages.getAll();
  if (editor.Pages.getSelected() === page) {
    const index = pages.indexOf(page);
    editor.Pages.select(pages[index + 1] ?? pages[index - 1]);
  }
  editor.Pages.remove(page);
}

// ---- Edits of the assistant --------------------------------------------------

/**
 * Brings the menus of the stored versions in step with the pages after an edit of the assistant, which changes the open
 * versions only. `before` are the pages it started from.
 */
export function followPagesInVersions(editor: Editor, before: Page[]): void {
  const pages = editor.Pages.getAll();
  const known = new Set(before.map((page) => page.getId()));
  editPages(editor, (contents) => {
    // The versions of a page that an undo brings back list the pages of that time already
    const stored = contents.filter(({ page, isStored }) => isStored && known.has(page.getId()));
    const pageOfLink = linkResolver(before);
    stored.flatMap(({ root }) => descendants(root)).filter(isLink).forEach((link) => {
      const old = pageOfLink(link.attributes);
      const page = old && editor.Pages.get(old.getId());
      const isNamed = old && isPageName(link.text, old.getName());
      if (old && !page && isInShell(link) && (isNamed || !opensStart(link))) removeLink(link);
      if (!old || !page || page.getName() === old.getName()) return;
      if (link.attributes['data-navigate-to'] || link.attributes.href !== '/') pointLinkAt(link, page);
      if (isInShell(link) && isNamed) link.setText(page.getName());
    });
    const listed = pages.filter((page) => !isRecordPage(page));
    // From the last page on: each goes before the one that follows it
    [...listed].reverse().filter((page) => !known.has(page.getId())).forEach((page) => {
      addToMenus(stored, pages, page, page);
      const next = listed[listed.indexOf(page) + 1];
      if (next) orderInMenus(stored, pages, page, next);
    });
  });
}

// ---- Use on all pages -------------------------------------------------------

/** Whether `component` is a menu, a footer, or a header with a menu, or is in one: what "Use on all pages" copies. */
export function isInPageBand(component: Component): boolean {
  let node: PageNode | undefined = nodeOf(component);
  while (node && !isBand(node)) node = node.parent;
  return node !== undefined;
}

/** The bands of a page: not the menu inside a header or a footer, which goes with it. */
const outerBands = (node: PageNode): PageNode[] => (isBand(node) ? [node] : node.children.flatMap(outerBands));

const outerBandOf = (node: PageNode): PageNode => {
  for (let above = node.parent; above; above = above.parent) if (isBand(above)) return outerBandOf(above);
  return node;
};

const isSameBand = (a: PageNode, b: PageNode): boolean => a.tag === b.tag && a.classes.join(' ') === b.classes.join(' ');

/** Puts a copy of a menu, header or footer on every other page, in place of the one of its kind that the page has. */
export function useOnAllPages(editor: Editor, component: Component): void {
  const source = pageOf(editor, component)!;
  const band = outerBandOf(nodeOf(component));
  const inContent = isInContentArea(band.parent);
  const isOfKind = (other: PageNode) => isFooter(other) === isFooter(band) && isInContentArea(other.parent) === inContent;
  const otherBands = outerBands(liveContent(source).root).filter((other) => isOfKind(other) && other.raw !== band.raw);
  editor.Pages.getAll().filter((page) => page !== source).forEach((page) => {
    const { root } = liveContent(page);
    const alike = outerBands(root).filter(isOfKind);
    // Not the copy of another band of the source page: a menu at the top and one at the side can both be on all pages
    const own = alike.find((other) => isSameBand(other, band)) ?? alike.find((other) => !otherBands.some((sourceBand) => isSameBand(other, sourceBand)));
    const pages = editor.Pages.getAll();
    const current = (isRecordPage(page) && markedEntry(root, pages)?.page) || page;
    const into = own?.parent ?? ((inContent && descendants(root).find(isContentArea)) || root);
    // A new footer goes last, a new menu to its place among the menus that come first
    const others = into.children.findIndex((child) => !isBand(child));
    const at = own?.raw.index() ?? (isFooter(band) ? undefined : Math.min(band.raw.index(), others < 0 ? into.children.length : others));
    const [copy] = into.raw.append(band.raw.clone(), { at });
    // The menu it replaces still shows how a link looks on this page
    moveCurrentLook(nodeOf(copy), pages, source, current);
    own?.remove();
  });
}
