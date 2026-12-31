import type { Component, Editor, Page } from 'grapesjs';
import {
  addClassPages, addMissingRules, box, classesWithoutPage, descendants, editFields, freePageRefs, isRecordPageOf, linkTo, listContent, namedRef, refOf, relatedSection, rowScreen, slugOf,
  standaloneClassIds, toManyEnds, type ClassPages, type PageRef,
} from './defaultScreens';
import { addStylesheet } from './designSystem';
import { getScreenClasses, type ScreenClass } from './diagram-helpers';
import { inheritedNaming, pageNamesOf, type ClassPageNames, type ScreenNaming } from './screenNames';
import { editPages, hasMenu, liveContent, moveCurrentLook, pageLists, type PageContent } from './navigation/pageLinks';
import { deletePage, fillInShell, hasShell, listNewPage } from './navigation/pageOperations';
import { addMissingFields } from './setup/formTypes';
import { storeSetting } from './utils/componentSettings';
import { readableLabel } from '../../../shared/utils/displayNames';
import { isRecordPage } from './utils/pageUtils';
import { relationTitle } from './utils/recordRelations';
import { missingColumns } from './utils/tableColumns';

/** Something the pages do not show yet, that a click adds. */
export interface Addition {
  id: string;
  /** A class without a page, a class whose records cannot be opened, or a table or edit form without a class's newer fields. */
  kind: 'screens' | 'record' | 'columns' | 'related';
  /** The class, or the page of the form, or that of the table with its title. */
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

export const recordPageOf = (pages: Page[], cls: ScreenClass): Page | undefined =>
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
    const missing = columns && missingColumns(String(table.getAttributes()['data-source'] ?? ''), columns);
    if (!missing?.length) return;
    additions.push({
      id: `columns:${table.getId()}`, kind: 'columns', suggested: false,
      label: [page.getName(), table.getAttributes()['chart-title']].filter(Boolean).join(' - '), names: missing.map(({ label }) => label),
      apply: () => storeSetting(table, 'columns', [...columns!, ...missing]),
    });
  }));

  pages.forEach((page) => contentOf(page).filter((component) => component.getAttributes()['data-mode'] === 'edit').forEach((form) => {
    const shown = descendants(form).flatMap((part) => {
      const { 'data-field-id': id, 'data-field-name': name } = part.getAttributes();
      return [id, name];
    });
    const missing = editFields(String(form.getAttributes()['data-source'] ?? ''))
      .filter(({ id, name, isEnd }) => !isEnd && !shown.includes(id) && !shown.includes(name));
    if (missing.length === 0) return;
    additions.push({
      id: `fields:${form.getId()}`, kind: 'columns', suggested: false, label: page.getName(), names: missing.map(({ name }) => readableLabel(name)),
      apply: () => addMissingFields(form, missing),
    });
  }));

  classes.forEach((cls) => {
    const page = recordPageOf(pages, cls);
    const ends = page ? toManyEnds(cls.value).filter((end) =>
      !contentOf(page).some((component) => ['table', 'card-list'].includes(component.get('type') ?? '')
        && component.getAttributes()['context-end'] === end.role)) : [];
    ends.forEach((end) => additions.push({
      id: `related:${cls.value}:${end.role}`, kind: 'related', label: page!.getName(), names: [relationTitle(end)], suggested: false,
      apply: () => {
        const content = contentOf(page!).find((component) => component.getClasses().includes('screen-content'))
          ?? contentOf(page!).find((component) => component.get('tagName') === 'main') ?? page!.getMainComponent();
        content.append(relatedSection(end, slugOf(page!.getName()), classes.map((other) => ({ ...other, record: refOf(recordPageOf(pages, other)) }))));
      },
    }));
  });
  return additions;
}

/** A menu across the top of a page: the links side by side, where those of the default screens are in a side panel. Past five rows they scroll. */
const TOP_MENU_CSS = '.ds-nav .screen-links { flex-direction: row; flex-wrap: wrap; gap: 8px 20px; max-height: 172px; overflow-y: auto; }';

