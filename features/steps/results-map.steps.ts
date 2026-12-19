/**
 * Step definitions for the results map (ADR-043). Nobody is online unless a
 * scenario adds players: the player list is mocked, so the map never reaches
 * the real Worker.
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { mockShopData, openApp } from '../../tests/helpers/app';
import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { type MultiPlayerMock,setupMultiPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { leaveSearchFields } from './helpers/search-fields';

const RESULTS_ROW = '#map-shop-info .map-shop-results li:not(.map-result-more)';

/**
 * Open the results map and wait for Leaflet
 * @param page
 * @param players - Players online; nobody without
 */
async function openResultsMap(page: Page, players?: MultiPlayerMock): Promise<void> {
    await (players ? setupMultiPlayerApiMock(page, players) : page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify({ players: [] }),
    })));
    // An open (or opening) field list would catch the click: leave the field first
    await leaveSearchFields(page);
    await page.locator('#view-tab-map:enabled').click();
    await expect(page.locator('#map-dialog')).toBeVisible();
    // The map appears once Leaflet has loaded
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
}

When('I open the results map', async ({ page }) => {
    await openResultsMap(page);
});

When('I open the results map with the players online', async ({ page, multiPlayerMock }) => {
    await openResultsMap(page, multiPlayerMock);
});

Then('the results map shows its shops above the player {string}', async ({ page }, name: string) => {
    const player = page.locator(`#map-container .leaflet-player-marker[data-player="${name}"]`);
    await expect(player).toBeVisible();
    // Only named on hover: the shops are the point
    await expect(player.locator('.player-name')).toBeHidden();
    const playerZ = Number(await player.evaluate(element => getComputedStyle(element).zIndex));
    const dots = await page.locator('#map-container .shop-dot-marker').evaluateAll(elements => elements.map(element => {
        const dot = element.querySelector('.shop-dot');
        return {
            z: Number(getComputedStyle(element).zIndex),
            width: element.getBoundingClientRect().width,
            ring: dot ? getComputedStyle(dot).borderTopColor : '',
        };
    }));
    expect(dots.length).toBeGreaterThan(0);
    for (const dot of dots) {
        expect(dot.z).toBeGreaterThan(playerZ);
        // Big enough to tap (22 px), with the white ring that shows on any terrain
        expect(dot.width).toBeGreaterThan(16);
        expect(dot.ring).toBe('rgb(255, 255, 255)');
    }
});

/**
 * Channels of a computed `rgb()`/`rgba()` colour
 * @param colour - Computed colour
 * @returns Red, green and blue
 */
const rgbChannels = (colour: string): number[] => (colour.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number);

Then('the results map colours the players {string} and {string} unlike its legend', async ({ page }, onMap: string, offMap: string) => {
    // A player is no shop: grey, and far from the deal colours and the plain shop dot alike
    const legend = await page.locator('#map-dialog .map-legend-dot').evaluateAll(dots => dots.map(dot => getComputedStyle(dot).backgroundColor));
    expect(legend).toHaveLength(3);
    const players = [
        page.locator(`#map-container .leaflet-player-marker[data-player="${onMap}"] .player-dot`),
        page.locator(`#map-dialog .player-edge-marker[data-player="${offMap}"]`),
    ];
    for (const player of players) {
        await expect(player).toBeVisible();
        const colour = rgbChannels(await player.evaluate(element => getComputedStyle(element).backgroundColor));
        expect(Math.max(...colour) - Math.min(...colour), `${colour.join(', ')} is grey`).toBeLessThan(30);
        for (const legendColour of legend) {
            const distance = Math.hypot(...rgbChannels(legendColour).map((channel, index) => channel - (colour[index] ?? 0)));
            expect(distance, `${colour.join(', ')} stands apart from ${legendColour}`).toBeGreaterThan(40);
        }
    }
});

Then('the results map explains the dot colours', async ({ page }) => {
    await expect(page.locator('#map-dialog .map-legend')).toBeVisible();
});

Then('the results map is titled {string}', async ({ page }, text: string) => {
    await expect(page.locator('#map-title')).toHaveText(text);
});

