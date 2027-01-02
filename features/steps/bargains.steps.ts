/**
 * Step definitions for the bargains (Bargains tab of the Opportunities dialog, ADR-059)
 */
import { expect, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { fullChestStock } from './helpers/full-chest';

const SELECTOR_BARGAIN_CARD = '#bargains-body .bargain-card';

function shop(shopName: string, shopOwner: string, x: number, gives: readonly [number, string], takes: readonly [number, string], stock = 3 * gives[0]): object {
    return {
        shopName,
        shopOwner,
        location: `${String(x)}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{ stock, resultItem: { type: gives[1], name: '', amount: gives[0] }, item1: { type: takes[1], name: '', amount: takes[0] } }],
    };
}

/** Three shops price diamonds at about 30 emeralds, so an elytra at 20 diamonds is worth well over 2 diamonds */
const DIAMOND_SHOPS = [
    shop('Diamond Shop', 'Dee', 900, [1, 'DIAMOND'], [30, 'EMERALD']),
    shop('Gem Store', 'Ivy', 1800, [1, 'DIAMOND'], [28, 'EMERALD']),
    shop('Jeweller', 'Kim', 2400, [1, 'DIAMOND'], [32, 'EMERALD']),
];

/**
 * Elytras at what Ben, Cy and Gus ask (20, 20 and 25 diamonds), and at Ann's Sky Shop
 * @param annAsks - Ann's price in diamonds
 * @param annStock - Ann's stock
 * @returns The four shops
 */
function elytraShops(annAsks: number, annStock = 3): readonly object[] {
    return [
        shop('Sky Shop', 'Ann', 0, [1, 'ELYTRA'], [annAsks, 'DIAMOND'], annStock),
        shop('Wings', 'Ben', 300, [1, 'ELYTRA'], [20, 'DIAMOND']),
        shop('Glide', 'Cy', 600, [1, 'ELYTRA'], [20, 'DIAMOND']),
        shop('Feathers', 'Gus', -300, [1, 'ELYTRA'], [25, 'DIAMOND']),
    ];
}

async function openWithShops(page: Page, shops: readonly object[]): Promise<void> {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: shops }) });
    });
    await page.goto('./');
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
}

Given('the app is loaded with an elytra far below what other owners ask', async ({ page }) => {
    await openWithShops(page, [...DIAMOND_SHOPS, ...elytraShops(10)]);
});

Given('the app is loaded with elytras all at the usual price', async ({ page }) => {
    await openWithShops(page, [...DIAMOND_SHOPS, ...elytraShops(19)]);
});

/** Stock enough to fill the chest of a shop selling one elytra a trade */
const FULL_CHEST_ELYTRAS = fullChestStock('ELYTRA', 1);

Given('the app is loaded with an elytra far below what other owners ask, in a shop whose chest is full', async ({ page }) => {
    await openWithShops(page, [...DIAMOND_SHOPS, ...elytraShops(10, FULL_CHEST_ELYTRAS)]);
});

/**
 * Hal's Hangar sells an elytra for 10 diamonds, as cheap as Ann
 * @param stock - Its stock
 * @returns The shop
 */
function hangar(stock: number): object {
    return shop('Hangar', 'Hal', 1200, [1, 'ELYTRA'], [10, 'DIAMOND'], stock);
}

Given('the app is loaded with an elytra far below what other owners ask, and one as cheap at Hal\'s Hangar', async ({ page }) => {
    await openWithShops(page, [...DIAMOND_SHOPS, ...elytraShops(10), hangar(3)]);
});

Given('the app is loaded with an elytra far below what other owners ask, and one as cheap at Hal\'s Hangar, whose chest is full', async ({ page }) => {
    await openWithShops(page, [...DIAMOND_SHOPS, ...elytraShops(10), hangar(FULL_CHEST_ELYTRAS)]);
});

Then('the Bargains tab should be selected', async ({ page }) => {
    await expect(page.locator('#flips-dialog').getByRole('tab', { name: 'Bargains' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#bargains-body')).toBeVisible();
});

Then('I should see {int} bargain(s)', async ({ page }, count: number) => {
    await expect(page.locator('#bargains-body')).toBeVisible();
    await expect(page.locator(SELECTOR_BARGAIN_CARD)).toHaveCount(count);
});

Then('the bargain\'s first line should read {string}', async ({ page }, text: string) => {
    const head = page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-head');
    await expect.poll(async () => (await head.textContent() ?? '').replaceAll(/\s+/gu, ' ').trim()).toBe(text);
});

Then('the bargain should read {string}', async ({ page }, text: string) => {
    await expect(page.locator(SELECTOR_BARGAIN_CARD).first().locator('.bargain-trade')).toHaveText(text);
});

Then('the bargain should say {string}', async ({ page }, text: string) => {
    await expect(page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-meta')).toHaveText(text);
});

Then('the Bargains tab should say {string}', async ({ page }, text: string) => {
    await expect(page.locator('#bargains-body')).toHaveText(text);
});

When('I add the bargain to the cart', async ({ page }) => {
    await page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-add').click();
});

Then('the bargain should say it is in the cart', async ({ page }) => {
    const button = page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-add');
    await expect(button).toHaveText('✓ In cart');
    await expect(button).toBeDisabled();
});

When('I show the bargain\'s shop on the map', async ({ page }) => {
    await page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-shop').click();
});

When('I press Enter on the bargain\'s cart button', async ({ page }) => {
    const button = page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-add');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveText('✓ In cart');
});

Then('the bargain\'s cart button should have the focus', async ({ page }) => {
    await expect(page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-add')).toBeFocused();
});

Then('the bargain\'s cart button should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    const box = await page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-add').boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(pixels);
});

When('I tap the bargain\'s cart button', async ({ page }) => {
    const button = page.locator(SELECTOR_BARGAIN_CARD).first().locator('.flip-add');
    await button.tap();
    await expect(button).toHaveText('✓ In cart');
});
