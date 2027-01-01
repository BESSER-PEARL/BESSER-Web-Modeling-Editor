import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import registerSeriesManagerTrait from '../traits/registerSeriesManagerTrait';

// react-toastify is pulled in transitively via diagram-helpers; stub it.
vi.mock('react-toastify', () => ({
  toast: { warning: vi.fn() },
}));

const css = readFileSync(path.resolve(__dirname, '../traits/seriesManagerPanel.css'), 'utf8');

/** The series panel of a bar chart with one series of this colour. */
const openPanel = (color?: string) => {
  const attributes: Record<string, any> = {
    class: 'bar-chart-component',
    series: JSON.stringify([{ name: 'Sales', color, data: [] }]),
  };
  let trait: any;
  registerSeriesManagerTrait({
    TraitManager: { addType: (_: string, definition: any) => (trait = definition) },
    Css: { getAll: () => [] },
  });
  const component = { get: () => 'bar-chart', getAttributes: () => attributes, addAttributes: (next: any) => Object.assign(attributes, next) };
  const panel: HTMLElement = trait.createInput({ trait: {}, component });
  document.body.append(panel);
  return { panel, storedColor: () => JSON.parse(attributes.series)[0].color };
};

/**
 * The name used to be written in the series' own colour: 1.14:1 for #22223B on the dark row, 1.02:1 for
 * a near-white one on the light row. It now takes the text colour of the theme, which
 * designTokens.test.ts holds at 4.5:1 or more on the row's background.
 */
describe('name of a chart series', () => {
  afterEach(() => document.body.replaceChildren());

  it.each(['#22223B', '#000000', '#ffffff'])('does not take the series colour %s, shown or while editing', (color) => {
    const { panel, storedColor } = openPanel(color);
    const name = panel.querySelector<HTMLElement>('.series-row-name')!;
    expect(name.textContent).toBe('Sales');
    expect(name.style.color).toBe('');

    name.click();
    const input = panel.querySelector<HTMLInputElement>('.series-row-header input')!;
    expect(input.value).toBe('Sales');
    expect(input.style.color).toBe('');
    expect(storedColor()).toBe(color);
  });

  it('is drawn in the text colour on the muted row', () => {
    const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    expect(rule('.series-row-header .series-row-name')).toContain('\n  color: hsl(var(--foreground));');
    expect(rule('.series-manager-panel .series-row')).toContain('background: hsl(var(--muted));');
  });

  it('has the series colour on a swatch beside it', () => {
    const swatch = openPanel('#22223B').panel.querySelector<HTMLElement>('.series-row-swatch')!;
    expect(swatch.style.backgroundColor).toBe('rgb(34, 34, 59)');
    expect(swatch.parentElement!.className).toBe('series-row-header');
  });

  it('has the colour of the theme on the swatch, as the chart, when none was chosen', () => {
    const { panel } = openPanel();
    const [swatch, box] = ['.series-row-swatch', '.color-box'].map((name) => panel.querySelector<HTMLElement>(name)!);
    expect(swatch.style.backgroundColor).toBe(box.style.backgroundColor);
    expect(swatch.style.backgroundColor).toBe('rgb(37, 99, 235)');
  });

  it('takes no width from the name: the swatch lies in the padding of the row', () => {
    const rule = css.slice(css.indexOf('.series-row-swatch {')).split('}')[0];
    const [, right, left] = rule.match(/margin: 0 (-?\d+)px 0 (-?\d+)px;/)!.map(Number);
    expect(rule).toContain('box-sizing: border-box;');
    expect(Number(rule.match(/\n  width: (\d+)px;/)![1]) + left + right).toBe(0);
  });

  it('loads nothing when the stored colour is the address of an image', () => {
    const swatch = openPanel('url(https://example.org/a.png)').panel.querySelector<HTMLElement>('.series-row-swatch')!;
    expect(swatch.getAttribute('style') ?? '').not.toContain('url(');
  });
});
