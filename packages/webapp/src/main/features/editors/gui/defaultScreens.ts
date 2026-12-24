import type { Component, Editor } from 'grapesjs';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { recordDiagramUpdate } from '../../../shared/traceability/traceStore';
import { isUMLModel, type BesserProject } from '../../../shared/types/project';
import {
  APP_NAME_CLASS,
  appRenames,
  isAppHeader,
  isWritten,
  onlyText,
  PAGE_VERSION_FIELDS,
  renameHeaders,
  renameVersions,
  type AppRename,
} from '../../../shared/utils/appNameInScreens';
import { labelInSentence, readableLabel } from '../../../shared/utils/displayNames';
import { getMethodsByClassId, isPlainOrAbstractClassNode, type MethodMetadata } from './diagram-helpers';
import { defaultTableColumns } from './utils/tableColumns';

/**
 * The default screens: one page per class, with a navigation panel, a table of its records and its method buttons.
 *
 * Their look is in class rules, not in each component's own `style`: the code generator turns the rule of a single
 * element into an inline style, which no media query can override, and copies class and `@media` rules as they are.
 * On a phone the panel is a header above the content; its links wrap, and past three and a half rows they scroll.
 */
export const DEFAULT_SCREENS_CSS = `
.screen-layout { display: flex; height: 100vh; font-family: Arial, sans-serif; }
.screen-nav { box-sizing: border-box; display: flex; flex-direction: column; flex-shrink: 0; width: 250px; padding: 20px; overflow-y: auto; background: linear-gradient(135deg, #4b3c82 0%, #5a3d91 100%); color: white; }
.screen-heading { margin: 0 0 30px 0; font-size: 24px; font-weight: bold; line-height: 1.25; overflow-wrap: anywhere; }
.screen-links { display: flex; flex-direction: column; gap: 5px; }
.screen-link { display: block; padding: 10px 15px; border-radius: 4px; color: white; line-height: 1.5; text-decoration: none; overflow-wrap: anywhere; }
.screen-link:hover { background-color: rgba(255, 255, 255, 0.1); }
.screen-link-current { background-color: rgba(255, 255, 255, 0.2); }
.screen-link-current:hover { background-color: rgba(255, 255, 255, 0.2); }
.screen-content { box-sizing: border-box; flex: 1; min-width: 0; padding: 40px; overflow-y: auto; background-color: #f5f5f5; }
.screen-title { margin: 0 0 10px 0; color: #333; font-size: 32px; line-height: 1.25; overflow-wrap: anywhere; }
.screen-intro { margin: 0 0 30px 0; color: #666; }
.screen-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
@media (max-width: 768px) {
  .screen-layout { flex-direction: column; height: auto; min-height: 100vh; }
  .screen-nav { width: 100%; padding: 16px; overflow-y: visible; }
  .screen-heading { margin-bottom: 12px; font-size: 20px; }
  .screen-links { flex-direction: row; flex-wrap: wrap; gap: 6px; max-height: 172px; overflow-y: auto; }
  .screen-link { padding: 10px 12px; }
  .screen-content { flex: 1 0 auto; width: 100%; padding: 20px 16px; overflow-y: visible; }
  .screen-title { font-size: 26px; }
  .screen-intro { margin-bottom: 20px; }
}
`;

interface ClassOption {
  /** Id of the class node. */
  value: string;
  /** Name of the class. */
  label: string;
}

const CURRENT_LINK_CLASS = 'screen-link-current';

/** A page of the GUI, as links show it. */
interface PageLink {
  href: string;
  label: string;
}

const pageSlug = (className: string): string => className.toLowerCase().replace(/\s+/g, '-');

const routeOf = (page: any): string => page.route_path || `/${pageSlug(page.name ?? '')}`;

const linkTo = (page: any): PageLink => ({ href: routeOf(page), label: readableLabel(page.name ?? '') });

const rootOf = (page: any): any => page.frames?.[0]?.component;

/** `component`, of stored GUI data, and everything in it. */
const withDescendants = (component: any): any[] =>
  component ? [component, ...(Array.isArray(component.components) ? component.components.flatMap(withDescendants) : [])] : [];

const text = (tagName: string, classes: string[], content: string) => ({
  tagName,
  type: 'text',
  classes,
  components: [{ type: 'textnode', content }],
});

/** The components in which the app's users add and edit the records of the class they are bound to. */
const RECORD_COMPONENTS = ['table', 'form', 'gui-form'];

/**
 * The classes of `classModel` whose records no page of `guiModel` lets the app's users edit. An abstract class has no
 * records of its own.
 */
export function classesWithoutPage(classModel: unknown, guiModel: unknown): ClassOption[] {
  if (!isUMLModel(classModel)) return [];
  const shown = new Set(
    ((guiModel as any)?.pages ?? [])
      .flatMap((page: any) => withDescendants(rootOf(page)))
      .filter((component: any) => RECORD_COMPONENTS.includes(component.type))
      .map((component: any) => component.attributes?.['data-source'] ?? component['data-source']),
  );
  return (classModel.nodes ?? [])
    .filter((node: any) => isPlainOrAbstractClassNode(node) && !node.data?.stereotype)
    .map((node: any) => ({ value: node.id, label: node.data?.name ?? '' }))
    // A GUI read from a B-UML file can name the class instead of its id.
    .filter(({ value, label }) => !shown.has(value) && !shown.has(label));
}

