import React from 'react';
import ReactDOM from 'react-dom/client';
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassMetadata, getDisplayAttribute, getEnumerationValues } from '../diagram-helpers';
import { conditionTrait } from '../traits/conditionTrait';
import type { AttributeMetadata } from '../utils/classBindingHelpers';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { bindTraits, offerRecordChoices, recordTraits } from '../utils/recordSettings';
import { isOn } from '../utils/traitValues';
import { CardListPreview } from '../widgets/CardListPreview';
import type { SampleColumn } from '../widgets/SampleValue';
import { unmountReactRootLater } from './unmountReactRootLater';

export const CARD_LIST_TYPE = 'card-list';

const ATTRIBUTE_TRAITS = ['title-field', 'subtitle-field', 'badge-field', 'image-field', 'sort-field'];

const cardListTraits = () => {
  const t = (key: string) => i18n.t(`editors.gui.traits.${key}`);
  const attribute = (name: string, label: string) => ({ type: 'select', name, label: t(label), options: [], changeProp: 1 });
  return [
    { type: 'select', name: 'data-source', label: t('dataSource'), options: [], changeProp: 1 },
    {
      type: 'select',
      name: 'layout',
      label: t('listLayout'),
      options: [
        { id: 'cards', label: t('listLayoutOptions.cards') },
        { id: 'list', label: t('listLayoutOptions.list') },
      ],
      changeProp: 1,
    },
    attribute('title-field', 'cardTitle'),
    attribute('subtitle-field', 'cardSubtitle'),
    attribute('badge-field', 'cardBadge'),
    attribute('image-field', 'cardImage'),
    conditionTrait(),
    ...recordTraits(),
    // Stored only once it is ticked: older card lists have no search box
    { type: 'checkbox', name: 'searchable', label: t('searchBox'), changeProp: 1 },
  ];
};

function previewProps(attributes: Record<string, any>) {
  const classMetadata = getClassMetadata(attributes['data-source']);
  const column = (attribute?: AttributeMetadata): SampleColumn | undefined =>
    attribute && { label: readableLabel(attribute.name), type: attribute.type, options: getEnumerationValues(attribute.type) };
  const chosen = (name: string) => column(
    classMetadata?.attributes.find((attribute) => [attribute.id, attribute.name].includes(attributes[name])));
  return {
    entity: classMetadata && readableLabel(classMetadata.name),
    layout: attributes.layout,
    title: chosen('title-field') ?? column(getDisplayAttribute(classMetadata)),
    subtitle: chosen('subtitle-field'),
    badge: chosen('badge-field'),
    image: chosen('image-field'),
    searchable: isOn(attributes.searchable),
  };
}

/** Register the component that shows records as cards or rows (a `DataList` with a data binding). */
export function registerCardListComponent(editor: Editor): void {
  const label = i18n.t('editors.gui.blocks.cardList');

  editor.Components.addType(CARD_LIST_TYPE, {
    isComponent: (el) => Boolean(el.classList?.contains(`${CARD_LIST_TYPE}-component`)),
    model: {
      defaults: {
        name: i18n.t('editors.gui.blocks.cardList'),
        tagName: 'div',
        droppable: false,
        attributes: { class: `${CARD_LIST_TYPE}-component`, layout: 'cards' },
      },
      init(this: Component) {
        const traits = cardListTraits();
        this.get('traits')!.reset(traits as never);
        bindTraits(this, traits, () => offerRecordChoices(editor, this, ATTRIBUTE_TRAITS, true));
        offerRecordChoices(editor, this, ATTRIBUTE_TRAITS);
      },
    },
    view: {
      init({ model }: any) {
        this.listenTo(model, 'change:attributes', () => (this as any).renderCards());
      },
      renderCards(this: any) {
        this.__reactRoot ??= ReactDOM.createRoot(this.el);
        this.__reactRoot.render(React.createElement(CardListPreview, previewProps(this.model.getAttributes())));
      },
      onRender(this: any) {
        this.renderCards();
      },
      removed() {
        unmountReactRootLater(this as any);
      },
    } as any,
  });

  editor.on('component:selected', (component: Component) => {
    if (component?.get('type') === CARD_LIST_TYPE) offerRecordChoices(editor, component, ATTRIBUTE_TRAITS);
  });

  editor.Blocks.add(CARD_LIST_TYPE, {
    label,
    category: 'Basic',
    content: { type: CARD_LIST_TYPE },
    media: '<svg viewBox="0 0 24 24" width="100%" height="100%"><g fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></g></svg>',
  });
}
