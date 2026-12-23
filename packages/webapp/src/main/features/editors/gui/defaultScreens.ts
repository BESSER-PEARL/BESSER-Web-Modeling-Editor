import type { Component, Editor, Page } from 'grapesjs';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { recordDiagramUpdate } from '../../../shared/traceability/traceStore';
import { getReferencedDiagram, type BesserProject, type ProjectDiagram } from '../../../shared/types/project';
import { BASE_SNAPSHOT_FIELD, VARIANT_FIELD } from '../../../shared/utils/buildWebAppVersions';
import { addStylesheet } from './designSystem';
import {
  getClassMetadata, getEndsByClassId, getEnumAttributes, getFormFields, getLinkedEnds, getMethodsByClassId, getScreenClasses,
  type FormField, type MethodMetadata, type ScreenClass,
} from './diagram-helpers';
import { inputFor } from './setup/formTypes';
import type { AttributeMetadata, EndMetadata } from './utils/classBindingHelpers';
import { appDisplayName, labelInSentence, NEUTRAL_APP_NAME, pluralize, readableLabel } from './utils/displayNames';
import { CURRENT_LINK_CSS } from './theme/theme';
import { pageRoute, routeFromName } from './utils/pageUtils';
import { linkClassOf, relationTitle } from './utils/recordRelations';
import { defaultTableColumns, recordColumns, type AutoTableColumn } from './utils/tableColumns';

/**
 * The default screens: a start page with the numbers of the app, and for each class a page with the table of its
 * records and a page that shows one of them, with what is related to it. The pages share a navigation panel.
 *
 * Their look is in class rules, not in each component's own `style`, so that every screen shares one copy of it.
 * Colours, fonts and the corner radius come from the theme (`--ds-*`, set in the Theme panel).
 * On a small tablet the panel is a header above the content; its links wrap, and past three and a half rows they scroll.
 * On a phone they are behind a button (navigation/menuButton.ts).
 */
