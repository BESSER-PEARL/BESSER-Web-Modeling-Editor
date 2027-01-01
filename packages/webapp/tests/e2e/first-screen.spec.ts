import { test, expect, type Page } from '@playwright/test';
import { chooserHeading, createBlankProject, openFreshApp, projectHub } from './helpers/project';

/** The first screen's examples, and the `?template=<id>` links that open one directly. No backend is needed. */

/** The stored projects by name, with the content that must not change. */
const storedProjects = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter((key) => key.startsWith('besser_project_'))
        .map((key) => {
          const { id, name, description, diagrams } = JSON.parse(localStorage.getItem(key)!);
          return [name, JSON.stringify({ id, description, diagrams })];
        }),
    ),
  );
const openProjectName = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem(`besser_project_${localStorage.getItem('besser_latest_project')}`)!).name);
const editorCanvas = (page: Page) => page.frameLocator('iframe.gjs-frame');
/** The dialog grows to its width as it opens: wait for the end of that before measuring in it. */
const settled = (page: Page) => projectHub(page).evaluate((dialog) => Promise.all(dialog.getAnimations().map((move) => move.finished)));

test.describe('Examples on the first screen', () => {
  for (const { width, height } of [{ width: 1366, height: 768 }, { width: 390, height: 664 }]) { // a phone with its browser's bars
    for (const theme of ['light', 'dark']) {
      test(`open with one click at ${width} px, ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript((value) => localStorage.setItem('besser_userThemePreference', value), theme);
        await page.goto('/');

        // Both choices, and under them the examples they are the alternative to, are in view without scrolling.
        const example = page.getByRole('button', { name: 'Library app' });
        for (const name of [/Model it/, /Describe it/, /^Library app$/, /^See all$/]) {
          await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1, timeout: 30_000 });
        }
        await example.click();

        await expect(projectHub(page)).toBeHidden({ timeout: 30_000 });
        await expect(editorCanvas(page).getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
        expect(Object.keys(await storedProjects(page))).toEqual(['Library']);
      });
    }
  }

  test('are on one line, and in view on a phone, in every language', async ({ page }) => {
    await openFreshApp(page);
    for (const language of ['en', 'lb', 'de', 'fr', 'es', 'ca']) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.evaluate((code) => localStorage.setItem('besser_language', code), language);
      await page.reload();
      const examples = page.getByTestId('landing-examples');
      const buttons = examples.getByRole('button');
      await expect(buttons).toHaveCount(4, { timeout: 30_000 });
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await settled(page);
      const tops = await buttons.evaluateAll((all) => all.map((button) => (button as HTMLElement).offsetTop));
      expect(new Set(tops).size, language).toBe(1);

      await page.setViewportSize({ width: 390, height: 664 });
      await settled(page);
      const room = await examples.evaluate((row) => row.closest('[role="dialog"]')!.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom);
      expect(room, language).toBeGreaterThanOrEqual(0);
      // The edge cuts one of the examples, which says that their line scrolls sideways.
      const cut = await buttons.evaluateAll((all) => all.filter((button) => {
        const { left, right } = button.getBoundingClientRect();
        return left < 390 && right > 390;
      }).length);
      expect(cut, language).toBe(1);
      await buttons.nth(2).scrollIntoViewIfNeeded();
      await expect(buttons.nth(2)).toBeInViewport({ ratio: 0.99 });
    }
  });

  test('are all listed behind "See all", where a single diagram opens as a project', async ({ page }) => {
    await openFreshApp(page);
    await page.getByRole('button', { name: 'See all' }).click();
    await page.getByRole('button', { name: /^Class Diagram/ }).click();
    await page.getByRole('radio', { name: /NexaCRM/ }).click();
    await page.getByRole('button', { name: 'Load Template' }).click();

    await expect(projectHub(page)).toHaveCount(0);
    await expect(page.locator('.react-flow__node').first()).toBeVisible();
    expect(await openProjectName(page)).toBe('NexaCRM');
  });
});

test.describe('A ?template= link', () => {
  test('opens its example with no dialog, once', async ({ page }) => {
    let dialogs = 0;
    await page.exposeFunction('dialogSeen', () => { dialogs += 1; });
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('[role="dialog"]')) (window as any).dialogSeen();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/?template=library-full-stack');
    await expect(editorCanvas(page).getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(dialogs).toBe(0);
    expect(new URL(page.url()).search).toBe('');

    await page.reload();
    await expect(editorCanvas(page).getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(Object.keys(await storedProjects(page))).toEqual(['Library']);
  });

  test('shows the first screen and a message for an unknown id', async ({ page }) => {
    await page.goto('/?template=no-such-example');
    await expect(chooserHeading(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('That example does not exist.')).toBeVisible();
    expect(await storedProjects(page)).toEqual({});
  });

  test('says once that the browser storage is full, and nothing about a file', async ({ page }) => {
    await openFreshApp(page);
    await page.evaluate(() => {
      for (let size = 1 << 22; size >= 1; size >>= 1) {
        try { while (true) localStorage.setItem(`fill-${size}-${localStorage.length}`, 'x'.repeat(size)); } catch { /* full */ }
      }
    });
    await page.goto('/?template=library-full-stack');
    await expect(chooserHeading(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/^Browser storage is full/)).toHaveCount(1);
    await expect(page.getByText(/could not be read|Failed to load template/)).toHaveCount(0);
  });

  test('leaves the projects already here as they were', async ({ page }) => {
    await openFreshApp(page);
    await createBlankProject(page, 'My_Work');
    const mine = 'My_Work';
    const before = await storedProjects(page);

    await page.goto('/?template=library-full-stack');
    await expect(editorCanvas(page).getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await openProjectName(page)).toBe('Library');
    expect((await storedProjects(page))[mine]).toBe(before[mine]);

    await page.goto('/?template=no-such-example');
    await expect(page.getByText('That example does not exist.')).toBeVisible({ timeout: 30_000 });
    await expect(projectHub(page)).toHaveCount(0);
    expect((await storedProjects(page))[mine]).toBe(before[mine]);
  });
});
