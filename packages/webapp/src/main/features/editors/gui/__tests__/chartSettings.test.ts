/** The settings and the canvas preview of charts, metric cards and maps. */
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/main/shared/i18n';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { registerChartComponent } from '../component-registrars/registerChartComponent';
import { registerMapComponent } from '../component-registrars/registerMapComponent';
import { buildMetricCardProps, registerMetricCardComponent } from '../component-registrars/registerMetricCardComponent';
import { getChartConfigs } from '../configs/chartConfigs';
import { getMapConfig } from '../configs/mapConfig';
import { getMetricCardConfig } from '../configs/metricCardConfigs';
import { countChart } from '../defaultScreens';
import { getGuiCurrency } from '../setup/setupGuiCurrency';
import { registerConditionTrait } from '../traits/conditionTrait';
import { mountPaletteDropdown } from '../traits/mountPaletteDropdown';
import type { SeriesItem } from '../traits/registerSeriesManagerTrait';
import { newSeries } from '../traits/registerSeriesManagerTrait';
import { describeBinding, paletteOf, previewSeries, seriesBinding } from '../utils/chartBinding';
import { MapComponent } from '../widgets/MapComponent';
import { MetricCardComponent } from '../widgets/MetricCardComponent';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));
// jsdom has no layout, which the chart and map libraries need to draw.
vi.mock('react-dom/client', () => {
  const createRoot = () => ({ render: vi.fn(), unmount: vi.fn() });
  return { createRoot, default: { createRoot } };
});
vi.mock('../traits/mountPaletteDropdown', () => ({ mountPaletteDropdown: vi.fn(() => ({ unmount: vi.fn() })) }));

const attribute = (name: string, attributeType: string) => ({ id: `attr-${name}`, name, attributeType });
const node = (id: string, name: string, attributes: unknown[], stereotype?: string) =>
  ({ id, type: 'class', data: { name, stereotype, methods: [], attributes } });

const SHOP = {
  version: '4.0.0', type: 'ClassDiagram',
  nodes: [
    node('cls-Place', 'Place', [attribute('latitude', 'float'), attribute('longitude', 'float'), attribute('title', 'str')]),
    node('cls-Shop', 'Shop', [attribute('staff', 'int')]),
    node('cls-Order', 'Order', [attribute('status', 'OrderStatus'), attribute('total', 'float'), attribute('placed', 'datetime')]),
    node('cls-Customer', 'Customer', [attribute('age', 'int'), attribute('full_name', 'str')]),
    node('enum-Status', 'OrderStatus', [{ id: 'l1', name: 'open' }, { id: 'l2', name: 'in_progress' }], 'Enumeration'),
  ],
  edges: [
    { id: 'e1', type: 'ClassInheritance', source: 'cls-Shop', target: 'cls-Place', data: {} },
    { id: 'e2', type: 'ClassBidirectional', source: 'cls-Order', target: 'cls-Customer', data: { sourceRole: 'orders', targetRole: 'customer' } },
  ],
};

let editor: Editor;

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{ id: 'cd', title: 'Classes', lastUpdate: '', model: SHOP as never }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
  document.body.innerHTML = '';
  editor = grapesjs.init({ headless: true, storageManager: false });
  registerConditionTrait(editor);
  getChartConfigs().forEach((config) => registerChartComponent(editor, config));
  registerMetricCardComponent(editor, getMetricCardConfig());
  registerMapComponent(editor, getMapConfig());
});

afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

const add = (type: string, attributes: Record<string, unknown> = {}): Component =>
  editor.addComponents({ type, attributes: { class: `${type}-component`, ...attributes } })[0];

const options = (component: Component, trait: string): string[] =>
  (component.getTrait(trait) as any).get('options').map(({ label }: { label: string }) => label);

