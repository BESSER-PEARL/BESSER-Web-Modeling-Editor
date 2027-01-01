import type { Component, Editor, Page } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { resolveClassId } from './chartBinding';

/**
 * The pages `opener` (a button, link or form) can open, as the choices of a select. A page that shows one record is
 * among them only when the app knows which one: the record of the page `opener` is on, or the one a form just saved,
 * of the class `savedClass`. The page `chosen` before is always there.
 */
export const getPageOptions = (
  editor: any, opener: Component, { chosen, savedClass }: { chosen?: string; savedClass?: string } = {},
) => {
  const options = [
    { value: '', label: i18n.t('editors.gui.utils.selectPage') },
    { value: 'custom', label: i18n.t('editors.gui.utils.customUrl') },
  ];
  
  // Check if Pages API is available
  if (!editor.Pages) {
    console.warn('Pages API is not available. Returning default options.');
    return options;
  }
  
  try {
    const pages = editor.Pages.getAll();
    const root = opener.closestType('wrapper');
    const openClass = pages.find((page: any) => page.getMainComponent() === root)?.get('record_class');
    // A class is stored by its id or its name
    const names = (stored: string) => [stored, resolveClassId(stored)].filter(Boolean);
    const known = [openClass, savedClass].flatMap(names);
    const isKnown = (stored: string) => known.length > 0 && names(stored).some((name) => known.includes(name));
    pages.forEach((page: any) => {
      const pageName = page.getName();
      const pageId = page.getId();
      const recordClass = page.get('record_class');
      if (recordClass && chosen !== `page:${pageId}` && !isKnown(recordClass)) return;
      options.push({ 
        value: `page:${pageId}`, 
        label: pageName 
      });
    });
  } catch (error) {
    console.warn('Error getting pages:', error);
  }
  
  return options;
};

/** What a stored address must look like to be used as it is (`_is_stored_route` of BESSER's processor.py). */
const STORED_ROUTE = /^(\/[\p{L}\p{N}_-]+)+$/u;

/** The address a page gets from its name, as BESSER's `page_route`: "Q&A / Help" -> "/q-a-help". */
export const routeFromName = (name: string): string =>
  '/' + name.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, '-').replace(/^-+|-+$/g, '');

/** The address of a page in the generated app: the stored one when it can be used, else the one of its name. */
export const pageRoute = (page: any): string => {
  const stored = String(page?.get?.('route_path') ?? '');
  return STORED_ROUTE.test(stored) ? stored : routeFromName(page?.getName?.() || 'page');
};

/** `wanted` as an address no other page has: `/author`, else `/author-2`, `/author-3`... */
export const uniqueRoute = (editor: Editor, wanted: string, except?: Page): string => {
  const base = STORED_ROUTE.test(wanted) ? wanted : '/page';
  const taken = new Set(
    editor.Pages.getAll().filter((page) => page !== except).map((page) => pageRoute(page).toLowerCase()),
  );
  let route = base;
  for (let n = 2; taken.has(route.toLowerCase()); n++) route = `${base}-${n}`;
  return route;
};

/** Give pages of a loaded project that share an address one of their own; the first page keeps it, as the menus mean it. */
export const separateSharedRoutes = (editor: Editor): void => {
  const seen = new Set<string>();
  editor.Pages.getAll().forEach((page: any) => {
    const route = pageRoute(page).toLowerCase();
    if (seen.has(route)) page.set('route_path', uniqueRoute(editor, pageRoute(page)));
    seen.add(pageRoute(page).toLowerCase());
  });
};

/** A page that shows one record: it needs a record to open, so it is in no menu and never the start page. */
export const isRecordPage = (page: any): boolean => Boolean(page?.get?.('record_class'));

const isMarkedAsStart = (page: any): boolean => String(page?.get?.('is_main_page') ?? '') === 'true';

/** The page the app opens on: the one marked as start page, else the first. */
export const startPage = (pages: Page[]): Page | undefined => {
  const ordinary = pages.filter((page) => !isRecordPage(page));
  return ordinary.find(isMarkedAsStart) ?? ordinary[0] ?? pages[0];
};

export const setStartPage = (editor: Editor, start: Page): void =>
  editor.Pages.getAll().forEach((page: any) => {
    // Undo sets the old values again but removes no setting, so each page has one before the change.
    page.set('is_main_page', isMarkedAsStart(page), { silent: true });
    page.set('is_main_page', page === start);
  });
