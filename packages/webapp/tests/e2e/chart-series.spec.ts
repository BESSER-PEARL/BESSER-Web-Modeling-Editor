import { test, expect, type Page } from '@playwright/test';
import { pageEditor } from './helpers/project';

/** Select a new bar chart with these series in the page editor, laid out by a real browser. No backend is needed. */
async function openChartSeries(page: Page, width: number, names?: string[]): Promise<void> {
  await page.setViewportSize({ width, height: 768 });
  await page.goto('/?template=library-full-stack');
  await expect(page.frameLocator('iframe.gjs-frame').getByRole('heading', { name: 'Library', exact: true }))
    .toBeVisible({ timeout: 60_000 });
  await (await pageEditor(page)).evaluate((editor, seriesNames) => {
    const chart = editor.getWrapper().append({ type: 'bar-chart' })[0];
    if (seriesNames) {
      const [first] = JSON.parse(chart.getAttributes().series);
      const series = JSON.stringify(seriesNames.map((name) => ({ ...first, name })));
      chart.addAttributes({ series });
      chart.set('series', series);
    }
    editor.select(chart);
    editor.runCommand('open-tm');
  }, names);
}

/** Click a series' name; returns the field it is renamed in. The panel may still be redrawn after the selection. */
async function startRenaming(page: Page, name: string) {
  const input = page.locator('.series-row-header input');
  await expect(async () => {
    await page.locator('.series-row').getByText(name, { exact: true }).click({ timeout: 2_000 });
    await expect(input).toHaveValue(name, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  return input;
}

for (const width of [390, 1366]) {
  test(`renaming a chart series at ${width}px shows its whole name, with its colour beside it`, async ({ page }) => {
    await openChartSeries(page, width);
    const input = await startRenaming(page, 'Series 1');
    // What does not fit is scrolled out of the field.
    expect(await input.evaluate((el: HTMLInputElement) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await expect(input).toBeInViewport({ ratio: 1 });

    const swatch = page.locator('.series-row-swatch').first();
    await expect(swatch).toBeInViewport({ ratio: 1 });
    await expect(swatch).toHaveCSS('background-color', 'rgb(52, 152, 219)');
  });

  test(`a chart series with a long name does not move the panel sideways at ${width}px`, async ({ page }) => {
    await openChartSeries(page, width, ['Series 1', 'Average monthly revenue']);
    const panel = page.locator('.gjs-pn-views-container');
    const input = await startRenaming(page, 'Average monthly revenue');
    expect(await panel.evaluate((el) => [el.scrollLeft, el.scrollWidth - el.clientWidth])).toEqual([0, 0]);
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.series-row-swatch').nth(1)).toBeInViewport({ ratio: 1 });
  });
}