/** The series or layer settings of a component, as the panel shows them. */
const panel = (component: Component, type: string) => {
  const el: HTMLElement = (editor.TraitManager.getType(type) as any).prototype.createInput({ component });
  document.body.append(el);
  const select = (name: string) => el.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
  return {
    el,
    select,
    labels: (name: string) => Array.from(select(name).options, (option) => option.text),
    choose: (name: string, text: string) => {
      const list = select(name);
      list.value = Array.from(list.options).find((option) => option.text === text)!.value;
      list.dispatchEvent(new Event('change', { bubbles: true }));
    },
  };
};

const ORDERS: SeriesItem = { name: 'Series 1', color: '#3498db', 'data-source': 'cls-Order', data: [] };
const seriesOf = (component: Component): SeriesItem[] => JSON.parse(component.getAttributes().series);
const chart = (type: string, ...series: Partial<SeriesItem>[]) => add(type, { series: JSON.stringify(series) });

it('an element is called on the canvas as its block is', () => {
  expect(['pie-chart', 'metric-card', 'map'].map((type) => add(type).getName())).toEqual(['Pie chart', 'Key figure', 'Map']);
  // The name is no part of the project
  expect(JSON.stringify(editor.getProjectData())).not.toContain('Pie chart');
});

describe('the settings of a series', () => {
  it('ask for a class while the chart has none', () => {
    const { select } = panel(chart('pie-chart', { name: 'Series 1', data: [] }), 'series-manager');
    expect(select('Data Source').selectedOptions[0].text).toBe('Choose a class');
  });

  it('offer the fields of related records as labels and only numbers as values', () => {
    const { labels } = panel(chart('bar-chart', ORDERS), 'series-manager');
    expect(labels('Label Field')).toEqual(
      ['Choose a field', 'Status', 'Total', 'Placed', 'Customer › Age', 'Customer › Full name']);
    expect(labels('Data Field')).toEqual(['Number of records', 'Total', 'Customer › Age']);
  });

  it('keep a stored field that is not offered any more', () => {
    const { select } = panel(chart('bar-chart', { ...ORDERS, 'data-field': 'attr-status', 'label-field': 'gone' }), 'series-manager');
    expect(select('Data Field').selectedOptions[0].text).toBe('Status');
    expect(select('Label Field').selectedOptions[0].text).toBe('gone (not found)');
  });

  it('let every chart sum, count or average', () => {
    for (const type of ['line-chart', 'bar-chart', 'pie-chart', 'radar-chart', 'radial-bar-chart']) {
      const component = chart(type, { ...ORDERS, 'label-field': 'attr-status', 'data-field': 'attr-total' });
      const settings = panel(component, 'series-manager');
      settings.choose('Aggre\u00adgation', 'Average');
      expect(seriesOf(component)[0].aggregation, type).toBe('avg');
      settings.choose('Aggre\u00adgation', 'Automatic (sum or count)');
      expect(seriesOf(component)[0], type).not.toHaveProperty('aggregation');
    }
  });

  it('take over the one aggregation of an older line chart', () => {
    const component = add('line-chart', { aggregation: 'max', series: JSON.stringify([ORDERS, { ...ORDERS, name: 'Other' }]) });
    const settings = panel(component, 'series-manager');
    expect(settings.select('Aggre\u00adgation').value).toBe('max');
    settings.choose('Aggre\u00adgation', 'Automatic (sum or count)');
    expect(seriesOf(component).map(({ aggregation }) => aggregation)).toEqual([undefined, 'max']);
    expect(component.getAttributes().aggregation).toBeFalsy();
  });

  it('group dates per period, only where the label is a date', () => {
    const component = chart('line-chart', { ...ORDERS, 'label-field': 'attr-status' });
    const settings = panel(component, 'series-manager');
    expect(settings.select('Group By')).toBeNull();
    settings.choose('Label Field', 'Placed');
    settings.choose('Group By', 'Month');
    expect(seriesOf(component)[0]).toMatchObject({ 'label-field': 'attr-placed', 'group-by': 'month' });
    settings.choose('Label Field', 'Status');
    expect(seriesOf(component)[0]).not.toHaveProperty('group-by');
  });

  it('filter with condition rows and keep them open while they are filled in', () => {
    const component = chart('bar-chart', ORDERS);
    const { el } = panel(component, 'series-manager');
    el.querySelector<HTMLButtonElement>('.condition-add')!.click();
    const field = el.querySelector<HTMLSelectElement>('.condition-row select')!;
    field.value = 'status';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    const value = el.querySelectorAll<HTMLSelectElement>('.condition-row select')[2];
    value.value = 'open';
    value.dispatchEvent(new Event('change', { bubbles: true }));
    expect(seriesOf(component)[0].filter).toBe("status = 'open'");
    expect(value.isConnected).toBe(true);
  });

  it('open the name of a series in the colours of the editor, also in its dark mode', () => {
    const { el } = panel(chart('bar-chart', ORDERS), 'series-manager');
    el.querySelector<HTMLElement>('.series-row-name')!.click();
    const input = el.querySelector<HTMLInputElement>('.series-row-header input')!;
    expect(input.getAttribute('style')).toContain('background: hsl(var(--background))');
  });

  it('redraw the caption with every change of the filter', () => {
    const component = chart('bar-chart', { ...ORDERS, filter: "status = 'open'" });
    const redraw = vi.spyOn(component as any, 'renderReactChart');
    panel(component, 'series-manager').el.querySelector<HTMLButtonElement>('.condition-remove')!.click();
    expect(seriesOf(component)[0]).not.toHaveProperty('filter');
    expect(redraw).toHaveBeenCalled();
  });

  it('read the fields of an imported model by their path, and replace them', () => {
    const imported = { ...ORDERS, 'data-source': 'Order', 'label-field-path': 'customer.full_name', 'data-field': 'total' };
    const component = chart('bar-chart', imported);
    const settings = panel(component, 'series-manager');
    expect(settings.select('Label Field').value).toBe('customer.attr-full_name');
    expect(settings.select('Data Field').value).toBe('attr-total');
    settings.choose('Label Field', 'Status');
    expect(seriesOf(component)[0]).toMatchObject({ 'label-field': 'attr-status' });
    expect(seriesOf(component)[0]).not.toHaveProperty('label-field-path');
  });

  it('show a relation, which older charts stored as a class, by the name of its records', () => {
    expect(seriesBinding({ ...ORDERS, 'label-field': 'cls-Customer' }).label?.value).toBe('customer.attr-full_name');
    expect(seriesBinding({ ...ORDERS, 'label-field': 'customer' }).label?.value).toBe('customer.attr-full_name');
  });
});

