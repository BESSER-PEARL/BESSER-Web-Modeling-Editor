import type { Editor, Page } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getScreenClasses, type ScreenClass } from './diagram-helpers';
import { descendants, editPages, isPageName } from './navigation/pageLinks';
import { renamePage } from './navigation/pageOperations';
import { listPageOf, recordPageOf } from './screenAdditions';
import { namingOfPage, NO_NAMING, pageNamesOf, type ScreenNaming } from './screenNames';
import { labelInSentence } from '../../../shared/utils/displayNames';

/** A class of the class diagram next to the page of its table in the GUI. */
export interface PageOfClass {
  classId: string;
  /** What the class is called in the class diagram. */
  className: string;
  /** What the page is called now. */
  pageName: string;
  /** Whether the page lists the records of the class; else it is the page of one record. */
  hasTable: boolean;
  /** Whether the user gave the page a name of its own, which a word put before or after the names leaves as it is. */
  isCustom: boolean;
}

/** The name the user wants for the page of a class. */
export interface PageRename {
  classId: string;
  name: string;
  /** Set when `name` is the name of the class with this word before or after it, not one the user typed. */
  word?: { mode: 'prefix' | 'suffix'; text: string };
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The page of a class that is named after it: the table of its records, or for a class shown only inside others, its record. */
const mainPageOf = (pages: Page[], cls: ScreenClass): Page | undefined => listPageOf(pages, cls.value) ?? recordPageOf(pages, cls);

/** The classes that have a page, each with the name that page has now. */
export function pagesOfClasses(editor: Editor): PageOfClass[] {
  const pages = editor.Pages.getAll();
  return getScreenClasses().flatMap((cls) => {
    const page = mainPageOf(pages, cls);
    return page ? [{
      classId: cls.value, className: cls.label, pageName: page.getName(), hasTable: page === listPageOf(pages, cls.value), isCustom: namingOfPage(page)?.how === 'custom',
    }] : [];
  });
}

/** The naming a page has now, as the dialog states it. */
const namingNow = (page: Page, cls: ScreenClass): ScreenNaming => {
  const stored = namingOfPage(page);
  if (!stored) return NO_NAMING;
  return stored.how === 'custom' ? { ...NO_NAMING, custom: { [cls.value]: page.getName() } } : { mode: stored.how, text: stored.text, custom: {} };
};

/** Marks the page as named by the user, or clears the mark when its name is the class's own again. */
function markNaming(page: Page, how: ReturnType<typeof pageNamesOf>['naming']): void {
  if (how) page.set('page_naming' as any, how as any);
  else page.unset('page_naming' as any);
}

/** Gives the texts that repeat the name of a page (its title, the back links, the card of the overview) the new name. */
function retitle(editor: Editor, cls: ScreenClass, list: Page, from: string, to: string): void {
  const back = `all ${labelInSentence(from)}`.toLowerCase();
  editPages(editor, (contents) => contents.forEach(({ page, root, isStored }) => descendants(root).forEach((node) => {
    if (page === list && node.tag === 'h1' && node.classes.includes('screen-title') && isPageName(node.text, from)) {
      node.setText(to);
    } else if (node.classes.includes('screen-back') && node.text.toLowerCase() === back) {
      node.setText(`All ${labelInSentence(to)}`);
    } else if (node.type === 'metric-card' && node.attributes['data-source'] === cls.value && node.attributes['metric-title'] === from) {
      // A card keeps its title as an attribute and as a setting of the component
      if (isStored) node.attributes = { ...node.attributes, 'metric-title': to };
      else {
        node.raw.addAttributes({ 'metric-title': to });
        node.raw.set('metric-title', to);
      }
    }
  })));
}

/**
 * Renames the page of each class to the name in `renames`; a name that is what the page has is no change. That page is
 * the table of the class, or its record where the class has no table. The page of one record follows the table when it
 * was called as the table was, and keeps its name when the user chose that one.
 * The menus, the title of the page, the links back to it and its card on the overview say the new name too, and each page
 * records how it was named, for the trace. Returns the new names of the pages, and those of records that kept theirs.
 */
export function renamePages(editor: Editor, renames: PageRename[]): { renamed: string[]; recordsKept: string[] } {
  const pages = editor.Pages.getAll();
  const classes = getScreenClasses();
  const changes = renames.flatMap(({ classId, name, word }) => {
    const cls = classes.find(({ value }) => value === classId);
    const page = cls && mainPageOf(pages, cls);
    const wanted = name.trim();
    return cls && page && wanted && wanted !== page.getName() ? [{ cls, page, wanted, word }] : [];
  });
  // Checked before anything changes: a rename is all or none
  const namesAfter = pages.map((one) => changes.find(({ page }) => page === one)?.wanted ?? one.getName());
  namesAfter.forEach((name, index) => {
    if (namesAfter.some((other, at) => at !== index && sameName(other, name))) {
      throw new Error(i18n.t('editors.gui.generateScreens.naming.nameTaken', { name }));
    }
  });

  const renamed: string[] = [];
  const recordsKept: string[] = [];
  changes.forEach(({ cls, page: list, wanted, word }) => {
    const from = list.getName();
    const hasTable = list === listPageOf(pages, cls.value);
    const record = hasTable ? recordPageOf(pages, cls) : undefined;
    const recordBefore = record && [
      ...pageNamesOf(cls, namingNow(list, cls)).record,
      ...pageNamesOf(cls, { ...NO_NAMING, custom: { [cls.value]: from } }).record,
    ];
    // The class's own name is no naming: the pages are as they would be made
    const ownName = (naming: ScreenNaming) => (hasTable ? pageNamesOf(cls, naming).list : pageNamesOf(cls, naming).record[0]);
    const withWord: ScreenNaming | undefined = word && { ...word, custom: {} };
    // The name of the class, with the word, or a name of the user's own
    const naming = withWord && sameName(wanted, ownName(withWord)) ? withWord
      : sameName(wanted, ownName(NO_NAMING)) ? NO_NAMING : { ...NO_NAMING, custom: { [cls.value]: wanted } };
    const names = pageNamesOf(cls, naming);
    renamePage(editor, list, wanted);
    markNaming(list, names.naming);
    renamed.push(wanted);
    if (hasTable) retitle(editor, cls, list, from, wanted);
    if (!record || !recordBefore!.some((name) => sameName(name, record.getName()))) return;
    const free = names.record.find((name) => !editor.Pages.getAll().some((other) => other !== record && sameName(other.getName(), name)));
    if (!free) {
      recordsKept.push(record.getName());
      return;
    }
    renamePage(editor, record, free);
    markNaming(record, names.naming);
    renamed.push(free);
  });
  return { renamed, recordsKept };
}