/** Whether a page, or a personalized version of it, has a menu. One of the user's own stays the only one. */
function hasAnyMenu(editor: Editor): boolean {
  let isThere = false;
  editPages(editor, (contents) => {
    isThere = contents.some(({ root }) => hasMenu(root, editor.Pages.getAll()));
  });
  return isThere;
}

/** Whether a page has its content side by side: a menu would be one more column there, not a bar across the top. */
function isInColumns(editor: Editor, page: Page): boolean {
  const root = page.getMainComponent();
  const classStyles = root.getClasses().map((name: string) => editor.Css.getRule(`.${name}`)?.getStyle());
  const { display = '', 'flex-direction': direction = '' }: Record<string, any> = Object.assign({}, ...classStyles, root.getStyle());
  return display.includes('grid') || (display.includes('flex') && !direction.startsWith('column'));
}

/** Where no page has a menu nothing would lead to an added one: puts one on top of each page that has room for it there. */
function addTopMenus(editor: Editor): void {
  addStylesheet(editor, TOP_MENU_CSS);
  const pages = editor.Pages.getAll();
  const listed = pages.filter((page) => !isRecordPage(page) && hasContent(page));
  const marked = new Map(pages.map((page) => [page, isRecordPage(page) ? listPageOf(pages, String(page.get('record_class' as any))) : page]));
  editPages(editor, (contents) => contents.filter(({ page, root }) => root.children.length > 0 && !isInColumns(editor, page)).forEach(({ page, root, isStored }) => {
    const menu = box('ds-nav', [box('screen-links', listed.map((other) => ({
      tagName: 'a',
      type: 'link',
      attributes: { ...linkTo(refOf(other)!), ...(other === marked.get(page) ? { 'aria-current': 'page' } : {}) },
      components: [{ type: 'textnode', content: other.getName() || other.getId() }],
    })))], 'nav');
    if (isStored) root.raw.components.unshift(menu);
    else root.raw.append(menu, { at: 0 });
  }));
}

/**
 * Add what was chosen of `findAdditions`; what the pages show stays. `naming` is what the new pages are called when that
 * is not what their classes are called; without it they are called as the pages already there are. Resolves once saved.
 */
export async function applyAdditions(
  editor: Editor, chosen: Addition[], naming?: ScreenNaming,
): Promise<{ added: string[]; pagesWithoutMenu: string[] }> {
  addMissingRules(editor);
  const before = [...editor.Pages.getAll()];
  const freeRef = freePageRefs(before);
  const applied = naming ?? inheritedNaming(before);
  const isChosen = (kind: Addition['kind'], classId: string) => chosen.some(({ id }) => id === `${kind}:${classId}`);
  const isNew = new Set<PageRef>();
  const newRef = (names: ClassPageNames, ...wanted: string[]): PageRef => {
    const ref = namedRef(freeRef, names, ...wanted);
    isNew.add(ref);
    return ref;
  };
  const classes = getScreenClasses().map((cls): ClassPages => {
    const withList = isChosen('screens', cls.value);
    const names = pageNamesOf(cls, applied);
    const list = withList ? newRef(names, names.list) : refOf(listPageOf(before, cls.value));
    const record = refOf(recordPageOf(before, cls))
      ?? (withList || isChosen('record', cls.value) ? newRef(names, ...names.record) : undefined);
    return { ...cls, label: withList || (record && isNew.has(record)) ? names.label : cls.label, list, record };
  });
  const isListed = classes.some(({ list }) => list && isNew.has(list));
  const needsMenus = isListed && !hasAnyMenu(editor);
  const source = before.find(hasShell);
  const fill = (page: Page, current: PageRef, content: object[]) => {
    fillLike(editor, source, page, content);
    if (source && isRecordPage(page)) moveCurrentLook(liveContent(page).root, editor.Pages.getAll(), source, editor.Pages.get(current.id)!);
    else if (source) listNewPage(editor, page, source);
  };
  classes.forEach((cls) => addClassPages(editor, cls, classes, fill, (ref) => isNew.has(ref)));
  if (needsMenus) addTopMenus(editor);
  const lacksMenu = ({ root }: PageContent) => (needsMenus ? !hasMenu(root, before) : pageLists(root, before).length === 0);
  const pagesWithoutMenu = before
    .filter((page) => isListed && hasContent(page) && lacksMenu(liveContent(page)))
    .map((page) => page.getName());

  // The rows of the tables that were there open the new record pages
  classes.filter(({ record }) => record && isNew.has(record)).forEach((cls) => before.flatMap(contentOf)
    .filter((component) => showsClass(component, cls.value) && !component.getAttributes()['row-screen'])
    .forEach((component) => component.addAttributes(rowScreen(cls))));
  chosen.forEach(({ apply }) => apply?.());
  await editor.store();
  return { added: [...isNew].map(({ name }) => name), pagesWithoutMenu };
}