/**
 * An elytra shop of the grouping scenario
 * @param shopName - Its name; the owner is "<name> Owner"
 * @param location - "x, y, z"
 * @param diamonds - Its price
 * @returns Raw shop data
 */
const elytraShop = (shopName: string, location: string, diamonds = 20): Record<string, unknown> => ({
    shopName,
    shopOwner: `${shopName} Owner`,
    location,
    world: 'World',
    recipes: [{
        resultItem: { type: 'ELYTRA', name: 'Elytra', amount: 1 },
        item1: { type: 'DIAMOND', name: 'Diamond', amount: diamonds },
        stock: 2,
    }],
});

Given('the app is loaded with elytra shops at spawn and one far away', async ({ page }) => {
    await setupColoredTileMocks(page);
    // Two shops on the same spot (one above the other) never separate: the fan sets them apart
    await mockShopData(page, { data: [
        elytraShop('Ground Elytras', '0.0, 64.0, 0.0'),
        elytraShop('Upper Elytras', '0.0, 70.0, 0.0'),
        elytraShop('East Elytras', '3.0, 64.0, 0.0'),
        elytraShop('South Elytras', '0.0, 64.0, 3.0'),
        elytraShop('Far Elytras', '3000.0, 64.0, 3000.0'),
    ] });
    await openApp(page);
});

const groupDot = (page: Page, count: number): Locator =>
    page.locator('#map-container .shop-dot-marker--group').filter({ has: page.locator('.shop-dot-count', { hasText: new RegExp(`^${String(count)}$`) }) });

Then('the results map shows a dot for {int} shops', async ({ page }, count: number) => {
    await expect(groupDot(page, count)).toHaveCount(1);
});

Then('the results map shows no grouped dot', async ({ page }) => {
    await expect(page.locator('#map-container .shop-dot-marker--group')).toHaveCount(0);
});

When('I click the dot for {int} shops', async ({ page }, count: number) => {
    await page.evaluate(() => { Object.assign(globalThis, { __zoomBefore: (globalThis as unknown as { __leafletMap: { getZoom: () => number } }).__leafletMap.getZoom() }); });
    await groupDot(page, count).click();
});

Then('the results map says {string}', async ({ page }, text: string) => {
    await expect(page.locator('#map-coords')).toHaveText(text);
});

Then(/^the results map shows (\d+) shop dots?$/, async ({ page }, count: string) => {
    await expect(page.locator('#map-container .shop-dot-marker')).toHaveCount(Number(count));
});

Then('the results map offers no other world', async ({ page }) => {
    await expect(page.locator('#map-world-toggle')).toBeHidden();
});

/** The step's selectors for the trade rows */
const NETHER_ROW = '.trade-row[data-world*="nether" i]';

Given('the app is loaded with 300 overworld elytra shops and a dearer one in the Nether', async ({ page }) => {
    await setupColoredTileMocks(page);
    const shops = Array.from({ length: 300 }, (_, index) => elytraShop(`Elytras ${String(index)}`, `${String(index * 20)}.0, 64.0, 1000.0`));
    // Twice the price: the worst deal, so the last row and past the map's 300 shops
    const nether = { ...elytraShop('Nether Elytras', '100.0, 64.0, 100.0', 40), world: 'World_nether' };
    await mockShopData(page, { data: [...shops, nether] });
    await openApp(page);
});

/**
 * Wait for Leaflet's map in the open map dialog
 * @param page
 */
async function waitForMap(page: Page): Promise<void> {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
}

When('I click the row of the Nether shop', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    // An open (or opening) field list would catch the click: leave the field first
    await leaveSearchFields(page);
    // The virtual list only draws the rows in view: scroll down until the last one shows
    await expect.poll(async () => {
        await page.evaluate(() => {
            for (const element of [document.scrollingElement, document.querySelector('#results'), document.querySelector('#table-container')]) {
                if (element) { element.scrollTop = element.scrollHeight; }
            }
        });
        return page.locator(NETHER_ROW).count();
    }).toBe(1);
    await page.locator(NETHER_ROW).click();
    await waitForMap(page);
});

