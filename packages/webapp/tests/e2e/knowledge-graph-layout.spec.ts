import { test, expect, type Page } from '@playwright/test';
import { createBlankProject, openFreshApp, workspaceSidebar } from './helpers/project';

/**
 * The Knowledge Graph editor stays inside the window (BESSER-PEARL/BESSER#915, #918).
 *
 * The shell's <main> is a flex item with `overflow: clip`; without `min-width: 0` it grew to
 * the min-content width of the KG editor, which the Cytoscape canvas pins with an inline pixel
 * width. Opening the inspector then put it past the right edge, and after the window grew
 * once (a browser zoom-out, a resize) the canvas never shrank back, so its controls bar
 * (Add relation, Export HTML, undo, redo) was off-screen too. jsdom has no layout, so this
 * is checked here, in a real browser.
 */

test.describe('Knowledge Graph layout', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openFreshApp(page);
    await createBlankProject(page, 'KG_Layout_E2E');
    await workspaceSidebar(page).getByRole('button', { name: 'KG', exact: true }).click();
    await expect(page.getByText('Node types')).toBeVisible({ timeout: 15_000 });
  });

  test('the inspector opens inside the window, every time', async ({ page }) => {
    const canvas = page.getByTestId('kg-canvas');
    const box = (await canvas.boundingBox())!;
    const node = { x: box.width / 2, y: box.height / 2 };
    await page
      .locator('[draggable="true"]')
      .filter({ hasText: 'Class' })
      .first()
      .dragTo(canvas, { targetPosition: node });

    const inspector = page.locator('aside.besser-properties-panel');
    for (let cycle = 0; cycle < 5; cycle++) {
      await canvas.click({ position: node });
      await expect(inspector).toBeVisible();
      await expectInsideWindow(page, inspector);
      await expectInsideWindow(page, page.getByRole('toolbar'));

      await canvas.click({ position: { x: 40, y: box.height - 40 } });
      await expect(inspector).toBeHidden();
    }
  });

  test('the canvas and its controls bar shrink back after the window was wider', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expectInsideWindow(page, page.getByRole('toolbar'));

    await page.setViewportSize({ width: 1366, height: 768 });
    await expectInsideWindow(page, page.getByTestId('kg-canvas'));
    await expectInsideWindow(page, page.getByRole('toolbar'));
    await expect(page.getByRole('toolbar').getByRole('button', { name: 'Add relation' })).toBeVisible();
  });
});

async function expectInsideWindow(page: Page, locator: ReturnType<Page['locator']>) {
  await expect
    .poll(async () => {
      const box = await locator.boundingBox();
      const width = await page.evaluate(() => window.innerWidth);
      return box !== null && box.x >= 0 && Math.round(box.x + box.width) <= width;
    })
    .toBe(true);
}