describe('the colours of a pie chart', () => {
  it('are a palette, also for a chart the assistant made without a class name', async () => {
    const component = chart('pie-chart', ORDERS);
    component.removeAttributes('class');
    const { el } = panel(component, 'series-manager');
    expect(el.querySelector('[data-color-idx]')).toBeNull();
    const { palettes, onChange } = await vi.waitFor(() =>
      vi.mocked(mountPaletteDropdown).mock.calls.find(([{ container }]) => el.contains(container))![0]);
    // The first choice is the theme's: #3498db is what every chart was given.
    expect(palettes[0][0]).toBe('#2563eb');
    onChange(2);
    expect(seriesOf(component)[0]).toMatchObject({ palette: palettes[2], color: palettes[2][0] });
    onChange(0);
    expect(seriesOf(component)[0]).not.toHaveProperty('palette');
    expect(seriesOf(component)[0]).not.toHaveProperty('color');
  });
});

describe('a new series', () => {
  it('gets a name the chart does not use yet, and leaves its colour to the theme', () => {
    const series: SeriesItem[] = [{ ...ORDERS, name: 'Series 2', color: '#111111' }];
    series.push(newSeries(series));
    series.push(newSeries(series));
    expect(series.map(({ name }) => name)).toEqual(['Series 2', 'Series 1', 'Series 3']);
    expect(series.map(({ color }) => color)).toEqual(['#111111', undefined, undefined]);
  });

  it('can go back from a chosen colour to that of the theme', () => {
    const component = chart('bar-chart', { ...ORDERS, color: '#aa0055' });
    const { el } = panel(component, 'series-manager');
    const input = () => el.querySelector<HTMLInputElement>('[data-color-idx]')!;
    expect(input().value).toBe('#aa0055');
    el.querySelector<HTMLButtonElement>('.series-theme-color')!.click();
    expect(seriesOf(component)[0]).not.toHaveProperty('color');
    expect([input().value, input().placeholder]).toEqual(['', 'Theme color']);
    expect(el.querySelector('.series-theme-color')).toBeNull();
  });

  it('keeps a picked colour that every new chart used to get', () => {
    const component = chart('bar-chart', ORDERS);
    const { el } = panel(component, 'series-manager');
    const input = () => el.querySelector<HTMLInputElement>('[data-color-idx]')!;
    expect(input().value).toBe('');
    input().value = '#3498db';
    input().dispatchEvent(new Event('input'));
    expect(seriesOf(component)[0]).toMatchObject({ color: '#3498db', 'color-chosen': true });
    expect(input().value).toBe('#3498db');
    el.querySelector<HTMLButtonElement>('.series-theme-color')!.click();
    expect(seriesOf(component)[0]).not.toHaveProperty('color-chosen');
  });
});

