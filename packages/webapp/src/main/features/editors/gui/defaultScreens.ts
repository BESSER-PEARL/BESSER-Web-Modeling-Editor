import type { Editor } from 'grapesjs';
import { getMethodsByClassId, type MethodMetadata } from './diagram-helpers';
import { labelInSentence, readableLabel } from './utils/displayNames';
import { defaultTableColumns } from './utils/tableColumns';

/**
 * The default screens: one page per class, with a navigation panel, a table of its records and its method buttons.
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

/**
 * Replace the GUI's pages with the default screens of `classes`. `appName` is the app's name as its users read it.
 * Resolves to the number of pages, once the result is saved.
 */
export async function buildDefaultScreens(editor: Editor, classes: ClassOption[], appName: string): Promise<number> {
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
    initializations.push(buildScreen(editor, page, classes, index, appName));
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
          text('h2', 'screen-app-name', appName),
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
      'rows-per-page': '10',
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
    'rows-per-page': 10,
    filter: '',
    columns,
  };
}

function methodButton(method: MethodMetadata, classId: string, tableId: string) {
  const label = readableLabel(method.name);
  // A method that gives nothing back is run for what it changes: ask first, and name the action
  const asksFirst = !method.returnsValue;
  const question = `${label}: continue?`;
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
      ...(asksFirst && { 'data-confirmation-required': 'true', 'data-confirmation-message': question }),
    },
    // Set the traits as top-level properties (these will be read by the component's init)
    'button-label': label,
    'action-type': 'run-method',
    'method-class': classId,
    method: method.id,
    'instance-source': tableId,
    'confirmation-required': asksFirst,
    ...(asksFirst && { 'confirmation-message': question }),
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
