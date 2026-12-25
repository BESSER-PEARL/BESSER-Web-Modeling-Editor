import type { Component, Editor, Page } from 'grapesjs';
import { BASE_SNAPSHOT_FIELD, VARIANT_FIELD, type PageSnapshot, type PageVariant } from '../../../../shared/utils/buildWebAppVersions';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { isRecordPage, pageRoute, startPage } from '../utils/pageUtils';

/**
 * The links between the pages of a GUI, and the menus that list the pages.
 *
 * Every page holds its own copy of the menu, and a page with personalized variants holds more of them in its snapshots.
 * `editPages` gives all of them as the same kind of tree, so one edit keeps every menu in step.
 */

type Attributes = Record<string, any>;

/** A style rule as a project stores it. */
type StoredRule = Record<string, any>;

/** Whether two rules are for the same case: always, on hover, on phones... */
const isSameCase = (a: StoredRule, b: StoredRule): boolean =>
  (a.state ?? '') === (b.state ?? '') && (a.mediaText ?? '') === (b.mediaText ?? '');

/** A component of a page: live in the editor (`raw` is the component), or stored in a snapshot (`raw` is its JSON). */
export interface PageNode {
  readonly raw: any;
  readonly parent?: PageNode;
  readonly tag: string;
  readonly type: string;
  readonly children: PageNode[];
  readonly text: string;
  classes: string[];
  attributes: Attributes;
  /** The style rules of its own id, those for phones and hover too. */
  rules: StoredRule[];
  setText(text: string): void;
  remove(): void;
  /** Adds a copy of this component right after `sibling`, and returns the copy. */
  copyAfter(sibling: PageNode): PageNode;
  /** Moves this component right before a component of the same list. */
  moveBefore(sibling: PageNode): void;
}

const firstText = (node: PageNode): PageNode | undefined => {
  if (node.type === 'textnode') return node;
  for (const child of node.children) {
    const found = firstText(child);
    if (found) return found;
  }
  return undefined;
};

const plainText = (content: unknown, children: PageNode[]): string =>
  [content, ...children.map((child) => child.text)].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

class LiveNode implements PageNode {
  constructor(readonly raw: Component, readonly parent?: PageNode) {}
  get tag() { return String(this.raw.get('tagName') || '').toLowerCase(); }
  get type() { return String(this.raw.get('type') || ''); }
  get children(): PageNode[] { return this.raw.components().models.map((child) => new LiveNode(child, this)); }
  get text() { return plainText(this.raw.get('content'), this.children); }
  get classes() { return this.raw.getClasses(); }
  set classes(classes: string[]) { this.raw.setClass(classes); }
  get attributes() { return this.raw.getAttributes({ noClass: true, noStyle: true }); }
  set attributes(attributes: Attributes) { this.raw.setAttributes(attributes); }
  get rules() { return this.raw.em.Css.getRules(`#${this.raw.getId()}`).map((rule) => rule.toJSON()); }
  set rules(rules: StoredRule[]) {
    const { Css } = this.raw.em;
    const selector = `#${this.raw.getId()}`;
    // Changes the rules in place: GrapesJS keeps answering with a rule that was removed
    const own = Css.getRules(selector);
    own.filter((rule) => !rules.some((other) => isSameCase(rule.toJSON(), other))).forEach((rule) => rule.setStyle({}));
    rules.forEach((rule) => {
      const same = own.find((other) => isSameCase(other.toJSON(), rule));
      if (same) same.setStyle(rule.style);
      else Css.getAll().add({ ...rule, selectors: [selector] } as any);
    });
  }
  setText(text: string) {
    const node: Component = (firstText(this) ?? this).raw;
    // The canvas does not follow the content of a text node: a new one does show.
    if (node.get('type') === 'textnode') node.replaceWith({ type: 'textnode', content: text });
    else node.set('content', text);
  }
  remove() { this.raw.remove(); }
  copyAfter(sibling: PageNode): PageNode {
    const [copy] = sibling.raw.parent().append(this.raw.clone(), { at: sibling.raw.index() + 1 });
    return new LiveNode(copy, sibling.parent);
  }
  moveBefore(sibling: PageNode) { this.raw.move(sibling.raw.parent(), { at: sibling.raw.index() }); }
}

