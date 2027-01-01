/** The frame around the canvas: names and tooltips of every icon, which side panel is open, and the Style panel. */
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { globalConfirm } from '../../../../shared/services/confirm/globalConfirm';
import { hyphenatedLabels } from '../i18n/hyphenatedLabels';
import { resolveTheme, sameColor } from '../theme/theme';

/** Names of the toolbar and side-panel buttons, by button id. GrapesJS shows them as `title`. */
const buttonNames = () => ({
  'set-device-desktop': i18n.t('editors.gui.toolbar.desktop'),
  'set-device-tablet': i18n.t('editors.gui.toolbar.tablet'),
  'set-device-mobile': i18n.t('editors.gui.toolbar.phone'),
  'auto-generate-gui': i18n.t('editors.gui.autoGenerateTitle'),
  'sw-visibility': i18n.t('editors.gui.toolbar.outlines'),
  preview: i18n.t('editors.gui.toolbar.preview'),
  fullscreen: i18n.t('editors.gui.toolbar.fullscreen'),
  'export-template': i18n.t('editors.gui.toolbar.code'),
  undo: i18n.t('editors.gui.toolbar.undo'),
  redo: i18n.t('editors.gui.toolbar.redo'),
  'canvas-clear': i18n.t('editors.gui.toolbar.emptyPage'),
  'open-sm': i18n.t('editors.gui.sidebarStyles'),
  'open-tm': i18n.t('editors.gui.sidebarTraits'),
  'open-layers': i18n.t('editors.gui.sidebarLayers'),
  'open-blocks': i18n.t('editors.gui.sidebarBlocks'),
  'open-pages-tab': i18n.t('editors.gui.sidebarPages'),
  'open-theme': i18n.t('editors.gui.theme.title'),
});

/** GrapesJS plugin, so that the names are known before the panels are drawn. */
export function panelNames(editor: Editor): void {
  const { fileButton, properties } = hyphenatedLabels[editor.I18n.getLocale()] ?? {};
  editor.I18n.addMessages({
    [editor.I18n.getLocale()]: {
      panels: { buttons: { titles: buttonNames() } },
      styleManager: {
        ...(fileButton && { fileButton }),
        properties: {
          'background-image-color': i18n.t('editors.gui.backgroundRow.color'),
          'background-image-gradient': i18n.t('editors.gui.backgroundRow.gradient'),
          'background-image-gradient-dir': i18n.t('editors.gui.backgroundRow.direction'),
          'background-image-gradient-type': i18n.t('editors.gui.backgroundRow.type'),
          ...properties,
        },
        empty: i18n.t('editors.gui.selectToStyle'),
        // GrapesJS has words of its own for some of these ids and prefers them to the name of the group.
        sectors: Object.fromEntries(styleSectors().map(({ id, name }) => [id, name])),
      },
      traitManager: { empty: i18n.t('editors.gui.selectForSettings') },
    },
  });
}

/** The title of an opened background and the tooltips of its three buttons, which grapesjs-style-bg has in English only. */
export function nameBackgroundKinds(property: any): any {
  if (property.property !== '__background-type') return property;
  const names: Record<string, string> = {
    image: i18n.t('editors.gui.backgroundRow.image'),
    color: i18n.t('editors.gui.backgroundRow.color'),
    grad: i18n.t('editors.gui.backgroundRow.gradient'),
  };
  return { ...property, options: property.options.map((option: any) => ({ ...option, title: names[option.id] })) };
}

