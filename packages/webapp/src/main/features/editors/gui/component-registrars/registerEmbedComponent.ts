import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { readSettings } from '../utils/componentSettings';
import { embedAddress } from '../utils/embedAddress';

export const EMBED_TYPE = 'embedded-content';

/** Register the component that shows a video or another web page (an `EmbeddedContent`). */
export function registerEmbedComponent(editor: Editor): void {
  const label = i18n.t('editors.gui.blocks.embed');

  editor.Components.addType(EMBED_TYPE, {
    isComponent: (el) => el.tagName === 'IFRAME',
    model: {
      defaults: {
        name: i18n.t('editors.gui.blocks.embed'),
        tagName: 'iframe',
        droppable: false,
        style: { width: '100%', height: '400px', border: '0' },
        traits: [
          {
            type: 'text',
            name: 'embed-address',
            label: i18n.t('editors.gui.traits.embedAddress'),
            placeholder: 'https://',
            changeProp: true,
          },
          { type: 'text', name: 'title', label: i18n.t('editors.gui.traits.title') },
        ],
      },
      init() {
        readSettings(this, { 'embed-address': 'src' });
        this.on('change:embed-address', () => this.addAttributes({ src: embedAddress(this.get('embed-address') || '') }));
      },
    },
    view: {
      // A box instead of the page itself, which would take the clicks that select the component.
      tagName: () => 'div',
      init({ model }) {
        this.listenTo(model, 'change:attributes change:embed-address', () => this.render());
      },
      onRender({ el, model }) {
        const { src, title } = model.getAttributes();
        const hint = model.get('embed-address') ? 'refused' : 'empty';
        const box = el.ownerDocument.createElement('div');
        box.style.cssText =
          'box-sizing:border-box;width:100%;height:100%;min-height:80px;display:flex;flex-direction:column;align-items:center;'
          + 'justify-content:center;gap:4px;padding:16px;text-align:center;overflow-wrap:anywhere;border-radius:8px;'
          + 'border:1px dashed #94a3b8;background:#f8fafc;color:#475569;font:13px/1.4 system-ui,sans-serif;';
        const heading = el.ownerDocument.createElement('strong');
        heading.textContent = title || label;
        box.append(heading, src || i18n.t(`editors.gui.embed.${hint}`));
        el.replaceChildren(box);
      },
    },
  });

  editor.Blocks.add(EMBED_TYPE, {
    label,
    category: 'Basic',
    content: { type: EMBED_TYPE },
    media: '<svg viewBox="0 0 24 24" width="100%" height="100%"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></g></svg>',
  });
}
