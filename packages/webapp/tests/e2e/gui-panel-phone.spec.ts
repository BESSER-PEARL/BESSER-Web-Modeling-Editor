import { test, expect, type Locator, type Page } from '@playwright/test';
import { createBlankProject, openFreshApp, pageEditor } from './helpers/project';

/**
 * The side panel of the page editor on a phone (390px), laid out by a real browser: its tabs, what is in them, and the
 * "Saved" note in the row of diagram tabs above it, and the toolbar of the last part of a page. No backend is needed.
 */

const LANGUAGES = ['en', 'de', 'fr', 'es', 'lb', 'ca'];

interface OpenOptions {
  width?: number;
  height?: number;
  language?: string;
  theme?: string;
  type?: string;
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

/** Open the page editor with a chart, or a part of another type, selected. */
async function openEditor(page: Page, { width = 390, height = 844, language = 'en', theme = 'light', type = 'bar-chart' }: OpenOptions = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(
    ([lang, colours]) => {
      localStorage.setItem('besser_language', lang);
      localStorage.setItem('besser_userThemePreference', colours);
      // Without the cookie banner, which covers the lower part of a small screen.
      localStorage.setItem('besser_analytics_consent', JSON.stringify({ status: 'declined', version: '1.3', timestamp: new Date().toISOString() }));
    },
    [language, theme],
  );
  await page.goto('/?template=library-full-stack');
  await expect(page.frameLocator('iframe.gjs-frame').getByRole('heading', { name: 'Library', exact: true }))
    .toBeVisible({ timeout: 60_000 });
  await select(page, type);
}

const panelOf = (page: Page) => page.locator('.gjs-pn-views-container');

/** How far the panel, or the text of one of its elements, is wider than the room it has. */
const tooWide = (element: Locator) => element.evaluate((el) => el.scrollWidth - el.clientWidth);

/**
 * The words of the panel that break at any letter, so without a hyphen: once such breaks are switched off, they stick out
 * of their box or need fewer lines. Names (of parts, classes, pages) may break anywhere, and a shadow's value is cut off.
 * Without a dictionary the browser knows no hyphens of its own, as in Catalan on many phones.
 */
const brokenWords = (panel: Locator, { dictionary = true, buttons = false } = {}) => panel.evaluate((root, options) => {
  const skipped = `select, ${options.buttons ? '' : 'button, '}.drag-handle, .series-row-name, .column-row-name, .gjs-page-item, .gjs-layer-name, .gjs-clm-tag, .gjs-clm-sels, #gjs-sm-label`;
  const words: Range[] = [];
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (text.parentElement!.closest(skipped)) continue;
    for (const word of text.data.matchAll(/\S*\p{L}\S*/gu)) {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      words.push(range);
    }
  }
  const linesOf = (word: Range) => new Set(Array.from(word.getClientRects(), (line) => line.top)).size;
  const sticksOut = (word: Range) => {
    let box = word.startContainer.parentElement!;
    while (getComputedStyle(box).display.startsWith('inline')) box = box.parentElement!;
    const end = Math.min(root.getBoundingClientRect().right, box.getBoundingClientRect().right - parseFloat(getComputedStyle(box).paddingRight));
    return Array.from(word.getClientRects()).some((line) => line.right > end + 0.5);
  };
  const style = document.head.appendChild(document.createElement('style'));
  if (!options.dictionary) style.textContent = '#gjs .gjs-pn-views-container, #gjs .gjs-pn-views-container * { hyphens: manual !important; }';
  const lines = words.map(linesOf);
  style.textContent += '#gjs .gjs-pn-views-container * { overflow-wrap: normal !important; }';
  const broken = words.filter((word, index) => linesOf(word) < lines[index] || sticksOut(word)).map(String);
  style.remove();
  return broken;
}, { dictionary, buttons });