/** Replace the GUI's pages with the default screens of `classes`. Resolves to their number, once they are saved. */
export function buildDefaultScreens(editor: Editor, classes: ClassOption[], appName: string): Promise<number> {
  [...editor.Pages.getAll()].forEach((page) => editor.Pages.remove(page));
  editor.Css.addRules(DEFAULT_SCREENS_CSS);
  return addScreens(editor, classes, appName);
}

/**
 * Add a default screen for each of `classes` to the GUI, and a link to it in the menus of the pages it has; nothing
 * else on those changes. Resolves to the number of screens, once the result is saved.
 *
 * It is one step, without a pause: whatever saves or closes the editor finds all of the screens or none.
 */
export async function addScreens(editor: Editor, classes: ClassOption[], appName: string): Promise<number> {
  const data: any = editor.getProjectData();
  const earlier: any[] = data.pages ?? [];
  const pages = [...earlier];
  const screens = classes.map((classOption) => {
    // An earlier version could leave the pages it had not come to empty: such a page is filled.
    const page = pages.find((p) => p.name === classOption.label && !rootOf(p)?.components?.length) ?? newPage(classOption.label, pages);
    if (!pages.includes(page)) pages.push(page);
    return { ...classOption, page };
  });

  const links = screens.map(({ page }) => linkTo(page));
  const filled = new Set(screens.map(({ page }) => page));
  earlier.filter((page) => !filled.has(page)).forEach((page) => addToMenus(page, data.styles ?? [], links, pages.map(routeOf)));
  screens.forEach(({ page, value, label }) => {
    const tableId = `table-${pageSlug(label)}-${pages.indexOf(page)}`;
    page.frames = [{ component: { type: 'wrapper', components: [screenComponents(value, label, linkTo(page).href, pages.map(linkTo), appName, tableId)] } }];
  });

  editor.loadProjectData({ ...data, pages });
  // The screens the GUI has may have been restyled: their rules are the new ones' too.
  if (!editor.Css.getRule('.screen-layout')) editor.Css.addRules(DEFAULT_SCREENS_CSS);
  if (screens.length > 0) editor.Pages.select(screens[0].page.id);
  // The undo history mixes the old and new documents, and Ctrl+Z would corrupt the result.
  editor.UndoManager?.clear?.();
  await editor.store();
  return screens.length;
}

/** An empty page for the class `className`, with an id, a name and a route that no page of `pages` has. */
function newPage(className: string, pages: any[]) {
  const free = (wanted: (suffix: string) => string, taken: string[]) => {
    let n = 1;
    while (taken.includes(wanted(n === 1 ? '' : `${n}`))) n += 1;
    return wanted(n === 1 ? '' : `${n}`);
  };
  const slug = pageSlug(className);
  return {
    id: free((suffix) => `page-${slug}-${pages.length}${suffix && `-${suffix}`}`, pages.map(({ id }) => id)),
    // The page keeps the class name: the generated app's page component is named after it.
    name: free((suffix) => `${className}${suffix}`, pages.map(({ name }) => name)),
    route_path: free((suffix) => `/${slug}${suffix && `-${suffix}`}`, pages.map(routeOf)),
  };
}

/** Add `links` to the menus of a stored page, in each of its versions. `routes` are those of the GUI's pages. */
function addToMenus(page: any, styles: any[], links: PageLink[], routes: string[]): void {
  const addTo = (root: any, rules: any[]) => menusIn(root).forEach((menu) => extendMenu(menu, rules, links, routes, routeOf(page)));
  addTo(rootOf(page), styles);
  for (const field of PAGE_VERSION_FIELDS) {
    if (!page[field] || typeof page[field] !== 'string') continue;
    const versions = JSON.parse(page[field]);
    // The base is one snapshot, the personalized versions are a list of them.
    for (const snapshot of Array.isArray(versions) ? versions.map((version) => version.snapshot) : [versions]) {
      if (snapshot) addTo(snapshot, (snapshot.css ??= []));
    }
    page[field] = JSON.stringify(versions);
  }
}

const classNamesOf = (component: any): string[] => (component.classes ?? []).map((name: any) => name?.name ?? name);

/** The navigation bars and panels in `root`, by their tag or the class the assistant gives them. */
function menusIn(root: any): any[] {
  if (!root) return [];
  if (root.tagName === 'nav' || classNamesOf(root).some((name) => name === 'ds-nav' || name === 'assistant-nav-header')) return [root];
  return Array.isArray(root.components) ? root.components.flatMap(menusIn) : [];
}

