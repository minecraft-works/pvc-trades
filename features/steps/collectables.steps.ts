/**
 * Step definitions for the Collectables page (ADR-057): the server's own
 * items in the shops, drawn as the game draws them, with who sells them and
 * who takes them as payment
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { mockShopData, openApp } from '../../tests/helpers/app';
import { HISTORY_COLLECTABLES_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockItemTextures } from '../../tests/helpers/item-texture-mocks';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { refreshShopDataWith } from './helpers/dynamic-data';
import { HISTORY_URL } from './helpers/map-art';
import { failUntilBack } from './helpers/outage';
import { leaveSearchFields } from './helpers/search-fields';

const PAGE = '#collectables-page';

/** What the page asked the texture hosts for, per test */
const asked = new WeakMap<Page, { readonly ranges: string[]; readonly files: string[] }>();

/**
 * A shop of the test data
 * @param shopName - Its name tag
 * @param x - Where it is
 * @param recipes - Its trades
 * @returns The shop
 */
function shop(shopName: string, x: number, recipes: readonly unknown[]): unknown {
    return { shopName, recipes, shopOwner: 'Ann', location: `${String(x)}.0, 64.0, 10.0`, world: 'World' };
}

/**
 * A card of the page
 * @param page - Page
 * @param name - Its item's name
 * @returns Locator
 */
