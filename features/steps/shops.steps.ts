/**
 * Step definitions for the shop/owner filter, shop info on the map and the flip finder
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { NAMED_SHULKER_FLIP_DATA } from '../../tests/helpers/flip-mocks';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { fullChestStock } from './helpers/full-chest';

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_SHOP_PILL = '#scope-pills [data-pill="shop"]';

/** Ann sells iron cheaply at the Iron Mine; Ben's Smithy pays double. Ann's own outlet must not count. */
const FLIP_SHOP_DATA = {
    data: [
        {
            shopName: 'Iron Mine',
            shopOwner: 'Ann',
            location: '0.0, 64.0, 0.0',
            world: 'World',
            recipes: [{ resultItem: { type: 'IRON_INGOT', name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 10 }]
        },
        {
            shopName: 'Smithy',
            shopOwner: 'Ben',
            location: '300.0, 64.0, 0.0',
            world: 'World',
            recipes: [{ resultItem: { type: 'EMERALD', name: '', amount: 1 }, item1: { type: 'IRON_INGOT', name: '', amount: 8 }, stock: 20 }]
        },
        {
            shopName: 'Ann Outlet',
            shopOwner: 'Ann',
            location: '600.0, 64.0, 0.0',
            world: 'World',
            recipes: [{ resultItem: { type: 'EMERALD', name: '', amount: 1 }, item1: { type: 'IRON_INGOT', name: '', amount: 4 }, stock: 20 }]
        }
    ]
};

/** The same flip at three places: Ann runs three alike Iron Mines, the nearest 300 blocks from Ben's Smithy */
const GROUPED_FLIP_SHOP_DATA = {
    data: [
        ...[-3000, 0, 3000].map(x => ({ ...FLIP_SHOP_DATA.data[0], location: `${String(x)}.0, 64.0, 0.0` })),
        FLIP_SHOP_DATA.data[1],
    ]
};

async function loadFlipShopData(page: Page, data: unknown): Promise<void> {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await page.waitForSelector(SELECTOR_TRADE_ROW, { state: 'visible', timeout: 5000 });
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the app is opened at {string} with mock shop data', async ({ page }, query: string) => {
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await page.goto(`./${query}`);
    await page.waitForSelector(SELECTOR_TRADE_ROW, { state: 'visible', timeout: 5000 });
});

Given('the app is loaded with a profitable flip between two players', async ({ page }) => {
    await loadFlipShopData(page, FLIP_SHOP_DATA);
});

Given('the app is loaded with the same flip at three pairs of shops', async ({ page }) => {
    await loadFlipShopData(page, GROUPED_FLIP_SHOP_DATA);
});

Given('the app is loaded with a flip in a named shulker of emerald blocks', async ({ page }) => {
    await loadFlipShopData(page, NAMED_SHULKER_FLIP_DATA);
});

Given('the app is loaded with a profitable flip between two players, but the chest of {string} is full', async ({ page }, shopName: string) => {
    expect(FLIP_SHOP_DATA.data.map(shop => shop.shopName), 'a shop of the flip').toContain(shopName);
    const data = {
        data: FLIP_SHOP_DATA.data.map(shop => (shop.shopName === shopName
            ? { ...shop, recipes: shop.recipes.map(recipe => ({ ...recipe, stock: fullChestStock(recipe.resultItem.type, recipe.resultItem.amount) })) }
            : shop)),
    };
    await loadFlipShopData(page, data);
});

/** Items a mine sells and a smithy buys back for more: a round trip each */
const FLIP_ITEMS = ['IRON_INGOT', 'GOLD_INGOT', 'COPPER_INGOT', 'COAL', 'REDSTONE', 'LAPIS_LAZULI', 'QUARTZ', 'AMETHYST_SHARD', 'FLINT', 'STRING', 'FEATHER', 'LEATHER'];

