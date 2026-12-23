/**
 * Toasts (src/rendering/toast.ts), shown through the `__showToast` test hook
 * until features use them: the live region, the action, the stack limit,
 * closing, and toasts over a modal dialog.
 */

import type { Page } from '@playwright/test';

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
        // The timeout runs on Playwright's clock: a 200 ms toast is seen before it closes, however busy the machine
        await page.clock.install();
        await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 500);
        await page.evaluate(() => { globalThis.__showToast({ message: 'Short', timeoutMs: 200 }); });
        await expect(page.locator('#toast-region .toast')).toHaveCount(1);
        await page.clock.runFor(200);
        await expect(page.locator('#toast-region .toast')).toHaveCount(0);
        await page.clock.resume();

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

/**
 * Whether the toast stands above the field menu's "Show N trades" bar
 * @param page - Page
 * @returns The toast's bottom and the bar's top
 */
async function toastAndBar(page: Page): Promise<{ toastBottom: number; barTop: number }> {
    const [toast, bar] = await Promise.all([page.locator('#toast-region .toast').last().boundingBox(), page.locator('.search-menu-done').boundingBox()]);
    return { toastBottom: (toast?.y ?? 0) + (toast?.height ?? 0), barTop: bar?.y ?? 0 };
}

test.describe('Toasts over the bars docked at the window\'s bottom', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

    test('a toast shows above the field menu\'s "Show N trades" bar, whether it came first or the menu did', async ({ page }) => {
        await setupMockRoutes(page);
        await page.goto('./');
        await waitForAppReady(page);
        await expect(page.locator('.trade-row').first()).toBeVisible();
        // The toast first, then the menu (and its bar, made as it first opens)
        await page.evaluate(() => { globalThis.__showToast({ message: 'Removed 1 item', action: { label: 'Undo', run: () => { /* nothing */ } }, timeoutMs: 0 }); });
        await page.locator('#searchWant').tap();
        await expect(page.locator('.search-menu-done')).toBeVisible();
        await expect.poll(async () => { const { toastBottom, barTop } = await toastAndBar(page); return toastBottom <= barTop; }).toBe(true);
        // The menu closed: the toast goes back down
        await page.locator('.search-menu-done').tap();
        await expect(page.locator('.search-menu-done')).toBeHidden();
        await expect.poll(() => page.locator('#toast-region .toast').evaluate(element => innerHeight - element.getBoundingClientRect().bottom)).toBeLessThan(30);
        // The menu first, then a toast
        await page.locator('#searchWant').tap();
        await expect(page.locator('.search-menu-done')).toBeVisible();
        await page.evaluate(() => { globalThis.__showToast({ message: 'Another one', timeoutMs: 0 }); });
        await expect.poll(async () => { const { toastBottom, barTop } = await toastAndBar(page); return toastBottom <= barTop; }).toBe(true);
    });
});

test.describe('Toasts over a sticky bar at the page\'s end', () => {
    test('a toast stands above a sticky bottom bar (as the Arrange bar) at rest a gutter above the window\'s bottom, and stuck to it', async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await expect(page.locator('.trade-row').first()).toBeVisible();
        // A bar as the Map Art page's Arrange bar: sticky at the bottom, the last part of a long page
        await page.evaluate(() => {
            const content = document.createElement('div');
            content.style.height = '2000px';
            document.body.append(content);
            const bar = document.createElement('footer');
            bar.dataset['bottomBar'] = '';
            bar.className = 'test-bottom-bar';
            Object.assign(bar.style, { position: 'sticky', bottom: '0', height: '60px', background: 'gray' });
            document.body.append(bar);
            globalThis.scrollTo(0, document.documentElement.scrollHeight);
        });
        await page.evaluate(() => { globalThis.__showToast({ message: 'Saved', timeoutMs: 0 }); });
        const above = (): Promise<boolean> => page.evaluate(() => {
            const toast = document.querySelector('#toast-region .toast')?.getBoundingClientRect();
            const bar = document.querySelector('.test-bottom-bar')?.getBoundingClientRect();
            return toast !== undefined && bar !== undefined && toast.bottom <= bar.top;
        });
        // At rest at the page's end, a gutter above the window's bottom
        await expect.poll(above).toBe(true);
        // Stuck to the window's bottom once the page scrolls up: a scroll changes no size
        await page.evaluate(() => { globalThis.scrollTo(0, 0); });
        await expect.poll(() => page.locator('.test-bottom-bar').evaluate(element => Math.round(innerHeight - element.getBoundingClientRect().bottom))).toBe(0);
        await expect.poll(above).toBe(true);
    });
});