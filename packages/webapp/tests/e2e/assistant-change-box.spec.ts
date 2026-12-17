import { test, expect, type Page } from '@playwright/test';
import { createBlankProject, openFreshApp } from './helpers/project';

/**
 * The "Changed by the assistant" box and the properties panel never lie over each other:
 * the box stood on top of the panel's fields. jsdom has no layout, so this is checked here.
 */
test.describe('What the assistant changed, next to the properties panel', () => {
  const box = (page: Page) => page.getByRole('region', { name: 'Changed by the assistant' });
  const panel = (page: Page) => page.locator('.besser-properties-panel__container');

  async function markNewClassesAndSelectOne(page: Page): Promise<void> {
    const palette = page.getByRole('complementary', { name: 'Element palette' });
    const nodes = page.locator('.react-flow__node');
    for (let count = 1; count <= 3; count++) {
      await palette.getByRole('button', { name: 'Class', exact: true }).first().click();
      await expect(nodes).toHaveCount(count);
    }
    await expect.poll(() => markStoredClasses(page)).toBe(3);
    await expect(box(page)).toBeVisible();
    await nodes.first().dblclick();
    await expect(panel(page)).toBeVisible();
  }

  test('the box makes room for the panel', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openFreshApp(page);
    await createBlankProject(page, 'ChangeBox_E2E');
    await markNewClassesAndSelectOne(page);

    const boxRect = (await box(page).boundingBox())!;
    const panelRect = (await panel(page).boundingBox())!;
    expect(boxRect.x + boxRect.width).toBeLessThanOrEqual(panelRect.x);

    await box(page).getByRole('button', { name: 'Clear marks' }).click();
    await expect(box(page)).toBeHidden();
  });

  test('no mark is drawn over the panel, on a phone either', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openFreshApp(page);
    await createBlankProject(page, 'ChangeMarks_E2E');
    await markNewClassesAndSelectOne(page);
    await page.setViewportSize({ width: 400, height: 800 });

    // What the canvas marks are clipped to ends at the panel.
    const clip = box(page).locator('xpath=ancestor::div[contains(@class, "overflow-hidden")][1]');
    await expect
      .poll(async () => {
        const area = (await clip.boundingBox())!;
        const panelRect = (await panel(page).boundingBox())!;
        return Math.round(area.x + area.width) <= Math.round(panelRect.x);
      })
      .toBe(true);
  });

  test('the box stands between the palette and the open assistant, its button within reach', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openFreshApp(page);
    await createBlankProject(page, 'ChangeBoxAssistant_E2E');
    await markNewClassesAndSelectOne(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.dispatchEvent(new Event('besser:toggle-agent-widget')));
    const assistant = page.locator('#assistant-widget-panel');
    await expect(assistant).toHaveAttribute('aria-hidden', 'false');

    await expect
      .poll(async () => {
        const boxRect = (await box(page).boundingBox())!;
        const assistantRect = (await assistant.boundingBox())!;
        const paletteRect = (await page.getByRole('complementary', { name: 'Element palette' }).boundingBox())!;
        return boxRect.x >= paletteRect.x + paletteRect.width && boxRect.x + boxRect.width <= assistantRect.x;
      })
      .toBe(true);
    await box(page).getByRole('button', { name: 'Clear marks' }).click();
    await expect(box(page)).toBeHidden();
  });
});

/** Marks every stored class as added by the assistant; returns how many. */
function markStoredClasses(page: Page): Promise<number> {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith('besser_project_'));
    const project = key && JSON.parse(localStorage.getItem(key)!);
    const diagram = project?.diagrams?.ClassDiagram?.[0];
    const added: string[] = (diagram?.model?.nodes ?? []).map((node: { id: string }) => node.id);
    if (added.length) {
      const marks = { [diagram.id]: [{ at: '', added, modified: [], deleted: [] }] };
      localStorage.setItem(`besser_agent_changes_${project.id}`, JSON.stringify(marks));
      window.dispatchEvent(new CustomEvent('besser:agent-changes', { detail: { projectId: project.id } }));
    }
    return added.length;
  });
}
