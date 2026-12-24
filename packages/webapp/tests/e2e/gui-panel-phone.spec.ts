import { test, expect, type Locator, type Page } from '@playwright/test';
import { pageEditor } from './helpers/project';

/**
 * The side panel of the page editor on a phone (390px), laid out by a real browser: its tabs, what is in them, and the
 * "Saved" note in the row of diagram tabs above it. The toolbar of a selected part is covered by chart-series.spec.ts. No backend is needed.
 */

const LANGUAGES = ['en', 'de', 'fr', 'es', 'lb', 'ca'];

interface OpenOptions {
  width?: number;
  height?: number;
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
async function openEditor(page: Page, { width = 390, height = 844, language = 'en', theme = 'light' }: OpenOptions = {}) {
  await page.setViewportSize({ width, height });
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

/**
 * The words of the panel that break at any letter, so without a hyphen: they stick out of their box once such breaks
 * are switched off. Names the user typed may break anywhere.
 */
const brokenWords = (panel: Locator) => panel.evaluate((root) => {
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = '#gjs .gjs-pn-views-container * { overflow-wrap: normal !important; }';
  const skipped = 'select, button, .drag-handle, .series-row-name, .column-row-name, .gjs-page-item, .gjs-layer-name, .gjs-clm-tag, #gjs-clm-sel';
  const broken: string[] = [];
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    let box = text.parentElement!;
    if (box.closest(skipped)) continue;
    while (getComputedStyle(box).display.startsWith('inline')) box = box.parentElement!;
    const end = Math.min(root.getBoundingClientRect().right, box.getBoundingClientRect().right - parseFloat(getComputedStyle(box).paddingRight));
    for (const word of text.data.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      if (Array.from(range.getClientRects()).some((line) => line.right > end + 0.5)) broken.push(word[0]);
    }
  }
  style.remove();
  return broken;
});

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
      expect(await brokenWords(panel), type).toEqual([]);

      const texts = panel.locator(`.gjs-trt-trait .gjs-label:visible, ${title}, .column-row-name, .column-row label:visible`);
      expect(await texts.count()).toBeGreaterThan(5);
      for (const text of await texts.all()) expect(await tooWide(text), await text.innerText()).toBeLessThanOrEqual(0);
      // The panel is 58px wide: a field has all of it, but for a small margin.
      const fields = panel.locator('.gjs-trt-trait :is(input, select):visible').filter({ hasNot: page.locator('[type=checkbox]') });
      for (const field of await fields.all()) expect((await field.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
  });
}

for (const language of LANGUAGES) {
  test(`no heading or label of the panel breaks inside a word without a hyphen at 390px in "${language}"`, async ({ page }) => {
    await openEditor(page, { language });
    for (const type of ['line-chart', 'pie-chart', 'radar-chart', 'map', 'action-button', 'flex-item', 'text']) {
      await select(page, type);
      if (type === 'map') await panelOf(page).locator('.add-btn').evaluate((add: HTMLElement) => add.click());
      expect(await brokenWords(panelOf(page)), type).toEqual([]);
    }
    const tabs = await page.locator('.gjs-pn-views .gjs-pn-btn').all();
    for (const [index, tab] of tabs.entries()) {
      await tab.click();
      expect(await brokenWords(panelOf(page)), `tab ${index + 1} of a text`).toEqual([]);
    }
    await (await pageEditor(page)).evaluate((editor) => { editor.select(null); });
    for (const [index, tab] of tabs.entries()) {
      await tab.click();
      expect(await brokenWords(panelOf(page)), `tab ${index + 1} with nothing selected`).toEqual([]);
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

test('at 768px a long Luxembourgish label stays on one line', async ({ page }) => {
  await openEditor(page, { width: 768, language: 'lb' });
  await select(page, 'pie-chart');
  const label = panelOf(page).locator('.gjs-label', { hasText: /^\s*Legende\u00adpositioun/ });
  expect((await label.boundingBox())!.height).toBeLessThan(25);
});

const savedNote = (page: Page, text = 'Saved') => page.locator('[aria-live="polite"]', { hasText: text });

/** The buttons, cards and texts that lie under the "Saved" note, and the user's own page if it does. */
const underSavedNote = (page: Page) => savedNote(page).evaluate((note) => {
  const own = note.getBoundingClientRect();
  return Array.from(document.querySelectorAll('button, [role="tab"], h2, p, .gjs-pn-btn, .gjs-toolbar-item, .gjs-frame'))
    .filter((element) => {
      const box = element.getBoundingClientRect();
      // What is scrolled out of the editor is not seen.
      const top = Math.max(box.top, element.closest('#gjs')?.getBoundingClientRect().top ?? 0);
      return box.width > 0 && box.left < own.right && box.right > own.left && top < own.bottom && box.bottom > own.top;
    })
    .map((element) => element.textContent?.trim() || element.className);
});

for (const [width, height] of [[390, 844], [390, 667], [768, 844], [1024, 768], [1366, 768]]) {
  test(`the "Saved" note covers no button, card or text at ${width}x${height}px`, async ({ page }) => {
    await openEditor(page, { width, height });
    await panelOf(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(page.locator('.series-manager-panel .add-btn')).toBeInViewport({ ratio: 1 });
    await expect(savedNote(page)).toBeInViewport({ ratio: 1 });
    expect.soft(await underSavedNote(page), 'beside the + of the series list').toEqual([]);

    const editor = await pageEditor(page);
    await editor.evaluate((gui) => {
      gui.select(gui.getWrapper().append('<div style="width: 170px; height: 40px">Small part</div>')[0]);
      const body = gui.Canvas.getBody();
      body.ownerDocument.documentElement.scrollTo(0, body.scrollHeight);
    });
    await expect(page.locator('.gjs-toolbar-item').first()).toBeInViewport();
    await expect(savedNote(page)).toBeInViewport({ ratio: 1 });
    expect.soft(await underSavedNote(page), 'beside a small part at the end of the page').toEqual([]);

    await editor.evaluate((gui) => { gui.getWrapper().components(''); });
    await expect(page.getByRole('button', { name: 'Start from a block' })).toBeVisible();
    await expect(savedNote(page)).toBeInViewport({ ratio: 1 });
    expect.soft(await underSavedNote(page), 'on an empty page').toEqual([]);
  });
}

for (const [language, message] of [['en', 'Error saving'], ['fr', "Erreur d'enregistrement"]]) {
  test(`a failed save is told at 390px in "${language}", also to a screen reader`, async ({ page }) => {
    await openEditor(page, { language });
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await (await pageEditor(page)).evaluate((gui) => { gui.getWrapper().append('<p>One more</p>'); });
    const text = savedNote(page, message).getByText(message, { exact: true });
    await expect(text).toBeInViewport({ ratio: 1 });
    expect(await tooWide(savedNote(page, message))).toBe(0);
  });
}
