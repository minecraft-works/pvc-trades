/**
 * Step definitions for the Deal % across currencies (ADR-037) and full chests (ADR-038)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then } from './fixtures';

interface MockItem {
    readonly type: string;
    readonly name: string;
    readonly amount: number;
}

/** Shop data in the feed's shape */
interface ShopData {
    readonly data: readonly Record<string, unknown>[];
}

let shopCount = 0;

/**
 * An item stack of the shop data
 * @param stack - Amount and item type
 * @param stack."0"
 * @param stack."1"
 * @returns Item
 */
const item = ([amount, type]: readonly [number, string]): MockItem => ({ type, amount, name: '' });

/**
 * A shop of its own (another owner, 300 blocks from the previous one) with one offer
 * @param gives - What the shop gives
 * @param takes - What it takes
 * @param stock - Times the shop can make the trade
 * @returns Shop data entry
 */
function shop(gives: readonly [number, string], takes: readonly [number, string], stock = 10): Record<string, unknown> {
    shopCount++;
    return {
        shopName: `Shop ${String(shopCount)}`,
        shopOwner: `Owner ${String(shopCount)}`,
        location: `${String(shopCount * 300)}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{ resultItem: item(gives), item1: item(takes), stock }],
    };
}

/**
 * The same offer at several shops
 * @param count - Number of shops
 * @param gives - What each shop gives
 * @param takes - What each shop takes
 * @returns Shop data entries
 */
const shops = (count: number, gives: readonly [number, string], takes: readonly [number, string]): Record<string, unknown>[] =>
    Array.from({ length: count }, () => shop(gives, takes));

/**
 * Golden carrots: about 0.56 em each in emerald shops, 1/16 diamond (about 9 em) in diamond
 * shops, and one diamond shop at 64 for 1 diamond. Exchange shops give the diamond a tight rate.
 * @returns Shop data
 */
function carrotMarket(): ShopData {
    shopCount = 0;
    return {
        data: [
            ...shops(3, [1, 'DIAMOND'], [150, 'EMERALD']),
            ...shops(3, [144, 'EMERALD'], [1, 'DIAMOND']),
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK']),
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'DIAMOND']),
            shop([64, 'GOLDEN_CARROT'], [1, 'DIAMOND']),
        ],
    };
}

/**
 * The row of an offer described as "64 Golden carrot for 1 Diamond"
 * @param page - Page
 * @param description - Result amount and name, "for", cost amount and name
 * @returns The row
 */
function offerRow(page: Page, description: string): Locator {
    const match = /^(?<amount>\d+) (?<item>.+) for (?<cost>\d+) (?<currency>.+)$/.exec(description);
    if (!match?.groups) { throw new Error(`Cannot read the offer "${description}"`); }
    const { amount = '', item = '', cost = '', currency = '' } = match.groups;
    return page.locator('.trade-row')
        .filter({ has: page.locator('.result-amt', { hasText: new RegExp(`^${amount}$`) }) })
        .filter({ has: page.locator('.result-name .name-text', { hasText: item }) })
        .filter({ has: page.locator('.cost-amt', { hasText: new RegExp(`^${cost}$`) }) })
        .filter({ has: page.locator('.cost-name .name-text', { hasText: new RegExp(`^${currency}$`) }) })
        .first();
}

Given('golden carrots cost much less in emerald shops than in diamond shops', async ({ page }) => {
    await openWithShops(page, carrotMarket());
});

Given('a shop with a full chest sells golden carrots far below the other emerald shops', async ({ page }) => {
    shopCount = 0;
    await openWithShops(page, {
        data: [
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK']),
            // 54 × 64 carrots: every slot of a double chest, so no room for the emerald
            shop([64, 'GOLDEN_CARROT'], [1, 'EMERALD'], 54),
        ],
    });
});

/**
 * Serve the shop data and open the app
 * @param page - Page
 * @param data - Shop data
 */
async function openWithShops(page: Page, data: ShopData): Promise<void> {
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
}

Then('the offer {string} shows a full chest', async ({ page }, description: string) => {
    const row = offerRow(page, description);
    await expect(row.locator('.col.stock')).toHaveText('54');
    await expect(row.locator('.col.stock')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(row.locator('.col.stock')).toHaveAttribute('title', /^Chest full/);
    await expect(row.locator('.col.dev')).toHaveClass(/\bchest-full\b/);
});

Then('the offer {string} is listed', async ({ page }, description: string) => {
    await expect(offerRow(page, description)).toBeVisible();
});

Then('the row of {string} is struck through, but not its + button', async ({ page }, description: string) => {
    const row = offerRow(page, description);
    await expect(row).toHaveClass(/\bchest-full\b/);
    await expect(row.locator('.col.result-name')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(row.locator('.add-to-cart-btn')).toHaveCSS('text-decoration-line', 'none');
});

Then('the row of {string} is not struck through', async ({ page }, description: string) => {
    const row = offerRow(page, description);
    await expect(row).not.toHaveClass(/\bchest-full\b/);
    await expect(row.locator('.col.result-name')).toHaveCSS('text-decoration-line', 'none');
});

Then('the offer {string} is not listed', async ({ page }, description: string) => {
    await expect(offerRow(page, description)).toHaveCount(0);
});

Then('the offer {string} is a bad deal', async ({ page }, description: string) => {
    await expect(offerRow(page, description).locator('.col.dev')).toHaveClass(/\bbad-deal\b/);
});

Then('the deal tooltip of {string} reads {string}', async ({ page }, description: string, text: string) => {
    await expect(offerRow(page, description).locator('.col.dev')).toHaveAttribute('title', new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)));
});