/** Add `links` where `menu` lists the pages, each as a copy of an entry it has. */
function extendMenu(menu: any, styles: any[], links: PageLink[], routes: string[], ownRoute: string): void {
  const linksIn = (component: any) => withDescendants(component).filter(({ attributes }) => routes.includes(attributes?.href));
  const entriesOf = (component: any): any[] => (component.components ?? []).filter((child: any) => linksIn(child).length === 1);
  // The list is what holds most entries, and the innermost of these: a logo can link to a page too.
  const list = withDescendants(menu).reduce((best, component) => (entriesOf(component).length >= entriesOf(best).length ? component : best));
  const entries = entriesOf(list);
  // Not the entry of the page itself: that one is highlighted.
  const model = entries.find((entry) => linksIn(entry)[0].attributes.href !== ownRoute) ?? entries[0];
  if (!model) return;
  const missing = links.filter(({ href }) => !entries.some((entry) => linksIn(entry)[0].attributes.href === href));
  for (const { href, label } of missing) {
    const entry = copyWithStyles(model, styles);
    const [link] = linksIn(entry);
    const { 'aria-current': _current, ...attributes } = link.attributes;
    link.attributes = { ...attributes, href };
    link.classes = (link.classes ?? []).filter((name: any) => (name?.name ?? name) !== CURRENT_LINK_CLASS);
    const node = onlyText([entry]);
    if (node) node.content = label;
    else link.components = [{ type: 'textnode', content: label }];
    list.components.push(entry);
  }
}

/** A copy of a stored component with ids of its own, and with the rules in `styles` that style the original by its id. */
function copyWithStyles(component: any, styles: any[]): any {
  const copy = structuredClone(component);
  for (const { attributes } of withDescendants(copy)) {
    if (!attributes?.id) continue;
    const original = `#${attributes.id}`;
    attributes.id = `i${Math.random().toString(36).slice(2, 10)}`;
    styles
      .filter((rule) => rule.selectors?.includes(original))
      .forEach((rule) => styles.push({ ...structuredClone(rule), selectors: rule.selectors.map((selector: any) => (selector === original ? `#${attributes.id}` : selector)) }));
  }
  return copy;
}

function screenComponents(classId: string, className: string, route: string, links: PageLink[], appName: string, tableId: string) {
  const label = readableLabel(className);
  const methods = getMethodsByClassId(classId);

  return {
    tagName: 'div',
    classes: ['screen-layout'],
    components: [
      {
        tagName: 'nav',
        classes: ['screen-nav'],
        components: [
          // Its look is in a class of its own: pages of another look can have a header of `APP_NAME_CLASS` too.
          { ...text('h2', [APP_NAME_CLASS, 'screen-heading'], appName), appName },
          {
            tagName: 'div',
            classes: ['screen-links'],
            components: links.map(({ href, label: page }) => ({
              tagName: 'a',
              type: 'link',
              classes: href === route ? ['screen-link', CURRENT_LINK_CLASS] : ['screen-link'],
              attributes: { href, ...(href === route ? { 'aria-current': 'page' } : {}) },
              components: [{ type: 'textnode', content: page }],
            })),
          },
        ],
      },
      {
        tagName: 'main',
        classes: ['screen-content'],
        components: [
          text('h1', ['screen-title'], label),
          text('p', ['screen-intro'], `Manage ${labelInSentence(label)} data`),
          tableComponent(classId, `${label} list`, tableId),
          ...(methods.length > 0
            ? [{
                tagName: 'div',
                classes: ['screen-actions'],
                components: methods.map((method) => methodButton(method, classId, tableId)),
              }]
            : []),
        ],
      },
    ],
  };
}

function tableComponent(classId: string, title: string, tableId: string) {
  const columns = defaultTableColumns(classId);
  return {
    type: 'table',
    attributes: {
      class: 'table-component',
      id: tableId,
      'chart-title': title,
      'data-source': classId,
      'show-header': 'true',
      'striped-rows': 'false',
      'show-pagination': 'true',
      'action-buttons': 'true',
      'rows-per-page': '5',
      filter: '',
      columns,
    },
    // The same values as top-level properties, for the traits panel
    'chart-title': title,
    'data-source': classId,
    'show-header': true,
    'striped-rows': false,
    'show-pagination': true,
    'action-buttons': true,
    'rows-per-page': 5,
    filter: '',
    columns,
  };
}

function methodButton(method: MethodMetadata, classId: string, tableId: string) {
  const label = readableLabel(method.name);
  return {
    type: 'action-button',
    attributes: {
      class: 'action-button-component',
      type: 'button',
      'data-button-label': label,
      'data-action-type': 'run-method',
      'data-method-class': classId,
      'data-method': method.id,
      'data-instance-source': tableId,
    },
    // Set the traits as top-level properties (these will be read by the component's init)
    'button-label': label,
    'action-type': 'run-method',
    'method-class': classId,
    method: method.id,
    'instance-source': tableId,
    'confirmation-required': false,
    components: [{ type: 'textnode', content: label }],
  };
}

const APP_RENAMED_EVENT = 'wme:app-renamed';

/**
 * Carry the app's new name into the headers of its default screens, in the stored project and in an open GUI editor.
 * `before` and `after` are the project around the change: its own name, or a class diagram's title when it has none.
 * A header the user edited stays as it is.
 */
export function renameAppInScreens(before: BesserProject, after: BesserProject): void {
  const renames = appRenames(before, after);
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
