/**
 * Step definitions for the Deal % across currencies (ADR-037) and full chests (ADR-038)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Given, Then } from './fixtures';
import { openWithShops, resetShops, shop, type ShopData,shops } from './helpers/market';

/**
 * Golden carrots: about 0.56 em each in emerald shops, 1/16 diamond (about 9 em) in diamond
 * shops, and one diamond shop at 64 for 1 diamond. Exchange shops give the diamond a tight rate.
 * One more shop takes dirt renamed "Diamond", which is no diamond, and another sells it.
 * @returns Shop data
 */
function carrotMarket(): ShopData {
    resetShops();
    return {
        data: [
            ...shops(3, [1, 'DIAMOND'], [150, 'EMERALD']),
            ...shops(3, [144, 'EMERALD'], [1, 'DIAMOND']),
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK']),
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'DIAMOND']),
            shop([64, 'GOLDEN_CARROT'], [1, 'DIAMOND']),
            shop([64, 'GOLDEN_CARROT'], { type: 'DIRT', name: 'Diamond', amount: 1 }),
            shop({ type: 'DIRT', name: 'Diamond', amount: 1 }, [1, 'EMERALD']),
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
    resetShops();
    await openWithShops(page, {
        data: [
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK']),
            // 54 × 64 carrots: every slot of a double chest, so no room for the emerald
            shop([64, 'GOLDEN_CARROT'], [1, 'EMERALD'], 54),
        ],
    });
});

Then('the offer {string} shows a full chest', async ({ page }, description: string) => {
    const row = offerRow(page, description);
    await expect(row.locator('.col.stock')).toHaveText('54');
    await expect(row.locator('.col.stock')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(row.locator('.col.stock')).toHaveAttribute('title', /^Chest full/);
    await expect(row.locator('.col.dev')).toHaveClass(/\bchest-full\b/);
});

Given('a shop with a nearly full chest sells diamonds for {int} Emerald blocks, and could hand out {int}', async ({ page }, blocks: number, stock: number) => {
    resetShops();
    // 3392 diamonds fill 53 of the 54 slots: the free slot takes 64 blocks, five payments of 11
    await openWithShops(page, { data: [shop([1, 'DIAMOND'], [blocks, 'EMERALD_BLOCK'], stock)] });
});

Then('the offer {string} shows room for only {int} trades', async ({ page }, description: string, trades: number) => {
    const stock = offerRow(page, description).locator('.col.stock');
    await expect(stock).toHaveText(String(trades));
    await expect(stock).toHaveAttribute('title', `The chest is nearly full: room for ${String(trades)} trades only`);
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

Then('the offer {string} has no Deal % from other shops', async ({ page }, description: string) => {
    await expect(offerRow(page, description).locator('.col.dev')).toHaveClass(/\b(?:no-data|deal-estimate)\b/);
});

Then('the offer {string} shows the item {string} named {string}', async ({ page }, description: string, item: string, name: string) => {
    const cell = offerRow(page, description).locator('.col.result-name');
    await expect(cell.locator('.name-text')).toHaveText(item);
    await expect(cell.locator('.item-label')).toHaveText(`\u201C${name}\u201D`);
});

Then('the deal tooltip of {string} reads {string}', async ({ page }, description: string, text: string) => {
    await expect(offerRow(page, description).locator('.col.dev')).toHaveAttribute('title', new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)));
});
