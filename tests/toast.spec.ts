/**
 * Toasts (src/rendering/toast.ts), shown through the `__showToast` test hook
 * until features use them: the live region, the action, the stack limit,
 * closing, and toasts over a modal dialog.
 */

import { expect, test } from './helpers/global-setup';
import { setupMockRoutes, VIEWPORT, waitForAppReady } from './helpers/layout-fixtures';

test.describe('Toasts', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('a toast appears in the live region and its action runs and closes it', async ({ page }) => {
        await page.evaluate(() => {
            globalThis.__showToast({
                message: 'A new version is available',
                action: { label: 'Reload', run: () => { document.body.dataset['toastAction'] = 'ran'; } },
                timeoutMs: 0,
            });
        });
        const toast = page.locator('#toast-region .toast');
        await expect(toast).toHaveText(/A new version is available/);
        await expect(page.locator('#toast-region')).toHaveAttribute('aria-live', 'polite');

        await toast.getByRole('button', { name: 'Reload' }).click();
        await expect(page.locator('body')).toHaveAttribute('data-toast-action', 'ran');
        await expect(toast).toHaveCount(0);
    });

    test('an alert toast is announced at once', async ({ page }) => {
        await page.evaluate(() => { globalThis.__showToast({ message: 'Price alert', tone: 'alert', timeoutMs: 0 }); });
        await expect(page.getByRole('alert')).toHaveText(/Price alert/);
    });

    test('at most three toasts stack; a fourth closes the oldest', async ({ page }) => {
        await page.evaluate(() => {
            for (const message of ['one', 'two', 'three', 'four']) {
                globalThis.__showToast({ message, timeoutMs: 0 });
            }
        });
        await expect(page.locator('#toast-region .toast-message')).toHaveText(['two', 'three', 'four']);
    });

    test('a toast closes after its timeout, on its close button and on Escape', async ({ page }) => {
        await page.evaluate(() => { globalThis.__showToast({ message: 'Short', timeoutMs: 200 }); });
        await expect(page.locator('#toast-region .toast')).toHaveCount(1);
        await expect(page.locator('#toast-region .toast')).toHaveCount(0);

        await page.evaluate(() => { globalThis.__showToast({ message: 'Closed by button', timeoutMs: 0 }); });
        await page.getByRole('button', { name: 'Dismiss' }).click();
        await expect(page.locator('#toast-region .toast')).toHaveCount(0);

        await page.evaluate(() => { globalThis.__showToast({ message: 'Closed by Escape', timeoutMs: 0 }); });
        await page.getByRole('button', { name: 'Dismiss' }).focus();
        await page.keyboard.press('Escape');
        await expect(page.locator('#toast-region .toast')).toHaveCount(0);
    });

    test('over a modal dialog the toast can be used, and Escape closes only the toast', async ({ page }) => {
        await page.locator('#open-cart').click();
        const dialog = page.locator('#cart-dialog');
        await expect(dialog).toBeVisible();

        await page.evaluate(() => {
            globalThis.__showToast({ message: 'Over the cart', action: { label: 'Undo', run: () => { document.body.dataset['toastAction'] = 'undo'; } }, timeoutMs: 0 });
        });
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(page.locator('body')).toHaveAttribute('data-toast-action', 'undo');

        await page.evaluate(() => { globalThis.__showToast({ message: 'Escape me', timeoutMs: 0 }); });
        await page.getByRole('button', { name: 'Dismiss' }).focus();
        await page.keyboard.press('Escape');
        await expect(page.locator('.toast')).toHaveCount(0);
        await expect(dialog).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await page.evaluate(() => { globalThis.__showToast({ message: 'After the cart', timeoutMs: 0 }); });
        await expect(page.locator('body > #toast-region .toast')).toHaveText(/After the cart/);
    });

    test('a dialog that opens over a toast takes it along, still usable, and gives it back when it closes', async ({ page }) => {
        await page.evaluate(() => {
            globalThis.__showToast({ message: 'Removed a line', action: { label: 'Undo', run: () => { document.body.dataset['toastAction'] = 'undo'; } }, timeoutMs: 0 });
        });
        await expect(page.locator('body > #toast-region .toast')).toHaveCount(1);

        await page.locator('#open-watchlist').click();
        await expect(page.locator('#favorites-dialog')).toBeVisible();
        await expect(page.locator('#favorites-dialog > #toast-region .toast')).toHaveCount(1);
        // Not under the backdrop: a click reaches it
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(page.locator('body')).toHaveAttribute('data-toast-action', 'undo');

        await page.evaluate(() => { globalThis.__showToast({ message: 'Still here', timeoutMs: 0 }); });
        await page.keyboard.press('Escape');
        await expect(page.locator('#favorites-dialog')).toBeHidden();
        await expect(page.locator('body > #toast-region .toast')).toHaveText(/Still here/);
    });
});
