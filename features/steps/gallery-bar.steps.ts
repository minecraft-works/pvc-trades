/**
 * Step definitions for a gallery view's bar on a phone: its short filter
 * labels, and how it scrolls away and comes back (rendering/gallery-bar-view.ts)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Then, When } from './fixtures';

/**
 * Where the bar of the gallery that shows is on the screen
 * @param page - Page
 * @returns Its top and height, in pixels
 */
async function barBox(page: Page): Promise<{ readonly y: number; readonly height: number }> {
    const box = await bar(page).boundingBox();
    return { y: box?.y ?? 0, height: box?.height ?? 0 };
}

/**
 * The bar of the gallery that shows
 * @param page - Page
 * @returns Locator
 */
function bar(page: Page): Locator {
    return page.locator('.gallery-bar').filter({ visible: true });
}

Then('the gallery\'s filter reads {string} and {string}', async ({ page }, first: string, second: string) => {
    const segments = bar(page).locator('[aria-label="Show"] .dialog-segment');
    await expect(segments.nth(0)).toHaveText(new RegExp(`^${first}\\s*\\d*$`, 'u'), { useInnerText: true });
    await expect(segments.nth(1)).toHaveText(new RegExp(`^${second}\\s*\\d*$`, 'u'), { useInnerText: true });
});

When('I scroll down the page', async ({ page }) => {
    await expect(page.locator('.map-art-photo-open').first()).toBeVisible();
    await page.evaluate(() => { globalThis.scrollBy(0, 1500); });
});

When('I scroll up a little', async ({ page }) => {
    await page.evaluate(() => { globalThis.scrollBy(0, -40); });
});

Then('the gallery\'s bar is tucked away above the window', async ({ page }) => {
    await expect.poll(async () => {
        const box = await barBox(page);
        return box.y;
    }).toBeLessThan(-10);
});

Then('the gallery\'s bar shows at the window\'s top, the group titles under it', async ({ page }) => {
    await expect.poll(async () => {
        const box = await barBox(page);
        return Math.round(box.y);
    }).toBe(0);
    const { height } = await barBox(page);
    const top = await page.locator('.view-divider').first().evaluate(element => Number.parseFloat(getComputedStyle(element).top));
    expect(Math.abs(top - height)).toBeLessThanOrEqual(1);
});