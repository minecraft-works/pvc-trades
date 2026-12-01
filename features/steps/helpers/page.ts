/**
 * Generic page helpers shared by step definitions.
 */
import type { Page } from '@playwright/test';

/**
 * Wait until the browser has rendered two more frames, so work the app
 * scheduled for the next animation frame (debounced searches, the follow
 * animation) has run and been drawn.
 * @param page
 */
export async function waitForAnimationFrames(page: Page): Promise<void> {
    await page.evaluate(() => new Promise<void>(resolve => {
        requestAnimationFrame(() => { requestAnimationFrame(() => { resolve(); }); });
    }));
}
