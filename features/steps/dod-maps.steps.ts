/**
 * Step definitions for the maps' error, touch and keyboard scenarios: the
 * maps' code failing to load, the map server's player list failing, pinches
 * and taps on a touch screen, and the keys on the navigation and results maps.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { DETAIL_BPT, DETAIL_ZOOM, parseTileUrl } from '../../tests/helpers/tile-url';
import { Given, Then, When } from './fixtures';
import { waitForPlayerPosition } from './helpers/navigation';
import { failUntilBack } from './helpers/outage';
import { waitForAnimationFrames } from './helpers/page';
import { type Point, swipe } from './helpers/touch';

const NAV_MAP = '#nav-dialog-map-container';
const WORLD_TOGGLE = '#map-world-toggle';
/** The players Worker is on another origin: without this the browser hides the mocked answers */
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
/** Presses of Tab before giving up on reaching a control */
const MAX_TABS = 40;

/** The Route view's buttons, by what the scenarios call them */
const ROUTE_BUTTONS: Readonly<Record<string, string>> = {
    'view mode': '#nav-view-mode-toggle',
    world: '#nav-world-toggle',
    'End route': '#stop-nav',
};

/**
 * A button of the Route view
 * @param name - What the scenario calls it
 * @returns Its selector
 */
function routeButton(name: string): string {
    const selector = ROUTE_BUTTONS[name];
    if (!selector) { throw new Error(`No Route view button "${name}"`); }
    return selector;
}

// ============================================================================
// The maps' code fails to load
// ============================================================================

Given('the code of the maps fails to load', async ({ page }) => {
    // Before the first load, so the prefetch after the data load fails as well: the dev server's
    // module or the build's maps-lazy-<hash>.js
    await failUntilBack(page, /\/maps-lazy(?:\.ts|-[\w-]{8}\.js)(?:\?|$)/u, route => route.abort('internetdisconnected'));
});

Given('nobody is online on the map server', async ({ page }) => {
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ players: [] }),
    }));
});

// ============================================================================
// The results map by keyboard
// ============================================================================

When('I Tab to the results map\'s world button', async ({ page }) => {
    await expect(page.locator(WORLD_TOGGLE)).toBeVisible();
    for (let presses = 0; presses < MAX_TABS; presses++) {
        if (await page.evaluate(() => document.activeElement?.id === 'map-world-toggle')) { return; }
        await page.keyboard.press('Tab');
    }
    throw new Error(`Tab never reached the world button in ${String(MAX_TABS)} presses`);
});

Then('the results map\'s world button has the focus, offering the {string}', async ({ page }, world: string) => {
    const toggle = page.locator(WORLD_TOGGLE);
    await expect(toggle).toHaveAttribute('aria-label', new RegExp(`^Show the ${world}(?: \\(\\d+\\))?$`, 'u'));
    await expect(toggle).toBeFocused();
});

// ============================================================================
// The map server's player list fails
// ============================================================================

When('the map server\'s player list fails {int} times', async ({ page }, times: number) => {
    let failed = 0;
    await failUntilBack(page, PLAYERS_ROUTE_PATTERN, async (route) => {
        failed++;
        await route.fulfill({ status: 503, headers: CORS_HEADERS });
    });
    // The map polls every second: wait for the failures rather than for time
    await expect.poll(() => failed, { message: 'failed player list requests' }).toBeGreaterThanOrEqual(times);
});

Then('the page shows no message', async ({ page }) => {
    await waitForAnimationFrames(page);
    await expect(page.locator('#toast-region .toast, [role="alert"]')).toHaveCount(0);
});

When('I tap the edge marker of {string}', async ({ page }, name: string) => {
    const marker = page.locator(`.player-edge-marker[data-player="${name}"]`);
    await expect(marker).toBeVisible();
    const box = await marker.boundingBox();
    if (!box) { throw new Error(`The edge marker of ${name} is not on screen`); }
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
});

// ============================================================================
// Pinching the navigation map
// ============================================================================

/**
 * The navigation map's zoom
 * @param page - Page
 * @returns It; NaN without a map
 */
async function navZoom(page: Page): Promise<number> {
    return await page.evaluate(() => globalThis.__navMap?.getZoom()) ?? Number.NaN;
}

/**
 * Two fingers pinch the screen, as a phone sends it: apart to zoom in, together to zoom out
 * @param page - Page
 * @param at - Where the fingers meet
 * @param scale - How much the pinch enlarges (the fingers end this many times as far apart)
 */
async function pinch(page: Page, at: Point, scale: number): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const [from, to] = scale > 1 ? [PINCH_NEAR / 2, PINCH_NEAR * scale / 2] : [PINCH_NEAR / scale / 2, PINCH_NEAR / 2];
    const fingers = (half: number): { x: number; y: number; id: number }[] => [{ x: at.x - half, y: at.y, id: 0 }, { x: at.x + half, y: at.y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(from) });
    for (let step = 1; step <= PINCH_STEPS; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(from + (to - from) * step / PINCH_STEPS) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
}

