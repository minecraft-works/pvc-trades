/**
 * Step definitions for the bulk buy planner (ADR-041)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { cartQuantity, parseOffer } from './helpers/cart-offers';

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

const dialog = (page: Page): Locator => page.locator(DIALOG);

Given('shops sell golden carrots in lots of different sizes, one with a full chest and one for cobblestone', async ({ page }) => {
    const data = {
        data: [
            shop(1, [32, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK'], 2),
            shop(2, [16, 'GOLDEN_CARROT'], [9, 'EMERALD'], 10),
            // 54 stacks: every slot of a double chest, so it cannot take the payment (ADR-038)
            shop(3, [64, 'GOLDEN_CARROT'], [1, 'EMERALD'], 54),
            // Paid in goods: the planner skips it while shops take currency
            shop(4, [64, 'GOLDEN_CARROT'], [1, 'COBBLESTONE'], 10),
        ],
    };
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
});

Then('the bulk buy dialog is titled {string}', async ({ page }, name: string) => {
    await expect(page.getByRole('dialog', { name: `Buy in bulk: ${name}` })).toBeVisible();
});

Then('the bulk buy units are {string} with {string} chosen', async ({ page }, labels: string, chosen: string) => {
    const units = dialog(page).getByRole('radiogroup', { name: 'Unit' }).getByRole('radio');
    await expect(units).toHaveText(labels.split(', '));
    await expect(dialog(page).getByRole('radio', { name: chosen })).toHaveAttribute('aria-checked', 'true');
});

When('I tap {string} in the bulk buy dialog', async ({ page }, label: string) => {
    await dialog(page).getByRole('button', { name: label, exact: true }).click();
});

When('I choose the unit {string} with the arrow keys', async ({ page }, label: string) => {
    const chosen = dialog(page).locator('[role="radio"][aria-checked="true"]');
    await chosen.focus();
    const labels = await dialog(page).getByRole('radio').allTextContents();
    const steps = labels.indexOf(label) - labels.indexOf(await chosen.innerText());
    for (let step = 0; step < Math.abs(steps); step++) {
        await page.keyboard.press(steps < 0 ? 'ArrowLeft' : 'ArrowRight');
    }
    await expect(dialog(page).getByRole('radio', { name: label })).toBeFocused();
    await expect(dialog(page).getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true');
});

When('I type {int} as the bulk buy amount', async ({ page }, amount: number) => {
    await dialog(page).getByRole('textbox', { name: 'Amount' }).fill(String(amount));
});

Then('the bulk buy amount is {int} stacks, {string}', async ({ page }, amount: number, items: string) => {
    await expect(dialog(page).getByRole('textbox', { name: 'Amount' })).toHaveValue(String(amount));
    await expect(dialog(page).getByRole('radio', { name: 'Stacks' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog(page).locator('.bulk-equivalent')).toHaveText(items);
});

Then('the plan buys from {string} for {string}, {string}', async ({ page }, shopName: string, cost: string, each: string) => {
    const row = dialog(page).getByRole('list', { name: 'Shops to buy from' }).getByRole('listitem')
        .filter({ has: page.locator('.bulk-line-name', { hasText: shopName }) });
    await expect(row.locator('.bulk-line-total')).toHaveText(cost);
    await expect(row.locator('.bulk-line-each')).toHaveText(each);
});

Then('the plan says {string} because of {string}', async ({ page }, text: string, reasons: string) => {
    const skipped = dialog(page).locator('.bulk-skipped');
    await expect(skipped).toHaveText(text);
    await expect(skipped).toHaveAttribute('title', reasons);
});

Then('the bulk buy footer reads {string} for {string}', async ({ page }, summary: string, total: string) => {
    await expect(dialog(page).locator('.bulk-count')).toHaveText(summary);
    await expect(dialog(page).locator('.bulk-total')).toHaveText(total);
    await expect(dialog(page).getByRole('button', { name: 'Add to cart' })).toBeEnabled();
});

Then('the bulk buy warns {string}', async ({ page }, warning: string) => {
    await expect(dialog(page).locator('.bulk-shortfall')).toHaveText(warning);
});

Then('a screen reader hears {string}', async ({ page }, announcement: string) => {
    await expect(dialog(page).locator('[aria-live="polite"]')).toHaveText(announcement);
});

When('I add the plan to the cart', async ({ page }) => {
    await dialog(page).getByRole('button', { name: 'Add to cart' }).click();
});

When('I show the plan\'s shop {string} on the map', async ({ page }, shopName: string) => {
    await dialog(page).locator('.bulk-line-shop', { hasText: shopName }).click();
    await expect(page.locator('#map-dialog')).toBeVisible();
});

Then('the cart holds the trade {string} {int} time(s)', async ({ page }, description: string, times: number) => {
    const offer = parseOffer(description);
    await expect.poll(() => cartQuantity(page, offer)).toBe(times);
});

Then('the bulk buy dialog should be closed', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeHidden();
});
