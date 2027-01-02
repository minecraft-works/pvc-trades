/**
 * Step definitions of the touch, keyboard and error scenarios of the
 * watchlist, its price drop alerts and the flip alert (Definition of done,
 * AGENTS.md)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { expectAtLeastTall, tabTo } from './helpers/dod-cart';
import { DELETE_BTN_SELECTOR, EDIT_BTN_SELECTOR, FAVORITE_STAR_SELECTOR, FAVORITES_DIALOG_SELECTOR, OPEN_WATCHLIST_SELECTOR } from './helpers/favorites';
import { waitForAnimationFrames } from './helpers/page';

const ALERT_TOAST = '.toast.toast-alert';
const FLIP_BELL = '#flips-dialog .dialog-header button.flips-alert-toggle';
const OPPORTUNITIES_BUTTON = 'Opportunities: bargains and flips';

/**
 * A watched item's row in the watchlist
 * @param page - Page
 * @param name - The item, as the watchlist keeps it (lower case)
 * @returns Its row
 */
const watchlistRow = (page: Page, name: string): Locator => page.locator(`.favorites-item[data-item="${name.toLowerCase()}"]`);

const alertToggle = (page: Page, name: string): Locator => page.getByRole('button', { name: `Price drop alert for ${name}` });

// ============================================================================
// The watchlist
// ============================================================================

When('I tap the star on a {string} trade row', async ({ page }, name: string) => {
    const star = page.locator(`${FAVORITE_STAR_SELECTOR}[data-item="${name}" i]`).first();
    await expect(star).not.toHaveClass(/active/u);
    await star.tap();
});

When('I tap the watchlist button', async ({ page }) => {
    await page.locator(OPEN_WATCHLIST_SELECTOR).tap();
    await expect(page.locator(FAVORITES_DIALOG_SELECTOR)).toBeVisible();
});

Then('the watchlist buttons of {string} should be at least {int} pixels tall', async ({ page }, name: string, pixels: number) => {
    const row = watchlistRow(page, name);
    await expectAtLeastTall([row.locator(DELETE_BTN_SELECTOR), row.locator('.alert-favorite'), row.locator(EDIT_BTN_SELECTOR)], pixels);
});

When('I tap Stop watching {string}', async ({ page }, name: string) => {
    await watchlistRow(page, name).locator(DELETE_BTN_SELECTOR).tap();
    await expect(watchlistRow(page, name)).toHaveCount(0);
});

// ============================================================================
// Price drop alerts
// ============================================================================

When('I tap {string} on the price alert', async ({ page }, label: string) => {
    await page.locator(ALERT_TOAST).getByRole('button', { name: label }).tap();
});

Then('the price drop alert of {string} should be at least {int} pixels tall', async ({ page }, name: string, pixels: number) => {
    await expectAtLeastTall([alertToggle(page, name)], pixels);
});

When('I tap the price drop alert of {string}', async ({ page }, name: string) => {
    await alertToggle(page, name).tap();
});

When('I open the watchlist with the keyboard', async ({ page }) => {
    await page.locator(OPEN_WATCHLIST_SELECTOR).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(FAVORITES_DIALOG_SELECTOR)).toBeVisible();
});

When('I press Tab until the price drop alert of {string} has the focus', async ({ page }, name: string) => {
    await tabTo(page, alertToggle(page, name));
});

Then('the price drop alert of {string} has the focus', async ({ page }, name: string) => {
    await expect(alertToggle(page, name)).toBeFocused();
});

When('I press Tab until the watchlist\'s {string} has the focus', async ({ page }, label: string) => {
    await tabTo(page, page.locator(FAVORITES_DIALOG_SELECTOR).getByRole('button', { name: label, exact: true }));
});

Then('the watchlist\'s {string} has the focus', async ({ page }, label: string) => {
    await expect(page.locator(FAVORITES_DIALOG_SELECTOR).getByRole('button', { name: label, exact: true })).toBeFocused();
});

// ============================================================================
// The flip alert
// ============================================================================

/** What the stubbed Notification API recorded */
interface NotificationLog {
    requests: number;
    shown: string[];
}

Given('the browser blocks notifications', async ({ page }) => {
    await page.addInitScript(() => {
        const log: NotificationLog = { requests: 0, shown: [] };
        class BlockedNotification {
            static readonly permission: NotificationPermission = 'denied';
            static requestPermission(): Promise<NotificationPermission> {
                log.requests++;
                return Promise.resolve('denied');
            }
            constructor(title: string) { log.shown.push(title); }
            addEventListener(): void { /* clicks are not simulated */ }
            close(): void { /* nothing to close */ }
        }
        Object.defineProperties(globalThis, {
            Notification: { value: BlockedNotification, configurable: true, writable: true },
            __blockedNotifications: { value: log, configurable: true },
        });
    });
});

Then('no system notification was shown', async ({ page }) => {
    await waitForAnimationFrames(page);
    const shown = await page.evaluate(() => (globalThis as unknown as { __blockedNotifications: NotificationLog }).__blockedNotifications.shown);
    expect(shown).toEqual([]);
});

const flipChecks = async (page: Page): Promise<number> => (await page.evaluate(() => globalThis.__flipAlertChecks)) ?? 0;

When('I press Tab until the flip alert bell has the focus', async ({ page }) => {
    await tabTo(page, page.locator(FLIP_BELL));
});

Then('the flip alert bell has the focus', async ({ page }) => {
    await expect(page.locator(FLIP_BELL)).toBeFocused();
});

Then('the Opportunities button has the focus', async ({ page }) => {
    await expect(page.locator('#flips-dialog')).toBeHidden();
    await expect(page.getByRole('button', { name: OPPORTUNITIES_BUTTON })).toBeFocused();
});

Then('the flip alert bell is at least {int} pixels tall', async ({ page }, pixels: number) => {
    await expectAtLeastTall([page.locator(FLIP_BELL)], pixels);
});

When('I tap the flip alert bell', async ({ page }) => {
    const bell = page.locator(FLIP_BELL);
    const pressed = await bell.getAttribute('aria-pressed');
    await bell.tap();
    await expect(bell).not.toHaveAttribute('aria-pressed', pressed ?? '');
    // Turning it on records the best flips
    if (pressed === 'false') { await expect.poll(() => flipChecks(page), { message: 'flip alert checked' }).toBeGreaterThan(0); }
});

When('I tap the Opportunities dialog\'s close button', async ({ page }) => {
    await page.locator('#flips-dialog .dialog-header .dialog-close').tap();
    await expect(page.locator('#flips-dialog')).toBeHidden();
});

When('I tap {string} on the flip alert', async ({ page }, label: string) => {
    await page.locator(ALERT_TOAST).getByRole('button', { name: label }).tap();
});
