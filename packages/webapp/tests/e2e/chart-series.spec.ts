import { test, expect } from '@playwright/test';

/** The chart series panel of the page editor, laid out by a real browser. No backend is needed. */
test('renaming a chart series at 1366px shows its whole name, with its colour beside it', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?template=library-full-stack');
  await expect(page.frameLocator('iframe.gjs-frame').getByRole('heading', { name: 'Library', exact: true }))
    .toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => {
    const editor = (window as any).editor;
    editor.select(editor.getWrapper().append({ type: 'bar-chart' })[0]);
    editor.runCommand('open-tm');
  });

  const row = page.locator('.series-row').first();
  await row.getByText('Series 1', { exact: true }).click();
  const input = row.locator('.series-row-header input');
  await expect(input).toHaveValue('Series 1');
  // What does not fit is scrolled out of the field.
  expect(await input.evaluate((el: HTMLInputElement) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

  await expect(row.locator('.series-row-swatch')).toBeInViewport({ ratio: 1 });
  await expect(row.locator('.series-row-swatch')).toHaveCSS('background-color', 'rgb(52, 152, 219)');
});
