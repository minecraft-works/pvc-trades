/**
 * Step definitions for the trade chains (Chains tab of the Opportunities dialog, ADR-047)
 */
import { expect, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { swipeAcross } from './helpers/touch';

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
const FLIPS_BUTTON = 'Opportunities: bargains and flips';

/**
 * Serve shop data and open the app
 * @param page - Page
 * @param shops - The shops
 */
async function openWithShops(page: Page, shops: readonly object[]): Promise<void> {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: shops }) });
    });
    await page.goto('./');
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 5000 });
}

Given('the app is loaded with a three-shop trade chain', async ({ page }) => {
    await openWithShops(page, CHAIN_SHOP_DATA.data);
});

Given('the app is loaded with a three-shop trade chain that loses emeralds', async ({ page }) => {
    // The same chain, but the last shop pays 1 emerald for 4 gold: 100 emeralds come back as 50
    await openWithShops(page, [
        ...CHAIN_SHOP_DATA.data.slice(0, 2),
        shop('Gold Bank', 'Cy', 300, { gives: [1, 'EMERALD'], takes: [4, 'GOLD_INGOT'], stock: 50 }),
    ]);
});

Given('the app is loaded with an iron chain from emeralds and a lapis chain from diamonds', async ({ page }) => {
    await openWithShops(page, [
        ...CHAIN_SHOP_DATA.data,
        // Diamonds are priced by three sellers and three buyers, one each: too few to join the two chains
        shop('Diamond Shop', 'Dee', 900, { gives: [1, 'DIAMOND'], takes: [30, 'EMERALD'], stock: 1 }),
        shop('Diamond Buyer', 'Eve', 1200, { gives: [8, 'EMERALD'], takes: [1, 'DIAMOND'], stock: 1 }),
        shop('Diamond Bank', 'Hal', 1500, { gives: [9, 'EMERALD'], takes: [1, 'DIAMOND'], stock: 1 }),
        shop('Gem Store', 'Ivy', 1800, { gives: [1, 'DIAMOND'], takes: [28, 'EMERALD'], stock: 1 }),
        shop('Diamond Pawn', 'Jon', 2100, { gives: [10, 'EMERALD'], takes: [1, 'DIAMOND'], stock: 1 }),
        shop('Jeweller', 'Kim', 2400, { gives: [1, 'DIAMOND'], takes: [32, 'EMERALD'], stock: 1 }),
        // A diamond turns into 64 lapis, which fetch 3 diamonds: 30 diamonds held end as 90
        shop('Lapis Mine', 'Fay', -300, { gives: [64, 'LAPIS_LAZULI'], takes: [1, 'DIAMOND'], stock: 30 }),
        shop('Lapis Buyer', 'Gus', -600, { gives: [3, 'DIAMOND'], takes: [64, 'LAPIS_LAZULI'], stock: 30 }),
    ]);
});

When('I open the Chains tab of the Opportunities dialog', async ({ page }) => {
    await page.getByRole('button', { name: FLIPS_BUTTON }).click();
    await page.locator('#flips-dialog').getByRole('tab', { name: 'Chains' }).click();
    await expect(page.locator('.chains-progress')).toHaveCount(0, { timeout: 20_000 });
});

Then('the chain search should finish with {string}', async ({ page }, text: string) => {
    await expect(page.locator('.chains-progress')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('.chains-status-text')).toHaveText(text);
});

Then('no chain should be shown', async ({ page }) => {
    await expect(page.locator(SELECTOR_CHAIN_CARD)).toHaveCount(0);
});

Then('the chains should be ranked by profit, most first', async ({ page }) => {
    const profits = await page.locator(`${SELECTOR_CHAIN_CARD} .flip-profit`).allTextContents();
    // "≈ 33 Diamond profit": about, at the exchange rates
    const amounts = profits.map(text => Number.parseFloat(/[\d,.]+/u.exec(text)?.[0].replaceAll(',', '') ?? 'NaN'));
    expect(amounts.length).toBeGreaterThan(1);
    expect(amounts).toEqual(amounts.toSorted((a, b) => b - a));
    expect(new Set(amounts).size).toBe(amounts.length);
});

