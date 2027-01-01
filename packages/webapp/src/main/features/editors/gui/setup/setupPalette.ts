/** The Blocks panel: which blocks it offers, in which group and order, and adding them by click or keyboard. */
import type { Block, Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { track } from '../../../../shared/services/analytics/events';

/** Groups and blocks in reading order; the first group starts open. Names: `editors.gui.blocks` and `.blockGroups`. */
const PALETTE: Record<string, string[]> = {
  basic: ['table', 'gui-form', 'action-button', 'text', 'text-basic', 'image', 'link', 'link-block', 'record-details', 'card-list', 'embedded-content', 'agent-component', 'login'],
  layout: ['section', 'card', 'grid-2col', 'grid-3col', 'navbar', 'hero-section', 'feature-grid', 'cta-banner', 'notice', 'divider', 'footer'],
  charts: ['metric-card', 'kpi-row', 'line-chart', 'bar-chart', 'pie-chart', 'radar-chart', 'radial-bar-chart', 'map'],
  fields: [
    'gui-input-text', 'gui-input-textarea', 'gui-input-number', 'gui-input-dropdown', 'gui-input-date', 'gui-input-checkbox',
    'gui-input-toggle', 'gui-input-radio', 'gui-input-checkbox-group', 'gui-input-multi-select', 'gui-input-time',
    'gui-input-datetime', 'gui-input-slider', 'gui-input-spinner', 'gui-input-rating', 'gui-input-color', 'gui-input-file',
    'gui-input-password', 'gui-alert',
  ],
  templates: ['analytics-dashboard', 'kpi-dashboard'],
};

/** Group names used where blocks are registered, for blocks that are not listed above. */
const REGISTERED_GROUPS: Record<string, string> = {
  Basic: 'basic', Layout: 'layout', Charts: 'charts', Inputs: 'fields', Templates: 'templates',
};

/** Blocks that need data or a target before they show anything: dropping one selects it, which opens its settings. */
const NEEDS_SETTINGS = new Set([
  'table', 'gui-form', 'action-button', 'record-details', 'card-list', 'embedded-content', 'agent-component', 'login', 'metric-card', 'line-chart',
  'bar-chart', 'pie-chart', 'radar-chart', 'radial-bar-chart', 'map',
]);

/** Name, group and sort every block, once all of them are registered. */
export function arrangePalette(editor: Editor): void {
  const blocks = editor.Blocks;
  const groups = Object.keys(PALETTE);
  const listed = Object.values(PALETTE).flat();
  const place = (id: string) => (listed.indexOf(id) + 1) || listed.length + 1;

  const all = [...blocks.getAll().models].sort((a, b) => place(a.getId()) - place(b.getId()));
  all.forEach((block) => {
    const id = block.getId();
    const group = groups.find((name) => PALETTE[name].includes(id)) ?? REGISTERED_GROUPS[block.getCategoryLabel()];
    if (group) {
      block.set('category', {
        id: group,
        label: i18n.t(`editors.gui.blockGroups.${group}`),
        order: groups.indexOf(group),
        open: group === groups[0],
      } as any);
    }
    const label = i18n.t(`editors.gui.blocks.${id}`, { defaultValue: block.getLabel() });
    block.set({ label, attributes: { title: label, role: 'button', tabindex: '0' } });
    if (NEEDS_SETTINGS.has(id)) block.set('select', true);
  });
  // The block's own colour is a fixed pink
  blocks.get('link')?.set('content', { type: 'link', content: 'Link', style: { color: 'var(--ds-primary, #2563eb)' } });
  // The groups of the registered names are empty now.
  blocks.getCategories().reset();
  blocks.getAll().reset(all);
}

export function setupPalette(editor: Editor): void {
  editor.on('load', () => {
    arrangePalette(editor);
    // A block is a <div>: Enter and Space do what a click does.
    editor.Blocks.getContainer()?.addEventListener('keydown', (event) => {
      const block = (event.target as HTMLElement).closest<HTMLElement>('.gjs-block');
      if (!block || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      block.click();
    });
  });
}

/** The part of a default or agent-made page that holds its content, beside the menu. */
function mainPart(page: Component): Component | undefined {
  let main: Component | undefined;
  page.onAll((component) => {
    if (!main && component.get('tagName') === 'main') main = component;
  });
  return main;
}

/** The block just added by a click, while it is still selected. */
const justAdded = new WeakMap<Editor, Component>();

/**
 * Add a block without dragging: into the element the user selected, else after it or after the closest parent that takes
 * it, else at the end of the page's content. Blocks clicked one after the other follow each other: a new one takes
 * the next in only when it is empty, or a form that gets a field. The new element is selected and scrolled into view.
 */
export function addBlockToPage(block: Block, editor: Editor): void {
  const made = block.getContent() as any;
  // The content of a dashboard is made from the class diagram when it is added
  const content = typeof made === 'function' ? made() : made;
  const page = editor.getWrapper();
  if (!page || !content) return;
  const accepts = (target: Component, at?: number) => editor.Components.canMove(target, content, at).result;

  let target: Component | undefined;
  let at: number | undefined;
  const selected = editor.getSelected();
  if (selected && selected !== page) {
    const takesNext = selected !== justAdded.get(editor) || !selected.components().length
      || (selected.get('tagName') === 'form' && block.getId().startsWith('gui-input-'));
    if (takesNext && accepts(selected)) target = selected;
    for (let child = selected; !target && child.parent(); child = child.parent()!) {
      const parent = child.parent()!;
      if (accepts(parent, child.index() + 1)) [target, at] = [parent, child.index() + 1];
    }
  }
  target ??= mainPart(page) ?? page;

  const [added] = target.append(content, at === undefined ? {} : { at });
  if (!added) return;
  // Smooth moves the part that scrolls, the content of a default screen included; the other way moves only the window
  editor.select(added, { scroll: { behavior: 'smooth', block: 'center', force: true } } as any);
  justAdded.set(editor, added);
  editor.once('component:deselected', () => justAdded.delete(editor));
  if (block.get('activate')) added.trigger('active');
  track('editor_action', { editor: 'gui', action: 'block_added', block_id: block.getId() });
}