When('I show the route stop {string} on the map', async ({ page }, item: string) => {
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await page.locator('#cart-dialog .timeline-content', { hasText: item }).click();
    await waitForMap(page);
});

When('I show the flip\'s shop {string} on the map', async ({ page }, shop: string) => {
    await page.locator('.flip-shop', { hasText: shop }).first().click();
    await waitForMap(page);
});

Then('the results map offers the {string}', async ({ page }, world: string) => {
    await expect(page.locator('#map-world-toggle')).toHaveText(new RegExp(`^${world} \\(\\d+\\) ›$`));
});

When(String.raw`I click the row of the shop at \({int}, {int}\) with the players online`, async ({ page, multiPlayerMock }, x: number, z: number) => {
    await setupMultiPlayerApiMock(page, multiPlayerMock);
    const playersAnswered = page.waitForResponse(PLAYERS_ROUTE_PATTERN);
    // An open (or opening) field list would catch the click: leave the field first
    await leaveSearchFields(page);
    await page.locator(`.trade-row[data-x="${String(x)}"][data-z="${String(z)}"]`).first().click();
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    await playersAnswered;
    // Off the map, so hovering doesn't name a player
    await page.mouse.move(1, 1);
});

/**
 * The centre of an element on the page
 * @param locator - The element
 * @returns Its centre in page pixels
 */
async function centreOf(locator: Locator): Promise<{ x: number; y: number }> {
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
}

Then('the results map is centred on the selected shop', async ({ page }) => {
    const pin = page.locator('#map-container .leaflet-pin-marker');
    await expect(pin).toHaveCSS('opacity', '1');
    // Zoomed in on its neighbourhood rather than fitted to all results
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __leafletMap?: { getZoom: () => number } }).__leafletMap?.getZoom())).toBeGreaterThan(-2);
    const [pinCentre, mapCentre] = await Promise.all([centreOf(pin), centreOf(page.locator('#map-container'))]);
    expect(Math.abs(pinCentre.x - mapCentre.x)).toBeLessThan(2);
    expect(Math.abs(pinCentre.y - mapCentre.y)).toBeLessThan(2);
});

Then('the results map has no shop selected', async ({ page }) => {
    await expect(page.locator('#map-container .leaflet-pin-marker')).toHaveCSS('opacity', '0');
    await expect(page.locator('#map-shop-info')).toBeHidden();
    await expect(page.locator('#map-title')).toBeVisible();
});

Then('the map coordinates should start with {string}', async ({ page }, text: string) => {
    await expect(page.locator('#map-coords')).toHaveText(new RegExp(`^${text}`));
});

Then('{int} of the shop dots is/are in view', async ({ page }, count: number) => {
    const map = await page.locator('#map-container').boundingBox();
    expect(map).not.toBeNull();
    const centres = await page.locator('#map-container .shop-dot-marker').evaluateAll(elements => elements.map(element => {
        const box = element.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }));
    const inView = centres.filter(({ x, y }) => map && x >= map.x && x <= map.x + map.width && y >= map.y && y <= map.y + map.height);
    expect(inView).toHaveLength(count);
});

Then('the results map draws the Nearby circle', async ({ page }) => {
    await expect(page.locator('#map-container path.results-map-radius')).toHaveCount(1);
    await expect(page.locator('#map-container .results-map-origin')).toHaveCount(1);
});

When('I switch the results map to {string}', async ({ page }, label: string) => {
    const map = await page.evaluateHandle(() => (globalThis as unknown as { __leafletMap?: unknown }).__leafletMap);
    await page.locator('#map-world-toggle', { hasText: label }).click();
    // A new map session starts for the other world
    await expect.poll(() => page.evaluate(previous => {
        const current = (globalThis as unknown as { __leafletMap?: unknown }).__leafletMap;
        return current !== undefined && current !== previous;
    }, map)).toBe(true);
});

Then('the results map lists {int} matching trade(s)', async ({ page }, count: number) => {
    await expect(page.locator(RESULTS_ROW)).toHaveCount(count);
});

