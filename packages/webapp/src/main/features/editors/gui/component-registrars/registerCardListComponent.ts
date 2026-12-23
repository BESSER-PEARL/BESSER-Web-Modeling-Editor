import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassMetadata, getDisplayAttribute } from '../diagram-helpers';
import { readableLabel } from '../utils/displayNames';
import { offerClasses, renderRecordPlaceholder } from './recordComponents';

export const CARD_LIST_TYPE = 'card-list';

/** Register the component that shows records as cards or rows (a `DataList` with a data binding). */
export function registerCardListComponent(editor: Editor): void {
  const label = i18n.t('editors.gui.blocks.cardList');

  editor.Components.addType(CARD_LIST_TYPE, {
    isComponent: (el) => Boolean(el.classList?.contains(`${CARD_LIST_TYPE}-component`)),
    model: {
      defaults: {
        tagName: 'div',
        droppable: false,
        attributes: { class: `${CARD_LIST_TYPE}-component`, layout: 'cards' },
        traits: [
          { type: 'select', name: 'data-source', label: i18n.t('editors.gui.traits.dataSource'), options: [] },
          {
            type: 'select',
            name: 'layout',
            label: i18n.t('editors.gui.traits.listLayout'),
            options: [
              { id: 'cards', label: i18n.t('editors.gui.traits.listLayoutOptions.cards') },
              { id: 'list', label: i18n.t('editors.gui.traits.listLayoutOptions.list') },
            ],
          },
        ],
      },
      init() {
        offerClasses(this);
      },
    },
    view: {
      init({ model }) {
        this.listenTo(model, 'change:attributes', () => this.render());
      },
      onRender({ el, model }) {
        const classMetadata = getClassMetadata(model.getAttributes()['data-source']);
        const title = getDisplayAttribute(classMetadata);
        renderRecordPlaceholder(el, label, classMetadata, title && [readableLabel(title.name)]);
      },
    },
  });

  editor.Blocks.add(CARD_LIST_TYPE, {
    label,
    category: 'Basic',
    content: { type: CARD_LIST_TYPE },
    media: '<svg viewBox="0 0 24 24" width="100%" height="100%"><g fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></g></svg>',
  });
}