/** Add the pages of each class that has none (`classesWithoutPage`). Resolves to the number of pages, once saved. */
export async function addMissingPages(editor: Editor): Promise<number> {
  const missing = classesWithoutPage(editor.getProjectData());
  // An earlier version could leave the page of a class empty
  const emptyPages = new Map(missing.flatMap(({ value, label }) => {
    const page = editor.Pages.getAll().find((candidate) => candidate.getName() === label && !hasContent(candidate));
    return page ? [[value, page] as const] : [];
  }));
  for (const [classId, page] of emptyPages) await fillPage(editor, page, classId);
  const chosen = missing.filter(({ value }) => !emptyPages.has(value)).map(({ value }) => `screens:${value}`);
  const { added } = await applyAdditions(editor, findAdditions(editor).filter(({ id }) => chosen.includes(id)));
  if (emptyPages.size > 0 && !hasAnyMenu(editor)) {
    addTopMenus(editor);
    await editor.store();
  }
  return emptyPages.size + added.length;
}

/** Delete a page and the links that the menus of the other pages have to it. Resolves once saved. */
export async function removePage(editor: Editor, page: Page): Promise<void> {
  deletePage(editor, page);
  await editor.store();
}

/** Whether the rules of an element keep its content off its edges. */
const hasPadding = (editor: Editor, component: Component): boolean =>
  [`#${component.getId()}`, ...component.getClasses().map((name: string) => `.${name}`)]
    .some((selector) => Object.keys(editor.Css.getRule(selector)?.getStyle() ?? {}).some((property) => property.startsWith('padding')));

/** Puts content in an empty page, with the menu and footer of `source`. */
function fillLike(editor: Editor, source: Page | undefined, page: Page, content: object[]): void {
  if (!source) {
    page.getMainComponent().components(box('screen-content', content, 'main') as any);
    return;
  }
  fillInShell(editor, source, page, (area) => {
    const isMain = area.get('tagName') === 'main';
    if (area.getClasses().includes('screen-content') || (isMain && hasPadding(editor, area))) return content;
    return box('screen-content', content, isMain ? 'div' : 'main');
  });
}

/** Fill an empty page with the table of a class and the menu of the other pages. Resolves once saved. */
export async function fillPage(editor: Editor, page: Page, classId: string): Promise<void> {
  addMissingRules(editor);
  const pages = editor.Pages.getAll().filter((other) => other !== page);
  const cls = getScreenClasses().find(({ value }) => value === classId)!;
  const ref = refOf(page)!;
  const pagesOfClass: ClassPages = { ...cls, list: ref, record: refOf(recordPageOf(pages, cls)) };
  const source = pages.find(hasShell);
  fillLike(editor, source, page, listContent(pagesOfClass));
  if (source) moveCurrentLook(liveContent(page).root, editor.Pages.getAll(), source, page);
  await editor.store();
}