class StoredNode implements PageNode {
  constructor(readonly raw: any, private readonly css: any[], readonly parent?: StoredNode) {}
  get tag() { return String(this.raw.tagName || '').toLowerCase(); }
  get type() { return String(this.raw.type || ''); }
  get children(): PageNode[] {
    const children = Array.isArray(this.raw.components) ? this.raw.components : [];
    return children.filter((child: any) => child && typeof child === 'object').map((child: any) => new StoredNode(child, this.css, this));
  }
  get text() { return plainText(this.raw.content, this.children); }
  get classes(): string[] { return (this.raw.classes ?? []).map((c: any) => (typeof c === 'string' ? c : c.name)); }
  set classes(classes: string[]) { this.raw.classes = classes; }
  get attributes() { return this.raw.attributes ?? {}; }
  set attributes(attributes: Attributes) { this.raw.attributes = attributes; }
  get rules() {
    const own = `#${this.raw.attributes?.id}`;
    return this.css.filter((rule) => rule?.selectors?.length === 1 && rule.selectors[0] === own);
  }
  set rules(rules: StoredRule[]) {
    this.rules.forEach((rule) => this.css.splice(this.css.indexOf(rule), 1));
    this.css.push(...rules.map((rule) => ({ ...structuredClone(rule), selectors: [`#${this.raw.attributes.id}`] })));
  }
  setText(text: string) { (firstText(this)?.raw ?? this.raw).content = text; }
  private get siblings(): any[] { return this.parent!.raw.components; }
  remove() { this.siblings.splice(this.siblings.indexOf(this.raw), 1); }
  copyAfter(sibling: PageNode): PageNode {
    const copy = new StoredNode(structuredClone(this.raw), this.css, sibling.parent as StoredNode);
    copy.takeOwnIds();
    copy.siblings.splice(copy.siblings.indexOf(sibling.raw) + 1, 0, copy.raw);
    return copy;
  }
  moveBefore(sibling: PageNode) {
    this.remove();
    this.siblings.splice(this.siblings.indexOf(sibling.raw), 0, this.raw);
  }
  /** An id belongs to one component: a copy gets new ones, with copies of their style rules. */
  private takeOwnIds() {
    const id = this.raw.attributes?.id;
    if (id) {
      const { rules } = this;
      this.raw.attributes.id = `${id}-${crypto.randomUUID().slice(0, 8)}`;
      this.rules = rules;
    }
    this.children.forEach((child) => (child as StoredNode).takeOwnIds());
  }
}

/** A live component as a node that knows what holds it. */
export const nodeOf = (component: Component): PageNode => {
  const parent = component.parent();
  return new LiveNode(component, parent && nodeOf(parent));
};

/** The page a component is on. */
export const pageOf = (editor: Editor, component: Component): Page | undefined => {
  const parent = component.parent();
  return parent ? pageOf(editor, parent) : editor.Pages.getAll().find((page) => page.getMainComponent() === component);
};

/** What one page shows: its live components, or a stored snapshot of its base or one of its variants. */
export interface PageContent {
  page: Page;
  root: PageNode;
  isStored?: boolean;
}

export const liveContent = (page: Page): PageContent => ({ page, root: new LiveNode(page.getMainComponent()) });

/** Runs `edit` on what every page shows, stored snapshots included, and saves the snapshots it changed. */
export function editPages(editor: Editor, edit: (contents: PageContent[]) => void): void {
  const contents: PageContent[] = [];
  const saves: (() => void)[] = [];
  editor.Pages.getAll().forEach((page: any) => {
    contents.push(liveContent(page));
    const open = <T,>(field: string, snapshotsOf: (value: T) => PageSnapshot[]) => {
      try {
        const value = JSON.parse(page.get(field) || 'null');
        if (!value) return;
        snapshotsOf(value).forEach((snapshot) =>
          contents.push({ page, root: new StoredNode(snapshot, (snapshot.css ??= [])), isStored: true }));
        const before = JSON.stringify(value);
        saves.push(() => {
          const after = JSON.stringify(value);
          if (after !== before) page.set(field, after);
        });
      } catch (error) {
        console.warn(`[Pages] The ${field} of a page could not be read:`, error);
      }
    };
    open<PageSnapshot>(BASE_SNAPSHOT_FIELD, (snapshot) => [snapshot]);
    open<PageVariant[]>(VARIANT_FIELD, (variants) => variants.map((variant) => variant.snapshot));
  });
  edit(contents);
  saves.forEach((save) => save());
}

/** `node` and everything in it. */
export const descendants = (node: PageNode): PageNode[] => [node, ...node.children.flatMap(descendants)];