describe('a chart nobody gave a colour', () => {
  it('stores none, on the default screens and as a new block', () => {
    const screens = countChart({ value: 'cls-Order', label: 'Order' } as any, { id: 'attr-status', name: 'status' } as any);
    expect(screens.attributes.series).not.toContain('#');
    for (const { id } of getChartConfigs()) expect(editor.addComponents({ type: id })[0].getAttributes().series, id).not.toContain('#');
  });
});

it('charts are drawn again when a colour of the theme is dragged, applied or undone', async () => {
  const redraw = vi.spyOn(chart('bar-chart', ORDERS) as any, 'renderReactChart');
  const page = document.implementation.createHTMLDocument();
  page.body.innerHTML = '<div class="gjs-css-rules"><style>:root{}</style></div>';
  editor.trigger('canvas:frame:load:body', { window: { document: page } });
  page.documentElement.style.setProperty('--ds-primary', '#aa0055');
  await vi.waitFor(() => expect(redraw).toHaveBeenCalledTimes(1));
  page.querySelector('style')!.textContent = ':root{--ds-primary:#1f6b47}';
  await vi.waitFor(() => expect(redraw).toHaveBeenCalledTimes(2));
  // A closed editor takes its page apart, and has no charts to find any more
  editor.trigger('destroy');
  page.documentElement.style.setProperty('--ds-primary', '#112233');
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(redraw).toHaveBeenCalledTimes(2);
});