Given('the app is loaded with many profitable flips', async ({ page }) => {
    const shops = FLIP_ITEMS.flatMap((type, index) => [
        { shopName: `Mine ${String(index)}`, shopOwner: 'Ann', location: `${String(index * 10)}.0, 64.0, 0.0`, world: 'World', recipes: [{ resultItem: { type, name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 10 }] },
        { shopName: `Smithy ${String(index)}`, shopOwner: 'Ben', location: `${String(index * 10)}.0, 64.0, 300.0`, world: 'World', recipes: [{ resultItem: { type: 'EMERALD', name: '', amount: 1 }, item1: { type, name: '', amount: 8 }, stock: 20 }] },
    ]);
    await loadFlipShopData(page, { data: shops });
});

When('I scroll the Round trips down', async ({ page }) => {
    const panel = page.locator('#flips-body');
    await expect(panel.locator('.flip-card')).toHaveCount(FLIP_ITEMS.length);
    const top = await panel.evaluate((element) => {
        element.scrollTop = element.scrollHeight / 2;
        return element.scrollTop;
    });
    expect(top).toBeGreaterThan(0);
    flipsScrolledTo.set(page, top);
});

/** Where the Round trips were scrolled to */
const flipsScrolledTo = new WeakMap<Page, number>();

When('I count the history entries the page adds', async ({ page }) => {
    await page.evaluate(() => {
        const counted = globalThis as unknown as { __pushes: number };
        counted.__pushes = 0;
        const push = history.pushState.bind(history);
        history.pushState = (...arguments_: Parameters<History['pushState']>) => {
            counted.__pushes++;
            push(...arguments_);
        };
    });
});

/** The shop whose button was pressed */
const shopsShown = new WeakMap<Page, string>();

When('I show the shop of step {int} of flip {int} on the map', async ({ page }, step: number, card: number) => {
    const shop = page.locator('#flips-body .flip-card').nth(card - 1).locator('.flip-shop').nth(step - 1);
    shopsShown.set(page, await shop.innerText());
    await shop.click();
});

Then('one map opened, on that shop', async ({ page }) => {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText(shopsShown.get(page) ?? '-');
    expect(await page.evaluate(() => (globalThis as unknown as { __pushes: number }).__pushes)).toBe(1);
});

Then('the Round trips show where I left them', async ({ page }) => {
    await expect(page.locator('#flips-dialog').getByRole('tab', { name: 'Round trips' })).toHaveAttribute('aria-selected', 'true');
    const panel = page.locator('#flips-body');
    await expect(panel).toBeVisible();
    await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBe(flipsScrolledTo.get(page));
});

// ============================================================================
// Shop filter
// ============================================================================

When('I type {string} in the want field', async ({ page }, text: string) => {
    await page.locator('#searchWant').fill(text);
});

Then('I should see a shop suggestion {string} with {string}', async ({ page }, name: string, detail: string) => {
    const option = page.locator('#searchWant-suggestions .search-suggestion-action', { hasText: name });
    await expect(option).toBeVisible();
    await expect(option).toContainText(detail);
});

When('I choose the shop suggestion {string}', async ({ page }, name: string) => {
    await page.locator('#searchWant-suggestions .search-suggestion-action', { hasText: name }).click();
});

Then('the shop filter should show {string}', async ({ page }, label: string) => {
    await expect(page.locator(`${SELECTOR_SHOP_PILL} .scope-pill-label`)).toHaveText(label);
});

Then('the shop filter should be hidden', async ({ page }) => {
    await expect(page.locator(SELECTOR_SHOP_PILL)).toHaveCount(0);
});

When('I remove the shop filter', async ({ page }) => {
    await page.locator(`${SELECTOR_SHOP_PILL} .scope-pill-clear`).click();
});

Then('{int} trade(s) should be displayed', async ({ page }, count: number) => {
    await expect(page.locator(SELECTOR_TRADE_ROW)).toHaveCount(count);
});

Then('more than {int} trade(s) should be displayed', async ({ page }, count: number) => {
    await expect.poll(() => page.locator(SELECTOR_TRADE_ROW).count()).toBeGreaterThan(count);
});

Then('the address should contain {string}', async ({ page }, text: string) => {
    await expect.poll(() => page.url()).toContain(text);
});

Then('the address should not contain {string}', async ({ page }, text: string) => {
    await expect.poll(() => page.url()).not.toContain(text);
});

// ============================================================================
// Shop info on the map
// ============================================================================

When('I open the map for the {string} trade', async ({ page }, item: string) => {
    await page.locator(SELECTOR_TRADE_ROW, { hasText: item }).first().locator('.distance').click();
});

Then('the map should show the shop {string} by {string}', async ({ page }, shop: string, owner: string) => {
    const tooltip = page.locator('#map-container .map-shop-tooltip--selected');
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator('strong')).toHaveText(shop);
    await expect(tooltip).toContainText(owner);
});

When('I click the map\'s {string} button', async ({ page }, label: string) => {
    await page.locator('.context-menu .map-shop-trades-btn', { hasText: label }).click();
});

When('I click the shop {string} on the map', async ({ page }, shop: string) => {
    // Shop dots are drawn on a canvas, so click the dot through the map that the app exposes for tests
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    const clicked = await page.evaluate((name) => {
        interface Dot { getTooltip?: () => { getContent: () => unknown } | undefined; fire: (type: string) => void }
        const map = (globalThis as unknown as { __leafletMap: { eachLayer: (callback: (layer: Dot) => void) => void } }).__leafletMap;
        let target: Dot | undefined;
        map.eachLayer(layer => {
            // The tooltip content is a function that renders the label element on demand
            const tooltipContent = layer.getTooltip?.()?.getContent();
            const content: unknown = typeof tooltipContent === 'function' ? tooltipContent(layer) : tooltipContent;
            if (content instanceof HTMLElement && content.querySelector('strong')?.textContent === name) { target = layer; }
        });
        target?.fire('click');
        return target !== undefined;
    }, shop);
    expect(clicked).toBe(true);
});