function card(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .collectable`).filter({ has: page.locator('.collectable-name', { hasText: new RegExp(`^${name}$`, 'iu') }) });
}

/**
 * The names the cards show, in order
 * @param page - Page
 * @returns Them
 */
async function cardNames(page: Page): Promise<string[]> {
    return page.locator(`${PAGE} .collectable-name`).allTextContents();
}

/**
 * The shops of the test data
 * @param names - The items' names
 * @param names.poop - The dye's
 * @param names.helmet - The helmet's
 * @param names.certificate - The certificate's
 * @param claims - How many trades take the certificate: 2, or 1 when one is gone
 * @returns The shops
 */
function collectableShops({ poop, helmet, certificate }: { readonly poop: string; readonly helmet: string; readonly certificate: string }, claims = 2): unknown[] {
    const diamond = { type: 'DIAMOND', name: '', amount: 1 };
    const book = {
        type: 'BOOK', name: certificate, amount: 2, enchant: { 'minecraft:efficiency': 1 },
        lore: ['This is a certificate that', 'Use it to buy a claim block at the spawn'],
    };
    return [
        shop('Museum', 100, [{
            resultItem: { type: 'BROWN_DYE', name: poop, amount: 1, lore: ['\u00A75Pray to our only lord N\u00A75\u00A7ke\u00A75rchius'], enchant: { 'minecraft:vanishing_curse': 1 } },
            item1: diamond, stock: 3,
        }]),
        shop('Armory', 200, [
            { resultItem: { type: 'NETHERITE_HELMET', name: helmet, amount: 1, lore: ['\u00A77Part of the Warden set'], enchant: { 'minecraft:protection': 5 } }, item1: { ...diamond, amount: 10 }, stock: 2 },
            { resultItem: diamond, item1: { type: 'EMERALD', name: '', amount: 2 }, stock: 9 },
        ]),
        shop('Claims', 300, [
            { resultItem: { ...diamond, amount: 4 }, item1: book, stock: 5 },
            { resultItem: { ...diamond, amount: 9 }, item1: { ...book, amount: 4 }, stock: 5 },
        ].slice(0, claims)),
    ];
}

Given('shops trade {string}, a {string} helmet and the {string}, and plain diamonds', async ({ page }, poop: string, helmet: string, certificate: string) => {
    await mockShopData(page, { data: collectableShops({ poop, helmet, certificate }) });
});

When('the shop data refreshes with one trade of {string} gone', async ({ page }, certificate: string) => {
    await refreshShopDataWith(page, { data: collectableShops({ poop: 'Nerchius Poop', helmet: 'Revenge', certificate }, 1) });
});

Given('the game\'s textures can be read', async ({ page }) => {
    asked.set(page, await mockItemTextures(page));
});

Given('the game\'s textures can\'t be had', async ({ page }) => {
    asked.set(page, await mockItemTextures(page, { jar: 'down', files: 'down' }));
});

Given('the list of the game\'s textures can\'t be had until the connection is back', async ({ page }) => {
    await failUntilBack(page, '**/item-textures.json', route => route.abort('internetdisconnected'));
});

Given('the game\'s jar answers with the whole file', async ({ page }) => {
    asked.set(page, await mockItemTextures(page, { jar: 'whole', files: 'up' }));
});

Given('the screen is a phone\'s, {int} pixels wide', async ({ page }, width: number) => {
    await page.setViewportSize({ width, height: 844 });
});

Given('the app is open at {string}', async ({ page }, address: string) => {
    await openApp(page, address);
    await expect(page.locator(PAGE)).toBeVisible();
});

When('I open the Collectables view', async ({ page }) => {
    await page.locator('#view-tab-collectables:enabled').click();
    await expect(page.locator(PAGE)).toBeVisible();
    await expect(page).toHaveURL(/#collectables$/u);
});

When('I show only the collectables in the shops of the search', async ({ page }) => {
    // An open (or opening) field list would catch the click: leave the field first
    await leaveSearchFields(page);
    await page.locator(`${PAGE} .dialog-segment`, { hasText: 'In shops' }).click();
});

Then('the collectables are {string}', async ({ page }, name: string) => {
    await expect.poll(() => cardNames(page)).toEqual([name]);
});

Then('the collectables are {string}, {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string, fourth: string) => {
    await expect.poll(() => cardNames(page)).toEqual([first, second, third, fourth]);
    // The chosen filter counts what it shows
    await expect(page.locator(`${PAGE} .dialog-segment[aria-checked="true"] .dialog-segment-count`)).toHaveText('4');
});

Then('the filter can\'t show unsold collectables, because {string}', async ({ page }, reason: string) => {
    const unsold = page.locator(`${PAGE} .dialog-segment`, { hasText: /^All/u });
    await expect(unsold).toBeDisabled();
    await expect(unsold).toHaveAttribute('title', reason);
    await expect(page.locator(`${PAGE} .dialog-segment`, { hasText: 'In shops' })).toHaveAttribute('aria-checked', 'true');
});

Then('the category titles stick under the search and the bar while they show, at the window\'s top while they\'re away', async ({ page }) => {
    // The page is too short to scroll: once the bar is measured, its two states are set as rendering/top-bar-view.ts sets them
    await expect(page.locator(`${PAGE} .collectables-group-title`).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--gallery-bar-height'))).not.toBe('');
    const tops = await page.evaluate((selector) => {
        const titles = [...document.querySelectorAll(selector)];
        const read = (state: string): { readonly sticky: readonly string[]; readonly places: readonly number[] } => {
            document.documentElement.dataset['topBar'] = state;
            return {
                sticky: titles.map(title => `${getComputedStyle(title).position} ${getComputedStyle(title).top}`),
                places: titles.map(title => Math.round(title.getBoundingClientRect().top)),
            };
        };
        // Where the search shows: under the body's padding on a desktop, at the window's top on a phone
        const shownAt = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-bar-top')) || 0;
        const header = shownAt + (document.querySelector<HTMLElement>('body > header')?.offsetHeight ?? 0);
        const bar = document.querySelector<HTMLElement>('#collectables-page > .gallery-bar');
        const tucked = read('tucked');
        // A title standing in the bar (the first, on a wide screen) sticks where it stands, as far up in it
        const barFoot = Math.round(bar?.getBoundingClientRect().bottom ?? 0);
        const under = tucked.places.map(top => `sticky ${String(header + (bar?.offsetHeight ?? 0) - Math.max(0, barFoot - top))}px`);
        return { shown: read('shown'), tucked, under };
    }, `${PAGE} .collectables-group-title`);
    expect(tops.shown.sticky.length).toBeGreaterThan(0);
    expect(tops.shown.sticky).toEqual(tops.under);
    expect(new Set(tops.tucked.sticky)).toEqual(new Set(['sticky 0px']));
    // At the page's top neither state moves a title from its place
    expect(tops.shown.places).toEqual(tops.tucked.places);
});

Then('they are grouped as {string}, {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string, fourth: string) => {
    await expect(page.locator(`${PAGE} .collectables-group-title`)).toHaveText([`${first}1`, `${second}1`, `${third}1`, `${fourth}1`]);
});

Then('{string} says it was not seen yet, without a trades button or a place', async ({ page }, name: string) => {
    await expect(card(page, name).locator('.collectable-seen')).toHaveText('Not seen yet');
    await expect(card(page, name).locator('.collectable-trades-button, .collectable-place-button')).toHaveCount(0);
});

Then('{string} is drawn as the game\'s brown dye, glinting, its name in the site\'s text', async ({ page }, name: string) => {
    const found = card(page, name);
    await expect(found.locator('.item-icon[data-drawn] .item-icon-layer')).toHaveCount(1);
    // The dye's own texture, out of the jar: no other host was asked
    expect(asked.get(page)?.files).toEqual([]);
    const text = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-text').trim());
    await expect(found.locator('.collectable-name')).toHaveText(name);
    expect(await found.locator('.collectable-name').evaluate(element => getComputedStyle(element).color))
        .toBe(await page.evaluate((color) => {
            const probe = Object.assign(document.createElement('span'), { style: `color: ${color}` });
            document.body.append(probe);
            const value = getComputedStyle(probe).color;
            probe.remove();
            return value;
        }, text));
    // The poop is cursed: it glints, only on its pixels (the mask at the item's pixels), the glint itself smooth as in the game
    await expect(found.locator('.item-glint')).toHaveCount(1);
    await expect(found.locator('.item-glint')).toHaveCSS('image-rendering', 'pixelated');
    await expect(found.locator('.item-glint .item-glint-texture')).toHaveCSS('image-rendering', 'auto');
});

Then('its lore is in the game\'s purple, with scrambled letters where the game scrambles them', async ({ page }) => {
    const lore = card(page, 'Nerchius Poop').locator('.collectable-line').first();
    await expect(lore.locator('span').first()).toHaveCSS('color', 'rgb(170, 0, 170)');
    await expect(lore.locator('span').first()).toHaveText('Pray to our only lord N');
    const scrambled = lore.locator('.mc-obfuscated');
    await expect(scrambled).toHaveCount(1);
    await expect(scrambled).not.toHaveText('e');
    await expect(scrambled).toHaveText(/^\S$/u);
});

Then('{string} is drawn with the game\'s texture, read from the jar in small ranges', async ({ page }, name: string) => {
    await expect(card(page, name).locator('.item-icon[data-drawn] .item-icon-layer')).toHaveCount(1);
    const ranges = asked.get(page)?.ranges ?? [];
    expect(ranges.length).toBeGreaterThan(0);
    for (const range of ranges) {
        const [from = 0, to = Number.POSITIVE_INFINITY] = (/^bytes=(\d+)-(\d+)$/u.exec(range) ?? []).slice(1).map(Number);
        expect(to - from, `the range ${range}`).toBeLessThan(2048);
    }
    // Nothing came from the copy: the jar answered
    expect(asked.get(page)?.files.filter(url => url.includes('mcasset'))).toEqual([]);
});

Then('{string} is drawn with the game\'s texture', async ({ page }, name: string) => {
    await expect(card(page, name).locator('.item-icon[data-drawn] .item-icon-layer')).toHaveCount(1);
    expect(asked.get(page)?.files.some(url => url.endsWith('/textures/item/netherite_helmet.png'))).toBe(true);
});

Then('{string} lists its enchantment {string} and nothing but its name, lore and {int} trade(s)', async ({ page }, name: string, enchantment: string, count: number) => {
    const found = card(page, name);
    await expect(found.locator('.collectable-line', { hasText: enchantment })).toBeVisible();
    await expect(found.locator('button')).toHaveText([String(count)]);
    const label = count === 1 ? `1 trade of ${name}` : `${String(count)} trades of ${name}`;
    await expect(found.locator('.collectable-trades-button')).toHaveAccessibleName(label);
    await expect(found.locator('.collectable-trade, .collectable-meta, .dialog-button')).toHaveCount(0);
});

When('I press {string} of {string}', async ({ page }, label: string, name: string) => {
    await card(page, name).getByRole('button', { name: new RegExp(`^${label.replace(' →', '')}`, 'u') }).click();
});

Then('the results list {int} trades', async ({ page }, count: number) => {
    await expect(page.locator('.trade-row')).toHaveCount(count);
});
Then('the view says no collectables match the search', async ({ page }) => {
    await expect(page.locator(`${PAGE} .collectables-empty`)).toHaveText('No collectables match your search.');
});

Then('the trades show again and the address has no {string}', async ({ page }, fragment: string) => {
    await expect(page.locator(PAGE)).toBeHidden();
    await expect(page.locator('#table-container')).toBeVisible();
    expect(page.url()).not.toContain(fragment);
});

Then('every row shows its item\'s first letter', async ({ page }) => {
    await expect(page.locator(`${PAGE} .item-icon-letter`)).toHaveText(['R', 'P', 'D', 'N']);
    await expect(page.locator(`${PAGE} .item-icon[data-drawn]`)).toHaveCount(0);
});

Then('the Collectables view shows and the {string} tab has the focus', async ({ page }, name: string) => {
    await expect(page.locator(PAGE)).toBeVisible();
    await expect(page.getByRole('tab', { name: new RegExp(`^${name}`, 'u') })).toBeFocused();
});

Then('the tiles stand two across the page', async ({ page }) => {
    const width = page.viewportSize()?.width ?? 0;
    // Each tile takes half the page, less the gap between them and the page's padding
    await expect.poll(async () => {
        const box = await page.locator(`${PAGE} .collectable`).first().boundingBox();
        return Math.round(box?.width ?? 0);
    }).toBeGreaterThan(width / 2 - 30);
    const box = await page.locator(`${PAGE} .collectable`).first().boundingBox();
    expect(box?.width ?? Infinity).toBeLessThan(width / 2);
});

Then('the page\'s buttons are at least {int} pixels tall', async ({ page }, height: number) => {
    await expect(page.locator(`${PAGE} .collectable`).first()).toBeVisible();
    const heights = await page.locator(`${PAGE} button, ${PAGE} select`).evaluateAll(elements => elements
        .filter(element => element.getClientRects().length > 0)
        .map(element => element.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(0);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(height);
});

Given('players\' game mods saw {string} in an item frame and a {string} no shop trades', async ({ page }, hung: string, unknown: string) => {
    const poop = { type: 'BROWN_DYE', lore: ['\u00A75Pray to our only lord N\u00A75\u00A7ke\u00A75rchius'], enchant: { 'minecraft:vanishing_curse': 1 } };
    await setupColoredTileMocks(page);
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
    await page.route(HISTORY_COLLECTABLES_ROUTE_PATTERN, route => route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { v: 1, items: [
            { ...poop, name: hung, first: 100, last: 200, places: [{ x: 812, y: 70, z: -1204, world: 'overworld' }] },
            { ...poop, name: unknown, first: 200, last: 300, lore: ['\u00A76Only the worthy'] },
        ] },
    }));
});

Then('the collectables of kind {string} are {string} and {string}', async ({ page }, kind: string, first: string, second: string) => {
    const group = page.locator(`${PAGE} .collectables-group`, { has: page.locator('.collectables-group-title', { hasText: kind }) });
    await expect(group.locator('.collectable-name')).toHaveText([first, second]);
});

Given('players\' game mods saw a vote potion {string} with custom effects', async ({ page }, name: string) => {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
    await page.route(HISTORY_COLLECTABLES_ROUTE_PATTERN, route => route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { v: 1, items: [{
            type: 'LINGERING_POTION',
            name,
            lore: [],
            enchant: {},
            color: 0x28_B8_88,
            effects: [
                { id: 'minecraft:instant_damage', amplifier: 2, duration: 220 },
                { id: 'minecraft:jump_boost', amplifier: 252, duration: 80 },
            ],
            first: 1,
            last: 2,
            places: [],
        }] },
    }));
});

Then('the collectables of kind {string} are {string}', async ({ page }, kind: string, only: string) => {
    const group = page.locator(`${PAGE} .collectables-group`, { has: page.locator('.collectables-group-title', { hasText: kind }) });
    await expect(group.locator('.collectable-name')).toHaveText([only]);
});

Then('{string} lists its effects {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    await expect(card(page, name).locator('.collectable-line')).toHaveText([first, second]);
});

Then('{string} has no trades button or seen label', async ({ page }, name: string) => {
    await expect(card(page, name)).toBeVisible();
    await expect(card(page, name).locator('.collectable-seen')).toHaveCount(0);
    await expect(card(page, name).locator('.collectable-trades-button')).toHaveCount(0);
});

When('I sort the collectables by {string}', async ({ page }, label: string) => {
    await page.locator(`${PAGE} [aria-label="Sort by"] .dialog-segment`, { hasText: label }).click();
});

When('I press {string} on the collectables sort', async ({ page }, key: string) => {
    await page.locator(`${PAGE} [aria-label="Sort by"] [aria-checked="true"]`).focus();
    await page.keyboard.press(key);
});

When('I tap the {string} collectables sort', async ({ page }, label: string) => {
    await page.locator(`${PAGE} [aria-label="Sort by"] .dialog-segment`, { hasText: label }).tap();
});

Then('the collectables are {string}, {string}, {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string, fourth: string, fifth: string) => {
    await expect.poll(() => cardNames(page)).toEqual([first, second, third, fourth, fifth]);
    await expect(page.locator(`${PAGE} .collectables-group-title`)).not.toHaveCount(0);
});

Then('the collectables are {string}, {string}, {string}, {string} and {string} without group dividers', async ({ page }, first: string, second: string, third: string, fourth: string, fifth: string) => {
    await expect.poll(() => cardNames(page)).toEqual([first, second, third, fourth, fifth]);
    await expect(page.locator(`${PAGE} .collectables-group-title`)).toHaveCount(0);
});

/**
 * A row's button to where its item was seen
 * @param page - Page
 * @param name - The item's name
 * @returns Locator
 */
function placeButton(page: Page, name: string): Locator {
    return card(page, name).getByRole('button', { name: new RegExp(`^Where ${name} was seen`, 'u') });
}

Given('players\' game mods saw a {string} placed at 3 places, 2 in the Overworld and 1 in the End', async ({ page }, name: string) => {
    await setupColoredTileMocks(page);
    await mockConfigRoute(page, { historyUrl: HISTORY_URL });
    const places = [{ x: 100, y: 64, z: 100, world: 'overworld' }, { x: -2000, y: 64, z: 1500, world: 'overworld' }, { x: 0, y: 66, z: 0, world: 'the_end' }];
    const type = name.toUpperCase().replaceAll(' ', '_');
    await page.route(HISTORY_COLLECTABLES_ROUTE_PATTERN, route => route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { v: 1, items: [{ type, name: '', first: 1, last: 2, places }] },
    }));
});

When('I press where {string} was seen', async ({ page }, name: string) => {
    await placeButton(page, name).click();
});

When('I press Enter on where {string} was seen', async ({ page }, name: string) => {
    await placeButton(page, name).focus();
    await page.keyboard.press('Enter');
});

When('I tap where {string} was seen', async ({ page }, name: string) => {
    await placeButton(page, name).tap();
});

Then('the focus is on where {string} was seen', async ({ page }, name: string) => {
    await expect(placeButton(page, name)).toBeFocused();
});

Then('{string} has no place to show on the map', async ({ page }, name: string) => {
    await expect(card(page, name)).toBeVisible();
    await expect(card(page, name).locator('.collectable-place-button')).toHaveCount(0);
});

Then(/^the place button of "([^"]+)" counts (\d+) places?$/u, async ({ page }, name: unknown, count: unknown) => {
    await expect(placeButton(page, String(name))).toHaveText(String(count));
    if (String(count) !== '1') { await expect(placeButton(page, String(name))).toHaveAccessibleName(`Where ${String(name)} was seen: ${String(count)} places`); }
});

Then('the map has no legend of deals: places have none', async ({ page }) => {
    await expect(page.locator('#map-dialog .map-legend')).toHaveCount(0);
});

Then('the map is titled {string} and says {string}', async ({ page }, title: string, text: string) => {
    await expect(page.locator('#map-title')).toHaveText(title);
    await expect(page.locator('#map-coords')).toHaveText(text);
});

Then('the map shows {string} at {string}', async ({ page }, name: string, coordinates: string) => {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText(name);
    await expect(page.locator('#map-coords')).toContainText(coordinates);
});
Then('{string} offers {int} trade(s)', async ({ page }, name: string, count: number) => {
    const button = card(page, name).locator('.collectable-trades-button');
    await expect(button).toHaveText(String(count));
    const label = count === 1 ? `1 trade of ${name}` : `${String(count)} trades of ${name}`;
    await expect(button).toHaveAccessibleName(label);
});

/** The texture list held back, by page, until the test lets it through */
const heldIndex = new WeakMap<Page, () => void>();

Given('the game\'s textures can be read, but their list is slow to arrive', async ({ page }) => {
    asked.set(page, await mockItemTextures(page));
    const arrived = new Promise<void>((resolve) => { heldIndex.set(page, resolve); });
    // Added later, it is asked first; it lets the list through to the mock once released
    await page.route('**/item-textures.json', async (route) => {
        await arrived;
        await route.fallback();
    });
});

When('the list of the game\'s textures arrives', ({ page }) => {
    heldIndex.get(page)?.();
});

Then('the view shows placeholder tiles while it loads', async ({ page }) => {
    const loading = page.locator(`${PAGE} .collectables-loading`);
    await expect(loading).toHaveAttribute('role', 'status');
    await expect(loading).toHaveAttribute('aria-busy', 'true');
    await expect(loading).toHaveText(/Loading collectables/u);
    const tiles = page.locator(`${PAGE} .collectable.view-placeholder`);
    expect(await tiles.count()).toBeGreaterThan(4);
    // Each where and as large as a tile: the shimmer runs over it
    const [tile, icon] = await Promise.all([tiles.first().boundingBox(), tiles.first().locator('.item-icon').boundingBox()]);
    expect(tile?.height ?? 0).toBeGreaterThan((icon?.height ?? 0) * 2);
    expect(await tiles.first().evaluate(element => getComputedStyle(element, '::after').content)).not.toBe('none');
});
