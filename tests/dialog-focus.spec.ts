/**
 * Behaviour shared by all modal dialogs opened through openDialog():
 * initial focus inside the dialog, focus back to the opener on close, and
 * closing on a backdrop click.
 */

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