Then('the map coordinates should read {string}', async ({ page }, text: string) => {
    await expect(page.locator('#map-coords')).toHaveText(text);
});

// ============================================================================
// Flip finder
// ============================================================================

When('I open the Opportunities dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Opportunities: bargains and flips' }).click();
    await expect(page.getByRole('dialog', { name: 'Opportunities' })).toBeVisible();
});

When('I open the Round trips tab of the Opportunities dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'Opportunities: bargains and flips' }).click();
    await page.locator('#flips-dialog').getByRole('tab', { name: 'Round trips' }).click();
    await expect(page.locator('#flips-body')).toBeVisible();
});

Then('I should see {int} flip(s)', async ({ page }, count: number) => {
    await expect(page.locator('.flip-card')).toHaveCount(count);
});

Then('the Round trips tab should say {string}', async ({ page }, text: string) => {
    await expect(page.locator('#flips-body')).toHaveText(text);
});

Then('the flip\'s first line should read {string}', async ({ page }, text: string) => {
    // What the card shows, without the text only a screen reader reads
    const head = page.locator('.flip-card').first().locator('.flip-head');
    await expect.poll(() => head.evaluate((element) => {
        const shown = element.cloneNode(true);
        if (!(shown instanceof Element)) { return ''; }
        for (const hidden of shown.querySelectorAll('.visually-hidden')) { hidden.remove(); }
        return (shown.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
    })).toBe(text);
});

Then('the Round trips tab should only hold the cards, without explanations', async ({ page }) => {
    const body = page.locator('#flips-body');
    await expect(body.locator(':scope > *')).toHaveCount(1);
    await expect(body.locator(':scope > .flip-list')).toBeVisible();
    await expect(page.locator('#flips-dialog')).not.toContainText('Each card is one trip');
});

Then('step {int} of the flip should read {string}', async ({ page }, step: number, text: string) => {
    const row = page.locator('.flip-card').first().locator('.flip-step').nth(step - 1);
    await expect(row.locator('.flip-step-text')).toHaveText(text);
});

Then('step {int} of the flip should stress what you get, {string}', async ({ page }, step: number, text: string) => {
    const row = page.locator('.flip-card').first().locator('.flip-step').nth(step - 1);
    await expect(row.locator('.trade-get')).toHaveText(text);
    const weight = (locator: Locator): Promise<number> => locator.evaluate(node => Number(getComputedStyle(node).fontWeight));
    const [give, get] = await Promise.all([weight(row.locator('.trade-give')), weight(row.locator('.trade-get'))]);
    expect(get).toBeGreaterThan(give);
});

Then('step {int} of the flip should show the shop\'s trade {string} in its tooltip', async ({ page }, step: number, detail: string) => {
    const row = page.locator('.flip-card').first().locator('.flip-step').nth(step - 1);
    await expect(row.locator('.flip-step-trade')).toHaveAttribute('title', `The shop's trade: ${detail}`);
});

Then('the flip should show {string} for {string}', async ({ page }, count: string, tooltip: string) => {
    const chip = page.locator('.flip-card').first().locator('.flip-count');
    await expect(chip.locator('[aria-hidden="true"]')).toHaveText(count);
    await expect(chip).toHaveAttribute('title', tooltip);
});

Then('the flip\'s distance should read {string}', async ({ page }, text: string) => {
    await expect(page.locator('.flip-card').first().locator('.flip-meta')).toHaveText(text);
});

Then('the flip\'s {string} button should say {string}', async ({ page }, label: string, tooltip: string) => {
    await expect(page.locator('.flip-card').first().locator('.flip-add', { hasText: label })).toHaveAttribute('title', tooltip);
});

When('I add the flip to the cart', async ({ page }) => {
    const button = page.locator('.flip-card').first().locator('.flip-add');
    await button.click();
    await expect(button).toHaveText('✓ In cart');
});

Then('the cart badge should show {int}', async ({ page }, count: number) => {
    await expect(page.locator('#cart-badge')).toHaveText(String(count));
});

Then('the cart should list the shops {string} and {string}', async ({ page }, first: string, second: string) => {
    await page.keyboard.press('Escape');
    await page.locator('#open-cart').click();
    const shops = page.locator('#cart-items .cart-item-shop');
    await expect(shops).toHaveCount(2);
    await expect(shops.filter({ hasText: first })).toHaveCount(1);
    await expect(shops.filter({ hasText: second })).toHaveCount(1);
});
