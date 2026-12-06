/**
 * Step definitions for the cheaper cart (ADR-041 section 6)
 */
import { expect } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';
import { cartQuantity, parseOffer } from './helpers/cart-offers';

const NOTICE = '#cheaper-cart';

/**
 * A farm with one trade: 64 golden carrots for some emeralds
 * @param index - Number of the farm, also its distance along X
 * @param price - Emeralds per 64 carrots
 * @returns Shop data entry
 */
function farm(index: number, price: number): Record<string, unknown> {
    return {
        shopName: `Carrot farm ${String(index)}`,
        shopOwner: `Farmer ${String(index)}`,
        location: `${String(index * 300)}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{
            resultItem: { type: 'GOLDEN_CARROT', amount: 64, name: '' },
            item1: { type: 'EMERALD', amount: price, name: '' },
            stock: 10,
        }],
    };
}

Given('two farms sell golden carrots, one for half the price of the other', async ({ page }) => {
    const data = { data: [farm(1, 64), farm(2, 32)] };
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
});

When('I add the trade {string} to the cart {int} times', async ({ page }, description: string, times: number) => {
    const { item, currency, amount, cost } = parseOffer(description);
    const button = page.locator(`.add-to-cart-btn[data-trade-key*="${item},${currency}|${String(amount)}:${String(cost)}"]`);
    for (let count = 1; count <= times; count++) {
        await button.click();
        await expect(button).toHaveAttribute('data-qty', String(count));
    }
});

Then('the cart says {string}', async ({ page }, text: string) => {
    await expect(page.locator(`${NOTICE} .cheaper-cart-summary`)).toHaveText(text);
});

Then('the cart says nothing about a cheaper cart', async ({ page }) => {
    // The notice's element is there once its code has loaded and compared the cart
    await expect(page.locator(NOTICE)).toBeAttached();
    await expect(page.locator(NOTICE)).toBeHidden();
});

When('I review the cheaper cart', async ({ page }) => {
    await page.locator(`${NOTICE} .cheaper-cart-review`).click();
});

Then('the review suggests {string} instead of {string} for {string}', async ({ page }, suggested: string, current: string, item: string) => {
    const swap = page.locator(`${NOTICE} .cheaper-swap`).filter({ has: page.locator('strong', { hasText: item }) });
    await expect(swap.locator('.cheaper-swap-now')).toContainText(current);
    await expect(swap.locator('.cheaper-swap-new')).toContainText(suggested);
});

When('I use the cheaper cart', async ({ page }) => {
    await page.locator(`${NOTICE} .cheaper-cart-use`).click();
});

When('I undo the change', async ({ page }) => {
    await page.locator('.toast-action', { hasText: 'Undo' }).click();
});

Then('the cart does not hold the trade {string}', async ({ page }, description: string) => {
    const offer = parseOffer(description);
    await expect.poll(() => cartQuantity(page, offer)).toBeUndefined();
});

Then('the cart dialog lists {int} trade(s)', async ({ page }, count: number) => {
    await expect(page.locator('#cart-items .cart-item')).toHaveCount(count);
});
