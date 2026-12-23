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

test.describe('Examples on the first screen', () => {
  for (const { width, height } of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    for (const theme of ['light', 'dark']) {
      test(`open with one click at ${width} px, ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript((value) => localStorage.setItem('besser_userThemePreference', value), theme);
        await page.goto('/');

        const example = page.getByRole('button', { name: 'Library app' });
        await expect(example).toBeInViewport({ ratio: 1, timeout: 30_000 });
        await example.click();

        await expect(projectHub(page)).toBeHidden({ timeout: 30_000 });
        await expect(editorCanvas(page).getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
        expect(Object.keys(await storedProjects(page))).toEqual(['Library (Full Stack)']);
      });
    }
  }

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
    expect(Object.keys(await storedProjects(page))).toEqual(['Library (Full Stack)']);
  });

  test('shows the first screen and a message for an unknown id', async ({ page }) => {
    await page.goto('/?template=no-such-example');
    await expect(chooserHeading(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('That example does not exist.')).toBeVisible();
    expect(await storedProjects(page)).toEqual({});
  });

  test('leaves the projects already here as they were', async ({ page }) => {
    await openFreshApp(page);
    await createBlankProject(page, 'My_Work');
    const mine = 'My_Work';
    const before = await storedProjects(page);

    await page.goto('/?template=library-full-stack');
    await expect(editorCanvas(page).getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await openProjectName(page)).toBe('Library (Full Stack)');
    expect((await storedProjects(page))[mine]).toBe(before[mine]);

    await page.goto('/?template=no-such-example');
    await expect(page.getByText('That example does not exist.')).toBeVisible({ timeout: 30_000 });
    await expect(projectHub(page)).toHaveCount(0);
    expect((await storedProjects(page))[mine]).toBe(before[mine]);
  });
});