/** How far apart the fingers are when close, in pixels */
const PINCH_NEAR = 60;

/** Moves of the fingers in a pinch */
const PINCH_STEPS = 10;

/**
 * Pinch the navigation map until it shows a zoom, a factor of 4 at most each time
 * @param page - Page
 * @param level - The zoom wanted
 * @param blocksEast - How far east of the map's middle the fingers meet, in blocks
 */
async function pinchNavMapTo(page: Page, level: number, blocksEast: number): Promise<void> {
    const box = await page.locator(NAV_MAP).boundingBox();
    if (!box) { throw new Error('The navigation map is not shown'); }
    for (let attempt = 0; attempt < 6; attempt++) {
        const zoom = await navZoom(page);
        if (zoom === level) { return; }
        const scale = Math.min(4, Math.max(1 / 4, 2 ** (level - zoom)));
        // A block is 2^zoom pixels
        const at = { x: box.x + box.width / 2 + blocksEast * 2 ** zoom, y: box.y + box.height / 2 };
        await pinch(page, at, scale);
        await expect.poll(() => navZoom(page), { message: 'the pinch zooms the navigation map' }).not.toBe(zoom);
    }
    expect(await navZoom(page)).toBe(level);
}

When('I pinch the navigation map to level {int}', async ({ page }, level: number) => {
    await pinchNavMapTo(page, level, 0);
});

When('I pinch the navigation map to level {int} on a spot {int} blocks east of its middle', async ({ page }, level: number, blocksEast: number) => {
    await pinchNavMapTo(page, level, blocksEast);
});

/**
 * The detail tiles the navigation map's view covers that have no image on the map
 * @param page - Page
 * @returns Their "x_z" names
 */
async function detailTilesMissingInView(page: Page): Promise<string[]> {
    return page.evaluate(({ blocks, zoom }) => {
        const map = globalThis.__navMap;
        if (!map) { return ['no map']; }
        const bounds = map.getBounds();
        const originX = globalThis.__navMapCenterTileX * blocks;
        const originZ = globalThis.__navMapCenterTileZ * blocks;
        const shown = new Set([...document.querySelectorAll<HTMLImageElement>('.leaflet-tilesDetail-pane img')]
            .map(image => new RegExp(`/${String(zoom)}/(-?\\d+)_(-?\\d+)\\.png`, 'u').exec(image.src))
            .filter(match => match !== null)
            .map(match => `${match[1] ?? ''}_${match[2] ?? ''}`));
        const missing: string[] = [];
        for (let x = Math.floor((originX + bounds.getWest()) / blocks); x <= Math.floor((originX + bounds.getEast()) / blocks); x++) {
            for (let z = Math.floor((originZ - bounds.getNorth()) / blocks); z <= Math.floor((originZ - bounds.getSouth()) / blocks); z++) {
                if (!shown.has(`${String(x)}_${String(z)}`)) { missing.push(`${String(x)}_${String(z)}`); }
            }
        }
        return missing;
    }, { blocks: DETAIL_BPT, zoom: DETAIL_ZOOM });
}

Then('the navigation map shows the detail tiles of its whole view', async ({ page }) => {
    await expect.poll(() => detailTilesMissingInView(page), { message: 'detail tiles in view without an image' }).toEqual([]);
});

Then('the map stays at zoom {int} as the player walks on', async ({ page, playerMock }, level: number) => {
    const { x, z } = playerMock.state.position;
    playerMock.setPosition(x + 20, z);
    await waitForPlayerPosition(page, { x: x + 20, z });
    // Following would ease the zoom to the altitude's on the next frames
    await waitForAnimationFrames(page);
    expect(await navZoom(page)).toBe(level);
});

// ============================================================================
// The navigation map by keyboard
// ============================================================================

/** The easternmost detail tile column loaded before the keys moved the map, and the detail tiles requested since, per page */
const keyPans = new WeakMap<Page, { readonly loadedEast: number; readonly requested: number[] }>();

When('I press {string} {int} times on the navigation map', async ({ page }, key: string, times: number) => {
    await expect(page.locator(NAV_MAP)).toBeFocused();
    // What the map loads for its view: the columns it covers, and one more
    const loadedEast = await page.evaluate((blocks) => {
        const map = globalThis.__navMap;
        return map ? globalThis.__navMapCenterTileX + Math.ceil(map.getBounds().getEast() / blocks) + 1 : Number.NaN;
    }, DETAIL_BPT);
    const requested: number[] = [];
    keyPans.set(page, { loadedEast, requested });
    page.on('request', (request) => {
        const tile = parseTileUrl(request.url());
        if (tile?.zoom === DETAIL_ZOOM) { requested.push(tile.tileX); }
    });
    // Leaflet leaves a key alone while the map still pans from the last one: each waits for the move to end
    for (let press = 0; press < times; press++) {
        await page.evaluate(() => {
            Reflect.set(globalThis, '__keyPanEnded', new Promise((resolve) => { globalThis.__navMap?.once('moveend', resolve); }));
        });
        await page.keyboard.press(key);
        await page.evaluate(() => Reflect.get(globalThis, '__keyPanEnded') as Promise<unknown>);
    }
});

