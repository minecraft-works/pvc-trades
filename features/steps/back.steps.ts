/**
 * Step definitions for Back (back.feature): what the other features' steps
 * don't say yet
 */
import { expect } from '@playwright/test';

import { Then, When } from './fixtures';

When('I list the trades of the shop on the map', async ({ page }) => {
    const pin = page.locator('#map-container .leaflet-pin-marker');
    const box = await pin.boundingBox();
    if (!box) { throw new Error('Selected shop pin has no bounding box'); }
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await page.locator('.context-menu .map-shop-trades-btn').click();
});

Then('a shop filter is on', async ({ page }) => {
    await expect(page.locator('#scope-pills [data-pill="shop"]')).toBeVisible();
});

Then('the Collectables view shows', async ({ page }) => {
    await expect(page.locator('#collectables-page')).toBeVisible();
    await expect(page.locator('#view-tab-collectables')).toHaveAttribute('aria-selected', 'true');
});

When('I scroll the page halfway down in a short window', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 320 });
    // What the view lists is in: trade rows, photos or collectables
    await expect(page.locator('.trade-row:visible, .map-art-photo:visible, .collectable:visible').first()).toBeVisible();
    await page.evaluate(() => {
        globalThis.scrollTo(0, Math.round((document.documentElement.scrollHeight - globalThis.innerHeight) / 2));
        Object.assign(globalThis, { __leftAt: globalThis.scrollY });
    });
    expect(await page.evaluate(() => globalThis.scrollY)).toBeGreaterThan(0);
});

When('I open the map of the trade row in the middle of the window', async ({ page }) => {
    // The row's own click, where the page is (a pointer click would scroll it into view first)
    await page.evaluate(() => {
        const row = document.elementFromPoint(globalThis.innerWidth / 2, globalThis.innerHeight * 0.75)?.closest<HTMLElement>('.trade-row');
        if (!row) { throw new Error('No trade row in the middle of the window'); }
        row.click();
    });
    await expect(page.locator('#map-dialog[open]')).toBeVisible();
    expect(await page.locator('#map-dialog').evaluate(element => element.matches(':modal'))).toBe(false);
});

When('I show the trades of {string} from its {word}, where the page is', async ({ page }, name: string, kind: string) => {
    const selector = kind === 'photo' ? `.map-art-photo-trades[aria-label$="of ${name}"]` : `.collectable-trades-button[aria-label$="of ${name}"]`;
    await page.evaluate((button) => { document.querySelector<HTMLElement>(button)?.click(); }, selector);
    await expect(page.locator('#table-container')).toBeVisible();
});

Then('the page is back where I left it', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => Math.abs(globalThis.scrollY - (globalThis as unknown as { __leftAt: number }).__leftAt))).toBeLessThanOrEqual(1);
});

Then('the search shows the trades of the picture {string}', async ({ page }, name: string) => {
    await expect(page.locator('#scope-pills [data-pill="picture"]')).toContainText(name);
    await expect(page).toHaveURL(/[?&]art=/u);
});

Then('the search shows no picture', async ({ page }) => {
    await expect(page.locator('#scope-pills [data-pill="picture"]')).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]art=/u);
});

When('the browser cancels the open modal dialog', async ({ page }) => {
    await page.evaluate(() => {
        const dialog = document.querySelector<HTMLDialogElement>('dialog[open]:modal');
        if (!dialog) { throw new Error('No open modal dialog'); }
        // Chrome's CloseWatcher on Android Back (and Escape outside keydown): dispatches `cancel` and closes if not prevented
        const event = new Event('cancel', { cancelable: true });
        if (dialog.dispatchEvent(event)) { dialog.close(); }
    });
});

When('I press Escape with focus on the page body', async ({ page }) => {
    await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) { document.activeElement.blur(); }
    });
    await page.keyboard.press('Escape');
});