const SHELL_CLASSES = ['ds-nav', 'assistant-nav-header', 'ds-footer', 'assistant-footer'];
const SHELL_TAGS = ['nav', 'header', 'footer'];

/** The bands every page repeats: menus, headers and footers. */
export const isShell = (node: Pick<PageNode, 'tag' | 'classes'>): boolean =>
  SHELL_TAGS.includes(node.tag) || node.classes.some((name) => SHELL_CLASSES.includes(name));

export const isInShell = (node: PageNode | undefined): boolean => !!node && (isShell(node) || isInShell(node.parent));

export const isLink = (node: Pick<PageNode, 'tag' | 'type'>): boolean =>
  node.tag === 'a' || node.type === 'link' || node.type === 'link-button';

/** A comparable in-app route for an href, or null when it is not one (external, mailto, in-page anchor, empty). */
export const routeKey = (href: unknown): string | null => {
  let h = String(href ?? '').trim();
  if (!h || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) return null;
  if (h.startsWith('#/')) h = h.slice(1);
  else if (h.startsWith('#')) return null;
  h = h.split(/[?#]/)[0];
  if (!h.startsWith('/')) h = '/' + h;
  return (h.replace(/\/+$/, '') || '/').toLowerCase();
};

/** A page reference (id, route or name) in one comparable form, as `_page_key` of BESSER's processor.py. */
export const pageKey = (reference: unknown): string =>
  String(reference ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

/**
 * Finds the page a link opens, as the generated app does: the one `data-navigate-to` names by id, address or name, else
 * the one at the address in its href (or that the href names).
 */
export function linkResolver(pages: Page[]): (attributes: Attributes) => Page | undefined {
  const byRoute = new Map(pages.map((page) => [pageRoute(page).toLowerCase(), page]));
  const byKey = new Map<string, Page>();
  const references = [(page: Page) => page.getId(), (page: Page) => `page:${page.getId()}`, pageRoute, (page: Page) => page.getName()];
  references.forEach((referenceOf) => pages.forEach((page) => {
    const key = pageKey(referenceOf(page));
    if (key && !byKey.has(key)) byKey.set(key, page);
  }));
  return (attributes) => {
    const named = byKey.get(pageKey(attributes['data-navigate-to']));
    const route = routeKey(attributes.href || attributes['data-href']);
    if (named || !route) return named;
    return route === '/' ? startPage(pages) : byRoute.get(route) ?? byKey.get(pageKey(route));
  };
}

/** Whether a link opens the start page, whichever that is: the name of the app in a menu, often. */
export const opensStart = ({ attributes }: PageNode): boolean =>
  !attributes['data-navigate-to'] && routeKey(attributes.href) === '/';

/** Makes a link open `page`: by its id, which stays, and by its address, which a person can read. */
export const pointLinkAt = (link: PageNode, page: Page): void => {
  link.attributes = { ...link.attributes, href: pageRoute(page), 'data-navigate-to': `page:${page.getId()}` };
};

export interface MenuEntry {
  /** The child of the list: the link, or what wraps only this link (`li`). */
  item: PageNode;
  link: PageNode;
  page: Page;
}

/** The lists of pages in the menus that the default screens and the assistant make. */
const LIST_CLASSES = ['screen-links', 'assistant-nav-links'];
const isPageList = (node: PageNode): boolean => node.classes.some((name) => LIST_CLASSES.includes(name));

const onlyLinkIn = (node: PageNode): PageNode | undefined => {
  if (isLink(node)) return node;
  if (isPageList(node)) return undefined;
  const children = node.children.filter((child) => child.type !== 'textnode');
  return children.length === 1 ? onlyLinkIn(children[0]) : undefined;
};

const isMenu = (node: PageNode): boolean =>
  node.tag === 'nav' || node.classes.some((name) => ['ds-nav', 'assistant-nav-header', 'screen-links'].includes(name));

/** Whether a menu text is the page's name, as written or as the default screens write it. */
export const isPageName = (text: string, name: string): boolean =>
  [name, readableLabel(name)].some((label) => label.trim().toLowerCase() === text.toLowerCase());

/**
 * The lists of pages in the menus of a page. The lists that the editor or the assistant made always are one; another menu
 * lists the pages when it names two of them or, its texts may be translated, links to all of them. The assistant decides
 * it the same way (`_page_list_entries`): a menu of task links that open pages is no such list.
 */
export function pageLists(root: PageNode, pages: Page[]): MenuEntry[][] {
  const pageOfLink = linkResolver(pages);
  const ordinary = pages.filter((page) => !isRecordPage(page));
  const enough = Math.min(2, ordinary.length);
  const lists: MenuEntry[][] = [];
  const walk = (node: PageNode, inMenu: boolean) => {
    let { children } = node;
    if (inMenu) {
      const entries = children.flatMap((item) => {
        const link = onlyLinkIn(item);
        const page = link && pageOfLink(link.attributes);
        return link && page ? [{ item, link, page }] : [];
      });
      const named = new Set(entries.filter((entry) => isPageName(entry.link.text, entry.page.getName())).map((entry) => entry.page));
      const linksToAll = ordinary.length > 1 && ordinary.every((page) => entries.some((entry) => entry.page === page));
      // Around a single link, only a list item belongs to the link: anything else is the list, or holds it.
      const isAround = entries.length === 1 && entries[0].item !== entries[0].link && entries[0].item.tag !== 'li';
      if (entries.length && (isPageList(node) || (!isAround && (named.size >= enough || linksToAll)))) {
        lists.push(entries);
        children = children.filter((child) => !entries.some(({ item }) => item === child));
      }
    }
    children.forEach((child) => walk(child, inMenu || isMenu(child)));
  };
  walk(root, isMenu(root));
  return lists;
}

/** Whether a page has a menu, one that lists no pages too: a bar for it, or a row of links to pages above the footer. */
export function hasMenu(root: PageNode, pages: Page[]): boolean {
  const pageOfLink = linkResolver(pages);
  const opensPage = (item: PageNode) => {
    const link = onlyLinkIn(item);
    return !!link && !!pageOfLink(link.attributes);
  };
  const holdsMenu = (node: PageNode): boolean => isMenu(node) || node.children.filter(opensPage).length > 1
    || node.children.some((child) => child.tag !== 'footer' && holdsMenu(child));
  return holdsMenu(root);
}

/** A link that a grouped menu of the default screens sets in below the one before it. */
export const BELOW_LINK_CLASS = 'screen-link-below';

/** The link of the page that is open, in the menus of the default screens. */
export const CURRENT_LINK_CLASS = 'screen-link-current';

/** The same in the menus of the default screens and of the assistant. */
const CURRENT_LINK_CLASSES = [CURRENT_LINK_CLASS, 'assistant-nav-link-active'];
const withoutMark = (classes: string[]) => classes.filter((name) => !CURRENT_LINK_CLASSES.includes(name));

// The menu entries of an older assistant differ by the rules of their ids. With one page left there is no plain entry to
// copy, so its look is written here, as the assistant does (`_OLD_PLAIN_LOOK`).
const OLD_PLAIN_LOOK = { color: 'var(--ds-muted, #64748b)', 'font-weight': '500', 'background-color': 'transparent' };
const isBase = ({ state, mediaText }: StoredRule) => !state && !mediaText;
const inAssistantMenu = (node?: PageNode): boolean =>
  !!node && (node.classes.includes('assistant-nav-header') || inAssistantMenu(node.parent));
const hasOldOpenLook = (link: PageNode): boolean =>
  inAssistantMenu(link) && link.rules.some((rule) => isBase(rule) && String(rule.style['font-weight']) === '600');
const oldPlainRules = (link: PageNode): StoredRule[] =>
  link.rules.map((rule) => (isBase(rule) ? { ...rule, style: { ...rule.style, ...OLD_PLAIN_LOOK } } : rule));

/** Adds the page `added`, whose own menu is a copy of the one of `source`, to the menus of all pages. */
export function addToMenus(contents: PageContent[], pages: Page[], added: Page, source: Page): void {
  const known = pages.filter((page) => page !== added);
  const pageOfLink = linkResolver(pages);
  const opensAdded = (link?: PageNode) => !!link && !opensStart(link) && pageOfLink(link.attributes) === added;
  contents.forEach(({ page: shownOn, root }) => {
    pageLists(root, known).forEach((entries) => {
      if (entries[0].item.parent!.children.some((item) => opensAdded(onlyLinkIn(item)))) return;
      // Not the link of the open page, which may look different.
      const open = openInMenu(shownOn === added ? source : shownOn, root, known);
      const model = entries.find((entry) => entry.page !== open) ?? entries[0];
      const item = model.item.copyAfter(entries[entries.length - 1].item);
      const link = onlyLinkIn(item)!;
      const { title: _title, 'aria-current': _current, ...attributes } = link.attributes;
      link.attributes = attributes;
      // A new page belongs below no other list
      link.classes = withoutMark(link.classes).filter((name) => name !== BELOW_LINK_CLASS);
      if (model.page === open && hasOldOpenLook(link)) link.rules = oldPlainRules(link);
      link.setText(added.getName());
      pointLinkAt(link, added);
    });
  });
}

/** The link to `entry.page` in the menu of another page, where it has no look of its own. */
const sameLinkElsewhere = ({ link, page }: MenuEntry, pages: Page[]): PageNode | undefined => pages
  .filter((other) => other !== page && !isRecordPage(other))
  .flatMap((other) => pageLists(liveContent(other).root, pages).flat())
  .find((entry) => entry.page === page && entry.link.raw !== link.raw)?.link;

const looksOf = (link: PageNode): string[] => [
  link.classes.join(' '),
  link.rules.filter(({ style }) => Object.keys(style).length)
    .map(({ state = '', mediaText = '', style }) => [state, mediaText, ...Object.entries(style).map(String).sort()].join()).sort().join(';'),
];

/** What makes the link of the open page look different: its classes, or the style rules of its id. */
function currentLook(entry: MenuEntry, pages: Page[]): { classes: boolean; rules: boolean; plain?: PageNode } {
  const plain = sameLinkElsewhere(entry, pages);
  if (withoutMark(entry.link.classes).length < entry.link.classes.length) return { classes: true, rules: false, plain };
  const [own, other] = [entry.link, plain ?? entry.link].map(looksOf);
  return { classes: own[0] !== other[0], rules: plain ? own[1] !== other[1] : hasOldOpenLook(entry.link), plain };
}

/** The link a menu shows as open. On a page that shows a record it is the list of these records. */
export const markedEntry = (root: PageNode, pages: Page[]): MenuEntry | undefined => {
  const entries = pageLists(root, pages).flat();
  return entries.find(({ link }) => withoutMark(link.classes).length < link.classes.length || link.attributes['aria-current'])
    ?? entries.find((entry) => { const { classes, rules } = currentLook(entry, pages); return classes || rules; });
};

/** The page whose link has the look of the open page in the menu `root` of `page`. */
const openInMenu = (page: Page, root: PageNode, pages: Page[]): Page | undefined =>
  (isRecordPage(page) ? markedEntry(root, pages)?.page : page);

/**
 * In a menu copied from the page `from` to the page `to`, gives the look of the open page to the link of `to`.
 * A link that looks the same in the menus of other pages, such as a "Contact" button, keeps its look.
 */
export function moveCurrentLook(root: PageNode, pages: Page[], from: Page, to: Page): void {
  const entries = pageLists(root, pages).flat();
  const target = entries.find((entry) => entry.page === to)?.link;
  const source = entries.find((entry) => entry.page === from) ?? markedEntry(root, pages);
  if (!source || source.link === target) return;
  const { link } = source;
  const look = currentLook(source, pages);
  const { 'aria-current': current, ...attributes } = link.attributes;
  if (current) {
    link.attributes = attributes;
    if (target) target.attributes = { ...target.attributes, 'aria-current': current };
  }
  if (target) {
    const marks = link.classes.filter((name) => CURRENT_LINK_CLASSES.includes(name));
    if (marks.length) {
      // Only the mark moves: a link that is set in below another stays there
      link.classes = withoutMark(link.classes);
      target.classes = [...withoutMark(target.classes), ...marks];
    } else if (look.classes) [link.classes, target.classes] = [target.classes, link.classes];
    if (look.rules) [link.rules, target.rules] = [target.rules, link.rules];
  } else {
    link.classes = withoutMark(look.classes && look.plain ? look.plain.classes : link.classes);
    if (look.rules) link.rules = look.plain?.rules ?? oldPlainRules(link);
  }
}

/** The place of a page in a menu. A link to "/" counts only when the page has no other. */
const placeOf = (entries: MenuEntry[], page: Page): number => {
  const own = entries.findIndex((entry) => entry.page === page && !opensStart(entry.link));
  return own >= 0 ? own : entries.findIndex((entry) => entry.page === page);
};

/** Puts two pages in the order `first`, `second` in every menu that lists both. */
export function orderInMenus(contents: PageContent[], pages: Page[], first: Page, second: Page): void {
  contents.forEach(({ root }) => pageLists(root, pages).forEach((entries) => {
    const [one, two] = [first, second].map((page) => placeOf(entries, page));
    if (one >= 0 && two >= 0 && two < one) entries[one].item.moveBefore(entries[two].item);
  }));
}
