import { test, expect, type Locator, type Page } from '@playwright/test';
import { pageEditor } from './helpers/project';

/**
 * The side panel of the page editor on a phone (390px), laid out by a real browser: its tabs, what is in them, and the
 * "Saved" badge beside it. The toolbar of a selected part is covered by chart-series.spec.ts. No backend is needed.
 */

const LANGUAGES = ['en', 'de', 'fr', 'es', 'lb', 'ca'];

interface OpenOptions {
  width?: number;
  language?: string;
  theme?: string;
}

/** Select the example's table, or a new part of another type. */
async function select(page: Page, type: string) {
  await (await pageEditor(page)).evaluate((editor, wanted) => {
    const page = editor.getWrapper();
    editor.select(page.findType(wanted)[0] ?? page.append({ type: wanted })[0]);
  }, type);
  // The panel is drawn again shortly after the selection.
  await page.waitForTimeout(1_000);
}

/** Open the page editor with a chart selected. */
async function openEditor(page: Page, { width = 390, language = 'en', theme = 'light' }: OpenOptions = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(
    ([lang, colours]) => {
      localStorage.setItem('besser_language', lang);
      localStorage.setItem('besser_userThemePreference', colours);
    },
    [language, theme],
  );
  await page.goto('/?template=library-full-stack');
  await expect(page.frameLocator('iframe.gjs-frame').getByRole('heading', { name: 'Library', exact: true }))
    .toBeVisible({ timeout: 60_000 });
  await select(page, 'bar-chart');
}

const panelOf = (page: Page) => page.locator('.gjs-pn-views-container');

/** How far the panel, or the text of one of its elements, is wider than the room it has. */
const tooWide = (element: Locator) => element.evaluate((el) => el.scrollWidth - el.clientWidth);

for (const theme of ['light', 'dark']) {
  test.describe(`${theme} theme`, () => {
    test.use({ hasTouch: true });

    test('every tab of the side panel opens with a finger at 390px, and its content fits', async ({ page }) => {
      await openEditor(page, { theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const tabs = page.locator('.gjs-pn-views .gjs-pn-btn');
      await expect(tabs).toHaveCount(5);
      const contents = ['.gjs-sm-sectors', '.gjs-trt-trait', '.gjs-layers', '.gjs-blocks-c', '.gjs-pages-list'];
      for (const [index, name] of ['Styles', 'Settings', 'Layers', 'Blocks', 'Pages'].entries()) {
        const tab = tabs.nth(index);
        await expect(tab).toBeInViewport({ ratio: 1 });
        const box = (await tab.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        expect(await tab.evaluate((el) => getComputedStyle(el, '::after').content)).toBe(`"${name}"`);
        await tab.tap();
        await expect(tab).toHaveClass(/gjs-pn-active/);
        await expect(panelOf(page).locator(contents[index]).first()).toBeVisible();
        expect(await tooWide(panelOf(page)), name).toBe(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    });
  });
}

for (const language of LANGUAGES) {
  test(`the settings of a chart and of a table can be read and used at 390px in "${language}"`, async ({ page }) => {
    await openEditor(page, { language });
    for (const [type, title] of [['bar-chart', '.series-title'], ['table', '.columns-title']]) {
      await select(page, type);
      const panel = panelOf(page);
      await expect(panel.locator(title)).toBeVisible();
      if (type === 'table') await panel.locator('.column-row .chevron-indicator').first().click();
      expect(await tooWide(panel), type).toBe(0);

      const texts = panel.locator(`.gjs-trt-trait .gjs-label:visible, ${title}, .column-row-name, .column-row label:visible`);
      expect(await texts.count()).toBeGreaterThan(5);
      for (const text of await texts.all()) expect(await tooWide(text), await text.innerText()).toBeLessThanOrEqual(0);
      // The panel is 58px wide: a field has all of it, but for a small margin.
      const fields = panel.locator('.gjs-trt-trait :is(input, select):visible').filter({ hasNot: page.locator('[type=checkbox]') });
      for (const field of await fields.all()) expect((await field.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
  });
}

test('the closed colour palette of a pie chart shows all its colours at 390px', async ({ page }) => {
  await openEditor(page);
  await select(page, 'pie-chart');
  const palette = panelOf(page).locator('.color-picker-container').getByRole('combobox');
  const { x, width } = (await palette.boundingBox())!;
  const colours = await palette.locator('span[style*="background"]').all();
  expect(colours).toHaveLength(5);
  for (const colour of colours) {
    const box = (await colour.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(5);
    expect(box.x + box.width).toBeLessThanOrEqual(x + width);
  }
});

test('at 390px the tab names the panel, whose heading would break inside a word', async ({ page }) => {
  await openEditor(page);
  await expect(panelOf(page).getByText('Component settings')).toBeHidden();
  await expect(page.locator('.gjs-pn-views .gjs-pn-active')).toHaveAttribute('data-tab-name', 'Settings');
});

test('at 768px the tabs, the heading and the settings stay as they are', async ({ page }) => {
  await openEditor(page, { width: 768 });
  const panel = (await panelOf(page).boundingBox())!;
  const tab = (await page.locator('.gjs-pn-views .gjs-pn-btn').first().boundingBox())!;
  expect([tab.width, tab.height]).toEqual([30, 30]);
  expect(tab.x).toBeGreaterThan(panel.x);
  await expect(panelOf(page).getByText('Component settings')).toBeVisible();
  const trait = panelOf(page).locator('.gjs-trt-trait').first();
  const [label, field] = [(await trait.locator('.gjs-label-wrp').boundingBox())!, (await trait.locator('.gjs-field-wrp').boundingBox())!];
  expect(field.x).toBeGreaterThan(label.x + label.width);
});

for (const width of [390, 768, 1024, 1366]) {
  test(`the "Saved" badge lies beside the side panel at ${width}px, not over its +`, async ({ page }) => {
    await openEditor(page, { width });
    await panelOf(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(page.locator('.series-manager-panel .add-btn')).toBeInViewport({ ratio: 1 });
    const badge = page.locator('[aria-live="polite"]', { hasText: 'Saved' });
    await expect(badge).toBeInViewport({ ratio: 1 });
    const box = (await badge.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual((await panelOf(page).boundingBox())!.x);
    // The assistant's button has the lowest line of the canvas.
    const assistant = (await page.getByRole('button').filter({ hasText: 'Describe your app' }).boundingBox())!;
    const apart = box.y + box.height <= assistant.y || box.x + box.width <= assistant.x;
    expect(apart).toBe(true);
  });
}
