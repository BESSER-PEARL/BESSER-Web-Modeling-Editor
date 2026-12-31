import type { Page } from 'grapesjs';
import type { ScreenClass } from './diagram-helpers';
import { pluralize, readableLabel } from '../../../shared/utils/displayNames';

/**
 * What the pages of a class are called in the app, when that is not what the class is called in the class diagram:
 * one word put before or after every name, or a name of the user's own for a class ("Your details" for "Customer").
 * The class diagram keeps its names; the pages are tied to their classes by id.
 */
export type NamingMode = 'default' | 'prefix' | 'suffix';

export interface ScreenNaming {
  mode: NamingMode;
  /** The word that `mode` puts before or after the name of each page, joined as typed: a space or an underscore
   *  between the word and the name is the user's to type. */
  text: string;
  /** The names the user gave to classes, by class id. A blank one is none. */
  custom: Record<string, string>;
}

export const NO_NAMING: ScreenNaming = { mode: 'default', text: '', custom: {} };

/** How a page got a name that is not the class's: kept on the page, where the trace reads it. */
export interface PageNaming {
  classId: string;
  how: 'prefix' | 'suffix' | 'custom';
  /** The word put before or after the name; for a custom name, empty. */
  text: string;
}

/** The names the pages of one class get. */
export interface ClassPageNames {
  /** The page with the table of the records: the plural, or the custom name as it was typed. */
  list: string;
  /** The names the page of one record can have, the first one free is taken. */
  record: string[];
  /** What the class is called in the texts of its pages ("Edit customer"). */
  label: string;
  /** Set when these names are not the class's. */
  naming?: PageNaming;
}

const customNameOf = (cls: ScreenClass, naming: ScreenNaming): string => naming.custom[cls.value]?.trim() ?? '';

/** A record page is called as the list is not: where the list is "Your details", its records are not "Your details" too. */
const recordNameOf = (name: string): string => (/details?$/i.test(name) ? `${name} record` : `${name} details`);

/** The names of the pages of `cls`: the class's own, with the word of `naming` put on them, or the name the user gave it. */
export function pageNamesOf(cls: ScreenClass, naming: ScreenNaming = NO_NAMING): ClassPageNames {
  const label = readableLabel(cls.label);
  const custom = customNameOf(cls, naming);
  if (custom) {
    return { list: custom, record: [recordNameOf(custom)], label: custom, naming: { classId: cls.value, how: 'custom', text: '' } };
  }
  const text = naming.text;
  const names = { list: readableLabel(pluralize(cls.label)), record: [label, `${label} details`], label: cls.label };
  if (naming.mode === 'default' || !text.trim()) return names;
  const put = (name: string): string => (naming.mode === 'prefix' ? `${text}${name}` : `${name}${text}`).trim();
  return { ...names, list: put(names.list), record: names.record.map(put), naming: { classId: cls.value, how: naming.mode, text } };
}

/** Whether the user gave the class a name of its own. */
export const hasCustomName = (cls: ScreenClass, naming: ScreenNaming): boolean => customNameOf(cls, naming) !== '';

/** The stored naming of a page, when it has one. */
export const namingOfPage = (page: Page): PageNaming | undefined => {
  const stored = page.get('page_naming' as any) as Partial<PageNaming> | undefined;
  return stored && typeof stored.classId === 'string' && ['prefix', 'suffix', 'custom'].includes(String(stored.how)) ? (stored as PageNaming) : undefined;
};

/** The word the pages already have in front of or behind their names: what the pages added later are given too. */
export function inheritedNaming(pages: Page[]): ScreenNaming {
  const found = pages.map(namingOfPage).find((naming) => naming && naming.how !== 'custom');
  return found ? { mode: found.how as NamingMode, text: found.text, custom: {} } : NO_NAMING;
}
