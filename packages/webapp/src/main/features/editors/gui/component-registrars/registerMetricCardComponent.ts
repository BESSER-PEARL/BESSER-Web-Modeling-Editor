import React from 'react';
import ReactDOM from 'react-dom/client';
import i18n from '@/main/shared/i18n';
import { DEFAULT_VALUE_COLOR, MetricCardConfig } from '../configs/metricCardConfigs';
import { markEndpointTrait } from '../configs/endpoint';
import { getClassOptions } from '../diagram-helpers';
import { CURRENCY_CHANGED, getGuiCurrency } from '../setup/setupGuiCurrency';
import { currencyTrait, registerCurrencyTrait } from '../traits/currencyTrait';
import { describeBinding, findField, resolveClassId } from '../utils/chartBinding';
import { getFieldOptions } from '../utils/fieldOptions';
import { addRelationSetting, keptRelation } from '../utils/recordSettings';
import { traitValue } from '../utils/traitValues';
import { unmountReactRootLater } from './unmountReactRootLater';

/**
 * Build metric card props from attributes
 */
/** `relation`: the "Which records" that holds on the page of the card (`keptRelation`). */
export const buildMetricCardProps = (
  attrs: Record<string, any>, config: MetricCardConfig, currency: string, relation?: string,
): any => {
  const classId = resolveClassId(attrs['data-source']);
  const data = findField(getFieldOptions(classId), classId, attrs['data-field']);
  const { aggregation, filter } = attrs;
  const binding = describeBinding({ classId, data, aggregation, filter, relation });
  return {
    'metric-title': attrs['metric-title'] || config.defaultTitle,
    // The default, which every card stores, leaves the colour to the theme.
    'value-color': attrs['value-color'] === DEFAULT_VALUE_COLOR ? undefined : attrs['value-color'] || undefined,
    'value-size': attrs['value-size'] !== undefined ? Number(attrs['value-size']) : 32,
    format: attrs['format'] || 'number',
    currency,
    // A sample, as the canvas has no records
    value: classId ? (data && aggregation !== 'count' ? 1234.5 : 128) : null,
    caption: classId ? `${i18n.t('editors.gui.preview.sample')} · ${binding}` : binding,
  };
};

/**
 * Register a metric card component in the GrapesJS editor
 * @param editor - GrapesJS editor instance
 * @param config - Metric card configuration
 */
