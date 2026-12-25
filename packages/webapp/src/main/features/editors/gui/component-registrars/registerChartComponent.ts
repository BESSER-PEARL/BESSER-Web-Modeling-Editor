import React from 'react';
import ReactDOM from 'react-dom/client';
import i18n from '@/main/shared/i18n';
import { ChartConfig } from '../configs/chartConfigs';
import { markEndpointTrait } from '../configs/endpoint';
import { getAttributeOptionsByClassId, getEndsByClassId, getClassOptions, getClassMetadata, getInheritedAttributeOptionsByClassId, getInheritedEndsByClassId } from '../diagram-helpers';

import registerSeriesManagerTrait, { parseSeries } from '../traits/registerSeriesManagerTrait';
import { previewSeries, resolveClassId } from '../utils/chartBinding';
import { addRelationSetting, keptRelation } from '../utils/recordSettings';
import { traitValue } from '../utils/traitValues';
import { PreviewCaption } from '../widgets/PreviewCaption';
import { unmountReactRootLater } from './unmountReactRootLater';

/**
 * Build chart props from attributes - extracted to avoid duplication
 */
const buildChartProps = (attrs: Record<string, any>, config: ChartConfig): any => {
  // Common props for all charts
  const props: any = {
    title: attrs['chart-title'] || config.defaultTitle,
    showGrid: attrs['show-grid'] !== undefined ? attrs['show-grid'] === true || attrs['show-grid'] === 'true' : true,
    showLegend: attrs['show-legend'] !== undefined ? attrs['show-legend'] === true || attrs['show-legend'] === 'true' : true,
  };

  // Chart-specific props
  if (config.id === 'line-chart') {
    props.showTooltip = attrs['show-tooltip'] !== undefined ? attrs['show-tooltip'] === true || attrs['show-tooltip'] === 'true' : true;
    props.lineWidth = attrs['line-width'] !== undefined ? Number(attrs['line-width']) : 2;
    props.curveType = attrs['curve-type'] || 'monotone';
    props.animate = attrs['animate'] !== undefined ? attrs['animate'] === true || attrs['animate'] === 'true' : true;
  } 
  else if (config.id === 'bar-chart') {
    props.barWidth = attrs['bar-width'] !== undefined ? Number(attrs['bar-width']) : 30;
    props.orientation = attrs['orientation'] || 'vertical';
    props.stacked = attrs['stacked'] !== undefined ? attrs['stacked'] === true || attrs['stacked'] === 'true' : false;
  }
  else if (config.id === 'pie-chart') {
    props.legendPosition = attrs['legend-position'] || 'right';
    props.showLabels = attrs['show-labels'] !== undefined ? attrs['show-labels'] === true || attrs['show-labels'] === 'true' : true;
    props.labelPosition = attrs['label-position'] || 'inside';
    props.paddingAngle = attrs['padding-angle'] !== undefined ? Number(attrs['padding-angle']) : 0;
  }
  else if (config.id === 'radar-chart') {
    props.showTooltip = attrs['show-tooltip'] !== undefined ? attrs['show-tooltip'] === true || attrs['show-tooltip'] === 'true' : true;
    props.showRadiusAxis = attrs['show-radius-axis'] !== undefined ? attrs['show-radius-axis'] === true || attrs['show-radius-axis'] === 'true' : true;
  }
  else if (config.id === 'radial-bar-chart') {
    props.startAngle = attrs['start-angle'] !== undefined ? Number(attrs['start-angle']) : 90;
    props.endAngle = attrs['end-angle'] !== undefined ? Number(attrs['end-angle']) : 450;
  }

  return props;
};

/** Charts work out their colours from the values of the theme: draw those of the open page again when its styles change. */
const redrawWithTheme = (editor: any, type: string) =>
  editor.on('canvas:frame:load:body', ({ window: { document: page } }: { window: Window }) => {
    const observer = new MutationObserver(() =>
      editor.getWrapper()?.findType(type).forEach((chart: any) => chart.renderReactChart()));
    observer.observe(page.documentElement, { attributeFilter: ['style'] }); // while a colour is dragged
    const rules = page.querySelector('.gjs-css-rules');
    if (rules) observer.observe(rules, { childList: true, characterData: true, subtree: true });
    editor.on('destroy', () => observer.disconnect());
  });

