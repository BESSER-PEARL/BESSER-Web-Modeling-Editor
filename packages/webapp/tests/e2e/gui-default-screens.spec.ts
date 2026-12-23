import { test, expect, type Page } from '@playwright/test';
import { createBlankProject, openFreshApp, workspaceSidebar } from './helpers/project';

/**
 * The default screens built from a class diagram, laid out by a real browser in the page editor's canvas at a
 * phone's and a laptop's width. The backend is not needed: its validation answer is stubbed.
 */
const classNode = (id: string, name: string, attributes: string[]) => ({
  id, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, measured: { width: 160, height: 100 },
  data: { name, methods: [], attributes: attributes.map((a) => ({ id: `${id}-${a}`, name: a, visibility: 'public', attributeType: 'str' })) },
});

/** Put classes in the open project's class diagram, open the GUI editor and build the default screens. */
async function buildDefaultScreens(page: Page, projectName: string, nodes: object[]): Promise<void> {
  await page.route('**/besser_api/**', (route) => route.fulfill({
    json: { isValid: true, message: 'ok', errors: [], warnings: [] },
    headers: { 'access-control-allow-origin': '*' },
  }));
  await openFreshApp(page);
  await createBlankProject(page, projectName);
  await page.evaluate((classNodes) => {
    const key = `besser_project_${localStorage.getItem('besser_latest_project')}`;
    const project = JSON.parse(localStorage.getItem(key)!);
    project.diagrams.ClassDiagram[0].model = { version: '4.0.0', id: 'cd', title: '', type: 'ClassDiagram', nodes: classNodes, edges: [], assessments: {} };
    localStorage.setItem(key, JSON.stringify(project));
  }, nodes);
  await page.reload();
  await workspaceSidebar(page).getByRole('button', { name: 'GUI', exact: true }).click();
  await page.waitForFunction(() => (window as any).__WME_GUI_EDITOR_READY__);
  const result = await page.evaluate(() => new Promise((resolve) => {
    window.addEventListener('wme:assistant-auto-generate-gui-done', (event) => resolve((event as CustomEvent).detail), { once: true });
    window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui'));
  }));
  expect(result).toEqual({ ok: true });
}

const openScreen = (page: Page, name: string) => page.evaluate((wanted) => {
  const { Pages } = (window as any).editor;
  Pages.select(Pages.getAll().find((screen: any) => screen.getName() === wanted));
}, name);

/** Show the open screen `width` px wide and measure it. */
async function layoutAt(page: Page, width: number) {
  await page.locator('iframe.gjs-frame').evaluate((frame: HTMLIFrameElement, w) => { frame.style.width = `${w}px`; }, width);
  const body = page.frameLocator('iframe.gjs-frame').locator('body');
  await expect.poll(() => body.evaluate(() => window.innerWidth)).toBe(width);
  return body.evaluate(() => {
    const box = (selector: string) => {
      const { left, right, top, bottom, width: w } = document.querySelector(selector)!.getBoundingClientRect();
      return { left, right, top, bottom, width: w };
    };
    return {
      nav: box('.screen-nav'),
      content: box('.screen-content'),
      table: box('.table-container'),
      lowestLink: Math.min(...[...document.querySelectorAll('.screen-link')].map((link) => link.getBoundingClientRect().height)),
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

test.describe('Default screens of the GUI editor', () => {
  test('carry the project name and fit a phone and a laptop', async ({ page }) => {
    await buildDefaultScreens(page, 'Online Shop', [
      classNode('c1', 'PurchaseOrder', ['orderDate', 'totalPrice', 'shippingAddress', 'billingAddress', 'customerName']),
      classNode('c2', 'OrderItem', ['quantity']),
      classNode('c3', 'ProductCategory', ['name']),
    ]);
    const canvas = page.frameLocator('iframe.gjs-frame');
    await expect(canvas.locator('.screen-app-name')).toHaveText('Online Shop');
    await expect(canvas.locator('.screen-link')).toHaveText(['Overview', 'Purchase orders', 'Order items', 'Product categories']);
    await expect(canvas.locator('.screen-card')).toHaveCount(3);
    await expect(canvas.locator('body')).not.toContainText(/BESSER/i);

    await openScreen(page, 'Purchase orders');
    await expect(canvas.locator('.screen-title')).toHaveText('Purchase orders');
    const phone = await layoutAt(page, 390);
    expect(phone.pageOverflow).toBe(0);
    expect(phone.content.top).toBeGreaterThanOrEqual(phone.nav.bottom);
    expect(phone.content.width).toBe(390);
    expect(phone.table.right).toBeLessThanOrEqual(390);
    expect(phone.lowestLink).toBeGreaterThanOrEqual(44);

    const laptop = await layoutAt(page, 1366);
    expect(laptop.pageOverflow).toBe(0);
    expect(laptop.nav.width).toBe(250);
    expect(laptop.content.left).toBe(laptop.nav.right);
    expect(laptop.content.right).toBe(1366);
    expect(laptop.content.top).toBe(laptop.nav.top);
  });

  test('keep the content in reach on a phone when the app has many classes', async ({ page }) => {
    await buildDefaultScreens(page, 'New_Project', Array.from({ length: 16 }, (_, i) => classNode(`c${i}`, `BusinessEntity${i + 1}`, ['name'])));
    await expect(page.frameLocator('iframe.gjs-frame').locator('.screen-app-name')).toHaveText('Generated app');
    await openScreen(page, 'Business entity1s');

    const phone = await layoutAt(page, 390);
    expect(phone.pageOverflow).toBe(0);
    expect(phone.content.top).toBeLessThan(260);
  });
});
