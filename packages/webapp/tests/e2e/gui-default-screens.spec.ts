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
    expect(phone.lowestLink).toBe(0); // behind the menu button
    await canvas.getByRole('button', { name: 'Menu' }).click();
    expect((await layoutAt(page, 390)).lowestLink).toBeGreaterThanOrEqual(44);

    const laptop = await layoutAt(page, 1366);
    expect(laptop.pageOverflow).toBe(0);
    expect(laptop.nav.width).toBe(250);
    expect(laptop.content.left).toBe(laptop.nav.right);
    expect(laptop.content.right).toBe(1366);
    expect(laptop.content.top).toBe(laptop.nav.top);
  });

  test('take the project\'s new name when it is renamed, except in a header edited by hand', async ({ page }) => {
    await buildDefaultScreens(page, 'New_Project', [classNode('c1', 'Customer', ['email']), classNode('c2', 'Order', ['reference'])]);
    const canvas = page.frameLocator('iframe.gjs-frame');
    const header = canvas.locator('.screen-app-name');
    const rename = async (name: string) => {
      const input = page.getByRole('textbox', { name: 'Project name', exact: true });
      await input.fill(name);
      await input.press('Enter');
    };
    /** The headers a generation would get, after the same save it asks the page editor for. */
    const savedHeaders = () => page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation'));
      const project = JSON.parse(localStorage.getItem(`besser_project_${localStorage.getItem('besser_latest_project')}`)!);
      const headers = (node: any): any[] => (node.classes?.includes('screen-app-name') ? [node] : (node.components ?? []).flatMap(headers));
      return project.diagrams.GUINoCodeDiagram[0].model.pages.flatMap((p: any) => headers(p.frames[0].component)).map((h: any) => h.components[0].content);
    });

    await expect(header).toHaveText('Generated app');
    await rename('Corner Bakery');
    await expect(header).toHaveText('Corner Bakery');
    // The start page, and a list and a record page per class
    expect(await savedHeaders()).toEqual(Array(5).fill('Corner Bakery'));

    await header.dblclick();
    await expect(header).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('My little shop');
    await canvas.locator('.screen-title').click();
    await rename('Corner Shop');
    await expect(header).toHaveText('My little shop');
    expect(await savedHeaders()).toEqual(['My little shop', ...Array(4).fill('Corner Shop')]);
  });

  test('keep the new name when a text typed before the rename is undone', async ({ page }) => {
    await buildDefaultScreens(page, 'Online Shop', [classNode('c1', 'Customer', ['email']), classNode('c2', 'Order', ['reference'])]);
    const canvas = page.frameLocator('iframe.gjs-frame');
    const header = canvas.locator('.screen-app-name');
    const rename = async (name: string) => {
      const input = page.getByRole('textbox', { name: 'Project name', exact: true });
      await input.fill(name);
      await input.press('Enter');
    };
    await rename('First Name');
    await expect(header).toHaveText('First Name');
    await header.dblclick();
    await expect(header).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Typed by hand');
    await canvas.locator('.screen-title').click();
    await rename('Second Name');
    await expect(header).toHaveText('Typed by hand');

    await canvas.locator('.screen-title').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(header).toHaveText('Second Name');

    // Nothing asks for a save here: what the editor saves by itself is what a reload and a generation read.
    const saved = () => page.evaluate(() => {
      const project = JSON.parse(localStorage.getItem(`besser_project_${localStorage.getItem('besser_latest_project')}`)!);
      return JSON.stringify(project.diagrams.GUINoCodeDiagram[0].model.pages);
    });
    await expect.poll(saved).not.toMatch(/First Name|Typed by hand/);
    await page.reload();
    await expect(header).toHaveText('Second Name', { timeout: 30_000 });
    await rename('Third Name');
    await expect(header).toHaveText('Third Name');
  });

  test('take a name given while they are being built, and keep a header edited by hand from a half-typed one', async ({ page }) => {
    await buildDefaultScreens(page, 'Online Shop', [classNode('c1', 'Customer', ['email']), classNode('c2', 'Order', ['reference']), classNode('c3', 'Item', ['name'])]);
    const header = page.frameLocator('iframe.gjs-frame').locator('.screen-app-name');
    const project = () => page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation'));
      const { name, diagrams } = JSON.parse(localStorage.getItem(`besser_project_${localStorage.getItem('besser_latest_project')}`)!);
      const headers = (node: any): any[] => (node.classes?.includes('screen-app-name') ? [node] : (node.components ?? []).flatMap(headers));
      return { name, headers: diagrams.GUINoCodeDiagram[0].model.pages.flatMap((p: any) => headers(p.frames[0].component)).map((h: any) => h.components[0].content) };
    });

    // Build again, and rename while the class diagram is still being checked.
    let answer = () => undefined as void;
    const renamed = new Promise<void>((resolve) => { answer = resolve; });
    let asked = () => undefined as void;
    const checking = new Promise<void>((resolve) => { asked = resolve; });
    await page.route('**/besser_api/validate-diagram', async (route) => {
      asked();
      await renamed;
      await route.fallback();
    });
    const name = page.getByRole('textbox', { name: 'Project name', exact: true });
    await name.fill('Corner Bakery');
    await page.evaluate(() => {
      (window as any).built = new Promise((resolve) => window.addEventListener('wme:assistant-auto-generate-gui-done', resolve, { once: true }));
      window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui'));
    });
    await checking;
    await name.press('Enter');
    await expect.poll(async () => (await project()).name).toBe('Corner_Bakery');
    answer();
    await page.evaluate(() => (window as any).built);
    expect(await project()).toEqual({ name: 'Corner_Bakery', headers: Array(7).fill('Corner Bakery') });

    // As after a B-UML import: nothing says who wrote the headers, and the first one is the user's.
    await page.evaluate(() => {
      const { editor } = window as any;
      editor.Pages.getAll().forEach((p: any, index: number) => p.getMainComponent().onAll((component: any) => {
        if (!component.getClasses().includes('screen-app-name')) return;
        component.unset('appName');
        if (index === 0) component.components('Shop');
      }));
    });
    await expect(header).toHaveText('Shop');
    await workspaceSidebar(page).getByRole('button', { name: /settings/i }).click();
    const setting = page.locator('#settings-name');
    await setting.fill('');
    await setting.pressSequentially('Shoply', { delay: 40 });
    await workspaceSidebar(page).getByRole('button', { name: 'GUI', exact: true }).click();
    await expect(header).toHaveText('Shop', { timeout: 30_000 });
    expect(await project()).toEqual({ name: 'Shoply', headers: ['Shop', ...Array(6).fill('Shoply')] });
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
