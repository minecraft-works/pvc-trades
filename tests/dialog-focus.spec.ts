/**
 * Behaviour shared by all modal dialogs opened through openDialog():
 * initial focus inside the dialog, focus back to the opener on close, and
 * closing on a backdrop click.
 */

import { expect, test } from './helpers/global-setup';
import { BASE_URL, setupMockRoutes, VIEWPORT, waitForAppReady } from './helpers/layout-fixtures';

test.describe('Dialog focus and backdrop', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto(BASE_URL);
        await waitForAppReady(page);
    });

    test('the cart dialog takes the focus and gives it back to its button on Escape', async ({ page }) => {
        const button = page.locator('#open-cart');
        const dialog = page.locator('#cart-dialog');
        await button.focus();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeVisible();
        await expect.poll(() => dialog.evaluate(element =>
            element !== document.activeElement && element.contains(document.activeElement))).toBe(true);

        await page.keyboard.press('Escape');
        await expect(dialog).not.toBeVisible();
        await expect(button).toBeFocused();
    });

    test('the watchlist closes on a backdrop click and gives the focus back', async ({ page }) => {
        const searchField = page.locator('#searchWant');
        const dialog = page.locator('#favorites-dialog');
        await searchField.focus();
        await page.locator('#add-to-watchlist').click();
        await expect(dialog).toBeVisible();

        await page.mouse.click(5, 5);
        await expect(dialog).not.toBeVisible();
        await expect(searchField).toBeFocused();
    });
});