/** The groups of the Style panel, most used first. */
export const styleSectors = () => [
  {
    id: 'typography',
    name: i18n.t('editors.gui.styleManager.typography'),
    open: true,
    properties: ['color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'font-family', 'line-height', 'letter-spacing'],
  },
  {
    id: 'decorations',
    name: i18n.t('editors.gui.styleManager.decorations'),
    open: false,
    properties: ['background-color', 'background', 'border-radius', 'border', 'box-shadow', 'opacity'],
  },
  {
    id: 'dimension',
    name: i18n.t('editors.gui.styleManager.dimension'),
    open: false,
    properties: ['width', 'height', 'max-width', 'min-height', 'margin', 'padding'],
  },
  {
    id: 'layout',
    name: i18n.t('editors.gui.styleManager.layout'),
    open: false,
    properties: ['display', 'flex-direction', 'justify-content', 'align-items', 'flex-wrap', 'gap', 'flex-grow', 'align-self'],
  },
  {
    id: 'position',
    name: i18n.t('editors.gui.styleManager.position'),
    open: false,
    properties: ['position', 'top', 'right', 'bottom', 'left', 'z-index'],
  },
];

const BUTTONS = ['commands', 'devices-c', 'options', 'views'].map((panel) => `.gjs-pn-${panel} .gjs-pn-btn`).join(', ');

/**
 * Name each field of the settings panel after its label, which GrapesJS draws as a <div> beside it: a screen reader
 * said only the value ("None") of a select. A field that has a name of its own keeps it.
 */
export function nameSettingFields(panel: ParentNode): void {
  panel.querySelectorAll<HTMLElement>('.gjs-trt-trait').forEach((setting) => {
    // Without the soft hyphens that break a long label
    const label = setting.querySelector('.gjs-label')?.textContent?.replace(/\u00ad/g, '').trim();
    const fields = [...setting.querySelectorAll<HTMLElement>('select, input, textarea')]
      .filter((field) => !field.getAttribute('aria-label') && !field.getAttribute('aria-labelledby'));
    if (label && fields.length === 1) fields[0].setAttribute('aria-label', label);
  });
}

/** Tooltips, names for screen readers and Enter/Space for the icon buttons, which GrapesJS draws as bare <span>s. */
export function setupPanelButtons(editor: Editor): void {
  editor.on('load', () => {
    const root = editor.getEl();
    // The settings are drawn again whenever another element is selected or a setting adds one
    const named = new MutationObserver(() => root && nameSettingFields(root));
    if (root) named.observe(root, { childList: true, subtree: true });
    editor.on('destroy', () => named.disconnect());
    root?.querySelectorAll<HTMLElement>(BUTTONS).forEach((button) => {
      const name = button.title || button.getAttribute('aria-label');
      if (!name) return;
      button.dataset.tooltip = name;
      button.setAttribute('aria-label', name);
      button.setAttribute('role', 'button');
      button.tabIndex = 0;
      // The name under a tab's icon on a phone (phonePanel.css).
      if (button.closest('.gjs-pn-views')) button.dataset.tabName = name;
    });
    // GrapesJS writes `title` again on every change of a button: without this, two tooltips.
    root?.addEventListener('mouseover', (event) => {
      (event.target as HTMLElement).closest<HTMLElement>(BUTTONS)?.removeAttribute('title');
    });
    // A second click on the open tab closed it and left an empty panel.
    editor.Panels.getPanel('views')?.buttons.forEach((button: any) => button.set('togglable', false));
    root?.addEventListener('keydown', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>(BUTTONS);
      if (!button || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      button.click();
    });
  });

  // The small toolbar on the selected element, which GrapesJS lets run out of the canvas on a narrow element.
  editor.on('canvas:tools:update', ({ type }: { type: string }) => {
    const toolbar = editor.Canvas.getToolbarEl();
    if (type !== 'global' || !toolbar) return;
    toolbar.style.marginLeft = '0';
    const hidden = editor.Canvas.getElement().getBoundingClientRect().left - toolbar.getBoundingClientRect().left;
    if (hidden > 0) toolbar.style.marginLeft = `${hidden}px`;
  });
  const actions: Record<string, string> = {
    'tlb-move': i18n.t('editors.gui.toolbar.move'),
    'tlb-clone': i18n.t('editors.gui.toolbar.duplicate'),
    'tlb-delete': i18n.t('editors.gui.toolbar.delete'),
  };
  editor.on('component:create', (component: Component) => {
    (component.get('toolbar') ?? []).forEach((item: any) => {
      const title = typeof item.command === 'string' ? actions[item.command] : i18n.t('editors.gui.toolbar.selectParent');
      if (title && !item.attributes?.title) item.attributes = { ...item.attributes, title };
    });
  });
}

/**
 * Selecting an element opens its settings, unless the Style or Layers panel is open: whoever styles one element after
 * the other keeps that panel.
 */
export function setupAutoOpenSettings(editor: Editor): void {
  const isOpen = (id: string) => Boolean(editor.Panels.getButton('views', id)?.get('active'));
  const openSettings = () => {
    if (isOpen('open-sm') || isOpen('open-layers')) return;
    editor.Panels.getButton('views', 'open-tm')?.set('active', true);
  };
  // Nothing is selected yet, so there is nothing to set.
  editor.on('load', () => editor.Panels.getButton('views', 'open-blocks')?.set('active', true));
  // After GrapesJS has finished its own selection work.
  editor.on('component:selected', () => setTimeout(openSettings, 0));
}

/** GrapesJS's own dialogs (pictures, HTML) have no role and ignore Esc. */
export function setupDialogs(editor: Editor): void {
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') editor.Modal.close();
  };
  editor.on('modal:open', () => {
    editor.Modal.getContentEl()?.closest('.gjs-mdl-container')?.setAttribute('role', 'dialog');
    document.addEventListener('keydown', closeOnEscape);
  });
  const stop = () => document.removeEventListener('keydown', closeOnEscape);
  editor.on('modal:close', stop);
  editor.on('destroy', stop);
}

