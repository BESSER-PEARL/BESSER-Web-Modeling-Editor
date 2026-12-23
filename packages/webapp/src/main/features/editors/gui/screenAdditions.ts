import type { Component, Editor, Page } from 'grapesjs';
import {
  addClassPages, addMissingRules, box, descendants, freePageRefs, isRecordPageOf, listContent, pageRoute, recordPageName, refOf, relatedSection, rowScreen, slugOf,
  standaloneClassIds, toManyEnds, type ClassPages, type MenuLink, type PageRef,
} from './defaultScreens';
import { getScreenClasses, type ScreenClass } from './diagram-helpers';
import { pluralize, readableLabel } from './utils/displayNames';
import { defaultTableColumns } from './utils/tableColumns';

/** Something the pages do not show yet, that a click adds. */
export interface Addition {
  id: string;
  /** A class without a page, a class whose records cannot be opened, or a table without a class's newer fields. */
  kind: 'screens' | 'record' | 'columns' | 'related';
  /** The class, or the page and title of the table. */
  label: string;
  /** Names of what is added: the fields, or the classes this one is a part of. */
  names: string[];
  isLink?: boolean;
  /** Whether it is worth adding without asking further. */
  suggested: boolean;
  apply?: () => void;
}

const contentOf = (page: Page): Component[] => descendants(page.getMainComponent());

const showsClass = (component: Component, classId: string, types = ['table', 'card-list']): boolean =>
  types.includes(String(component.get('type'))) && component.getAttributes()['data-source'] === classId;

export const listPageOf = (pages: Page[], classId: string): Page | undefined =>
  pages.find((page) => !page.get('record_class' as any) && contentOf(page).some((component) => showsClass(component, classId)));

const recordPageOf = (pages: Page[], cls: ScreenClass): Page | undefined =>
  pages.find((page) => isRecordPageOf(page, cls.value) || isRecordPageOf(page, cls.label));

/** An element, or a personalized version. */
export const hasContent = (page: Page): boolean =>
  page.getMainComponent().components().length > 0 || Boolean(page.get('besserPageVariants' as any));

const columnsOf = (table: Component): any[] | undefined => {
  const columns = table.getAttributes().columns;
  return Array.isArray(columns) ? columns : undefined;
};

/** What the class diagram has and the pages do not show: new classes, record pages, new fields and relations. */
export function findAdditions(editor: Editor): Addition[] {
  const pages = editor.Pages.getAll();
  const standalone = standaloneClassIds();
  const classes = getScreenClasses();
  const additions = classes.flatMap((cls): Addition[] => {
    const addition = { label: readableLabel(cls.label), names: cls.partOf.map(readableLabel), isLink: cls.isLink };
    if (!listPageOf(pages, cls.value)) {
      return [{ ...addition, id: `screens:${cls.value}`, kind: 'screens', suggested: standalone.includes(cls.value) }];
    }
    return recordPageOf(pages, cls) ? [] : [{ ...addition, id: `record:${cls.value}`, kind: 'record', names: [], suggested: false }];
  });

  pages.forEach((page) => contentOf(page).filter((component) => component.get('type') === 'table').forEach((table) => {
    const columns = columnsOf(table);
    const missing = columns && defaultTableColumns(String(table.getAttributes()['data-source'] ?? ''))
      .filter((column) => column.columnType === 'field' && !columns.some(({ field, fieldId }) => field === column.field || fieldId === column.fieldId));
    if (!missing?.length) return;
    additions.push({
      id: `columns:${table.getId()}`, kind: 'columns', suggested: false,
      label: [page.getName(), table.getAttributes()['chart-title']].filter(Boolean).join(' - '), names: missing.map(({ label }) => label),
      apply: () => setColumns(table, [...columns!, ...missing]),
    });
  }));

  classes.forEach((cls) => {
    const page = recordPageOf(pages, cls);
    const ends = page ? toManyEnds(cls.value).filter((end) =>
      !contentOf(page).some((component) => component.getAttributes()['context-end'] === end.role)) : [];
    ends.forEach((end) => additions.push({
      id: `related:${cls.value}:${end.role}`, kind: 'related', label: page!.getName(), names: [readableLabel(end.role)], suggested: false,
      apply: () => {
        const content = contentOf(page!).find((component) => component.getClasses().includes('screen-content')) ?? page!.getMainComponent();
        content.append(relatedSection(end, slugOf(page!.getName()), classes.map((other) => ({ ...other, record: refOf(recordPageOf(pages, other)) }))));
      },
    }));
  });
  return additions;
}

/** Sets the columns of a table where the canvas, the settings panel and the code generator read them. */
export function setColumns(table: Component, columns: object[]): void {
  table.addAttributes({ columns });
  table.set('columns', columns);
}