for (const theme of ['light', 'dark']) {
  test.describe(`${theme} theme`, () => {
    test.use({ hasTouch: true });

    test('every tab of the side panel opens with a finger at 390px, and its content fits', async ({ page }) => {
      await openEditor(page, { theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const tabs = page.locator('.gjs-pn-views .gjs-pn-btn');
      await expect(tabs).toHaveCount(6);
      const contents = ['.gjs-sm-sectors', '.gjs-trt-trait', '.gjs-layers', '.gjs-blocks-c', '.gjs-pages-list', '#gjs-theme-panel'];
      for (const [index, name] of ['Style', 'Settings', 'Layers', 'Blocks', 'Pages', 'Theme'].entries()) {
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
    await select(page, 'table');
    await panelOf(page).locator('.column-row .chevron-indicator').first().click();
    await panelOf(page).locator('.column-row-details select').first().selectOption('expression');
    await expect(panelOf(page).locator('.column-formula-names')).toBeVisible();
    expect(await brokenWords(panelOf(page)), 'a column that shows a calculation').toEqual([]);

    // Once a style is set, there is an × to its label.
    await select(page, 'text');
    await (await pageEditor(page)).evaluate((editor) => {
      const names = editor.StyleManager.getSectors().map((sector: any) => sector.getProperties().map((property: any) => property.getName())).flat();
      editor.StyleManager.addStyleTargets({
        ...Object.fromEntries(names.map((name: string) => [name, '1px'])),
        background: 'red', 'box-shadow': '0 0 5px 0 black', 'text-shadow': '0 0 5px black', transition: 'width 1s', transform: 'rotate(1deg)',
      });
    });
    const tabs = await page.locator('.gjs-pn-views .gjs-pn-btn').all();
    for (const [index, tab] of tabs.entries()) {
      await tab.click();
      const closed = panelOf(page).locator('.gjs-sm-sector:not(.gjs-sm-open) .gjs-sm-sector-title');
      if (index === 0) {
        while (await closed.count()) await closed.first().click();
        await expect.poll(() => panelOf(page).locator('.gjs-sm-clear:visible').count()).toBeGreaterThan(20);
      }
      expect(await brokenWords(panelOf(page)), `tab ${index + 1} of a text`).toEqual([]);
    }
    await (await pageEditor(page)).evaluate((editor) => { editor.select(null); });
    for (const [index, tab] of tabs.entries()) {
      await tab.click();
      expect(await brokenWords(panelOf(page)), `tab ${index + 1} with nothing selected`).toEqual([]);
    }
  });
}

/** The rows of a shadow or a background in Styles. */
const rowsOf = (page: Page, name: string) => panelOf(page).locator(`.gjs-sm-stack.gjs-sm-property__${name} .gjs-sm-layer`);

/** Open a group of Styles, found by a property in it: its name differs per language. */
const openGroup = (page: Page, name: string) => panelOf(page).locator('.gjs-sm-sector')
  .filter({ has: page.locator(`.gjs-sm-property__${name}`) }).locator('.gjs-sm-sector-title').tap();

/**
 * The middle of an element on the screen, or nothing if something lies over it or it is off the screen. A locator's own
 * tap would first scroll the editor's canvas until the element shows, which a finger cannot do.
 */
const freeSpot = (element: Locator) => element.evaluate((el) => {
  const box = el.getBoundingClientRect();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  return el.contains(document.elementFromPoint(x, y)) ? { x, y } : undefined;
});

/** Taps an element at a part of its width and height. The browser also looks for a target around a finger, up to 16px. */
async function fingerOn(page: Page) {
  const touch = await page.context().newCDPSession(page);
  return async (element: Locator, across: number, down: number, radius: number) => {
    await element.scrollIntoViewIfNeeded();
    const box = (await element.boundingBox())!;
    const point = { x: box.x + box.width * across, y: box.y + box.height * down, radiusX: radius, radiusY: radius };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
}

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  for (const height of [600, 664, 667, 720, 844]) {
    test(`the last part of a page can be moved, copied and deleted at 390x${height}px`, async ({ page }) => {
      await openEditor(page, { height, type: 'agent-component' });
      const editor = await pageEditor(page);
      const canvas = page.frameLocator('iframe.gjs-frame');
      const scroll = (toEnd: number) => canvas.locator('html').evaluate((html, distance) => { html.scrollTop = html.scrollHeight - html.clientHeight - distance; }, toEnd);
      for (const [name, type] of [['Book', 'agent-component'], ['Author', 'table']]) {
        await editor.evaluate((gui, wanted) => { gui.Pages.select(gui.Pages.getAll().find((other: any) => other.getName() === wanted)); }, name);
        await expect(canvas.getByRole('heading', { name, exact: true })).toBeVisible();
        const parts = canvas.locator(`[data-gjs-type="${type}"]`);
        const count = await parts.count();
        await scroll(0);
        // Near its end: a table is a list of cards on a phone, taller than the screen
        const { height } = (await parts.last().boundingBox())!;
        await parts.last().tap({ position: { x: 60, y: Math.max(height - 150, height / 2) } });
        expect(await editor.evaluate((gui) => gui.getSelected()?.get('type'))).toBe(type);

        const buttons = page.locator('.gjs-toolbar-item');
        await expect(buttons).toHaveCount(4);
        // Swiped back a little, too.
        for (const distance of [90, 60, 45, 30, 15, 0]) {
          await scroll(distance);
          await page.waitForTimeout(100);
          for (const button of await buttons.all()) expect(await freeSpot(button), `${name}, ${distance}px before the end`).toBeDefined();
        }
        for (const [index, left] of [[2, count + 1], [3, count]]) {
          const { x, y } = (await freeSpot(buttons.nth(index)))!;
          await page.touchscreen.tap(x, y);
          await expect(parts).toHaveCount(left);
        }
      }
    });
  }

  for (const language of LANGUAGES) {
    test(`no label, button or heading of an opened background or shadow breaks inside a word without a hyphen from 344 to 390px in "${language}"`, async ({ page }) => {
      await openEditor(page, { language, type: 'text' });
      await page.locator('.gjs-pn-views .gjs-pn-btn').first().tap();
      await openGroup(page, 'background');
      const group = panelOf(page).locator('.gjs-sm-sector').filter({ has: page.locator('.gjs-sm-property__background') });
      const expectNoBreaks = async (what: string) => {
        for (const width of [344, 360, 375, 390]) {
          await page.setViewportSize({ width, height: 844 });
          for (const dictionary of [true, false]) {
            expect.soft(await brokenWords(group, { dictionary, buttons: true }), `${what} at ${width}px, ${dictionary ? 'with' : 'without'} a dictionary`).toEqual([]);
          }
        }
      };
      for (const [name, kinds, labels] of [['background', 3, 5], ['box-shadow', 0, 6]] as const) {
        await panelOf(page).locator(`.gjs-sm-stack.gjs-sm-property__${name} [data-add-layer]`).tap();
        const row = rowsOf(page, name);
        await row.locator('[data-move-layer]').tap();
        await expect(row.locator('.gjs-sm-label:visible').filter({ hasText: /\S/ })).toHaveCount(labels);
        await expectNoBreaks(name);
        // An image, a colour or a gradient: each has labels of its own.
        for (let kind = 1; kind < kinds; kind++) {
          await row.locator('.gjs-radio-item').nth(kind).tap();
          await expect(row.locator('.gjs-sm-label:visible').filter({ hasText: /\S/ })).toHaveCount([5, 1, 3][kind]);
          await expectNoBreaks(`${name}, kind ${kind + 1}`);
        }
      }
    });
  }

  test('a tap anywhere on the square of a shadow or a background opens its row at 344 and 390px, and one on the × removes it', async ({ page }) => {
    await openEditor(page, { type: 'action-button' });
    await page.locator('.gjs-pn-views .gjs-pn-btn').first().tap();
    await openGroup(page, 'background');
    const editor = await pageEditor(page);
    const tapAt = await fingerOn(page);
    for (const [name, target] of [['box-shadow', '.gjs-sm-layer-preview'], ['background', '.gjs-sm-layer-preview']]) {
      const rows = rowsOf(page, name);
      const count = await rows.count();
      const row = rows.first();
      const [square, remove] = [row.locator(target), row.locator('[data-close-layer]')];
      const closeRow = async () => {
        await editor.evaluate((gui, id) => {
          gui.StyleManager.getSectors().map((sector: any) => sector.getProperty(id)).find(Boolean).selectLayer(null);
        }, name);
        await expect(row).not.toHaveClass(/gjs-sm-active/);
      };
      for (const width of [344, 390]) {
        await page.setViewportSize({ width, height: 844 });
        for (const radius of [1, 16]) {
          for (const [across, down] of [[0.05, 0.5], [0.5, 0.5], [0.95, 0.05], [0.95, 0.5], [0.95, 0.95]]) {
            await tapAt(square, across, down, radius);
            await expect.soft(row, `${name}, tapped at ${across} x ${down} by a finger of ${radius}px, at ${width}px`).toHaveClass(/gjs-sm-active/);
            await expect(rows).toHaveCount(count);
            await closeRow();
          }
        }
      }
      // Room for a finger of 24px on the middle of the square.
      const { x, width } = (await square.boundingBox())!;
      expect((await remove.boundingBox())!.x - (x + width / 2)).toBeGreaterThanOrEqual(12);
      // The left edge of the × is next to the square, most of all on the smallest phone.
      for (const width of [344, 390]) {
        await page.setViewportSize({ width, height: 844 });
        for (const down of [0.02, 0.5, 0.75, 0.98]) {
          await tapAt(remove, 0.02, down, 16);
          await expect.soft(rows, `${name}, × tapped at its left edge, ${down} down, at ${width}px`).toHaveCount(count - 1);
          if (await rows.count() < count) await panelOf(page).locator(`.gjs-sm-stack.gjs-sm-property__${name} [data-add-layer]`).tap();
          await expect(rows).toHaveCount(count);
          await closeRow();
        }
      }
    }
  });

  test('a tap on the tick box of a class switches it, one on its name changes nothing, and one on its × removes it, at 344 and 390px', async ({ page }) => {
    await openEditor(page, { type: 'text' });
    await page.locator('.gjs-pn-views .gjs-pn-btn').first().tap();
    const editor = await pageEditor(page);
    const classes = () => editor.evaluate((gui) => gui.getSelected().getSelectors().map((one: any) => `${one.get('name')} ${one.get('active') !== false}`));
    await editor.evaluate((gui) => { gui.getSelected().setClass(['title', 'lead']); });
    const tapAt = await fingerOn(page);
    const tag = panelOf(page).locator('.gjs-clm-tag').filter({ hasText: 'title' });
    const tap = async (part: string, across: number, radius: number) => {
      await page.waitForTimeout(400); // the classes are drawn again shortly after a change
      await tapAt(tag.locator(part), across, 0.5, radius);
    };
    for (const width of [344, 390]) {
      await page.setViewportSize({ width, height: 844 });
      let isOn = true;
      for (const radius of [1, 16]) {
        for (const across of [0.05, 0.5, 0.95]) {
          await tap('[data-tag-status]', across, radius);
          isOn = !isOn;
          await expect.poll(classes, `tick box tapped at ${across} by a finger of ${radius}px, at ${width}px`).toEqual([`title ${isOn}`, 'lead true']);
        }
        await tap('[data-tag-name]', 0.5, radius);
        await page.waitForTimeout(100);
        expect(await classes(), `name tapped by a finger of ${radius}px, at ${width}px`).toEqual([`title ${isOn}`, 'lead true']);
      }
      await tap('[data-tag-remove]', 0.5, 16);
      await expect.poll(classes).toEqual(['lead true']);
      await editor.evaluate((gui) => { gui.getSelected().setClass(['title', 'lead']); });
    }
  });

  test('a tap on the left end of the name of a class changes nothing at 820px', async ({ page }) => {
    await openEditor(page, { type: 'text' });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.locator('.gjs-pn-views .gjs-pn-btn').first().tap();
    const editor = await pageEditor(page);
    await editor.evaluate((gui) => { gui.getSelected().setClass(['title', 'lead']); });
    await page.waitForTimeout(400); // the classes are drawn again shortly after a change
    const tapAt = await fingerOn(page);
    const name = panelOf(page).locator('.gjs-clm-tag').filter({ hasText: 'title' }).locator('[data-tag-name]');
    for (const radius of [1, 6, 10, 16]) {
      for (const across of [0.05, 0.2, 0.35]) {
        await tapAt(name, across, 0.5, radius);
        await page.waitForTimeout(100);
        expect(await editor.evaluate((gui) => gui.getSelected().getSelectors().map((one: any) => `${one.get('name')} ${one.get('active') !== false}`)),
          `tapped at ${across} by a finger of ${radius}px`).toEqual(['title true', 'lead true']);
      }
    }
  });

  test('a shadow and a background can be removed in Styles at 390px', async ({ page }) => {
    await openEditor(page, { type: 'action-button' });
    await page.locator('.gjs-pn-views .gjs-pn-btn').first().tap();
    await openGroup(page, 'background');
    // A button has both from the start.
    for (const name of ['box-shadow', 'background']) {
      const row = rowsOf(page, name);
      await expect(row).toHaveCount(1);
      expect.soft(await tooWide(panelOf(page)), name).toBe(0);
      const remove = row.locator('[data-close-layer]');
      await remove.scrollIntoViewIfNeeded();
      await expect(remove).toBeInViewport({ ratio: 1 });
      const box = (await remove.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
      await remove.tap();
      await expect(row).toHaveCount(0);
    }
  });
});

test('in another editor the diagram tabs have the whole row at 390px', async ({ page }) => {
  await openFreshApp(page);
  await createBlankProject(page, 'Tabs');
  await page.setViewportSize({ width: 390, height: 844 });
  const tabs = page.getByRole('tab');
  while (await tabs.count() < 3) {
    const count = await tabs.count();
    await page.getByRole('button', { name: 'Add a new diagram tab' }).click();
    await expect(tabs).toHaveCount(count + 1);
  }
  const left = await page.getByRole('tablist').evaluate((list) => {
    const strip = list.parentElement!;
    const row = strip.parentElement!;
    return row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight) - strip.getBoundingClientRect().right;
  });
  expect(left).toBeCloseTo(0, 0);
});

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

/** Select a text and open the group of Styles that holds its background and its shadow, with a mouse. */
async function openStylesOfText(page: Page, width: number, language: string) {
  await openEditor(page, { width, language, type: 'text' });
  await page.locator('.gjs-pn-views .gjs-pn-btn').first().click();
  await panelOf(page).locator('.gjs-sm-sector').filter({ has: page.locator('.gjs-sm-property__background') }).locator('.gjs-sm-sector-title').click();
}

/** Add a shadow or a background and open its row, with a mouse. */
async function openRow(page: Page, name: string) {
  await panelOf(page).locator(`.gjs-sm-stack.gjs-sm-property__${name} [data-add-layer]`).click();
  await rowsOf(page, name).locator('[data-move-layer]').click();
}

/** The labels of a row that lie over another one. */
const overlaps = (row: Locator) => row.evaluate((root) => {
  const labels = Array.from(root.querySelectorAll('.gjs-sm-label')).filter((label) => /\S/.test(label.textContent!)).map((label) => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return { name: label.textContent!.trim(), lines: Array.from(range.getClientRects()) };
  });
  const meet = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
  return labels.flatMap((one, index) => labels.slice(index + 1)
    .filter((other) => one.lines.some((a) => other.lines.some((b) => meet(a, b))))
    .map((other) => `${one.name} / ${other.name}`));
});

const BACKGROUND_KINDS = {
  en: ['Image', 'Color', 'Gradient'],
  de: ['Bild', 'Farbe', 'Verlauf'],
  fr: ['Image', 'Couleur', 'Dégradé'],
  es: ['Imagen', 'Color', 'Degradado'],
  lb: ['Bild', 'Faarf', 'Verlaf'],
  ca: ['Imatge', 'Color', 'Degradat'],
};
for (const [language, kinds] of Object.entries(BACKGROUND_KINDS)) {
  test(`from 768px up an opened background is named in "${language}", and no label of it or of a shadow lies over another`, async ({ page }) => {
    await openStylesOfText(page, 768, language);
    const expectNoOverlap = async (row: Locator, what: string) => {
      for (const width of [768, 1024, 1280, 1366, 1440, 1920]) {
        await page.setViewportSize({ width, height: 844 });
        expect.soft(await overlaps(row), `${what} at ${width}px`).toEqual([]);
      }
    };
    await openRow(page, 'background');
    const row = rowsOf(page, 'background');
    expect.soft(await row.locator('.gjs-radio-item [title]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('title')))).toEqual(kinds);
    for (const [index, kind] of kinds.entries()) {
      await row.locator('.gjs-radio-item').nth(index).click();
      await expect.soft(row.locator('[data-label]')).toHaveText(kind);
      await expectNoOverlap(row, kind);
    }
    await openRow(page, 'box-shadow');
    await expectNoOverlap(rowsOf(page, 'box-shadow'), 'box-shadow');
  });
}

test('the labels of an opened background are Luxembourgish in "lb"', async ({ page }) => {
  await openStylesOfText(page, 768, 'lb');
  await openRow(page, 'background');
  const labels = rowsOf(page, 'background').locator('.gjs-sm-label:visible').filter({ hasText: /\S/ });
  // Of an image, a colour and a gradient.
  for (const [kind, texts] of [['Bild', 'Widder\u00adhuelen', 'Positioun', 'Uschloss', 'Gréisst'], ['Faarf'], ['Verlaf', 'Richtung', 'Typ']].entries()) {
    await rowsOf(page, 'background').locator('.gjs-radio-item').nth(kind).click();
    await expect(labels).toHaveText(texts);
  }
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