Then('the navigation map requests detail tiles east of where it looked before', async ({ page }) => {
    const pan = keyPans.get(page);
    if (!pan) { throw new Error('The keys did not move the map'); }
    await expect.poll(() => Math.max(Number.NEGATIVE_INFINITY, ...pan.requested), { message: 'easternmost detail tile requested since' })
        .toBeGreaterThan(pan.loadedEast);
});

Then('the navigation map keeps the keyboard focus', async ({ page }) => {
    await expect(page.locator(NAV_MAP)).toBeFocused();
});

When('I move the keyboard focus to the Route view\'s {string} button', async ({ page }, name: string) => {
    await page.locator(routeButton(name)).focus();
    await expect(page.locator(routeButton(name))).toBeFocused();
});

Then('the focus is on the Route view\'s {string} button', async ({ page }, name: string) => {
    await expect(page.locator(routeButton(name))).toBeFocused();
});

When('I tap the Route view\'s {string} button', async ({ page }, name: string) => {
    await page.locator(routeButton(name)).tap();
});

Then('the Route view\'s {string} and {string} buttons take a finger {int} pixels tall', async ({ page }, first: string, second: string, pixels: number) => {
    for (const name of [first, second]) {
        // A finger landing just inside the reach, above or below the middle, still presses the button
        const hits = await page.locator(routeButton(name)).evaluate((button, reach) => {
            const box = button.getBoundingClientRect();
            const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
            return [middle.y - reach, middle.y + reach].map(y => button.contains(document.elementFromPoint(middle.x, y)));
        }, pixels / 2 - 1);
        expect(hits, `${name}: above and below its middle`).toEqual([true, true]);
    }
});

Given('the saved view is manual, on the world {string}', async ({ page }, world: string) => {
    const stored = await page.evaluate((saved) => {
        localStorage.setItem('shop-trades-nav-view-world-mode', 'manual');
        localStorage.setItem('shop-trades-nav-view-world', saved);
        return localStorage.getItem('shop-trades-nav-view-world');
    }, world);
    expect(stored).toBe(world);
});

Then('the navigation map shows the {string} and its tiles only', async ({ page }, world: string) => {
    await expect.poll(() => page.evaluate(() => globalThis.__navMapWorld), { message: 'the world the navigation map shows' }).toBe(world);
    const worlds = await page.locator(`${NAV_MAP} img.leaflet-image-layer`).evaluateAll(images =>
        images.map(image => /\/minecraft_(\w+)\//u.exec((image as HTMLImageElement).src)?.[1] ?? ''));
    expect(worlds.length).toBeGreaterThan(0);
    expect(new Set(worlds)).toEqual(new Set([world]));
});

When('I Tab from the map to the nether stop marker', async ({ page }) => {
    await expect(page.locator(`${NAV_MAP} .nav-route-marker--nether`)).toBeAttached();
    await page.locator(NAV_MAP).focus();
    for (let presses = 0; presses < MAX_TABS; presses++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.classList.contains('nav-route-marker--nether') === true)) { return; }
    }
    throw new Error(`Tab never reached the nether stop in ${String(MAX_TABS)} presses`);
});

Then('the nether stop marker is in the map\'s view, with the focus', async ({ page }) => {
    const marker = page.locator(`${NAV_MAP} .nav-route-marker--nether`);
    await expect(marker).toBeFocused();
    await expect.poll(async () => {
        const [map, stop] = await Promise.all([page.locator(NAV_MAP).boundingBox(), marker.boundingBox()]);
        return Boolean(map && stop && stop.x >= map.x && stop.y >= map.y && stop.x + stop.width <= map.x + map.width && stop.y + stop.height <= map.y + map.height);
    }, { message: 'the nether stop inside the map' }).toBe(true);
});

When('I tap the nether stop marker', async ({ page }) => {
    const marker = page.locator(`${NAV_MAP} .nav-route-marker--nether`);
    await expect(marker).toBeVisible();
    const box = await marker.boundingBox();
    if (!box) { throw new Error('The nether stop is not on screen'); }
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
});

// ============================================================================
// The Map view on a touch screen
// ============================================================================

When('I tap the route stop {string} to show it on the map', async ({ page }, item: string) => {
    await page.locator('#open-cart').tap();
    await page.locator('#tab-navigate').tap();
    await page.locator('#cart-dialog .timeline-content', { hasText: item }).tap();
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => globalThis.__leafletMap !== undefined)).toBe(true);
});

When('I swipe from the map up past its top', async ({ page }) => {
    const box = await page.locator('#map-container').boundingBox();
    if (!box) { throw new Error('The Map view is not shown'); }
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await swipe(page, from, { x: from.x, y: Math.max(1, box.y - 40) });
});

Then('the Map view still shows, its tab chosen', async ({ page }) => {
    // A close would come with the gesture's end: let a frame pass
    await waitForAnimationFrames(page);
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect(page.locator('#view-tab-map')).toHaveAttribute('aria-selected', 'true');
});