/** The classes whose records a chart shows: its own, and those of its series. */
const classesOf = ({ 'data-source': own, series }: Record<string, any>): string[] =>
  [own, ...parseSeries(series || '[]').map((one) => one['data-source'])]
    .map((stored) => resolveClassId(stored) ?? '').filter(Boolean);

/**
 * Register a chart component in the GrapesJS editor
 * @param editor - GrapesJS editor instance
 * @param config - Chart configuration
 */
export const registerChartComponent = (editor: any, config: ChartConfig) => {
  redrawWithTheme(editor, config.id);
  editor.on('component:selected', (component: any) => {
    if (component?.get('type') === config.id) component.offerRelations?.();
  });
  // Register the custom series-manager trait type (safe to call multiple times)
  registerSeriesManagerTrait(editor);
  // Build trait values inside the attributes object
  const traitAttributes: Record<string, any> = { class: `${config.id}-component` };
  // Add the series-manager trait for all charts (including PieChart and RadialBarChart)
  if (!config.traits) config.traits = [];
  if (!config.traits.some(t => t.name === 'series')) {
    config.traits.push({
      type: 'series-manager',
      name: 'series',
      label: i18n.t('editors.gui.traits.series'),
      value: '',
      changeProp: 1
    });
  }

  // Remove Data Source, Data Field, Label Field traits for charts with series-manager
  if (['line-chart', 'bar-chart', 'radar-chart'].includes(config.id)) {
    config.traits = config.traits.filter(
      t => !['data-source', 'label-field', 'data-field'].includes(t.name)
    );
  }

  if (Array.isArray(config.traits)) {
    config.traits.forEach(trait => {
      traitAttributes[trait.name] = trait.value !== undefined && trait.value !== null ? trait.value : '';
    });
  }
  const traitsList = Array.isArray(config.traits) ? [...config.traits] : [];

  traitsList.forEach(trait => {
    traitAttributes[trait.name] = trait.value !== undefined && trait.value !== null ? trait.value : '';
  });
  const baseDefaults = {
    tagName: 'div',
    draggable: true,
    droppable: false,
    attributes: traitAttributes,
    style: {
      width: '100%',
      'min-height': '400px',
    },
  };
  editor.Components.addType(config.id, {
    model: {
      defaults: { ...baseDefaults, name: i18n.t(`editors.gui.blocks.${config.id}`) },
      init(this: any) {
        const traits = this.get('traits');
        traits.reset(traitsList);
        // Ensure all trait values are set in attributes if not already present
        const attrs = this.get('attributes') || {};
        let changed = false;
        traitsList.forEach(trait => {
          if (attrs[trait.name] === undefined) {
            attrs[trait.name] = trait.value !== undefined && trait.value !== null ? trait.value : '';
            changed = true;
          }
        });
        if (changed) this.set('attributes', attrs);

        // On init, copy all values from attributes to top-level for traits (so sidebar shows correct values)
        traitsList.forEach(trait => {
          if (attrs[trait.name] !== undefined) {
            this.set(trait.name, traitValue(trait, attrs[trait.name]));
          }
        });

        // Synchronize trait property changes to attributes (do not remove top-level property)
        traitsList.forEach(trait => {
          this.on(`change:${trait.name}`, () => {
            const attrs = { ...(this.get('attributes') || {}) };
            attrs[trait.name] = this.get(trait.name);
            this.set('attributes', attrs);
            if (trait.name === 'data-endpoint') markEndpointTrait(this, attrs[trait.name]);
            // Re-render chart for any trait change
            this.renderReactChart();
          });
        });

        // Update data-source trait with fresh class options (called dynamically when component is initialized)
        const dataSourceTrait = traits.where({ name: 'data-source' })[0];
        if (dataSourceTrait) {
          const classOptions = getClassOptions();
          // console.log('📊 Chart Component - Loading class options:', classOptions);
          dataSourceTrait.set('options', classOptions);
        }

        // Helper to update label-field and data-field options
        const updateFieldOptions = (classId: string) => {
          const attrOptions = getAttributeOptionsByClassId(classId);
          const inheritedAttrOptions = getInheritedAttributeOptionsByClassId(classId);
          const relOptions = getEndsByClassId(classId);
          const inheritedRelOptions = getInheritedEndsByClassId(classId);
          const allOptions = [...attrOptions, ...inheritedAttrOptions, ...relOptions, ...inheritedRelOptions];
          const labelTrait = traits.where({ name: 'label-field' })[0];
          const dataTrait = traits.where({ name: 'data-field' })[0];
          if (labelTrait) labelTrait.set('options', allOptions);
          if (dataTrait) dataTrait.set('options', allOptions);
        };

        // On init, if a class is already selected, set the options
        const selectedClass = this.get('attributes')?.['data-source'];
        if (selectedClass) {
          updateFieldOptions(selectedClass);
        }

        // Listen for changes to data-source (class selection) to update attribute/relationship options
        this.on('change:attributes', () => {
          const classId = this.get('attributes')?.['data-source'];
          updateFieldOptions(classId);
        });

        // On the page of a record: a chart of the records of that record (the tasks of this project by status)
        this.offerRelations = addRelationSetting(editor, this, () => classesOf(this.get('attributes') ?? {}), 'series');
        this.on('change:context-end', () => this.renderReactChart());
      },
      renderReactChart(this: any) {
        const attrs = this.get('attributes') || {};
        const view = this.getView();
        if (view && view.el) {
          const container = view.el;
          if (!view.__reactRoot) {
            container.innerHTML = '';
            view.__reactRoot = ReactDOM.createRoot(container);
          }
          view.__reactRoot.render(renderChart(attrs, config, keptRelation(editor, this, classesOf(attrs))));
        }
      },
    },
    view: {
      onRender({ el, model }: any) {
        const attrs = model.get('attributes') || {};
        if (!(this as any).__reactRoot) {
          (this as any).__reactRoot = ReactDOM.createRoot(el);
        }
        (this as any).__reactRoot.render(renderChart(attrs, config, keptRelation(editor, model, classesOf(attrs))));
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

  // The chart with sample values under the real labels, and what it is connected to.
  const renderChart = (attrs: Record<string, any>, config: ChartConfig, relation?: string) => {
    const { series, caption, unnamed } = previewSeries(parseSeries(attrs['series'] || '[]'), attrs['aggregation'], relation);
    const props = buildChartProps(attrs, config);
    // The legend of a pie or radial chart names its labels.
    if (unnamed && ['line-chart', 'bar-chart', 'radar-chart'].includes(config.id)) props.showLegend = false;
    return React.createElement('div', { style: { position: 'relative' } },
      React.createElement(config.component, { ...props, series }),
      React.createElement(PreviewCaption, { text: caption }));
  };

  // For charts with series-manager, ensure a default series is created on block creation
  if (['line-chart', 'bar-chart', 'radar-chart'].includes(config.id)) {
    if (!traitAttributes['series'] || traitAttributes['series'] === '' || traitAttributes['series'] === '[]') {
      let defaultSeries;
      if (config.id === 'line-chart') {
        defaultSeries = [
          {
            name: 'Series 1',
            data: [
              { name: 'Category A', value: 40 },
              { name: 'Category B', value: 65 },
              { name: 'Category C', value: 85 },
              { name: 'Category D', value: 55 },
              { name: 'Category E', value: 75 },
            ],
          },
        ];
      } else if (config.id === 'bar-chart') {
        defaultSeries = [
          {
            name: 'Series 1',
            data: [
              { name: 'Category A', value: 40 },
              { name: 'Category B', value: 65 },
              { name: 'Category C', value: 85 },
              { name: 'Category D', value: 55 },
              { name: 'Category E', value: 75 },
            ],
          },
        ];
      } else if (config.id === 'radar-chart') {
        defaultSeries = [
          {
            name: 'Series 1',
            data: [
              { subject: 'Category A', value: 85, fullMark: 100 },
              { subject: 'Category B', value: 75, fullMark: 100 },
              { subject: 'Category C', value: 90, fullMark: 100 },
              { subject: 'Category D', value: 80, fullMark: 100 },
              { subject: 'Category E', value: 70, fullMark: 100 },
            ],
          },
        ];
      } else {
        defaultSeries = [
          { name: 'Series 1', data: [] }
        ];
      }
      traitAttributes['series'] = JSON.stringify(defaultSeries);
    }
  }

  // Add block to Block Manager
  editor.BlockManager.add(config.id, {
    label: config.label,
    category: `Basic`,
    content: { type: config.id },
    media: config.icon,
  });
};