/** Add what was chosen of `findAdditions`; what the pages show stays. Resolves once saved. */
export async function applyAdditions(editor: Editor, chosen: Addition[]): Promise<{ added: string[]; pagesWithoutMenu: string[] }> {
  addMissingRules(editor);
  const before = [...editor.Pages.getAll()];
  const freeRef = freePageRefs(before);
  const isChosen = (kind: Addition['kind'], classId: string) => chosen.some(({ id }) => id === `${kind}:${classId}`);
  const isNew = new Set<PageRef>();
  const newRef = (name: string): PageRef => {
    const ref = freeRef(name);
    isNew.add(ref);
    return ref;
  };
  const classes = getScreenClasses().map((cls): ClassPages => {
    const withList = isChosen('screens', cls.value);
    const list = withList ? newRef(readableLabel(pluralize(cls.label))) : refOf(listPageOf(before, cls.value));
    const record = refOf(recordPageOf(before, cls))
      ?? (withList || isChosen('record', cls.value) ? newRef(recordPageName(cls)) : undefined);
    return { ...cls, list, record };
  });
  const links = classes.flatMap(({ list }) => (list && isNew.has(list) ? list : []));
  const routes = before.map(pageRoute);
  const pagesWithoutMenu = before
    .filter((page) => links.length > 0 && hasContent(page) && !addToMenus(contentOf(page), routes, links))
    .map((page) => page.getName());
  classes.forEach((cls) => addClassPages(
    editor, cls, classes, (current, content) => inCopiedShell(before, current, content), (ref) => isNew.has(ref)));

  // The rows of the tables that were there open the new record pages
  classes.filter(({ record }) => record && isNew.has(record)).forEach((cls) => before.flatMap(contentOf)
    .filter((component) => showsClass(component, cls.value) && !component.getAttributes()['row-screen'])
    .forEach((component) => component.addAttributes(rowScreen(cls))));
  chosen.forEach(({ apply }) => apply?.());
  await editor.store();
  return { added: [...isNew].map(({ name }) => name), pagesWithoutMenu };
}

/** Delete a page and the links that the menus of the other pages have to it. */
export async function removePage(editor: Editor, page: Page): Promise<void> {
  const route = pageRoute(page);
  const others = editor.Pages.getAll().filter((other) => other !== page);
  if (editor.Pages.getSelected() === page) editor.Pages.select(others[0]);
  menusIn(others.flatMap(contentOf), [route])
    .forEach((menu) => menu.components().models.filter((child) => isMenuLink(child, [route])).forEach((link) => link.remove()));
  editor.Pages.remove(page);
  await editor.store();
}

const isMenuLink = (component: Component, routes: string[]): boolean =>
  component.get('tagName') === 'a' && routes.includes(component.getAttributes().href);

/** The elements of a menu that hold its links to pages. */
const menusIn = (content: Component[], routes: string[]): Component[] => content
  .filter((component) => [component, ...component.parents()].some((above) => above.get('tagName') === 'nav'))
  .filter((component) => component.components().models.some((child) => isMenuLink(child, routes)));

/** Append links to the menus of a page. Returns whether it has one. */
function addToMenus(content: Component[], routes: string[], links: MenuLink[]): boolean {
  const menus = menusIn(content, routes);
  menus.forEach((menu) => {
    const children = menu.components().models;
    const last = [...children].reverse().find((child) => isMenuLink(child, routes))!;
    links.forEach(({ name, route }, index) => {
      const link = last.clone();
      markCurrent(link, false);
      link.addAttributes({ href: route });
      link.components(name);
      menu.append(link, { at: children.indexOf(last) + 1 + index });
    });
  });
  return menus.length > 0;
}

function markCurrent(link: Component, isCurrent: boolean): void {
  if (isCurrent) {
    link.addClass('screen-link-current');
    link.addAttributes({ 'aria-current': 'page' });
  } else {
    link.removeClass('screen-link-current');
    link.removeAttributes('aria-current');
  }
}

/** Content with a copy of the menu that the other pages have; `current` is the link to mark in it. */
function inCopiedShell(pages: Page[], current: MenuLink, content: object[]): object {
  const nav = pages.flatMap(contentOf).find((component) => component.get('tagName') === 'nav')?.clone();
  if (!nav) return box('screen-content', content, 'main');
  descendants(nav).filter((component) => component.getClasses().includes('screen-link'))
    .forEach((link) => markCurrent(link, link.getAttributes().href === current.route));
  const isPanel = nav.getClasses().includes('screen-nav');
  return isPanel ? { ...box('screen-layout', []), components: [nav, box('screen-content', content, 'main')] }
    : [nav, box('screen-content', content, 'main')];
}

/** Fill an empty page with the table of a class and the menu of the other pages. Resolves once saved. */
export async function fillPage(editor: Editor, page: Page, classId: string): Promise<void> {
  addMissingRules(editor);
  const pages = editor.Pages.getAll().filter((other) => other !== page);
  const cls = getScreenClasses().find(({ value }) => value === classId)!;
  const ref = refOf(page)!;
  const pagesOfClass: ClassPages = { ...cls, list: ref, record: refOf(recordPageOf(pages, cls)) };
  page.getMainComponent().components(inCopiedShell(pages, ref, listContent(pagesOfClass)) as any);
  await editor.store();
}
