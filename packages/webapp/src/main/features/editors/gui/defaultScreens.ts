import type { Component, Editor, Page } from 'grapesjs';
import {
  getClassMetadata, getEndsByClassId, getEnumAttributes, getLinkedEnds, getMethodsByClassId, getScreenClasses, type MethodMetadata, type ScreenClass,
} from './diagram-helpers';
import type { AttributeMetadata, EndMetadata } from './utils/classBindingHelpers';
import { labelInSentence, pluralize, readableLabel } from './utils/displayNames';
import { defaultTableColumns } from './utils/tableColumns';

/**
 * The default screens: a start page with the numbers of the app, and for each class a page with the table of its
 * records and a page that shows one of them, with what is related to it. The pages share a navigation panel.
 *
 * Their look is in class rules, not in each component's own `style`: the code generator turns the rule of a single
 * element into an inline style, which no media query can override, and copies class and `@media` rules as they are.
 * Colours, fonts and the corner radius come from the theme (`--ds-*`, set in the Theme panel).
 * On a phone the panel is a header above the content; its links wrap, and past three and a half rows they scroll.
 */
export const DEFAULT_SCREENS_CSS = `
.screen-layout { display: flex; height: 100vh; font-family: var(--ds-font, Arial, sans-serif); }
.screen-nav { box-sizing: border-box; display: flex; flex-direction: column; flex-shrink: 0; width: 250px; padding: 20px; overflow-y: auto; background-color: var(--ds-primary, #4b3c82); color: var(--ds-on-primary, #ffffff); }
.screen-app-name { margin: 0 0 30px 0; font-family: var(--ds-font-heading, inherit); font-size: 24px; font-weight: bold; line-height: 1.25; overflow-wrap: anywhere; }
.screen-links { display: flex; flex-direction: column; gap: 5px; }
.screen-link { display: block; padding: 10px 15px; border-radius: var(--ds-radius, 4px); color: var(--ds-on-primary, #ffffff); line-height: 1.5; text-decoration: none; overflow-wrap: anywhere; }
.screen-link:hover { background-color: color-mix(in srgb, currentColor 10%, transparent); }
.screen-link-current { background-color: color-mix(in srgb, currentColor 20%, transparent); }
.screen-link-current:hover { background-color: color-mix(in srgb, currentColor 20%, transparent); }
.screen-content { box-sizing: border-box; flex: 1; min-width: 0; padding: 40px; overflow-y: auto; background-color: var(--ds-background, #f5f5f5); }
.screen-title { margin: 0 0 10px 0; color: var(--ds-text, #333333); font-family: var(--ds-font-heading, inherit); font-size: 32px; line-height: 1.25; overflow-wrap: anywhere; }
.screen-intro { margin: 0 0 30px 0; color: var(--ds-muted, #666666); }
.screen-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
@media (max-width: 768px) {
  .screen-layout { flex-direction: column; height: auto; min-height: 100vh; }
  .screen-nav { width: 100%; padding: 16px; overflow-y: visible; }
  .screen-app-name { margin-bottom: 12px; font-size: 20px; }
  .screen-links { flex-direction: row; flex-wrap: wrap; gap: 6px; max-height: 172px; overflow-y: auto; }
  .screen-link { padding: 10px 12px; }
  .screen-content { flex: 1 0 auto; width: 100%; padding: 20px 16px; overflow-y: visible; }
  .screen-title { font-size: 26px; }
  .screen-intro { margin-bottom: 20px; }
}
`;

/** The rules of the start page and the record pages: a project with older default screens gets them when pages are added. */
export const RECORD_SCREENS_CSS = `
.screen-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; margin-top: 20px; }
.screen-card { display: block; color: inherit; text-decoration: none; }
.screen-charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 16px; margin-top: 24px; }
.screen-back { display: inline-block; margin-bottom: 16px; padding: 4px 0; color: var(--ds-primary, #4b3c82); text-decoration: none; }
.screen-back:hover { text-decoration: underline; }
.screen-edit { margin-top: 20px; }
.screen-edit-title { width: fit-content; padding: 10px 0; color: var(--ds-primary, #4b3c82); font-weight: 600; cursor: pointer; }
.screen-related { margin-top: 32px; }
@media (max-width: 768px) {
  .screen-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
}
`;

export const addMissingRules = (editor: Editor): void => [['.screen-layout', DEFAULT_SCREENS_CSS], ['.screen-cards', RECORD_SCREENS_CSS]]
  .filter(([selector]) => !editor.Css.getRule(selector))
  .forEach(([, css]) => editor.Css.addRules(css));

