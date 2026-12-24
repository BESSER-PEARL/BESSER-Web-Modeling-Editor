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
  // The panel is drawn again shortly after the selection, which would close a field opened before.
  await expect(async () => {
    const panel = await page.locator('.series-manager-panel').elementHandle({ timeout: 2_000 });
    await page.waitForTimeout(1_000);
    expect(await panel!.evaluate((el) => el.isConnected)).toBe(true);
  }).toPass({ timeout: 20_000 });
}

/** Click a series' name; returns the field it is renamed in. */
async function startRenaming(page: Page, name: string) {
  await page.locator('.series-row').getByText(name, { exact: true }).click();
  const input = page.locator('.series-row-header input');
  await expect(input).toHaveValue(name);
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
    // No colour was chosen: the chart, and the swatch with it, has the main colour of the theme.
    await expect(swatch).toHaveCSS('background-color', 'rgb(37, 99, 235)');
  });

  test(`a chart series with a long name does not move the panel sideways at ${width}px`, async ({ page }) => {
    await openChartSeries(page, width, ['Series 1', 'Average monthly revenue']);
    const panel = page.locator('.gjs-pn-views-container');
    // While one name is edited, the other one is still written out.
    for (const [row, name] of ['Series 1', 'Average monthly revenue'].entries()) {
      const input = await startRenaming(page, name);
      expect(await panel.evaluate((el) => [el.scrollLeft, el.scrollWidth - el.clientWidth])).toEqual([0, 0]);
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.series-row-swatch').nth(row)).toBeInViewport({ ratio: 1 });
      await input.press('Enter');
    }
  });
}

for (const width of [390, 768, 1024, 1366]) {
  test(`the side panel leaves the toolbar of a selected chart free at ${width}px, on every tab`, async ({ page }) => {
    await openChartSeries(page, width);
    const editor = await pageEditor(page);
    await editor.evaluate((e) => e.Canvas.scrollTo(e.getSelected(), { force: true }));
    const buttons = page.locator('.gjs-toolbar-item');
    await expect(buttons).toHaveCount(4);

    const tabs = page.locator('.gjs-pn-views .gjs-pn-btn');
    for (const name of ['Settings', 'Style', 'Layers', 'Blocks']) {
      const tab = tabs.and(page.locator(`[aria-label*="${name}"]`));
      // On a phone some tabs are off the screen.
      if (name !== 'Settings') await tab.dispatchEvent('click');
      await expect(tab).toHaveClass(/gjs-pn-active/);
      // A trial click fails when something lies over the button.
      for (const button of await buttons.all()) await button.click({ trial: true, timeout: 5_000 });
    }
    await buttons.last().click();
    expect(await editor.evaluate((e) => e.getWrapper().findType('bar-chart').length)).toBe(0);
  });
}

test('a series can be added on a phone, clear of the assistant button', async ({ page }) => {
  await openChartSeries(page, 390);
  await page.getByRole('button', { name: 'Decline' }).click(); // the question about analytics covers the end of the panel
  await page.locator('.series-manager-panel .add-btn').click({ timeout: 5_000 });
  await expect(page.locator('.series-row')).toHaveCount(2);
});