When('I add the first listed trade to the cart', async ({ page }) => {
    const add = page.locator(`${RESULTS_ROW} .map-result-add`).first();
    await add.click();
    await expect(add).toHaveClass(/in-cart/);
});

/**
 * The results map's zoom
 * @param page - Page
 * @returns It, and the zoom before the group's click
 */
async function zooms(page: Page): Promise<{ now: number | undefined; before: number | undefined }> {
    return page.evaluate(() => {
        const { __leafletMap: map, __zoomBefore: before } = globalThis as unknown as { __leafletMap?: { getZoom: () => number }; __zoomBefore?: number };
        return { now: map?.getZoom(), before };
    });
}

Then('the results map zooms in two levels', async ({ page }) => {
    // A little closer, so the player keeps their bearings: the rest is spread
    await expect.poll(async () => {
        const { now, before } = await zooms(page);
        return now !== undefined && before !== undefined ? now - before : undefined;
    }).toBeCloseTo(2, 5);
});

Then('the results map stays at its zoom', async ({ page }) => {
    await expect.poll(async () => {
        const { now, before } = await zooms(page);
        return now !== undefined && before !== undefined ? now - before : undefined;
    }).toBeCloseTo(0, 5);
});

Then('the results map spreads {int} shops around their spot, each with a line to it', async ({ page }, count: number) => {
    await expect(page.locator('#map-container .shop-dot-marker--spread')).toHaveCount(count);
    await expect(page.locator('#map-container path.shop-spread-line')).toHaveCount(count);
    await expect(page.locator('#map-container path.shop-spread-hub')).toHaveCount(1);
    await expect(page.locator('#map-container .shop-dot-marker--group')).toHaveCount(0);
});

When('I pick the first spread shop', async ({ page }) => {
    await page.locator('#map-container .shop-dot-marker--spread').first().click();
});

Then('the results map shows the picked shop selected, its dot back on its spot', async ({ page }) => {
    await expect(page.locator('#map-container .leaflet-pin-marker')).toHaveCSS('opacity', '1');
    await expect(page.locator('#map-shop-info')).toBeVisible();
    // The others stay spread, with their lines
    await expect(page.locator('#map-container .shop-dot-marker--spread')).toHaveCount(3);
    await expect(page.locator('#map-container path.shop-spread-line')).toHaveCount(3);
});

Given('the app is loaded with 12 elytra shops around spawn and one far away', async ({ page }) => {
    await setupColoredTileMocks(page);
    // A few blocks apart: one dot far out, a few once closer
    const near = Array.from({ length: 12 }, (_, index) => elytraShop(`Elytras ${String(index + 1)}`, `${String((index % 4) * 4)}.0, 64.0, ${String(Math.floor(index / 4) * 4)}.0`));
    await mockShopData(page, { data: [...near, elytraShop('Far Elytras', '3000.0, 64.0, 3000.0')] });
    await openApp(page);
});

When('I zoom the results map in one level', async ({ page }) => {
    // Around the fan, as a player zooms where they look
    await page.evaluate(() => {
        interface TestMap { getZoom: () => number; containerPointToLatLng: (point: [number, number]) => unknown; setZoomAround: (at: unknown, zoom: number, options: { animate: boolean }) => void }
        const map = (globalThis as unknown as { __leafletMap: TestMap }).__leafletMap;
        const container = document.querySelector('#map-container')?.getBoundingClientRect();
        const hub = document.querySelector('#map-container path.shop-spread-hub')?.getBoundingClientRect();
        if (!container || !hub) { throw new Error('No fan to zoom on'); }
        const at = map.containerPointToLatLng([hub.x + hub.width / 2 - container.x, hub.y + hub.height / 2 - container.y]);
        map.setZoomAround(at, map.getZoom() + 1, { animate: false });
    });
});

Then('the results map spreads no shops', async ({ page }) => {
    await expect(page.locator('#map-container .shop-dot-marker').first()).toBeVisible();
    await expect(page.locator('#map-container .shop-dot-marker--spread')).toHaveCount(0);
    await expect(page.locator('#map-container path.shop-spread-line')).toHaveCount(0);
});