/** What the pages of one class are called, their addresses and ids. A class has a list page, a record page or both. */
export interface ClassPages extends ScreenClass {
  list?: PageRef;
  record?: PageRef;
}
export interface PageRef {
  id: string;
  name: string;
  route: string;
}
export interface MenuLink {
  name: string;
  route: string;
}

const MAX_CARDS = 8;
const MAX_CHARTS = 2;
const START_PAGE = 'Overview';

const text = (tagName: string, className: string, content: string) => ({
  tagName,
  type: 'text',
  classes: [className],
  components: [{ type: 'textnode', content }],
});

export const box = (className: string, components: object[], tagName = 'div') => ({ tagName, classes: [className], components });

const pageAttribute = (page: Page, key: string): unknown => page.get(key as any);

// The address that the code generator would give a page of this name
export const slugOf = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, '-').replace(/^-|-$/g, '') || 'page';

export const pageRoute = (page: Page): string => String(pageAttribute(page, 'route_path') || `/${slugOf(page.getName())}`);

/** The page of one record is called as the class is; where the list has that name already ("Diagnosis"), its details. */
export const recordPageName = ({ label }: ScreenClass): string =>
  (pluralize(label) === label ? `${readableLabel(label)} details` : readableLabel(label));

export const isRecordPageOf = (page: Page, classId: string): boolean => pageAttribute(page, 'record_class') === classId;

/** Hands out page names, routes and ids that no page has yet. */
export function freePageRefs(taken: Page[]): (name: string) => PageRef {
  const used = new Set(taken.flatMap((page) => [page.getName().toLowerCase(), pageRoute(page), page.getId()]));
  return (wanted) => {
    for (let number = 1; ; number++) {
      const name = number === 1 ? wanted : `${wanted} ${number}`;
      const ref = { id: `page-${slugOf(name)}`, name, route: `/${slugOf(name)}` };
      if ([name.toLowerCase(), ref.route, ref.id].some((value) => used.has(value))) continue;
      [name.toLowerCase(), ref.route, ref.id].forEach((value) => used.add(value));
      return ref;
    }
  };
}

export const refOf = (page: Page | undefined): PageRef | undefined =>
  page && { id: page.getId(), name: page.getName(), route: pageRoute(page) };

export const toManyEnds = (classId: string): EndMetadata[] => getEndsByClassId(classId).filter((end) => end.isMany);

/**
 * Replace the GUI's pages with the default screens. `listed` are the ids of the classes that get a page in the menu;
 * without it, the classes that stand alone: the parts of others and links between them are on the pages of those.
 * `appName` is the app's name as its users read it. Resolves to the number of pages, once the result is saved.
 */
export async function buildDefaultScreens(editor: Editor, appName: string, listed = standaloneClassIds()): Promise<number> {
  const freeRef = freePageRefs([]);
  const overview = freeRef(START_PAGE);
  const classes = getScreenClasses()
    .map((cls): ClassPages => ({ ...cls, list: listed.includes(cls.value) ? freeRef(readableLabel(pluralize(cls.label))) : undefined }))
    // A part that has records of its own needs a page to show them on
    .map((cls) => (cls.list || (cls.partOf.length > 0 && toManyEnds(cls.value).length > 0)
      ? { ...cls, record: freeRef(recordPageName(cls)) } : cls));
  const menu = [overview, ...classes.flatMap(({ list }) => list ?? [])];

  [...editor.Pages.getAll()].forEach((page) => editor.Pages.remove(page));
  editor.Css.addRules(DEFAULT_SCREENS_CSS);
  editor.Css.addRules(RECORD_SCREENS_CSS);

  const start = addPage(editor, overview, screen(appName, menu, overview, overviewContent(classes)));
  start.set('is_main_page' as any, true);
  classes.forEach((cls) => addClassPages(editor, cls, classes, (current, content) => screen(appName, menu, current, content)));

  editor.Pages.select(start);
  await editor.store();
  // Every page was replaced: the undo history mixes the old and new documents, and Ctrl+Z would corrupt the result.
  editor.UndoManager?.clear?.();
  return editor.Pages.getAll().length;
}

/** The classes that get a page of their own: neither a part of another nor a link between two. */
export function standaloneClassIds(): string[] {
  const classes = getScreenClasses();
  const standalone = classes.filter((cls) => cls.partOf.length === 0 && !cls.isLink);
  return (standalone.length > 0 ? standalone : classes).map(({ value }) => value);
}

