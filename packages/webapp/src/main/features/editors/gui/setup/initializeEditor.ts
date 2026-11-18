import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import grapesjsLocaleLb from '../i18n/grapesjsLocaleLb';

// ============================================
// EDITOR INITIALIZATION
// ============================================

/**
 * Initialize GrapesJS editor with configuration.
 * GrapesJS core and plugins are dynamically imported so they are only
 * loaded when this editor component is actually mounted.
 */
export async function initializeEditor(container: HTMLDivElement): Promise<Editor> {
  const [
    { default: grapesjs },
    { default: gjsPresetWebpage },
    { default: gjsStyleBg },
    { default: gjsBlocksBasic },
    { default: gjsLocaleDe },
    { default: gjsLocaleFr },
    { default: gjsLocaleEs },
    { default: gjsLocaleCa },
  ] = await Promise.all([
    import('grapesjs'),
    import('grapesjs-preset-webpage'),
    import('grapesjs-style-bg'),
    // @ts-ignore
    import('grapesjs-blocks-basic'),
    // GrapesJS built-in locale packs translate the editor's own chrome
    // (Style Manager property labels, panel tooltips, selector/trait managers).
    // No pack ships for `lb`; we provide `grapesjsLocaleLb` in `messagesAdd`.
    // @ts-ignore - locale subpaths have no bundled type declarations
    import('grapesjs/locale/de'),
    // @ts-ignore
    import('grapesjs/locale/fr'),
    // @ts-ignore
    import('grapesjs/locale/es'),
    // @ts-ignore
    import('grapesjs/locale/ca'),
  ]);
  // Load GrapesJS CSS as a side-effect
  await import('grapesjs/dist/css/grapes.min.css');

  // Match GrapesJS's own locale to the app language (base code, no region).
  const grapesjsLocale = (i18n.language || 'en').split('-')[0];

  return grapesjs.init({
    container,
    height: '100%',
    width: 'auto',
    fromElement: false,
    telemetry: false,
    components: '', // Empty initially - pages will load default content

    // Load the design typefaces (Inter + Fraunces, shipped same-origin in
    // /public/fonts) into the canvas iframe — the CSP blocks external font
    // hosts, so real typography has to come from our own origin. The agent's
    // design-system tokens reference these families.
    canvas: {
      styles: ['/fonts/design-fonts.css'],
      scripts: [],
    },

    // Translate GrapesJS's built-in UI chrome. `en` is the default; `lb` uses our
    // own pack (`grapesjsLocaleLb`) since GrapesJS ships none.
    //  - `detectLocale: false` — otherwise GrapesJS overrides `locale` with the
    //    browser language, ignoring the app's selected language.
    //  - `messagesAdd` (not `messages`) — extends the built-in `en` set instead
    //    of replacing it, so the English base and fallback stay intact.
    i18n: {
      locale: grapesjsLocale,
      localeFallback: 'en',
      detectLocale: false,
      messagesAdd: {
        de: gjsLocaleDe,
        fr: gjsLocaleFr,
        es: gjsLocaleEs,
        ca: gjsLocaleCa,
        // GrapesJS ships no `lb` pack; supply our own so the editor's own chrome
        // (Settings/Trait panel title, managers, device names) is translated in
        // Luxembourgish instead of falling back to English.
        lb: grapesjsLocaleLb,
      },
    },

    // Storage configuration
    storageManager: {
      type: 'remote',
      autosave: true,
      autoload: true,
      stepsBeforeSave: 1,
    },

    // Essential plugins only
    plugins: [gjsPresetWebpage as any, gjsStyleBg as any, gjsBlocksBasic as any],

    pluginsOpts: {
      'grapesjs-preset-webpage': {
        modalImportTitle: i18n.t('editors.gui.importTemplate'),
        modalImportButton: i18n.t('editors.gui.importButton'),
        modalImportLabel: `<div style="margin-bottom: 10px; font-size: 13px;">${i18n.t('editors.gui.importTemplateLabel')}</div>`,
        modalImportContent: (editor: Editor) => editor.getHtml() + '<style>' + editor.getCss() + '</style>',
        filestackOpts: null,
        aviaryOpts: false,
        blocksBasicOpts: {
          blocks: ['column1', 'column2', 'column3', 'text', 'image'],
          flexGrid: true,
        },
        customStyleManager: [
          {
            name: i18n.t('editors.gui.styleManager.position'),
            open: true,
            buildProps: ['position', 'top', 'right', 'bottom', 'left', 'z-index'],
          },
          {
            name: i18n.t('editors.gui.styleManager.dimension'),
            open: false,
            buildProps: ['width', 'height', 'max-width', 'min-height', 'padding', 'margin'],
          },
          {
            name: i18n.t('editors.gui.styleManager.typography'),
            open: false,
            buildProps: ['font-size', 'font-weight', 'font-family', 'color', 'line-height', 'text-align'],
          },
          {
            name: i18n.t('editors.gui.styleManager.decorations'),
            open: false,
            buildProps: ['background-color', 'border-radius', 'border', 'box-shadow'],
          },
        ],
      },
      'grapesjs-style-bg': {},
      'grapesjs-blocks-basic': {
        blocks: ['column1', 'column2', 'column3', 'text', 'image'],
        flexGrid: true,
      },
    },

    showOffsets: true,
  });
}
