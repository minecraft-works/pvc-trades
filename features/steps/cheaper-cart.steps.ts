/**
 * Step definitions for the cheaper cart (ADR-041 section 6)
 */
import { expect, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';
import { cartQuantity, parseOffer } from './helpers/cart-offers';
import { fullChestStock } from './helpers/full-chest';

const NOTICE = '#cheaper-cart';

type Recipe = Record<string, unknown>;

/** A shop as the shop data lists it */
interface Shop {
    readonly shopName: string;
    readonly shopOwner: string;
    readonly location: string;
    readonly world: string;
    readonly recipes: Recipe[];
}

/** The shop data the mocked endpoint serves; a step can change it before a refresh */
interface ShopData {
    readonly data: Shop[];
}

/**
 * An offer of a farm
 * @param gives - Amount and type sold
 * @param takes - Amount and type paid, or the whole paid item stack
 * @returns Recipe
 */
function recipe(gives: readonly [number, string], takes: readonly [number, string] | Recipe): Recipe {
    return {
        resultItem: { type: gives[1], amount: gives[0], name: '' },
        item1: Array.isArray(takes) ? { type: takes[1], amount: takes[0], name: '' } : takes,
        stock: 10,
    };
}

/**
 * A shop with some offers
 * @param index - Number of the shop, also its distance along X
 * @param name - Shop name
 * @param recipes - Its offers
 * @returns Shop data entry
 */
function shop(index: number, name: string, recipes: Recipe[]): Shop {
    return { recipes, shopName: name, shopOwner: `Farmer ${String(index)}`, location: `${String(index * 300)}.0, 64.0, 0.0`, world: 'World' };
}

/**
 * Serve shop data and open the app
 * @param page - Page
 * @param data - Shop data, read again at each request
 */
async function openWithShops(page: Page, data: ShopData): Promise<void> {
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
}

/** Shop data per page, for steps that change it */
const served = new WeakMap<Page, ShopData>();

Given('two farms sell golden carrots, one for half the price of the other', async ({ page }) => {
    const data = { data: [1, 2].map(index => shop(index, `Carrot farm ${String(index)}`, [recipe([64, 'GOLDEN_CARROT'], [128 / 2 ** index, 'EMERALD'])])) };
    served.set(page, data);
    await openWithShops(page, data);
});

Given('two farms sell golden carrots, one for half the price of the other but with its chest full', async ({ page }) => {
    const cheaper = { ...recipe([64, 'GOLDEN_CARROT'], [32, 'EMERALD']), stock: fullChestStock('GOLDEN_CARROT', 64) };
    await openWithShops(page, {
        data: [
            shop(1, 'Carrot farm 1', [recipe([64, 'GOLDEN_CARROT'], [64, 'EMERALD'])]),
            shop(2, 'Carrot farm 2', [cheaper]),
        ],
    });
});

Given('two farms sell golden carrots and sand, one for half the price of the other', async ({ page }) => {
    const data = {
        data: [1, 2].map(index => shop(index, `Carrot farm ${String(index)}`, [
            recipe([64, 'GOLDEN_CARROT'], [128 / 2 ** index, 'EMERALD']),
            recipe([64, 'SAND'], [32 / 2 ** index, 'EMERALD']),
        ])),
    };
    served.set(page, data);
    await openWithShops(page, data);
});

Given('a farm sells golden carrots for Inactivity tickets, and another for half as much in Emerald', async ({ page }) => {
    const ticket = { type: 'PAPER', amount: 1, name: 'Inactivity Ticket' };
    await openWithShops(page, {
        data: [
            shop(1, 'Carrot farm 1', [recipe([64, 'GOLDEN_CARROT'], { ...ticket, amount: 2 })]),
            shop(2, 'Carrot farm 2', [recipe([64, 'GOLDEN_CARROT'], [32, 'EMERALD'])]),
            // A ticket is worth 32 Emerald, a rate from two shops only: an estimate
            shop(3, 'Ticket bank 1', [{ resultItem: ticket, item1: { type: 'EMERALD', amount: 32, name: '' }, stock: 10 }]),
            shop(4, 'Ticket bank 2', [{ resultItem: ticket, item1: { type: 'EMERALD', amount: 32, name: '' }, stock: 10 }]),
        ],
    });
});

When('{string} sells out of sand', async ({ page }, shopName: string) => {
    const farm = served.get(page)?.data.find(entry => entry.shopName === shopName);
    const sand = farm?.recipes.find(entry => (entry['resultItem'] as { type?: string } | undefined)?.type === 'SAND');
    if (!sand) { throw new Error(`${shopName} sells no sand`); }
    sand['stock'] = 0;
    await page.evaluate(() => globalThis.refreshShopData());
});

When('I add the trade {string} to the cart {int} time(s)', async ({ page }, description: string, times: number) => {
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

When('I open the cart dialog, noting where its first line is drawn', async ({ page }) => {
    // The app prefetches what the cart needs after the first data load: let those requests finish
    await page.waitForLoadState('networkidle');
    const top = await page.evaluate(() => new Promise<number>((resolve) => {
        document.querySelector<HTMLElement>('#open-cart')?.click();
        // The first frame the open dialog is painted in
        requestAnimationFrame(() => { resolve(document.querySelector('#cart-items .cart-item')?.getBoundingClientRect().top ?? Number.NaN); });
    }));
    await page.evaluate((value) => { document.body.dataset['firstLineTop'] = String(value); }, top);
});

Then('the cart\'s first line is still where it was drawn', async ({ page }) => {
    const drawn = Number(await page.locator('body').getAttribute('data-first-line-top'));
    const now = await page.locator('#cart-items .cart-item').first().evaluate(line => line.getBoundingClientRect().top);
    expect(now).toBe(drawn);
});

When('I review the cheaper cart', async ({ page }) => {
    const review = page.locator(`${NOTICE} .cheaper-cart-review`);
    await expect(review).toHaveAttribute('aria-expanded', 'false');
    await review.click();
    await expect(review).toHaveAttribute('aria-expanded', 'true');
});

When('I hide the cheaper cart\'s suggestion', async ({ page }) => {
    await page.locator(NOTICE).getByRole('button', { name: 'Hide suggestion' }).click();
});

/**
 * The review's row of an item
 * @param page - Page
 * @param item - The item as the row names it, e.g. "128 Golden carrot"
 * @returns The row
 */
const swapRow = (page: Page, item: string) => page.locator(`${NOTICE} .cheaper-swap`).filter({ has: page.locator('.cheaper-swap-name', { hasText: item }) });

Then('the review suggests {string} instead of {string} for {string}', async ({ page }, suggested: string, current: string, item: string) => {
    const row = swapRow(page, item);
    await expect(row.locator('.cheaper-swap-now')).toContainText(current);
    await expect(row.locator('.cheaper-swap-new')).toContainText(suggested);
});

Then('the chip of {string} reads {string}', async ({ page }, item: string, text: string) => {
    await expect(swapRow(page, item).locator('.cheaper-chip')).toHaveText(text);
});

Then('the chip of {string} reads {string} with the tooltip {string}', async ({ page }, item: string, text: string, title: string) => {
    const chip = swapRow(page, item).locator('.cheaper-chip');
    await expect(chip).toHaveText(text);
    await expect(chip).toHaveAttribute('title', title);
});

Then('the review has one button, {string}', async ({ page }, label: string) => {
    await expect(page.locator(`${NOTICE} .cheaper-swap-use`)).toHaveCount(0);
    await expect(page.locator(`${NOTICE} .cheaper-cart-use`)).toHaveText(label);
});

Then('the review has a Swap button per item and {string}', async ({ page }, label: string) => {
    const rows = await page.locator(`${NOTICE} .cheaper-swap`).count();
    expect(rows).toBeGreaterThan(1);
    await expect(page.locator(`${NOTICE} .cheaper-swap .cheaper-swap-use`)).toHaveCount(rows);
    await expect(page.locator(`${NOTICE} .cheaper-cart-use`)).toHaveText(label);
});

When('I press the review\'s {string}', async ({ page }, label: string) => {
    await page.locator(`${NOTICE} .cheaper-cart-use`, { hasText: label }).click();
});

When('I swap {string} in the review', async ({ page }, item: string) => {
    await swapRow(page, item).getByRole('button', { name: `Swap ${item}` }).click();
});

Then('the review\'s {string} has the focus', async ({ page }, label: string) => {
    await expect(page.locator(`${NOTICE} .cheaper-cart-use`, { hasText: label })).toBeFocused();
});

Then('the cheaper cart\'s Review has the focus', async ({ page }) => {
    await expect(page.locator(`${NOTICE} .cheaper-cart-review`)).toBeFocused();
});

When('I undo the change', async ({ page }) => {
    await expect(page.locator('.toast', { hasText: 'Cart updated' })).toBeVisible();
    await page.locator('.toast-action', { hasText: 'Undo' }).click();
});

Then('the cart does not hold the trade {string}', async ({ page }, description: string) => {
    const offer = parseOffer(description);
    await expect.poll(() => cartQuantity(page, offer)).toBeUndefined();
});

Then('the cart dialog lists {int} trade(s)', async ({ page }, count: number) => {
    await expect(page.locator('#cart-items .cart-item')).toHaveCount(count);
});
