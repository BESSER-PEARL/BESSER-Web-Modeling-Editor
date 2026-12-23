import type { Component, Editor } from 'grapesjs';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { recordDiagramUpdate } from '../../../shared/traceability/traceStore';
import { getReferencedDiagram, type BesserProject, type ProjectDiagram } from '../../../shared/types/project';
import { getMethodsByClassId, type MethodMetadata } from './diagram-helpers';
import { appDisplayName, labelInSentence, NEUTRAL_APP_NAME, readableLabel } from './utils/displayNames';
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
.screen-app-name { margin: 0 0 30px 0; font-size: 24px; font-weight: bold; line-height: 1.25; overflow-wrap: anywhere; }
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
  .screen-app-name { margin-bottom: 12px; font-size: 20px; }
  .screen-links { flex-direction: row; flex-wrap: wrap; gap: 6px; max-height: 172px; overflow-y: auto; }
  .screen-link { padding: 10px 12px; }
  .screen-content { flex: 1 0 auto; width: 100%; padding: 20px 16px; overflow-y: visible; }
  .screen-title { font-size: 26px; }
  .screen-intro { margin-bottom: 20px; }
}
`;

/**
 * Class of the header that shows the app's name. Its `appName` property is the name the editor last wrote there, or
 * null when the text was the user's before the editor kept this.
 */
const APP_NAME_CLASS = 'screen-app-name';

interface ClassOption {
  /** Id of the class node. */
  value: string;
  /** Name of the class. */
  label: string;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const pageSlug = (className: string): string => className.toLowerCase().replace(/\s+/g, '-');

const text = (tagName: string, className: string, content: string) => ({
  tagName,
  type: 'text',
  classes: [className],
  components: [{ type: 'textnode', content }],
});

/** The app's name as its users read it, for the app of the GUI diagram `gui`. */
export const appNameOf = (project: BesserProject, gui: ProjectDiagram | undefined): string =>
  appDisplayName(project.name, getReferencedDiagram(project, gui, 'ClassDiagram')?.title);

/**
 * Replace the GUI's pages with the default screens of `classes`. `appName` gives the app's name as its users read it;
 * it is asked for each page, as the project can be renamed while they are built. Resolves to the number of pages,
 * once the result is saved.
 */
export async function buildDefaultScreens(editor: Editor, classes: ClassOption[], appName: () => string): Promise<number> {
  const pages = editor.Pages;
  [...pages.getAll()].forEach((page) => pages.remove(page));
  editor.Css.addRules(DEFAULT_SCREENS_CSS);

  const created = classes.map((classOption, index) => {
    const slug = pageSlug(classOption.label);
    // The page keeps the class name: the generated app's page component is named after it.
    const page = pages.add({ id: `page-${slug}-${index}`, name: classOption.label });
    page?.set('route_path' as any, `/${slug}`);
    return page;
  });

  // Page by page, with a pause for GrapesJS to render each one: that gives its components their ids and styles.
  const initializations: Promise<void>[] = [];
  for (let index = 0; index < created.length; index++) {
    const page = created[index];
    if (!page) continue;
    pages.select(page);
    initializations.push(buildScreen(editor, page, classes, index, appName()));
    await wait(150);
    editor.refresh();
  }

  // Every page's components are initialized before the GUI is saved and recorded.
  await Promise.all(initializations);
  if (created[0]) pages.select(created[0]);
  await wait(120);
  await editor.store();

  // Every page was replaced: the undo history mixes the old and new documents, and Ctrl+Z would corrupt the result.
  editor.UndoManager?.clear?.();
  return created.length;
}

function buildScreen(editor: Editor, page: any, classes: ClassOption[], index: number, appName: string): Promise<void> {
  const { value: classId, label: className } = classes[index];
  const tableId = `table-${pageSlug(className)}-${index}`;
  const wrapper = page.getMainComponent();
  wrapper.components().reset();
  wrapper.append(screenComponents(classes, index, appName, tableId));

  // Force the page to be selected to ensure components are properly initialized
  editor.Pages.select(page);
  return initializePageComponents(editor, page, classId, tableId);
}

function screenComponents(classes: ClassOption[], index: number, appName: string, tableId: string) {
  const { value: classId, label: className } = classes[index];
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
          { ...text('h2', APP_NAME_CLASS, appName), appName },
          {
            tagName: 'div',
            classes: ['screen-links'],
            components: classes.map((c, i) => ({
              tagName: 'a',
              type: 'link',
              classes: i === index ? ['screen-link', 'screen-link-current'] : ['screen-link'],
              attributes: { href: `/${pageSlug(c.label)}`, ...(i === index ? { 'aria-current': 'page' } : {}) },
              components: [{ type: 'textnode', content: readableLabel(c.label) }],
            })),
          },
        ],
      },
      {
        tagName: 'main',
        classes: ['screen-content'],
        components: [
          text('h1', 'screen-title', label),
          text('p', 'screen-intro', `Manage ${labelInSentence(label)} data`),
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

/**
 * Initialize a generated page's table and method buttons once GrapesJS has rendered them, by setting their traits
 * again. Resolves when they are all set.
 */
async function initializePageComponents(editor: Editor, page: any, classId: string, tableId: string): Promise<void> {
  await wait(300);
  try {
    // Re-select the page to ensure we're working with the right context
    editor.Pages?.select(page);
    const pageWrapper = page.getMainComponent();

    // Find the table component by ID within this page
    const tableComp = (pageWrapper?.find(`#${tableId}`) || [])[0];
    if (!tableComp) {
      console.warn(`[Auto-Generate] Table not found with id: ${tableId}`);
      return;
    }

    // Force re-initialization by clearing and setting the data source again
    const currentDataSource = tableComp.get('data-source') || classId;
    tableComp.set('data-source', '');
    await wait(100);
    tableComp.set('data-source', currentDataSource);
    await wait(100);

    // After the table is initialized, initialize the buttons
    const buttons: any[] = pageWrapper?.find('.action-button-component') || [];
    await Promise.all(buttons.map(async (buttonComp: any, btnIdx: number) => {
      const methodClass = buttonComp.get('method-class');
      const methodId = buttonComp.get('method');
      const instanceSource = buttonComp.get('instance-source');

      // Force the button to re-initialize its traits
      buttonComp.set('method-class', '');
      await wait(50);
      buttonComp.set('method-class', methodClass);
      await wait(50);
      if (methodId) buttonComp.set('method', methodId);
      await wait(50);
      if (instanceSource) {
        buttonComp.set('instance-source', instanceSource);
        console.log(`[Auto-Generate] Button ${btnIdx + 1} instance-source set to: ${instanceSource}`);
      }
    }));
  } catch (e) {
    console.warn('[Auto-Generate] Could not trigger component initialization:', e);
  }
}

/** Page fields that hold other versions of the page (its base and its personalized ones), as JSON text. */
const PAGE_VERSION_FIELDS = ['besserPageVariants', 'besserBaseSnapshot'];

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
