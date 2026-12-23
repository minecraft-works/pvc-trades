/**
 * Behaviour shared by all modal dialogs opened through openDialog():
 * initial focus inside the dialog, focus back to the opener on close, and
 * closing on a backdrop click.
 */

import type { Locator, Page, Route } from '@playwright/test';

import { SYNC_ROUTE_PATTERN, SYNC_URL } from './helpers/endpoints';
import { expect, test } from './helpers/global-setup';
import { setupMockRoutes, VIEWPORT, waitForAppReady } from './helpers/layout-fixtures';
import { mockConfigRoute } from './helpers/test-config';

/** Two trades whose result has details (enchantments), so their rows have an info icon */
const ENCHANTED_SHOP_DATA = {
    data: [{
        shopName: 'Smithy',
        shopOwner: 'Smith',
        location: '100.0, 64.0, 200.0',
        world: 'world',
        recipes: [
            {
                resultItem: { type: 'DIAMOND_SWORD', name: 'Diamond Sword', amount: 1, enchant: { 'minecraft:sharpness': 5 } },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 20 },
                stock: 3
            },
            {
                resultItem: { type: 'IRON_SWORD', name: 'Iron Sword', amount: 1, enchant: { 'minecraft:sharpness': 2 } },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 5 },
                stock: 3
            }
        ]
    }]
};

test.describe('Dialog focus and backdrop', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('the cart dialog focuses its content and gives the focus back to its button on Escape', async ({ page }) => {
        const button = page.locator('#open-cart');
        const dialog = page.locator('#cart-dialog');
        await button.focus();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeVisible();
        // The scrolling content, not the ✕ or Share button, so no control lights up on opening
        await expect(dialog.locator('.dialog-body')).toBeFocused();

        await page.keyboard.press('Escape');
        await expect(dialog).not.toBeVisible();
        await expect(button).toBeFocused();
    });

    test('the watchlist closes on a backdrop click and gives the focus back to its button', async ({ page }) => {
        const button = page.locator('#open-watchlist');
        const dialog = page.locator('#favorites-dialog');
        await button.focus();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeVisible();

        await page.mouse.click(5, 5);
        await expect(dialog).not.toBeVisible();
        await expect(button).toBeFocused();
    });

    for (const [opener, selector] of [['#open-rates', '#rates-dialog'], ['#open-flips', '#flips-dialog']] as const) {
        test(`the ${selector} dialog focuses its content and gives the focus back to its own button`, async ({ page }) => {
            const button = page.locator(opener);
            const dialog = page.locator(selector);
            await button.focus();
            await page.keyboard.press('Enter');
            await expect(dialog).toBeVisible();
            // The panel shown: Opportunities has two more, hidden (Round trips, Chains)
            await expect(dialog.locator('.dialog-body:not([hidden])')).toBeFocused();

            await page.keyboard.press('Escape');
            await expect(dialog).not.toBeVisible();
            await expect(button).toBeFocused();
        });
    }
});

