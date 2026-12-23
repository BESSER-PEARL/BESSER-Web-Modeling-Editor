/** The frame around the canvas: names and tooltips of every icon, which side panel is open, and the Style panel. */
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { globalConfirm } from '../../../../shared/services/confirm/globalConfirm';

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
  editor.I18n.addMessages({
    [editor.I18n.getLocale()]: {
      panels: { buttons: { titles: buttonNames() } },
      styleManager: { empty: i18n.t('editors.gui.selectToStyle') },
      traitManager: { empty: i18n.t('editors.gui.selectForSettings') },
    },
  });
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

/** Tooltips, names for screen readers and Enter/Space for the icon buttons, which GrapesJS draws as bare <span>s. */
export function setupPanelButtons(editor: Editor): void {
  editor.on('load', () => {
    const root = editor.getEl();
    root?.querySelectorAll<HTMLElement>(BUTTONS).forEach((button) => {
      const name = button.title || button.getAttribute('aria-label');
      if (!name) return;
      button.dataset.tooltip = name;
      button.setAttribute('aria-label', name);
      button.setAttribute('role', 'button');
      button.tabIndex = 0;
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

/** `background-color` lies under a gradient, so a colour picked in the Style panel would not show: take the gradient off. */
export function setupBackgroundColor(editor: Editor): void {
  editor.on('style:property:update', ({ property, to, opts }: any) => {
    if (property.getName() !== 'background-color' || !to?.value || opts?.__up || opts?.__clear) return;
    editor.StyleManager.getSelectedAll().forEach((target: any) => {
      const style = target.getStyle();
      const covered = ['background', 'background-image'].filter((name) => /gradient\(/.test(String(style[name] ?? '')));
      if (!covered.length) return;
      covered.forEach((name) => delete style[name]);
      target.setStyle(style);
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
