/**
 * The search field's list renderer (menu-list.ts) is its own chunk: until it
 * is in, the menu stays closed and the keys act as for a closed menu; the
 * menu opens once it arrives, and a failed load is told in a toast. The
 * same goes for the pills of a scope from the URL.
 */

import type { Page, Route } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const WANT = '#searchWant';
const WANT_MENU = '#searchWant-suggestions';

/**
 * The list renderer's chunk: `src/quick-search/menu-list.ts` on the dev
 * server, `assets/menu-list-<hash>.js` in a build
 */
const MENU_LIST_CHUNK = /\/menu-list(?:\.ts|-[\w-]+\.js)(?:\?|$)/;

/** The pill row's chunk, on the dev server and in a build */
const SCOPE_PILLS_CHUNK = /\/scope-pills(?:\.ts|-[\w-]+\.js)(?:\?|$)/;

/** The menus' own chunk (autocomplete.ts with its view and keys), on the dev server and in a build */
const AUTOCOMPLETE_CHUNK = /\/autocomplete(?:\.ts|-[\w-]+\.js)(?:\?|$)/;

const SHOP_DATA = {
    data: [{
        shopName: 'Farm',
        shopOwner: 'Ann',
        location: '100.0, 64.0, 200.0',
        world: 'world',
        recipes: [
            { resultItem: { type: 'COOKED_BEEF', name: '', amount: 8 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 5 },
            { resultItem: { type: 'BREAD', name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 5 },
        ],
    }],
};

/**
 * Hold a chunk until released
 * @param page - Page
 * @param chunk - URL pattern of the chunk
 * @returns Lets the chunk through
 */
async function holdChunk(page: Page, chunk: RegExp): Promise<() => Promise<void>> {
    const held: Route[] = [];
    let holding = true;
    await page.route(chunk, async (route) => {
        if (holding) {
            held.push(route);
            return;
        }
        await route.continue();
    });
    return async () => {
        holding = false;
        for (const route of held) { await route.continue(); }
    };
}

/**
 * Hold the list renderer's chunk until released
 * @param page - Page
 * @returns Lets the chunk through
 */
function holdMenuList(page: Page): Promise<() => Promise<void>> {
    return holdChunk(page, MENU_LIST_CHUNK);
}

test.describe('Search menu before its code is in', () => {
    test('keys act as for a closed menu, and the menu opens once the code arrives', async ({ page }) => {
        const release = await holdMenuList(page);
        await mockShopData(page, SHOP_DATA);
        await openApp(page);

        await page.locator(WANT).click();
        await expect(page.locator(WANT_MENU)).toBeHidden();
        await expect(page.locator(WANT)).toHaveAttribute('aria-expanded', 'false');

        // Down goes to the results, not into an unseen list
        await page.keyboard.press('ArrowDown');
        await expect(page.locator('.trade-row').first()).toBeFocused();

        // Enter picks no unseen row: no filter or category is set
        await page.locator(WANT).click();
        await page.keyboard.press('Enter');
        await expect(page.locator('#scope-pills')).toBeHidden();
        expect(new URL(page.url()).search).toBe('');
        await expect(page.locator('.trade-row')).toHaveCount(2);

        // The first Escape clears the field
        await page.locator(WANT).fill('beef');
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT)).toHaveValue('');

        await page.locator(WANT).click();
        await release();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await expect(page.locator(WANT)).toHaveAttribute('aria-expanded', 'true');
    });

    test('a menu whose code fails to load is reported', async ({ page }) => {
        await page.route(MENU_LIST_CHUNK, route => route.abort('internetdisconnected'));
        await mockShopData(page, SHOP_DATA);
        await openApp(page);

        await page.locator(WANT).click();
        await expect(page.locator('#toast-region')).toContainText("Couldn't load the search menu");
        await expect(page.locator(WANT_MENU)).toBeHidden();

        // Typing still searches, and Escape still clears the field
        await page.locator(WANT).fill('bread');
        await expect(page.locator('.trade-row')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT)).toHaveValue('');
    });

    test('pills whose code fails to load for a scope in the address are reported', async ({ page }) => {
        await page.route(SCOPE_PILLS_CHUNK, route => route.abort('internetdisconnected'));
        await mockShopData(page, SHOP_DATA);
        await openApp(page, '?lens=food');

        await expect(page.locator('#toast-region')).toContainText("Couldn't load the search filters");
    });
});

test.describe('Search menus before their own code is in', () => {
    test('typing searches, and the suggestions open once the code arrives', async ({ page }) => {
        const release = await holdChunk(page, AUTOCOMPLETE_CHUNK);
        await mockShopData(page, SHOP_DATA);
        await openApp(page);

        await page.locator(WANT).click();
        await page.locator(WANT).fill('beef');
        await expect(page.locator('.trade-row')).toHaveCount(1);
        await expect(page.locator(WANT_MENU)).toHaveCount(0);

        await release();
        await expect(page.locator(WANT_MENU)).toBeVisible();
        await expect(page.locator(WANT)).toHaveAttribute('aria-expanded', 'true');
    });

    test('a fresh Backspace in the empty field still removes its last pill', async ({ page }) => {
        await holdChunk(page, AUTOCOMPLETE_CHUNK);
        await mockShopData(page, SHOP_DATA);
        await openApp(page, '?lens=food');
        await expect(page.locator('#scope-pills')).toBeVisible();

        await page.locator(WANT).focus();
        await page.keyboard.press('Backspace');
        await expect(page.locator('#scope-pills')).toBeHidden();
        await expect.poll(() => new URL(page.url()).searchParams.has('lens')).toBe(false);
    });

    test('menus whose code fails to load are reported', async ({ page }) => {
        await page.route(AUTOCOMPLETE_CHUNK, route => route.abort('internetdisconnected'));
        await mockShopData(page, SHOP_DATA);
        await openApp(page);

        await page.locator(WANT).click();
        await expect(page.locator('#toast-region')).toContainText("Couldn't load the search menu");

        // Typing still searches, and Escape still clears the field
        await page.locator(WANT).fill('bread');
        await expect(page.locator('.trade-row')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(page.locator(WANT)).toHaveValue('');
    });
});