test.describe('Focus given back', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('no button that gets its focus back draws a ring, whichever layer draws its own', async ({ page }) => {
        // Keyboard use first, so a focus moved by code counts as :focus-visible
        await page.locator('#searchWant').press('Tab');
        const rings = await page.evaluate(() => [...document.querySelectorAll('button')]
            .filter(button => button.checkVisibility() && !button.disabled)
            .map((button) => {
                button.focus();
                const ring = getComputedStyle(button).outlineStyle;
                button.classList.add('focus-restored');
                const restored = getComputedStyle(button).outlineStyle;
                button.classList.remove('focus-restored');
                return { button: button.id || button.className, ring, restored };
            }));
        // Sanity: buttons in the layout layer (the view tabs) draw their own ring
        expect(rings.find(each => each.button === 'view-tab-trades')?.ring).toBe('solid');
        expect(rings.filter(each => each.restored !== 'none')).toEqual([]);
    });

    test('a dialog closed with Escape and a view Back returns to give the focus back without a ring', async ({ page }) => {
        await page.locator('#open-help').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#help-dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#open-help')).toBeFocused();
        await expect(page.locator('#open-help')).toHaveCSS('outline-style', 'none');

        await expect(page.locator('#view-tab-collectables')).toBeEnabled();
        await page.locator('#view-tab-collectables').focus();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(/#collectables$/u);
        await page.goBack();
        await expect(page).not.toHaveURL(/#collectables$/u);
        await expect(page.locator('#view-tab-collectables')).toBeFocused();
        await expect(page.locator('#view-tab-collectables')).toHaveCSS('outline-style', 'none');
    });
});

test.describe('Dialog focus after the rows re-render', () => {
    test.beforeEach(async ({ page }) => {
        await mockConfigRoute(page);
        await page.route('**/data.json', route => route.fulfill({ json: ENCHANTED_SHOP_DATA }));
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('closing focuses the same trade\'s row when the opener\'s row was replaced', async ({ page }) => {
        const row = page.locator('#results .trade-row').filter({ has: page.locator('.info-icon') }).first();
        const tradeKey = await row.getAttribute('data-trade-key') ?? '';
        expect(tradeKey).not.toBe('');
        const dialog = page.locator('#trade-details-dialog');
        await row.locator('.info-icon').first().click();
        await expect(dialog).toBeVisible();

        // The virtual list replaces row elements when it re-renders
        await page.evaluate((key) => {
            const original = [...document.querySelectorAll<HTMLElement>('#results .trade-row')].find(element => element.dataset['tradeKey'] === key);
            original?.replaceWith(original.cloneNode(true));
        }, tradeKey);
        await page.keyboard.press('Escape');
        await expect(dialog).not.toBeVisible();
        await expect.poll(() => page.evaluate(() =>
            document.activeElement instanceof HTMLElement ? document.activeElement.dataset['tradeKey'] : undefined)).toBe(tradeKey);
    });
});

/**
 * Add the first three trades to the cart and open it with the keyboard
 * @param page - Page
 * @returns The cart's lines
 */
async function openCartWithThreeLines(page: Page): Promise<Locator> {
    for (const index of [0, 1, 2]) {
        await page.locator('#results .trade-row').nth(index).locator('.add-to-cart-btn').click();
    }
    await page.locator('#open-cart').focus();
    await page.keyboard.press('Enter');
    const lines = page.locator('#cart-items .cart-item');
    await expect(lines).toHaveCount(3);
    return lines;
}

test.describe('Dialog focus when an action redraws the dialog\'s rows', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await expect(page.locator('#results .trade-row')).toHaveCount(6);
    });

    test('the cart\'s stepper keeps the focus while the lines redraw', async ({ page }) => {
        const lines = await openCartWithThreeLines(page);
        await lines.nth(1).locator('.qty-plus').focus();
        await page.keyboard.press('Enter');
        await expect(lines.nth(1).locator('.qty-display')).toHaveText('2');
        await expect(lines.nth(1).locator('.qty-plus')).toBeFocused();

        // Down to 0 the − is disabled: the focus moves on to the line's +
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await expect(lines.nth(1).locator('.qty-display')).toHaveText('0');
        await expect(lines.nth(1).locator('.qty-plus')).toBeFocused();
    });

    test('removing a cart line gives the focus to the line that takes its place, the last one to the line above', async ({ page }) => {
        const lines = await openCartWithThreeLines(page);
        const second = await lines.nth(1).locator('.remove-btn').getAttribute('aria-label');
        await lines.nth(0).locator('.remove-btn').focus();
        await page.keyboard.press('Enter');
        await expect(lines).toHaveCount(2);
        await expect(page.locator('#cart-items .remove-btn').first()).toBeFocused();
        await expect(page.locator('#cart-items .remove-btn').first()).toHaveAttribute('aria-label', second ?? '');

        await lines.nth(1).locator('.remove-btn').focus();
        await page.keyboard.press('Enter');
        await expect(lines).toHaveCount(1);
        await expect(lines.nth(0).locator('.remove-btn')).toBeFocused();

        // The last line: the cart's content keeps the focus, inside the dialog
        await page.keyboard.press('Enter');
        await expect(page.locator('#cart-items .cart-empty')).toBeVisible();
        await expect(page.locator('#cart-dialog .dialog-body')).toBeFocused();
    });

    test('unwatching an item gives the focus to the next watched item\'s star', async ({ page }) => {
        for (const index of [0, 1]) {
            await page.locator('#results .trade-row').nth(index).locator('.favorite-star').click();
        }
        await page.locator('#open-watchlist').focus();
        await page.keyboard.press('Enter');
        const stars = page.locator('#favorites-list .remove-favorite');
        await expect(stars).toHaveCount(2);
        const next = await stars.nth(1).getAttribute('aria-label');
        await stars.nth(0).focus();
        await page.keyboard.press('Enter');
        await expect(stars).toHaveCount(1);
        await expect(stars.nth(0)).toBeFocused();
        await expect(stars.nth(0)).toHaveAttribute('aria-label', next ?? '');
    });
});

test.describe('Dialog focus while a request holds every button', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await mockConfigRoute(page, { syncUrl: SYNC_URL });
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('a footer whose every button waits keeps the focus in the dialog, on what it opened with', async ({ page }) => {
        const held: Route[] = [];
        await page.route(SYNC_ROUTE_PATTERN, (route) => { held.push(route); });
        const dialog = page.locator('#sync-dialog');
        await expect(page.locator('#open-sync')).toBeEnabled();
        await page.locator('#open-sync').focus();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeVisible();

        // The footer's only button, disabled while the account is made: nothing in the footer can have the focus
        await page.locator('#sync-turn-on').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#sync-turn-on')).toBeDisabled();
        await expect(page.locator('#sync-content')).toBeFocused();

        await expect.poll(() => held.length).toBe(1);
        await held[0]?.abort('internetdisconnected');
        await expect(dialog.locator('.sync-error')).toBeVisible();
        await expect(page.locator('#sync-content')).toBeFocused();
    });
});

/**
 * The trade details chunk: `src/dialogs/trade-details.ts` on the dev server,
 * `assets/trade-details-<hash>.js` in a build (not `trade-details-loader.ts`,
 * which the app needs to start)
 */
const TRADE_DETAILS_CHUNK = /\/trade-details(?:\.ts|-[\w-]+\.js)(?:\?|$)/;

test.describe('Trade details that fail to load', () => {
    test.beforeEach(async ({ page }) => {
        // Before the first load, so the prefetch after the data load fails as well
        await page.route(TRADE_DETAILS_CHUNK, route => route.abort('internetdisconnected'));
        await mockConfigRoute(page);
        await page.route('**/data.json', route => route.fulfill({ json: ENCHANTED_SHOP_DATA }));
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
    });

    test('a trade details chunk that fails to load is reported', async ({ page }) => {
        const message = "Couldn't load the item details";
        await page.locator('#results .trade-row .info-icon').first().click();
        await expect(page.locator('#data-freshness')).toContainText(message);
        await expect(page.getByRole('alert').filter({ hasText: message })).toBeAttached();
        await expect(page.locator('#trade-details-dialog')).not.toBeVisible();
    });
});