/** `root` and everything in it. `Component.find` needs a page that was shown, which a new one was not. */
export const descendants = (root: Component): Component[] => [root, ...root.components().models.flatMap(descendants)];

function addPage(editor: Editor, { id, name, route }: PageRef, content: object): Page {
  const page = editor.Pages.add({ id, name })!;
  page.set('route_path' as any, route);
  page.getMainComponent().components(content as any);
  // A form field starts with the name of its block as its label on the canvas
  descendants(page.getMainComponent()).filter((component) => component.get('input-label' as any)).forEach((field) =>
    descendants(field).find((component) => component.get('tagName') === 'label')?.components(field.get('input-label' as any)));
  return page;
}

/** Add the pages of one class. `inShell` puts the menu around the content of a page. */
export function addClassPages(
  editor: Editor, cls: ClassPages, classes: ClassPages[], inShell: (current: PageRef, content: object[]) => object, isNew = (_: PageRef) => true,
): void {
  if (cls.list && isNew(cls.list)) addPage(editor, cls.list, inShell(cls.list, listContent(cls)));
  if (cls.record && isNew(cls.record)) {
    const page = addPage(editor, cls.record, inShell(cls.list ?? cls.record, recordContent(cls, classes)));
    page.set('record_class' as any, cls.value);
  }
}

function screen(appName: string, menu: MenuLink[], current: MenuLink, content: object[]) {
  return box('screen-layout', [
    box('screen-nav', [
      text('h2', 'screen-app-name', appName),
      box('screen-links', menu.map(({ name, route }) => ({
        tagName: 'a',
        type: 'link',
        classes: route === current.route ? ['screen-link', 'screen-link-current'] : ['screen-link'],
        attributes: { href: route, ...(route === current.route ? { 'aria-current': 'page' } : {}) },
        components: [{ type: 'textnode', content: name }],
      }))),
    ], 'nav'),
    box('screen-content', content, 'main'),
  ]);
}

function overviewContent(classes: ClassPages[]): object[] {
  const listed = classes.filter((cls) => cls.list);
  // What a part records (the severity of a diagnosis) is worth a chart too, after the classes in the menu
  const charts = [...listed, ...classes.filter((cls) => !cls.list && !cls.isLink)]
    .flatMap((cls) => getEnumAttributes(cls.value).map((attribute) => countChart(cls, attribute)));
  return [
    text('h1', 'screen-title', START_PAGE),
    box('screen-cards', listed.slice(0, MAX_CARDS).map(({ value, list }) => ({
      ...box('screen-card', [countCard(value, list!.name)], 'a'),
      type: 'link',
      attributes: { href: list!.route },
    }))),
    ...(charts.length > 0 ? [box('screen-charts', charts.slice(0, MAX_CHARTS))] : []),
  ];
}

/** A card with the number of records of a class. */
export const countCard = (classId: string, title: string) => ({
  type: 'metric-card',
  attributes: {
    class: 'metric-card-component', 'metric-title': title, 'data-source': classId, aggregation: 'count', 'show-trend': false,
  },
});

/** A chart with the number of records of a class for each value of `attribute`. */
export const countChart = (cls: ScreenClass, attribute: AttributeMetadata) => {
  const records = readableLabel(pluralize(cls.label));
  return {
    type: 'bar-chart',
    attributes: {
      class: 'bar-chart-component',
      'chart-title': `${records} by ${labelInSentence(readableLabel(attribute.name))}`,
      aggregation: 'count',
      'show-legend': false,
      series: JSON.stringify([{ name: records, 'data-source': cls.value, 'label-field': attribute.id, color: '#2563eb', data: [] }]),
    },
  };
};

export function listContent(cls: ClassPages): object[] {
  const tableId = `table-${slugOf(cls.list!.name)}`;
  // Without a record page a method runs on the row that is selected; a method of the class itself needs none
  const methods = getMethodsByClassId(cls.value).filter((method) => !cls.record || !method.isInstanceMethod);
  return [
    text('h1', 'screen-title', cls.list!.name),
    recordTable(cls.value, { id: tableId, 'rows-per-page': '10', ...rowScreen(cls) }),
    ...methodButtons(methods, cls.value, tableId),
  ];
}

export const rowScreen = (cls: ClassPages | undefined) => (cls?.record ? { 'row-screen': `page:${cls.record.id}` } : {});

