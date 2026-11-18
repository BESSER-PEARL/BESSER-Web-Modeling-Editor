import { expect, type Page } from '@playwright/test';

/**
 * Open the floating assistant and send `text` from its composer.
 *
 * The panel mounts while its socket is still connecting and re-renders when it connects; text
 * typed in between can be lost. So: wait for "Connected", type, press Enter, and make sure the
 * message shows in the conversation.
 * The widget and the drawer each mount a composer: only the toggled widget's is visible.
 */
export async function sendAssistantPrompt(page: Page, text: string): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('besser:toggle-agent-widget')));
  const composer = page.locator('textarea[aria-label="Write your prompt here"]:visible').first();
  await expect(composer).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Connected', { exact: true }).locator('visible=true').first()).toBeVisible({
    timeout: 15_000,
  });
  const sent = page.getByText(text, { exact: true }).first();
  // The panel can still swap its composer for a new one right after it connects: text typed into
  // the old one is gone, and Enter in the new, empty one sends nothing. Nothing was sent then, so
  // type and send again until the message shows in the conversation.
  await expect(async () => {
    if (await sent.isVisible()) return;
    const box = page.locator('textarea[aria-label="Write your prompt here"]:visible').first();
    await box.fill(text);
    // Enter on this composer (a second, off-viewport send button sits in the collapsed drawer).
    await box.press('Enter');
    await expect(sent).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 20_000 });
}
