/** The colours, labels and legends of the charts on the canvas; the generated app has the same files (BESSER, components/charts). */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SeriesItem } from '../traits/registerSeriesManagerTrait';
import { chosenColor, previewSeries } from '../utils/chartBinding';
import { THEME_PRESETS } from '../theme/theme';
import { ChartFrame } from '../widgets/ChartFrame';
import { chartColors, difference } from '../widgets/chartColors';
import { labelsAround, labelsBelow, labelsBeside, labelsOutside, textWidth, wrapLabel } from '../widgets/chartLabels';
import { hasFractions } from '../widgets/chartTheme';
import { MetricCardComponent } from '../widgets/MetricCardComponent';
import { PreviewCaption } from '../widgets/PreviewCaption';
// The generators' tests have a copy: tests/generators/react/chart_color_cases.json
import cases from './chart_color_cases.json';

const GENRES = ['ADVENTURE', 'COOKBOOKS', 'FANTASY', 'HISTORY', 'HORROR', 'PHILOSOPHY', 'POETRY', 'ROMANCE', 'TECHNOLOGY', 'THRILLER'];
// The room of a chart in a card on a phone
const PHONE = 326;

const drawn = (tick: (props: any) => React.ReactElement, value: string, props: object = {}) =>
  renderToStaticMarkup(tick({ x: 100, y: 100, cy: 160, textAnchor: 'middle', payload: { value }, ...props })).replace(/<[^>]+>/g, ' ');

describe('the colours of a chart', () => {
  it.each(cases)('are those of the generated app: $count on $theme.surface', ({ count, chosen, theme, colors }) => {
    expect(chartColors(count, chosen.map((color) => color ?? undefined), theme)).toEqual(colors);
  });

  it.each(THEME_PRESETS)('differ for ten categories in the theme $id', ({ tokens }) => {
    const colors = chartColors(10, ['#006400', '#f59e0b', '#1e3a5f'], { primary: tokens['--ds-primary'], surface: tokens['--ds-surface'] });
    expect(colors.slice(0, 3)).toEqual(['#006400', '#f59e0b', '#1e3a5f']);
    colors.forEach((one, i) => colors.slice(0, i).forEach((other) => expect(difference(one, other)).toBeGreaterThan(0.6)));
  });

  it('stay the same when a category is added', () => {
    const theme = { primary: '#7c3aed', surface: '#ffffff' };
    expect(chartColors(9, [], theme)).toEqual(chartColors(10, [], theme).slice(0, 9));
  });

  it('leave what a new chart used to get to the theme', () => {
    expect(['#4CAF50', '#3498db', '#8884d8', undefined].map(chosenColor)).toEqual([undefined, undefined, undefined, undefined]);
    expect(chosenColor('#aa0055')).toBe('#aa0055');
  });

  it('keep a chosen one that a new chart used to get', () => {
    // "blue" in the chat, and the small letters of the colour picker
    expect(['#2563eb', '#4caf50'].map(chosenColor)).toEqual(['#2563eb', '#4caf50']);
    const look = (one: object) => previewSeries([{ name: 'Orders', data: [], ...one }]).series[0];
    expect(look({ color: '#3498db', 'color-chosen': true })).toMatchObject({ color: '#3498db', palette: ['#3498db'] });
    expect(look({ color: '#3498db' })).toMatchObject({ color: undefined, palette: [] });
    expect(look({ color: '#00C49F', palette: ['#00C49F', '#0088FE'] }).palette).toEqual(['#00C49F', '#0088FE']);
  });
});

describe('the labels of a chart in a card on a phone', () => {
  it('are all whole under ten bars', () => {
    const { tick, interval } = labelsBelow(GENRES, (PHONE - 64) / 10, true);
    expect(interval).toBe(0);
    GENRES.forEach((genre) => expect(drawn(tick, genre)).toContain(genre));
  });

  it('take more lines where that is enough', () => {
    const { tick } = labelsBelow(['On the shelf', 'Lent out'], 60, true);
    expect(drawn(tick, 'On the shelf').trim().split(/\s{2,}/)).toEqual(['On the', 'shelf']);
  });

  it('are all whole beside horizontal bars and around a radar, inside the chart', () => {
    const beside = labelsBeside(GENRES, PHONE);
    expect(beside.width).toBeLessThanOrEqual(PHONE * 0.4);
    const around = labelsAround(GENRES, PHONE, 320);
    GENRES.forEach((genre, index) => {
      expect(drawn(beside.tick, genre)).toContain(genre);
      expect(drawn(around.tick, genre)).toContain(genre);
      const sideways = Math.abs(Math.sin((2 * Math.PI * index) / GENRES.length)) * around.radius;
      if (sideways > 1) expect(sideways + textWidth(genre)).toBeLessThan(PHONE / 2);
    });
  });

  it.each([true, false])('are all whole outside of a pie, also above and below it (names in the legend: %s)', (inLegend) => {
    const { radius, linesOf } = labelsOutside(GENRES, PHONE, 280, inLegend);
    const lines = linesOf('TECHNOLOGY', '10%');
    expect(lines).toEqual(inLegend ? ['10%'] : ['TECHNOLOGY', '10%']);
    // Recharts puts the middle of a label 20 pixels from the pie.
    expect(radius + 20 + lines.length * 7).toBeLessThan(140);
    expect(radius + 20 + Math.max(...lines.map(textWidth))).toBeLessThan(PHONE / 2);
  });

  it('end in dots where a single word is too long for its room', () => {
    expect(wrapLabel('Internationalisation', 60)).toEqual([expect.stringMatching(/^Inter.*…$/)]);
  });
});

it('has steps between whole numbers on its value axis only for values that need them', () => {
  expect(hasFractions([{ value0: 2, value1: 1 }, { value0: 3, value1: null }], ['value0', 'value1'])).toBe(false);
  expect(hasFractions([{ value0: 2, value1: 1 }, { value0: 3, value1: 0.5 }], ['value0', 'value1'])).toBe(true);
});

describe('the legend of a chart', () => {
  const frame = (legend: { key: string; text: string; color: string }[]) =>
    renderToStaticMarkup(<ChartFrame title="Books" legend={legend} plotRef={{ current: null } as any} height={320} plot={null} />);

  it('is beside the drawing, in the colour of the texts', () => {
    expect(frame([{ key: 'a', text: 'Pages', color: '#aa0055' }])).toMatch(/color:var\(--ds-text, var\(--bsr-text, #374151\)\)[^>]*><span[^>]*>.*Pages/);
    expect(frame([])).not.toContain('flex-wrap');
  });

  it('is left out for one series that has the name of a new one', () => {
    const series = (...names: string[]) => names.map((name) => ({ name, data: [] }) as SeriesItem);
    expect(previewSeries(series('Series 1'))).toMatchObject({ unnamed: true, series: [{ name: 'Number of records' }] });
    expect(previewSeries(series('Books'))).toMatchObject({ unnamed: false, series: [{ name: 'Books' }] });
    expect(previewSeries(series('Series 1', 'Series 2')).unnamed).toBe(false);
  });
});

it('keeps a long amount of a metric card on one line and its caption in the font of the theme', () => {
  const card = renderToStaticMarkup(<MetricCardComponent value={1234.5} format="currency" />);
  expect(card).toMatch(/font-size:min\(32px, [\d.]+cqi\)/);
  expect(card).toContain('white-space:nowrap');
  expect(renderToStaticMarkup(<PreviewCaption text="Sample data" />)).toContain('var(--ds-font');
});
