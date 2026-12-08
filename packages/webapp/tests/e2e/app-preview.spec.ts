import { test, expect, type Page } from '@playwright/test';

/**
 * The project's test app in a panel beside the canvas. The backend and the app
 * host are mocked: the server offers test links, the stored app is ready, and
 * its address serves a small page with a button and a form. The panel must stay
 * visible and usable with the assistant drawer open, and is not offered where
 * the window has no room for it.
 */

const APP_URL = 'https://shop.apps.example.test';

const APP_PAGE = `<!doctype html><html><body>
  <h1>Shop</h1>
  <button id="add" onclick="document.getElementById('out').textContent = 'Added'">Add item</button>
  <p id="out">Empty</p>
  <form onsubmit="event.preventDefault(); document.getElementById('out').textContent = 'Saved ' + this.n.value">
    <input name="n" aria-label="Item name" /><button type="submit">Save</button>
  </form>
</body></html>`;

async function mockAppHost(page: Page) {
  await page.route('**/besser_api/github/app/capabilities', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ go_live: false, app_host: true }),
    }),
  );
  await page.route('**/besser_api/app-host/apps/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        name: 'shop',
        status: 'ready',
        url: APP_URL,
        expires: Math.floor(Date.now() / 1000) + 86_400,
        deployed_at: Math.floor(Date.now() / 1000),
        error: null,
      }),
    }),
  );
  await page.route(`${APP_URL}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: APP_PAGE }),
  );
}

async function createProjectWithTestApp(page: Page) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: /Model it/ }).click();
  const nameInput = dialog.getByLabel(/^name/i);
  await nameInput.clear();
  await nameInput.fill('Shop');
  await dialog.getByRole('button', { name: /create project/i }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  const decline = page.getByRole('button', { name: 'Decline' });
  if (await decline.isVisible()) await decline.click();
  // No backend runs here: its connection toasts would cover the panel's header.
  await page.addStyleTag({ content: '.Toastify { display: none !important; }' });
  await page.evaluate((url) => {
    const id = localStorage.getItem('besser_latest_project');
    localStorage.setItem(`besser_test_app_${id}`, JSON.stringify({ name: 'shop', key: 'k'.repeat(64), url }));
  }, APP_URL);
}

const deployMenuItem = async (page: Page, name: string) => {
  await page
    .locator('header')
    .first()
    .getByRole('button', { name: /^deploy$/i })
    .click();
  return page.getByRole('menuitem', { name });
};

test.describe('Test app panel', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('shows the test app beside the canvas and keeps it usable with the assistant open', async ({ page }) => {
    await mockAppHost(page);
    await page.goto('/');
    await createProjectWithTestApp(page);

    await (await deployMenuItem(page, 'Show the test app in the editor')).click();
    const panel = page.getByRole('complementary', { name: 'Test app' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText('shop.apps.example.test')).toBeVisible();
    const app = page.frameLocator('iframe[title="The project\'s test app"]');
    await app.getByRole('button', { name: 'Add item' }).click();
    await expect(app.getByText('Added')).toBeVisible();

    // The assistant drawer covers the canvas, not the panel.
    await page.getByRole('button', { name: 'Pull up to open assistant' }).click();
    await expect(page.getByRole('button', { name: 'Push down to close assistant' })).toBeVisible();
    await page.waitForTimeout(600); // the drawer's slide-in
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    const topmost = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, {
      x: box!.x + box!.width / 2,
      y: box!.y + box!.height / 2,
    });
    expect(topmost).toBe('IFRAME');
    await app.getByRole('textbox', { name: 'Item name' }).fill('Lamp');
    await app.getByRole('button', { name: 'Save' }).click();
    await expect(app.getByText('Saved Lamp')).toBeVisible();

    // Closing hides the panel; the menu shows it again.
    await panel.getByRole('button', { name: 'Close the panel' }).click();
    await expect(panel).toBeHidden();
    await (await deployMenuItem(page, 'Show the test app in the editor')).click();
    await expect(panel).toBeVisible();
    await expect(app.getByRole('heading', { name: 'Shop' })).toBeVisible();
  });

  test('is not offered where the window has no room for it', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await mockAppHost(page);
    await page.goto('/');
    await createProjectWithTestApp(page);

    await expect(await deployMenuItem(page, 'Get a test link')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /test app/ })).toHaveCount(0);
  });
});