Then(/^the (first|second) chain should start by handing over "([^"]+)" at "([^"]+)"$/u, async ({ page }, ordinal: unknown, item: unknown, shopName: unknown) => {
    const card = page.locator(SELECTOR_CHAIN_CARD).nth(ordinal === 'first' ? 0 : 1);
    const firstStep = card.locator('.flip-step').first();
    await expect(firstStep.locator('.trade-give')).toHaveText(new RegExp(`^[\\d,]+ ${String(item)}$`, 'u'));
    await expect(firstStep.locator('.flip-shop')).toHaveText(String(shopName));
});

Then('the chain should say it is in the cart', async ({ page }) => {
    const button = page.locator(SELECTOR_CHAIN_CARD).first().locator('.flip-add');
    await expect(button).toHaveText('✓ In cart');
    await expect(button).toBeDisabled();
});

When('I show the shop {string} of the chain on the map', async ({ page }, shopName: string) => {
    await page.locator(SELECTOR_CHAIN_CARD).first().locator('.flip-shop', { hasText: shopName }).click();
});

Then('the shop map should show {string}', async ({ page }, title: string) => {
    await expect(page.locator('#map-dialog')).toBeVisible();
    const [shopName, owner] = title.split(' by ', 2);
    const tooltip = page.locator('#map-container .map-shop-tooltip--selected');
    await expect(tooltip).toContainText(shopName ?? title);
    if (owner !== undefined) {
        await expect(tooltip).toContainText(owner);
    }
});

/** The chain scan worker: `src/app/chain-scan.worker.ts?worker_file` on the dev server (not its `?worker&url` import), `assets/chain-scan.worker-<hash>.js` in a build */
const CHAIN_SCAN_WORKER = /\/chain-scan\.worker(?:\.ts\?worker_file|-[\w-]+\.js(?:\?|$))/u;

Given('the chain search cannot run in the background', async ({ page }) => {
    await page.route(CHAIN_SCAN_WORKER, route => route.abort('internetdisconnected'));
});

When('I open the Opportunities dialog with the keyboard', async ({ page }) => {
    await page.getByRole('button', { name: FLIPS_BUTTON }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#flips-dialog')).toBeVisible();
});

When('I press the right arrow on the Round trips tab', async ({ page }) => {
    await page.locator('#flips-dialog').getByRole('tab', { name: 'Round trips' }).focus();
    await page.keyboard.press('ArrowRight');
});

Then(/^the Chains tab should be selected( and focused)?$/u, async ({ page }, focused: unknown) => {
    const tab = page.locator('#flips-dialog').getByRole('tab', { name: 'Chains' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#chains-body')).toBeVisible();
    if (focused) { await expect(tab).toBeFocused(); }
});

When('I press Enter on the chain\'s cart button', async ({ page }) => {
    const button = page.locator(SELECTOR_CHAIN_CARD).first().locator('.flip-add');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveText('✓ In cart');
});

When('I tap the Opportunities button', async ({ page }) => {
    await page.getByRole('button', { name: FLIPS_BUTTON }).tap();
    await expect(page.locator('#flips-dialog')).toBeVisible();
});

When('I swipe left twice on the Opportunities dialog', async ({ page }) => {
    // The swipe is wired once its code has loaded
    await expect(page.locator('#flips-dialog .flips-content')).toHaveClass(/tab-slide-host/u);
    await swipeAcross(page, page.locator('#bargains-body'), -240);
    await expect(page.locator('#flips-dialog').getByRole('tab', { name: 'Round trips' })).toHaveAttribute('aria-selected', 'true');
    await swipeAcross(page, page.locator('#flips-body'), -240);
});

When('I tap the chain\'s cart button', async ({ page }) => {
    const button = page.locator(SELECTOR_CHAIN_CARD).first().locator('.flip-add');
    await button.tap();
    await expect(button).toHaveText('✓ In cart');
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
