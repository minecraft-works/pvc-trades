/**
 * Step definitions for the trade chains (Chains tab of the Flips dialog, ADR-047)
 */
import { expect } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

interface Recipe {
    readonly gives: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly stock: number;
}

function shop(shopName: string, shopOwner: string, x: number, { gives, takes, stock }: Recipe): object {
    return {
        shopName,
        shopOwner,
        location: `${x}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{ stock, resultItem: { type: gives[1], name: '', amount: gives[0] }, item1: { type: takes[1], name: '', amount: takes[0] } }],
    };
}

/**
 * Emerald to iron to gold and back to more emeralds; no shop buys iron for
 * emeralds, so there is no flip. Iron Mine's 100 uses limit the chain: every
 * budget gets the same route, which needs 100 emeralds and ends with 450.
 * By distance from spawn the shops would be visited Forge, Gold Bank, Iron
 * Mine: the chain needs Iron Mine first.
 */
const CHAIN_SHOP_DATA = {
    data: [
        shop('Iron Mine', 'Ann', 600, { gives: [16, 'IRON_INGOT'], takes: [1, 'EMERALD'], stock: 100 }),
        shop('Forge', 'Ben', 0, { gives: [2, 'GOLD_INGOT'], takes: [16, 'IRON_INGOT'], stock: 100 }),
        shop('Gold Bank', 'Cy', 300, { gives: [1, 'EMERALD_BLOCK'], takes: [4, 'GOLD_INGOT'], stock: 50 }),
    ],
};

const SELECTOR_CHAIN_CARD = '.chain-card';

Given('the app is loaded with a three-shop trade chain', async ({ page }) => {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CHAIN_SHOP_DATA) });
    });
    await page.goto('./');
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
});

When('I open the Chains tab of the Flips dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Flips: buy low, sell high' }).click();
    await page.locator('#flips-dialog').getByRole('tab', { name: 'Chains' }).click();
    await expect(page.locator('.chains-progress')).toHaveCount(0, { timeout: 20_000 });
});

Then('the chain search should finish with {string}', async ({ page }, text: string) => {
    await expect(page.locator('.chains-status-text')).toContainText(text);
});

Then('the chain should show {string} for {string}, {string}', async ({ page }, meta: string, profit: string, multiplier: string) => {
    const card = page.locator(SELECTOR_CHAIN_CARD).first();
    await expect(card.locator('.flip-meta')).toHaveText(meta);
    await expect(card.locator('.flip-profit')).toHaveText(profit);
    await expect(card.locator('.chain-multiplier')).toHaveText(multiplier);
});

When('I search for chains again', async ({ page }) => {
    await expect(page.locator(SELECTOR_CHAIN_CARD)).toHaveCount(1);
    await page.getByRole('button', { name: 'Search again' }).click();
    await expect(page.locator('.chains-progress')).toHaveCount(0, { timeout: 20_000 });
});

Then('the chain should go through {string}', async ({ page }, visits: string) => {
    const steps = page.locator(SELECTOR_CHAIN_CARD).first().locator('.flip-step');
    const shown = await steps.evaluateAll(rows => rows.map((row) => {
        const uses = /\d+/.exec(row.querySelector('.flip-step-trade')?.getAttribute('title') ?? '')?.[0] ?? '?';
        return `${row.querySelector('.flip-shop')?.textContent ?? ''} ×${uses}`;
    }));
    expect(shown.join(', ')).toBe(visits);
});

When('I add the chain to the cart', async ({ page }) => {
    const button = page.locator(SELECTOR_CHAIN_CARD).first().locator('.flip-add');
    await button.click();
    await expect(button).toHaveText('✓ In cart');
});

Then('the route should visit {string}', async ({ page }, shops: string) => {
    const names = shops.split(', ');
    const stops = page.locator('#nav-timeline .timeline-stop');
    await expect(stops).toHaveCount(names.length);
    for (const [index, name] of names.entries()) {
        await expect(stops.nth(index)).toContainText(name);
    }
});

Then('the route should say {string}', async ({ page }, text: string) => {
    await expect(page.locator('#route-order')).toContainText(text);
});

When('I ask for the shortest route', async ({ page }) => {
    await page.locator('#route-order').getByRole('button', { name: 'Shortest route' }).click();
});

When(/^I (?:choose|ask for) the (static|dynamic) route$/u, async ({ page }, mode: unknown) => {
    const radio = page.locator('#route-mode').getByRole('radio', { name: String(mode), exact: false });
    await radio.click();
    await expect(radio).toHaveAttribute('aria-checked', 'true');
});

Then('the route should keep no order', async ({ page }) => {
    await expect(page.locator('#route-order')).toBeHidden();
});