function recordContent(cls: ClassPages, classes: ClassPages[]): object[] {
  const slug = slugOf(cls.record!.name);
  return [
    ...(cls.list ? [{ ...text('a', 'screen-back', `All ${labelInSentence(cls.list.name)}`), type: 'link', attributes: { href: cls.list.route } }] : []),
    { type: 'record-details', attributes: { class: 'record-details-component', 'data-source': cls.value } },
    ...methodButtons(getMethodsByClassId(cls.value).filter((method) => method.isInstanceMethod), cls.value),
    box('screen-edit', [
      text('summary', 'screen-edit-title', `Edit ${labelInSentence(readableLabel(cls.label))}`),
      editForm(cls.value),
    ], 'details'),
    ...toManyEnds(cls.value).map((end) => relatedSection(end, slug, classes)),
  ];
}

export const relatedSection = (end: EndMetadata, slug: string, classes: ClassPages[]) =>
  box('screen-related', [relatedTable(end, `related-${slug}-${slugOf(end.role)}`, classes)], 'section');

/** The records at one end of an association of the open record: the lines of an order. */
function relatedTable(end: EndMetadata, id: string, classes: ClassPages[]) {
  return recordTable(end.value, {
    id,
    'chart-title': readableLabel(end.role),
    'context-end': end.role,
    ...rowScreen(classes.find(({ value }) => value === end.value)),
    // Which order a line belongs to goes without saying on the page of that order
    columns: defaultTableColumns(end.value).filter((column) => column.columnType === 'field' || !leadsBack(end, column.field)),
  });
}

const leadsBack = (end: EndMetadata, field: string): boolean =>
  getEndsByClassId(end.value).some((back) => back.associationId === end.associationId && back.role === field);

const recordTable = (classId: string, attributes: Record<string, unknown>) => ({
  type: 'table',
  style: { width: '100%' },
  attributes: { class: 'table-component', 'chart-title': '', 'data-source': classId, columns: defaultTableColumns(classId), ...attributes },
});

const methodButtons = (methods: MethodMetadata[], classId: string, tableId?: string): object[] =>
  (methods.length > 0 ? [box('screen-actions', methods.map((method) => methodButton(method, classId, tableId)))] : []);

function methodButton(method: MethodMetadata, classId: string, tableId = '') {
  const label = readableLabel(method.name);
  const source = method.isInstanceMethod ? tableId : '';
  return {
    type: 'action-button',
    attributes: {
      class: 'action-button-component',
      type: 'button',
      'data-button-label': label,
      'data-action-type': 'run-method',
      'data-method-class': classId,
      'data-method': method.id,
      'data-instance-source': source,
    },
    // The same values as top-level properties, for the traits panel
    'button-label': label,
    'action-type': 'run-method',
    'method-class': classId,
    method: method.id,
    'instance-source': source,
    'confirmation-required': false,
    components: [{ type: 'textnode', content: label }],
  };
}

const INPUT_TYPES: Record<string, string> = {
  int: 'number', integer: 'number', float: 'number', bool: 'toggle', boolean: 'toggle', date: 'date', datetime: 'datetime', time: 'time',
};

/** A form that changes the open record, with a field for each attribute and each single related record. */
function editForm(classId: string) {
  const enumerated = getEnumAttributes(classId).map(({ id }) => id);
  // The two records that a link joins identify it: they cannot be changed
  const linked = getLinkedEnds(classId).map(({ role }) => role);
  const mandatory = getEndsByClassId(classId).filter(({ multiplicity }) => !multiplicity.startsWith('0')).map(({ role }) => role);
  const fields = defaultTableColumns(classId).filter(({ field, columnType }) => columnType === 'field' || !linked.includes(field)).map((column) => {
    const attribute = getClassMetadata(classId)!.attributes.find(({ id }) => id === column.fieldId);
    const input = !attribute || enumerated.includes(attribute.id) ? 'dropdown' : INPUT_TYPES[attribute.type] ?? 'text';
    return {
      type: `gui-input-${input}`,
      'input-label': column.label,
      'field-name': column.field,
      required: attribute ? !attribute.isOptional && input !== 'toggle' : mandatory.includes(column.field),
    };
  });
  return {
    type: 'gui-form',
    attributes: { class: 'gui-form ds-card', 'data-gui-type': 'Form', method: 'POST', 'data-source': classId, 'data-mode': 'edit', 'data-submit-label': 'Save' },
    'data-source': classId,
    components: fields,
  };
}