describe('the preview of a chart', () => {
  it('has the real labels and says what the chart shows, without storing them', () => {
    const series = [{ ...ORDERS, 'label-field': 'attr-status', 'data-field': 'attr-total', data: [{ name: 'Category A', value: 9 }] }];
    const preview = previewSeries(series);
    expect(preview.series[0].data).toEqual([{ name: 'Open', value: 9 }, { name: 'In progress', value: 9 }]);
    expect(preview.caption).toBe('Sample data · Order: Sum of Total by Status');
    expect(series[0].data).toEqual([{ name: 'Category A', value: 9 }]);
  });

  it('numbers the labels of a text field and counts without a data field', () => {
    const preview = previewSeries([{ ...ORDERS, 'label-field': 'customer.attr-full_name' }]);
    expect(preview.series[0].data[0].name).toBe('Customer › Full name 1');
    expect(preview.caption).toBe('Sample data · Order: Number of records by Customer › Full name');
  });

  it('names the one aggregation an older line chart has for all its series', () => {
    const series = [{ ...ORDERS, 'data-field': 'attr-total' }, { ...ORDERS, 'data-field': 'attr-total', aggregation: 'max' }];
    expect(previewSeries(series, 'avg').caption)
      .toBe('Sample data · Order: Average of Total · Order: Maximum of Total');
  });

  it('writes its own words in the language of the editor', async () => {
    const names = (series: Partial<SeriesItem>) => previewSeries([{ ...ORDERS, ...series }]).series[0].data.map(({ name }) => name);
    const byWeek = { 'label-field': 'attr-placed', 'group-by': 'week' };
    expect(names(byWeek)[0]).toBe('Week 2, 2026');
    await i18n.changeLanguage('fr');
    try {
      expect(names({})[0]).toBe('Catégorie 1');
      expect(names(byWeek)[0]).toBe('Semaine 2, 2026');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('draws the count charts of the default screens, which bring no sample rows', () => {
    const { attributes } = countChart({ value: 'cls-Order', label: 'Order' } as any, { id: 'attr-status', name: 'status', type: 'OrderStatus' } as any);
    const { series, caption } = previewSeries(JSON.parse(attributes.series), attributes.aggregation);
    expect(series[0].data.map(({ name }) => name)).toEqual(['Open', 'In progress']);
    expect(series[0].data.every(({ value }) => value > 0)).toBe(true);
    expect(caption).toBe('Sample data · Order: Number of records by Status');
  });

  it('draws a series without sample rows', () => {
    expect(previewSeries([{ name: 'Mine' } as SeriesItem]).series[0].data).toEqual([]);
  });

  it('says that a chart is not connected', () => {
    expect(previewSeries([{ name: 'Mine', data: [{ name: 'Mon', value: 28 }] }]).caption)
      .toBe('Sample data · Not connected to data');
  });

  it('takes the colours of the generated app', () => {
    expect(paletteOf({ name: 'S', data: [], palette: ['#1', '#2'], color: '#3' })).toEqual(['#1', '#2']);
    expect(paletteOf({ name: 'S', data: [{ name: 'A', value: 1, fill: '#a' }], color: '#3' })).toEqual(['#a']);
    expect(paletteOf({ name: 'S', data: [], color: '#aa0055' })).toEqual(['#aa0055']);
    // What new charts were given is no choice
    expect(paletteOf({ name: 'S', data: [{ name: 'A', value: 1, fill: '#00C49F' }], color: '#4CAF50' })).toEqual([]);
  });
});

describe('a metric card', () => {
  it('takes the colours of the theme, and a chosen colour for its value', () => {
    const html = (props: object) => renderToStaticMarkup(createElement(MetricCardComponent, props));
    const card = (attributes: object) => buildMetricCardProps(attributes, getMetricCardConfig(), 'USD');
    expect(html(card({ 'value-color': '#2c3e50' }))).toContain('color:var(--ds-text, #2c3e50)');
    expect(html(card({ 'value-color': '#2c3e50' }))).toContain('background:var(--ds-surface, white)');
    expect(html(card({ 'value-color': '#aa0000' }))).toContain('color:#aa0000');
  });

  it('offers its numbers, inherited ones included, and the number of records', () => {
    const card = add('metric-card', { 'data-source': 'cls-Shop' });
    expect(options(card, 'data-field')).toEqual(['Number of records', 'Staff', 'Latitude', 'Longitude']);
  });

  it('keeps a stored field that is not a number', () => {
    const card = add('metric-card', { 'data-source': 'cls-Order', 'data-field': 'attr-status' });
    expect(options(card, 'data-field')).toEqual(['Number of records', 'Status', 'Total']);
  });

  it('shows the filter the assistant wrote and has no trend settings', () => {
    const card = add('metric-card', { 'data-source': 'cls-Order', filter: 'total < 5' });
    const names = card.getTraits().map((trait) => trait.getName());
    expect(names).toContain('filter');
    expect(names).not.toContain('show-trend');
    expect(card.get('filter')).toBe('total < 5');
    expect(describeBinding({ classId: 'cls-Order', filter: 'total < 5' })).toBe('Order: Number of records where total < 5');
  });

  it('offers the currency of the app where an amount is shown', () => {
    const card = add('metric-card');
    expect(card.getTrait('currency')).toBeFalsy();
    const redrawn = vi.fn();
    editor.on('component:toggled', () => redrawn());
    card.set('format', 'currency');
    expect(card.getTrait('currency')).toBeTruthy();
    expect(redrawn).toHaveBeenCalledTimes(1);
    const select = panel(card, 'currency').el.querySelector('select')!;
    expect(select.value).toBe('USD');
    select.value = 'EUR';
    select.dispatchEvent(new Event('change'));
    expect(getGuiCurrency(editor)).toBe('EUR');
    expect(card.getAttributes()).not.toHaveProperty('currency');
    card.set('format', 'number');
    expect(card.getTrait('currency')).toBeFalsy();
  });
});

describe('a map', () => {
  const layers = (component: Component) => JSON.parse(component.getAttributes()['map-layers']);

  it('finds the inherited coordinates of a class and offers only numbers for them', () => {
    const map = add('map', { 'map-layers': '[{"name":"Shops","type":"points"}]' });
    const { el } = panel(map, 'layer-manager');
    const source = Array.from(el.querySelectorAll('select')).find((select) => select.querySelector('[value="cls-Shop"]'))!;
    source.value = 'cls-Shop';
    source.dispatchEvent(new Event('change'));
    expect(layers(map)[0]).toMatchObject({ dataSource: 'cls-Shop', latitudeField: 'attr-latitude', longitudeField: 'attr-longitude' });
    const lists = Array.from(el.querySelectorAll('select'), (select) => Array.from(select.options, (option) => option.text));
    expect(lists[2]).toEqual(['— none —', 'Staff', 'Latitude', 'Longitude']);
    expect(lists[4]).toEqual(['— none —', 'Staff', 'Latitude', 'Longitude', 'Title']);
  });

  it('gives the layer type a line of its own', () => {
    const { el, select } = panel(add('map', { 'map-layers': '[{"name":"Shops","type":"points"}]' }), 'layer-manager');
    const name = el.querySelector('input')!;
    expect(name.parentElement).not.toBe(select('Layer type').parentElement);
    expect(select('Layer type').style.width).toBe('100%');
  });

  it('brings the styles of its tiles along: the canvas is a document of its own', () => {
    expect(renderToStaticMarkup(createElement(MapComponent))).toContain('<style>');
  });

  it('takes the colours of the theme for its title and its layers', () => {
    const layers = [{ name: 'Shops', type: 'points' }] as any;
    const html = renderToStaticMarkup(createElement(MapComponent, { title: 'Shops', layers })).replace(/<style>.*?<\/style>/s, '');
    expect([...html.matchAll(/(?:color|background|border(?:-bottom)?):[^;"]*#/g)].filter(([rule]) => !rule.includes('var(--ds-'))).toEqual([]);
  });

  it('zooms to its data until a centre is chosen, and stores only a choice', () => {
    const map = add('map');
    expect(map.get('fit-to-data')).toBe(true);
    expect(map.getAttributes()).not.toHaveProperty('fit-to-data');
    map.set('map-latitude', 48.1);
    expect(map.get('fit-to-data')).toBe(false);
    map.set('fit-to-data', true);
    expect(map.getAttributes()['fit-to-data']).toBe(true);
    expect(add('map', { 'map-latitude': '10' }).get('fit-to-data')).toBe(false);
  });
});
