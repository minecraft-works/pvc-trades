/**
 * Step definitions for the bulk buy planner (ADR-041)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { STORAGE_KEYS } from '../../src/constants';
import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';

const DIALOG = '#bulk-dialog';

/**
 * A shop of its own with one offer
 * @param index - Number of the shop, also its distance along X
 * @param gives - Amount and type of what it sells
 * @param takes - Amount and type of what it takes
 * @param stock - Times the trade can be made
 * @returns Shop data entry
 */
function shop(index: number, gives: readonly [number, string], takes: readonly [number, string], stock: number): Record<string, unknown> {
    return {
        shopName: `Carrot shop ${String(index)}`,
        shopOwner: `Farmer ${String(index)}`,
        location: `${String(index * 300)}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{
            resultItem: { type: gives[1], amount: gives[0], name: '' },
            item1: { type: takes[1], amount: takes[0], name: '' },
            stock,
        }],
    };
}

/** An offer described as "32 Golden carrot for 1 Emerald block" */
interface Offer {
    readonly amount: number;
    readonly item: string;
    readonly cost: number;
    readonly currency: string;
}

/**
 * Read an offer description
 * @param description - "<amount> <item> for <cost> <currency>"
 * @returns The offer
 */
function parseOffer(description: string): Offer {
    const match = /^(?<amount>\d+) (?<item>.+) for (?<cost>\d+) (?<currency>.+)$/.exec(description);
    if (!match?.groups) { throw new Error(`Cannot read the offer "${description}"`); }
    const { amount = '', item = '', cost = '', currency = '' } = match.groups;
    return { item, currency, amount: Number(amount), cost: Number(cost) };
}

/**
 * The plan's row for an offer
 * @param page - Page
 * @param description - The offer
 * @returns The row
 */
function planLine(page: Page, description: string): Locator {
    const { amount, item, cost, currency } = parseOffer(description);
    return page.locator(`${DIALOG} .bulk-line`)
        .filter({ has: page.locator('strong', { hasText: `${String(amount)}× ${item}` }) })
        .filter({ has: page.locator('.bulk-line-each', { hasText: new RegExp(`^${String(cost)}× ${currency} each`) }) });
}

Given('shops sell golden carrots in lots of different sizes, one of them with a full chest', async ({ page }) => {
    const data = {
        data: [
            shop(1, [32, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK'], 2),
            shop(2, [16, 'GOLDEN_CARROT'], [9, 'EMERALD'], 10),
            // 54 stacks: every slot of a double chest, so it cannot take the payment (ADR-038)
            shop(3, [64, 'GOLDEN_CARROT'], [1, 'EMERALD'], 54),
        ],
    };
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
});

When('I plan to buy {int} stacks', async ({ page }, stacks: number) => {
    const dialog = page.locator(DIALOG);
    await expect(dialog).toBeVisible();
    await dialog.locator('#bulk-unit').selectOption('stacks');
    await dialog.locator('#bulk-amount').fill(String(stacks));
});

Then('the plan buys {string}', async ({ page }, summary: string) => {
    await expect(page.locator(`${DIALOG} .bulk-summary`)).toHaveText(summary);
});

Then('the plan makes the trade {string} {int} times', async ({ page }, description: string, times: number) => {
    await expect(planLine(page, description).locator('.bulk-line-purchases')).toHaveText(`×${String(times)}`);
});

Then('the plan leaves out {int} offer because its chest is full', async ({ page }, count: number) => {
    await expect(page.locator(`${DIALOG} .bulk-note`)).toHaveText(`${String(count)} offer left out: the shop's chest is full.`);
});

Then('the plan costs {string} in total', async ({ page }, total: string) => {
    await expect(page.locator(`${DIALOG} .bulk-total`)).toHaveText(total);
});

When('I add the whole plan to the cart', async ({ page }) => {
    await page.locator(`${DIALOG} .bulk-add`).click();
});

/** A cart entry as the cart store saves it */
interface StoredCartItem {
    readonly trade: { readonly resultAmount: number; readonly resultName: string; readonly costName: string; readonly item1: { readonly amount: number } };
    readonly quantity: number;
}

/**
 * The cart quantity of an offer, as saved
 * @param page - Page
 * @param offer - The offer
 * @returns Its quantity, or undefined when it is not in the cart
 */
async function cartQuantity(page: Page, offer: Offer): Promise<number | undefined> {
    const items = await page.evaluate((cartKey) => JSON.parse(localStorage.getItem(cartKey) ?? '[]') as StoredCartItem[], STORAGE_KEYS.CART);
    return items.find(({ trade }) => trade.resultAmount === offer.amount && trade.resultName === offer.item
        && trade.item1.amount === offer.cost && trade.costName === offer.currency)?.quantity;
}

Then('the cart holds the trade {string} {int} times', async ({ page }, description: string, times: number) => {
    const offer = parseOffer(description);
    await expect.poll(() => cartQuantity(page, offer)).toBe(times);
});

Then('the bulk buy dialog should be closed', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeHidden();
});