export const DEFAULT_SCREENS_CSS = `
.screen-layout { display: flex; height: 100vh; font-family: var(--ds-font, Arial, sans-serif); }
.screen-nav { box-sizing: border-box; display: flex; flex-direction: column; flex-shrink: 0; width: 250px; padding: 20px; overflow-y: auto; background-color: var(--ds-nav, var(--ds-primary, #4b3c82)); color: var(--ds-on-nav, var(--ds-on-primary, #ffffff)); }
.screen-app-name { margin: 0 0 30px 0; font-family: var(--ds-font-heading, inherit); font-size: 24px; font-weight: bold; line-height: 1.25; overflow-wrap: anywhere; }
.screen-links { display: flex; flex-direction: column; gap: 5px; }
.screen-link { display: block; padding: 10px 15px; border-radius: var(--ds-radius, 4px); color: var(--ds-on-nav, var(--ds-on-primary, #ffffff)); line-height: 1.5; text-decoration: none; overflow-wrap: anywhere; }
.screen-link:hover { background-color: color-mix(in srgb, currentColor 10%, transparent); }
${CURRENT_LINK_CSS}
.screen-link-current:hover { background-color: color-mix(in srgb, var(--ds-nav-accent, currentColor) 20%, transparent); }
.screen-content { box-sizing: border-box; flex: 1; min-width: 0; padding: 40px; overflow-y: auto; background-color: var(--ds-background, #f5f5f5); }
.screen-title { margin: 0 0 20px 0; color: var(--ds-text, #333333); font-family: var(--ds-font-heading, inherit); font-size: 32px; line-height: 1.25; overflow-wrap: anywhere; }
.screen-intro { margin: -10px 0 30px 0; color: var(--ds-muted, #666666); }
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
.screen-charts > * { box-sizing: border-box; min-width: 0; padding: 16px; border-radius: var(--ds-radius, 8px); background-color: var(--ds-surface, #ffffff); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }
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
  .forEach(([, css]) => addStylesheet(editor, css));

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

/**
 * Class of the header that shows the app's name. Its `appName` property is the name the editor last wrote there, or
 * null when the text was the user's before the editor kept this.
 */
const APP_NAME_CLASS = 'screen-app-name';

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

/** What the address of a page of this name has behind the "/". */
export const slugOf = (name: string): string => routeFromName(name).slice(1) || 'page';

/** The page of one record is called as the class is; where another page has that name ("Diagnosis"), its details. */
export const recordPageNames = ({ label }: ScreenClass): string[] => [readableLabel(label), `${readableLabel(label)} details`];

export const isRecordPageOf = (page: Page, classId: string): boolean => page.get('record_class' as any) === classId;

/** Hands out page names, routes and ids that no page has yet: the first free one of the names, else the last with a number. */
export function freePageRefs(taken: Page[]): (...names: string[]) => PageRef {
  const used = new Set(taken.flatMap((page) => [page.getName().toLowerCase(), pageRoute(page), page.getId()]));
  return (...wanted) => {
    for (let index = 0; ; index++) {
      const name = wanted[index] ?? `${wanted[wanted.length - 1]} ${index - wanted.length + 2}`;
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

/** The app's name as its users read it, for the app of the GUI diagram `gui`. */
export const appNameOf = (project: BesserProject, gui: ProjectDiagram | undefined): string =>
  appDisplayName(project.name, getReferencedDiagram(project, gui, 'ClassDiagram')?.title);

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
    // A part that has records of its own needs a page to show them on, and a link that says something one to open
    .map((cls) => (cls.list || (cls.partOf.length > 0 && toManyEnds(cls.value).length > 0)
      || (cls.isLink && getClassMetadata(cls.value)!.attributes.length > 0)
      ? { ...cls, record: freeRef(...recordPageNames(cls)) } : cls));
  const menu = [overview, ...classes.flatMap(({ list }) => list ?? [])];

  [...editor.Pages.getAll()].forEach((page) => editor.Pages.remove(page));
  addStylesheet(editor, DEFAULT_SCREENS_CSS);
  addStylesheet(editor, RECORD_SCREENS_CSS);

  const fill = (page: Page, current: PageRef, content: object[]) => {
    page.getMainComponent().components(screen(appName, menu, current, content) as any);
  };
  const start = addPage(editor, overview, { is_main_page: true });
  fill(start, overview, overviewContent(classes));
  classes.forEach((cls) => addClassPages(editor, cls, classes, fill));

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

function addPage(editor: Editor, { id, name, route }: PageRef, settings: object = {}): Page {
  const page = editor.Pages.add({ id, name })!;
  page.set({ route_path: route, ...settings } as any);
  return page;
}

/** Add the pages of one class. `fill` puts the content of a page in it, with the menu around it; `current` is what the menu marks. */
export function addClassPages(
  editor: Editor, cls: ClassPages, classes: ClassPages[],
  fill: (page: Page, current: PageRef, content: object[]) => void, isNew = (_: PageRef) => true,
): void {
  if (cls.list && isNew(cls.list)) fill(addPage(editor, cls.list), cls.list, listContent(cls));
  if (cls.record && isNew(cls.record)) {
    fill(addPage(editor, cls.record, { record_class: cls.value }), cls.list ?? cls.record, recordContent(cls, classes));
  }
}

/** What makes a link open a page: its address, and the page itself, which can get another address. */
const linkTo = ({ id, route }: PageRef) => ({ href: route, 'data-navigate-to': `page:${id}` });

function screen(appName: string, menu: PageRef[], current: PageRef, content: object[]) {
  return box('screen-layout', [
    box('screen-nav', [
      { ...text('h2', APP_NAME_CLASS, appName), appName },
      box('screen-links', menu.map((page) => ({
        tagName: 'a',
        type: 'link',
        classes: page.id === current.id ? ['screen-link', 'screen-link-current'] : ['screen-link'],
        attributes: { ...linkTo(page), ...(page.id === current.id ? { 'aria-current': 'page' } : {}) },
        components: [{ type: 'textnode', content: page.name }],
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
      attributes: linkTo(list!),
    }))),
    ...(charts.length > 0 ? [box('screen-charts', charts.slice(0, MAX_CHARTS))] : []),
  ];
}

/** A card with the number of records of a class. */
export const countCard = (classId: string, title: string) => ({
  type: 'metric-card',
  attributes: {
    class: 'metric-card-component', 'metric-title': title, 'data-source': classId, aggregation: 'count',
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
      series: JSON.stringify([{ name: records, 'data-source': cls.value, 'label-field': attribute.id, data: [] }]),
    },
  };
};

export function listContent(cls: ClassPages): object[] {
  const tableId = `table-${slugOf(cls.list!.name)}`;
  // Without a record page a method runs on the row that is selected; a method of the class itself needs none
  const methods = getMethodsByClassId(cls.value).filter((method) => !cls.record || !method.isInstanceMethod);
  return [
    text('h1', 'screen-title', cls.list!.name),
    recordTable(cls.value, { id: tableId, ...rowScreen(cls) }),
    ...methodButtons(methods, cls.value, tableId),
  ];
}

export const rowScreen = (cls: ClassPages | undefined) => (cls?.record ? { 'row-screen': `page:${cls.record.id}` } : {});

function recordContent(cls: ClassPages, classes: ClassPages[]): object[] {
  const slug = slugOf(cls.record!.name);
  const fields = editFields(cls.value);
  return [
    ...(cls.list ? [{ ...text('a', 'screen-back', `All ${labelInSentence(listName(cls))}`), type: 'link', attributes: linkTo(cls.list) }] : []),
    { type: 'record-details', attributes: { class: 'record-details-component', 'data-source': cls.value } },
    ...methodButtons(getMethodsByClassId(cls.value).filter((method) => method.isInstanceMethod), cls.value),
    ...(fields.length > 0 ? [box('screen-edit', [
      text('summary', 'screen-edit-title', `Edit ${labelInSentence(readableLabel(cls.label))}`),
      editForm(cls.value, fields),
    ], 'details')] : []),
    ...toManyEnds(cls.value).map((end) => relatedSection(end, slug, classes)),
  ];
}

/** What the list of a class is called; a page called as one record is ("Book") gets the plural. */
const listName = ({ label, list }: ClassPages): string =>
  (list!.name.toLowerCase() === readableLabel(label).toLowerCase() ? readableLabel(pluralize(label)) : list!.name);

export const relatedSection = (end: EndMetadata, slug: string, classes: ClassPages[]) =>
  box('screen-related', [relatedTable(end, `related-${slug}-${slugOf(end.role)}`, classes)], 'section');

/** The records at one end of an association of the open record: the lines of an order, or the enrollments of a student. */
function relatedTable(end: EndMetadata, id: string, classes: ClassPages[]) {
  // What describes the link (a grade) is shown beside the other record
  const shown = linkClassOf(end)?.value ?? end.value;
  return recordTable(shown, {
    id,
    'chart-title': relationTitle(end),
    'context-end': end.role,
    ...rowScreen(classes.find(({ value }) => value === shown)),
    // Which order a line belongs to goes without saying on the page of that order
    columns: defaultTableColumns(shown).filter((column) => column.columnType === 'field' || !leadsBack(end, shown, column)),
  });
}

const leadsBack = (end: EndMetadata, shown: string, { field }: AutoTableColumn): boolean =>
  getEndsByClassId(shown).some((back) => back.associationId === end.associationId && back.role === field && (shown === end.value || field !== end.role));

const recordTable = (classId: string, attributes: Record<string, unknown>) => ({
  type: 'table',
  style: { width: '100%' },
  attributes: {
    class: 'table-component', 'chart-title': '', 'data-source': classId, 'rows-per-page': '10', columns: defaultTableColumns(classId), ...attributes,
  },
});

const methodButtons = (methods: MethodMetadata[], classId: string, tableId?: string): object[] =>
  (methods.length > 0 ? [box('screen-actions', methods.map((method) => methodButton(method, classId, tableId)))] : []);

function methodButton(method: MethodMetadata, classId: string, tableId = '') {
  const label = readableLabel(method.name);
  // A method that gives nothing back is run for what it changes: ask first, and name the action
  const asksFirst = !method.returnsValue;
  const question = `${label}: continue?`;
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
      ...(asksFirst && { 'data-confirmation': 'true', 'data-confirmation-message': question }),
    },
    // The same values as top-level properties, for the traits panel
    'button-label': label,
    'action-type': 'run-method',
    'method-class': classId,
    method: method.id,
    'instance-source': source,
    'confirmation-required': asksFirst,
    ...(asksFirst && { 'confirmation-message': question }),
    components: [{ type: 'textnode', content: label }],
  };
}

/**
 * What a form that changes a record asks for: each attribute and each single related record that it stores, in the order
 * they are shown. Not what identifies it, which an update leaves as it is: its key, or the two records that a link joins.
 * Nor a password, which the app cannot show.
 */
export function editFields(classId: string): FormField[] {
  const keys = [
    ...getLinkedEnds(classId).map(({ role }) => role),
    ...(getClassMetadata(classId)?.attributes ?? []).filter(({ isId }) => isId).map(({ name }) => name),
  ];
  const fields = getFormFields(classId).filter(({ name }) => !keys.includes(name));
  return recordColumns(classId).flatMap((column) => fields.filter(({ name }) => name === column.field));
}

const editForm = (classId: string, fields: FormField[]) => ({
  type: 'gui-form',
  attributes: { class: 'gui-form ds-card', 'data-gui-type': 'Form', 'data-source': classId, 'data-mode': 'edit', 'data-submit-label': 'Save' },
  components: fields.map(inputFor),
});

/** Page fields that hold other versions of the page (its base and its personalized ones), as JSON text. */
const PAGE_VERSION_FIELDS: string[] = [VARIANT_FIELD, BASE_SNAPSHOT_FIELD];

/**
 * Headers of the example apps by their id, with the texts they came with: a copy of an example opened before these
 * headers had `APP_NAME_CLASS` is told by them.
 */
const EXAMPLE_HEADERS = new Map([
  ['i7thg', ['Library', 'BESSER']],
  ['iopqh', ['Library', 'BESSER']],
  ['i3xv3', ['Library', 'BESSER']],
  ['ie8gx', ['Luxembourg Museum']],
]);

const APP_RENAMED_EVENT = 'wme:app-renamed';

interface AppRename {
  /** The GUI diagram whose app is renamed. */
  diagramId: string;
  /** What a header holds that the editor wrote before it kept `appName`. */
  from: string[];
  to: string;
}

/** An import adds " (2)" to a name that is taken; the headers in the file have the name without it. */
const withoutNumber = (name: string): string => name.replace(/\s\(\d+\)$/, '');

/**
 * Carry the app's new name into the headers of its default screens, in the stored project and in an open GUI editor.
 * `before` and `after` are the project around the change: its own name, or a class diagram's title when it has none.
 * A header the user edited stays as it is.
 */
export function renameAppInScreens(before: BesserProject, after: BesserProject): void {
  const renames = after.diagrams.GUINoCodeDiagram.flatMap((gui): AppRename[] => {
    const earlier = before.diagrams.GUINoCodeDiagram.find((diagram) => diagram.id === gui.id);
    if (!earlier || appNameOf(before, earlier) === appNameOf(after, gui)) return [];
    const unnumbered = { ...before, name: withoutNumber(before.name) };
    const from = [appNameOf(before, earlier), appNameOf(unnumbered, earlier), NEUTRAL_APP_NAME];
    return [{ diagramId: gui.id, from, to: appNameOf(after, gui) }];
  });
  const project = renames.length > 0 && ProjectStorageRepository.loadProject(after.id);
  if (!project) return;
  let changed = false;
  for (const rename of renames) {
    const diagram = project.diagrams.GUINoCodeDiagram.find(({ id }) => id === rename.diagramId);
    if (!diagram) continue;
    const previous = diagram.model;
    const model = structuredClone(previous);
    if (!renameHeaders(model, rename)) continue;
    diagram.model = model;
    diagram.lastUpdate = new Date().toISOString();
    recordDiagramUpdate(project, 'GUINoCodeDiagram', diagram, previous, model, 'user');
    changed = true;
  }
  if (changed) ProjectStorageRepository.saveProject(project);
  // An open GUI editor holds its own copy, which its next save would write back.
  renames.forEach((detail) => window.dispatchEvent(new CustomEvent<AppRename>(APP_RENAMED_EVENT, { detail })));
}

/**
 * Keep the headers of the GUI open in `editor` on the app's name. A rename is no edit of the page: it is not a step
 * of the undo history, and a step made before it does not bring the old name back. Returns the function that stops it.
 */
export function followAppName(editor: Editor, diagramId: string | null): () => void {
  /** Texts the editor wrote. Undo puts the same ones back, also where the user's text was during a rename. */
  const written = new WeakSet<Component>();
  let renamed: AppRename | undefined;
  const renameAll = (rename: AppRename) =>
    editor.UndoManager.skip(() => editor.Pages.getAll().forEach((page) => renameLiveHeaders(page, rename, written)));

  const onRenamed = (event: Event) => {
    const rename = (event as CustomEvent<AppRename>).detail;
    if (rename.diagramId !== diagramId) return;
    noteWrittenInHistory(editor, rename, written);
    renameAll(rename);
    // A header that comes back unjudged was away since before the first rename.
    renamed = { ...rename, from: renamed?.from ?? rename.from };
  };
  const onHistory = () => {
    if (renamed) renameAll(renamed);
  };
  window.addEventListener(APP_RENAMED_EVENT, onRenamed);
  editor.on('undo redo', onHistory);
  return () => {
    window.removeEventListener(APP_RENAMED_EVENT, onRenamed);
    editor.off('undo redo', onHistory);
  };
}

/** Add to `written` the header texts of the undo history that the editor wrote and the user typed over since. */
function noteWrittenInHistory(editor: Editor, rename: AppRename, written: WeakSet<Component>): void {
  editor.UndoManager.getStack().forEach((step: any) => {
    const { type, object, before, after } = step.attributes;
    // Other lists than a component's content are reset too, a rule's selectors for instance.
    const header = type === 'reset' && object.parent?.getClasses ? (object.parent as Component) : undefined;
    if (!header || !isAppHeader(header.getClasses(), header.getId())) return;
    for (const contents of [before, after]) {
      const node = onlyText(contents ?? []);
      if (node && isWritten(node.get('content'), header.get('appName'), header.getId(), rename)) written.add(node);
    }
  });
}

function renameLiveHeaders(page: any, rename: AppRename, written: WeakSet<Component>): void {
  const headers: Component[] = [];
  page.getMainComponent().onAll((component: Component) => {
    if (isAppHeader(component.getClasses(), component.getId())) headers.push(component);
  });
  for (const header of headers) {
    const node = onlyText([header]);
    if (node && (written.has(node) || isWritten(node.get('content'), header.get('appName'), header.getId(), rename))) {
      written.add(node);
      header.set('appName', rename.to);
      if (node.get('content') === rename.to) continue;
      node.set('content', rename.to);
      node.views.forEach((view: any) => view.render()); // it does not follow the content by itself
    } else if (header.get('appName') === undefined) {
      header.set('appName', null);
    }
  }
  for (const field of PAGE_VERSION_FIELDS) {
    const versions = renameVersions(page.get(field), rename);
    if (versions) page.set(field, versions);
  }
}

/** Rename the headers anywhere in stored GUI data, in place. Whether one changed. */
function renameHeaders(data: any, rename: AppRename): boolean {
  if (!data || typeof data !== 'object') return false;
  if (isAppHeader(Array.isArray(data.classes) ? data.classes.map((name: any) => name?.name ?? name) : [], data.attributes?.id)) {
    return renameHeader(data, rename);
  }
  let renamed = false;
  for (const [key, value] of Object.entries(data)) {
    const versions = PAGE_VERSION_FIELDS.includes(key) ? renameVersions(value, rename) : null;
    if (versions) data[key] = versions;
    renamed = Boolean(versions) || renameHeaders(value, rename) || renamed;
  }
  return renamed;
}

function renameVersions(json: unknown, rename: AppRename): string | null {
  if (typeof json !== 'string') return null;
  try {
    const versions = JSON.parse(json);
    return renameHeaders(versions, rename) ? JSON.stringify(versions) : null;
  } catch {
    return null;
  }
}

/** Put the new name in a header that still holds what the editor wrote. Whether the header changed. */
function renameHeader(header: any, rename: AppRename): boolean {
  const node = onlyText([header]);
  const written = node && isWritten(node.content, header.appName, header.attributes?.id, rename);
  if (written ? header.appName === rename.to : header.appName !== undefined) return false;
  if (written) node.content = rename.to;
  header.appName = written ? rename.to : null;
  return true;
}

const isAppHeader = (classes: string[], id = ''): boolean => classes.includes(APP_NAME_CLASS) || EXAMPLE_HEADERS.has(id);

/**
 * Whether the editor wrote a header's `text`. Screens of an earlier version, and those read from a B-UML file, do not
 * say what that was (`appName`): such a header is judged by the names it can have on the first rename only, so that a
 * later name, or a half-typed one, never matches the user's text.
 */
function isWritten(text = '', appName: string | null | undefined, id = '', { from }: AppRename): boolean {
  if (appName !== undefined) return text === appName;
  return from.includes(text) || from.includes(withoutNumber(text)) || Boolean(EXAMPLE_HEADERS.get(id)?.includes(text));
}

/** The text node in `components`, of the open editor or of stored data, when they hold exactly one. */
function onlyText(components: any[]): any {
  const textNodes = (component: any): any[] => {
    const live = typeof component.get === 'function';
    if ((live ? component.get('type') : component.type) === 'textnode') return [component];
    const children = live ? component.components().models : component.components;
    return Array.isArray(children) ? children.flatMap(textNodes) : [];
  };
  const found = components.flatMap(textNodes);
  return found.length === 1 ? found[0] : undefined;
}