/**
 * The colour fields of the Style panel show a colour of the theme as the colour it is now. GrapesJS gave its picker the
 * text `var(--ds-primary)`, which the picker took for black and wrote to the element when it was closed.
 * A GrapesJS plugin, so that it is there before the panel is drawn.
 */
export function setupColorFields(editor: Editor): void {
  // GrapesJS keeps its types for all editors of the session
  const base = (editor.StyleManager.getType('color') as any).view.prototype;
  if (base.showsTheme) return;
  // A field can still be drawn after its editor is gone
  const shown = ({ em }: any, value: string): string => (em?.Editor ? resolveTheme(em.Editor, value) : value);
  editor.StyleManager.addType('color', {
    view: {
      showsTheme: true,
      setValue(this: any, value?: string) {
        base.setValue.call(this, value && shown(this, value));
      },
      __handleChange(this: any, value: string, partial: boolean) {
        const current = String(this.model.getValue({ noDefault: true }));
        const text = this.input.value;
        if (partial) this.beforePick ??= current;
        // Nothing picked: closing the picker, or selecting another element, reports the colour on show, and black for none
        else if (value && this.beforePick === undefined && (sameColor(value, shown(this, current)) || !text || text === 'none')) return;
        base.__handleChange.call(this, value, partial);
        const isRestored = !value || value === this.beforePick;
        if (!partial || isRestored) this.beforePick = undefined;
        // Esc gives the picker the former value back as it is stored
        if (partial && isRestored) this.setValue(value);
      },
    },
  });
}

const hasGradient = ({ background, 'background-image': image }: Record<string, unknown>) => /gradient\(/.test(`${background} ${image}`);

/**
 * `background-color` lies under a gradient, so a colour picked in the Style panel would not show: take the gradient off,
 * also one that comes from a class.
 */
export function setupBackgroundColor(editor: Editor): void {
  editor.on('style:property:update', ({ property, to, opts }: any) => {
    if (property.getName() !== 'background-color' || !to || !('value' in to) || opts?.__up) return;
    const inClass = editor.StyleManager.getSelectedParents().some((rule: any) => hasGradient(rule.getStyle()));
    editor.StyleManager.getSelectedAll().forEach((target: any) => {
      const { background, 'background-image': image, ...rest } = target.getStyle();
      if (to.value && hasGradient({ background, 'background-image': image })) target.setStyle(inClass ? { ...rest, 'background-image': 'none' } : rest);
      else if (to.value && inClass && !background && !image) target.addStyle({ 'background-image': 'none' });
      else if (!to.value && image === 'none') target.setStyle(rest);
    });
  });
}

/** The bin empties the open page only. The styles stay: every page shares them. */
export function setupEmptyPage(editor: Editor): void {
  editor.Commands.add('canvas-clear', {
    async run() {
      const page = editor.Pages.getSelected();
      const confirmed = await globalConfirm({
        title: i18n.t('editors.gui.emptyPageTitle', { page: page?.getName() || page?.getId() }),
        description: i18n.t('editors.gui.emptyPageDescription'),
        confirmLabel: i18n.t('editors.gui.toolbar.emptyPage'),
        variant: 'danger',
      });
      if (!confirmed) return;
      editor.select();
      editor.getWrapper()?.components().reset();
    },
  });
}

/** The preset's "Import" replaces the whole page by pasted HTML and clears every style: not for a no-code editor. */
export function removeHtmlImport(editor: Editor): void {
  editor.Panels.removeButton('options', 'gjs-open-import-webpage');
  delete editor.Commands.getAll()['gjs-open-import-webpage'];
}