export const registerMetricCardComponent = (editor: any, config: MetricCardConfig) => {
  registerCurrencyTrait(editor);
  editor.on('component:selected', (component: any) => {
    if (component?.get('type') === config.id) component.offerRelations?.();
  });
  editor.on(CURRENCY_CHANGED, () =>
    editor.Pages.getAll().forEach((page: any) =>
      page.getMainComponent().findType(config.id).forEach((card: any) => card.renderMetricCard())));

  // Build trait values inside the attributes object
  const traitAttributes: Record<string, any> = { class: `${config.id}-component` };
  if (Array.isArray(config.traits)) {
    config.traits.forEach(trait => {
      traitAttributes[trait.name] = trait.value !== undefined && trait.value !== null ? trait.value : '';
    });
  }

  const baseDefaults = {
    tagName: 'div',
    draggable: true,
    droppable: false,
    attributes: traitAttributes,
    style: {
      width: '100%',
      'min-height': '140px',
    },
  };
  const cardProps = (card: any) => {
    const attrs = card.get('attributes') || {};
    return buildMetricCardProps(
      attrs, config, getGuiCurrency(editor), keptRelation(editor, card, [resolveClassId(attrs['data-source']) ?? '']));
  };

  editor.Components.addType(config.id, {
    model: {
      defaults: { ...baseDefaults, name: i18n.t(`editors.gui.blocks.${config.id}`) },
      init(this: any) {
        const traits = this.get('traits');
        traits.reset(config.traits);
        
        // Ensure all trait values are set in attributes if not already present
        if (Array.isArray(config.traits)) {
          const attrs = this.get('attributes') || {};
          let changed = false;
          config.traits.forEach(trait => {
            if (attrs[trait.name] === undefined || attrs[trait.name] === null) {
              attrs[trait.name] = trait.value !== undefined && trait.value !== null ? trait.value : '';
              changed = true;
            }
          });
          if (changed) {
            this.set('attributes', attrs);
          }
        }

        // On init, copy all values from attributes to top-level for traits (so sidebar shows correct values)
        if (Array.isArray(config.traits)) {
          const attrs = this.get('attributes') || {};
          config.traits.forEach(trait => {
            if (attrs[trait.name] !== undefined) {
              this.set(trait.name, traitValue(trait, attrs[trait.name]));
            }
          });
        }

        // Synchronize trait property changes to attributes
        if (Array.isArray(config.traits)) {
          config.traits.forEach(trait => {
            this.on(`change:${trait.name}`, () => {
              const attrs = { ...(this.get('attributes') || {}) };
              attrs[trait.name] = this.get(trait.name);
              // The path of a project that went through B-UML names the former field, and the app reads it first
              if (trait.name === 'data-field') delete attrs['data-field-path'];
              this.set('attributes', attrs);
              if (trait.name === 'data-endpoint') markEndpointTrait(this, attrs[trait.name]);
              // Re-render metric card for any trait change
              this.renderMetricCard();
            });
          });
        }

        // Update data-source trait with fresh class options
        const dataSourceTrait = traits.where({ name: 'data-source' })[0];
        if (dataSourceTrait) {
          const classOptions = getClassOptions();
          // console.log('📊 Metric Card - Loading class options:', classOptions);
          dataSourceTrait.set('options', classOptions);
        }

        // Helper to update data-field options
        const updateFieldOptions = (stored: string) => {
          const classId = resolveClassId(stored);
          const options = getFieldOptions(classId);
          const current = this.get('attributes')?.['data-field'];
          const chosen = findField(options, classId, current);
          const offered = getFieldOptions(classId, { related: false })
            .filter((field) => field.isNumeric && field.value !== chosen?.value);
          traits.where({ name: 'data-field' })[0]?.set('options', [
            { value: '', label: i18n.t('editors.gui.numberOfRecords') },
            // A field that would no longer be offered stays, under the value the card stores.
            ...(chosen ? [{ value: current, label: chosen.label }] : []),
            ...offered.map(({ value, label }) => ({ value, label })),
          ]);
        };

        // The currency belongs to the whole app; it is offered where it can be seen.
        const updateCurrencyTrait = () => {
          const shown = traits.where({ name: 'currency' })[0];
          if (this.get('format') === 'currency' && !shown) {
            traits.add(currencyTrait(), { at: traits.indexOf(traits.where({ name: 'format' })[0]) + 1 });
          } else if (this.get('format') !== 'currency' && shown) traits.remove(shown);
        };
        updateCurrencyTrait();
        this.on('change:format', () => {
          updateCurrencyTrait();
          this.em.trigger('component:toggled'); // redraws the settings
        });

        // On init, if a class is already selected, set the options
        const selectedClass = this.get('attributes')?.['data-source'];
        if (selectedClass) {
          updateFieldOptions(selectedClass);
        }

        // Listen for changes to data-source (class selection) to update attribute/relationship options
        this.on('change:attributes', () => {
          const classId = this.get('attributes')?.['data-source'];
          if (classId) {
            updateFieldOptions(classId);
          }
        });

        // On the page of a record: the figure of that record (the total of this order)
        this.offerRelations = addRelationSetting(
          editor, this, () => [resolveClassId(this.get('attributes')?.['data-source']) ?? ''], 'filter');
        this.on('change:context-end', () => this.renderMetricCard());
      },
      
      renderMetricCard(this: any) {
        const view = this.getView();
        if (view && view.el) {
          const container = view.el;
          if (!view.__reactRoot) {
            container.innerHTML = '';
            view.__reactRoot = ReactDOM.createRoot(container);
          }
          view.__reactRoot.render(React.createElement(config.component, cardProps(this)));
        }
      },
    },
    view: {
      onRender({ el, model }: any) {
        if (!(this as any).__reactRoot) {
          (this as any).__reactRoot = ReactDOM.createRoot(el);
        }
        (this as any).__reactRoot.render(React.createElement(config.component, cardProps(model)));
      },
      removed() {
        unmountReactRootLater(this as any);
      },
    },
    isComponent: (el: any) => {
      if (el.classList && el.classList.contains(`${config.id}-component`)) {
        return { type: config.id };
      }
    },
  });

  // Add metric card to Block Manager
  editor.BlockManager.add(config.id, {
    label: config.label,
    category: `Basic`,
    content: { type: config.id },
    media: config.icon,
  });
};
