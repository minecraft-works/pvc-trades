/**
 * Step definitions for the view tabs under the search (ADR-058): Trades, Map
 * Art, Collectables and Map show the same search each their own way
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { waitForAnimationFrames } from './helpers/page';
import { leaveSearchFields } from './helpers/search-fields';

/** The widest a view gets: the trade table's width */
const TABLE_WIDTH = 1200;

/**
 * A view's tab
 * @param page - Page
 * @param name - Its label, e.g. "Map Art"
 * @returns Locator
 */
function tab(page: Page, name: string): Locator {
    // The view tabs only: the cart has a Route tab of its own
    return page.locator('.view-tabs').getByRole('tab', { name: new RegExp(`^${name}(\\s*\\d+)?$`, 'u') });
}

Given('the map server answers with tiles and nobody online', async ({ page }) => {
    await setupColoredTileMocks(page);
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { players: [] },
    }));
});

/**
 * Record whether the page takes the next key press for itself (prevents the
 * browser's own use of it, as Alt+← for Back): a listener on the window runs
 * after the control's own
 * @param page - Page
 */
async function watchKeys(page: Page): Promise<void> {
    await page.evaluate(() => {
        const keyed = globalThis as unknown as { __keyTaken?: boolean | undefined };
        keyed.__keyTaken = undefined;
        globalThis.addEventListener('keydown', (event) => { keyed.__keyTaken = event.defaultPrevented; }, { once: true });
    });
}

When('I choose the {string} tab', async ({ page }, name: string) => {
    // An open (or opening) field list would catch the click: leave the field first
    await leaveSearchFields(page);
    await expect(tab(page, name)).toBeEnabled();
    await tab(page, name).click();
});

When('I press {string} on the {string} tab', async ({ page }, key: string, name: string) => {
    // The other tabs turn on once the shop data is in (Map Art with the history updates); the keys skip those that aren't
    await expect(page.locator('#view-tab-map')).toBeEnabled();
    await expect(page.locator('#view-tab-collectables')).toBeEnabled();
    await tab(page, name).focus();
    await watchKeys(page);
    await page.keyboard.press(key);
});

When('I search the Buying field for {string}', async ({ page }, text: string) => {
    await page.locator('#searchWant').fill(text);
});

When('I type {string} in the Buying field', async ({ page }, text: string) => {
    await page.locator('#searchWant').focus();
    await page.keyboard.type(text);
});

When('I press {string} on the view\'s filter', async ({ page }, key: string) => {
    await watchKeys(page);
    await page.locator('#collectables-page [aria-label="Show"] .dialog-segment[aria-checked="true"]').focus();
    await page.keyboard.press(key);
});

Then('the browser gets the key, and the filter still shows {string}', async ({ page }, label: string) => {
    expect(await page.evaluate(() => (globalThis as unknown as { __keyTaken?: boolean | undefined }).__keyTaken)).toBe(false);
    // The option's label, with its count after it
    await expect(page.locator('#collectables-page [aria-label="Show"] .dialog-segment[aria-checked="true"]')).toContainText(label);
});

Then('the browser gets the key, and the {string} tab is still chosen', async ({ page }, name: string) => {
    expect(await page.evaluate(() => (globalThis as unknown as { __keyTaken?: boolean | undefined }).__keyTaken)).toBe(false);
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
});

When('I clear the Buying field with Escape', async ({ page }) => {
    const field = page.locator('#searchWant');
    // The first Escape may only close the field's suggestions
    await expect.poll(async () => {
        if (await field.inputValue() !== '') { await field.press('Escape'); }
        return field.inputValue();
    }).toBe('');
});

Then('the {string} tab counts {int}', async ({ page }, name: string, count: number) => {
    await expect(tab(page, name).locator('.view-tab-count')).toHaveText(String(count));
});

Then('the {string} tab has the focus', async ({ page }, name: string) => {
    await expect(tab(page, name)).toBeFocused();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
});

Then('the {string} view is still shown at {string}', async ({ page }, name: string, hash: string) => {
    // Going Back is asynchronous (popstate, then the views follow a task later): let it settle before looking
    await waitForAnimationFrames(page);
    await page.evaluate(() => new Promise<void>((resolve) => { setTimeout(resolve, 0); }));
    await expect(page).toHaveURL(new RegExp(`${hash}$`, 'u'));
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#table-container')).toBeHidden();
});

Then('the tabs show no counts', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator('.view-tab-count:not(:empty)')).toHaveCount(0);
});

Then('the Map view shows the results map in the page, under the search', async ({ page }) => {
    const map = page.locator('#map-dialog');
    await expect(map).toBeVisible();
    // In the page, not a modal: the search above it still answers
    expect(await map.evaluate(element => element.matches(':modal'))).toBe(false);
    await expect(page.locator('#table-container')).toBeHidden();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    const header = await page.locator('body > header').boundingBox();
    const box = await map.boundingBox();
    const height = page.viewportSize()?.height ?? 0;
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
    // A rectangle as wide as the search above it (never wider than the trade table), down to the window's foot
    expect(box?.width ?? Infinity).toBeLessThanOrEqual(TABLE_WIDTH);
    expect(Math.abs((box?.width ?? 0) - (header?.width ?? 0))).toBeLessThanOrEqual(2);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(height - 40);
    // A view, not a dialog: no close button, its tabs, Escape and Back leave it
    await expect(page.locator('#close-map')).toBeHidden();
});

When('I click the first trade row', async ({ page }) => {
    await leaveSearchFields(page);
    await page.locator('.trade-row').first().locator('.distance').click();
});

Then('the Map view zooms out as far as a desktop\'s: its shorter side spans {int} blocks', async ({ page }, blocks: number) => {
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    const span = await page.evaluate(() => {
        const map = (globalThis as unknown as { __leafletMap: { getMinZoom: () => number; getSize: () => { x: number; y: number } } }).__leafletMap;
        const size = map.getSize();
        return Math.min(size.x, size.y) * 2 ** -map.getMinZoom();
    });
    expect(Math.round(span)).toBe(blocks);
});

When('I tap the first trade row', async ({ page }) => {
    await page.locator('.trade-row').first().locator('.distance').tap();
});

Then('the Map view shows the row\'s shop in the page', async ({ page }) => {
    await expect(page).toHaveURL(/#map$/u);
    await expect(page.locator('#map-dialog')).toBeVisible();
    expect(await page.locator('#map-dialog').evaluate(element => element.matches(':modal'))).toBe(false);
    await expect(page.locator('.leaflet-pin-marker')).toBeVisible();
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toBeVisible();
});

Then('the address names the view {string} and keeps the search', async ({ page }, hash: string) => {
    await expect(page).toHaveURL(new RegExp(`\\?buy=[^#]+${hash}$`, 'u'));
});

Then('the Map view shows {int} shop', async ({ page }, count: number) => {
    // It draws again a moment after the typing stops
    await expect(page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)')).toHaveCount(count);
});

When('I go back in the browser', async ({ page }) => {
    await page.goBack();
});

Then('the step that failed left no history entry: Back leaves the app', async ({ page }) => {
    // A step whose view or picture couldn't show is undone; Back would otherwise change nothing the player sees
    await page.goBack();
    await expect(page).not.toHaveURL(/\/pvc-trades\//u);
});

Then('the trades show in the table', async ({ page }) => {
    await expect(page.locator('#table-container')).toBeVisible();
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(tab(page, 'Trades')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#map-dialog:visible, #map-art-page:visible, #collectables-page:visible, #nav-dialog:visible')).toHaveCount(0);
    await expect(page).not.toHaveURL(/#/u);
});

Then('the tabs fit the width, each at least {int} pixels tall', async ({ page }, height: number) => {
    await expect(tab(page, 'Collectables')).toBeEnabled();
    const width = page.viewportSize()?.width ?? 0;
    const boxes = await page.locator('.view-tab:not([hidden])').evaluateAll(elements => elements.map((element) => {
        const { right, height: tall } = element.getBoundingClientRect();
        return { right, tall };
    }));
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.tall).toBeGreaterThanOrEqual(height);
    }
});

When('I tap the {string} tab', async ({ page }, name: string) => {
    await leaveSearchFields(page);
    await expect(tab(page, name)).toBeEnabled();
    await tab(page, name).tap();
});

// The Route view: live navigation's map, a tab while navigating

Then('the Route view shows the navigation map in the page, under the search', async ({ page }) => {
    const map = page.locator('#nav-dialog');
    await expect(map).toBeVisible();
    expect(await map.evaluate(element => element.matches(':modal'))).toBe(false);
    await expect(tab(page, 'Route')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/#route$/u);
    await expect(page.locator('#table-container')).toBeHidden();
    await expect(page.locator('#nav-dialog-map-container.leaflet-container')).toBeVisible();
    const header = await page.locator('body > header').boundingBox();
    const box = await map.boundingBox();
    const height = page.viewportSize()?.height ?? 0;
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
    expect(Math.abs((box?.width ?? 0) - (header?.width ?? 0))).toBeLessThanOrEqual(2);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(height - 40);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
});

When('I end the route', async ({ page }) => {
    await page.locator('#stop-nav').click();
});

When('I tap the Route view\'s End route', async ({ page }) => {
    const button = page.locator('#stop-nav');
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(40);
    // A view has no close button: the tabs leave it
    await expect(page.locator('#nav-dialog button[aria-label="Close"]')).toHaveCount(0);
    await button.tap();
});

Then('the Route tab is there', async ({ page }) => {
    await expect(tab(page, 'Route')).toBeVisible();
    await expect(tab(page, 'Route')).toBeEnabled();
});

Then('the Route tab is gone', async ({ page }) => {
    // Hidden: getByRole would not find it at all
    await expect(page.locator('#view-tab-route')).toBeHidden();
    await expect(page.locator('#nav-dialog')).toBeHidden();
});

When('I close the cart', async ({ page }) => {
    await page.locator('#close-cart').click();
    await expect(page.locator('#cart-dialog')).toBeHidden();
});

When('I go forward in the browser', async ({ page }) => {
    await page.goForward();
});

/** A gallery view's element, by its tab's label */
const GALLERY_PAGES: Readonly<Record<string, string>> = { Art: '#map-art-page', Collectables: '#collectables-page' };

When('I scroll the {word} view to its foot in a short window', async ({ page }, view: string) => {
    await page.setViewportSize({ width: 1280, height: 320 });
    // Its list drawn: a row or a photo
    await expect(page.locator(GALLERY_PAGES[view] ?? '').locator('.collectable, .map-art-photo').first()).toBeVisible();
    // The window's new size settles a frame later: scroll until the page is taller than it
    await expect.poll(() => page.evaluate(() => {
        globalThis.scrollTo(0, document.documentElement.scrollHeight);
        Object.assign(globalThis, { __leftAt: globalThis.scrollY });
        return globalThis.scrollY;
    })).toBeGreaterThan(0);
});

When('I watch the {word} view for changes', async ({ page }, view: string) => {
    await page.evaluate((selector) => {
        const changes: string[] = [];
        Object.assign(globalThis, { __viewChanges: changes });
        const root = document.querySelector(selector);
        // Anything drawn again: rows, icons, pictures; the view's own hidden flag is expected, and so is the mark of the
        // focus given back (rendering/focus-back.ts, added last), which changes how a button is drawn, not what is drawn
        if (root) {
            new MutationObserver((records) => {
                changes.push(...records.filter(record => record.target !== root && !(record.attributeName === 'class' && record.target instanceof Element
                    && (record.oldValue ?? '').replace('focus-restored', '').trim() === (record.target.getAttribute('class') ?? '').replace('focus-restored', '').trim()))
                    .map(record => record.type));
            }).observe(root, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
        }
    }, GALLERY_PAGES[view] ?? '');
});

Then('the {word} view is as I left it: the same place, nothing drawn again, the focus on {string}', async ({ page }, view: string, button: string) => {
    await expect(page.locator(GALLERY_PAGES[view] ?? '')).toBeVisible();
    await expect(page.getByRole('button', { name: button })).toBeFocused();
    // The search's check runs when the page is idle: let it run, then nothing may have changed
    for (let round = 0; round < 3; round++) {
        await page.evaluate(() => new Promise<void>((resolve) => { requestIdleCallback(() => { resolve(); }, { timeout: 1000 }); }));
    }
    expect(await page.evaluate(() => (globalThis as unknown as { __viewChanges: string[] }).__viewChanges)).toEqual([]);
    expect(await page.evaluate(() => globalThis.scrollY)).toBe(await page.evaluate(() => (globalThis as unknown as { __leftAt: number }).__leftAt));
});

/** The map dialog shown in the page: the Map view */
const MAP_IN_PAGE = '#map-dialog[open]:not(:modal)';

/** The Map view's map as the tests see it */
interface TestMap { getZoom: () => number; setView: (center: { lat: number; lng: number }, zoom: number, options: { animate: boolean }) => void; getCenter: () => { lat: number; lng: number } }

When('I zoom the Map view in and move it', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __leafletMap?: TestMap }).__leafletMap !== undefined)).toBe(true);
    await page.evaluate(() => {
        const map = (globalThis as unknown as { __leafletMap: TestMap }).__leafletMap;
        const centre = map.getCenter();
        map.setView({ lat: centre.lat + 40, lng: centre.lng - 60 }, map.getZoom() + 1.5, { animate: false });
    });
    await noteLookLeft(page);
});

When('I move the Map view far from the shop selected', async ({ page }) => {
    await page.evaluate(() => {
        const map = (globalThis as unknown as { __leafletMap: TestMap }).__leafletMap;
        const centre = map.getCenter();
        // A few thousand blocks away, zoomed in: the shop is out of sight
        map.setView({ lat: centre.lat + 3000, lng: centre.lng + 3000 }, Math.max(map.getZoom(), 0), { animate: false });
    });
    await noteLookLeft(page);
});

/**
 * Note where the Map view's map looks as the player sees it: its zoom, and
 * where on the screen each of its tiles (a world place, by its URL) is drawn.
 * Leaflet's coordinates are no measure: each new map counts them from its
 * own centre tile
 * @param page - Page
 */
async function noteLookLeft(page: Page): Promise<void> {
    await expect(page.locator('#map-container img').first()).toBeAttached();
    await page.evaluate(() => {
        const map = (globalThis as unknown as { __leafletMap: TestMap }).__leafletMap;
        const tiles = Object.fromEntries([...document.querySelectorAll<HTMLImageElement>('#map-container img')].map((tile) => {
            const { left, top } = tile.getBoundingClientRect();
            return [tile.src, { left, top }];
        }));
        Object.assign(globalThis, { __lookLeft: { zoom: map.getZoom(), tiles } });
    });
}

/**
 * How far the Map view's map is from where it was left, as the player sees it
 * @param page - Page
 * @returns The zoom's difference and how far the tiles drawn then and now moved on the screen (Infinity: none of them shows), undefined until the map shows tiles
 */
async function offLook(page: Page): Promise<{ zoom: number; centre: number } | undefined> {
    return page.evaluate(() => {
        const { __leafletMap: map, __lookLeft: left } = globalThis as unknown as { __leafletMap?: TestMap; __lookLeft: { zoom: number; tiles: Record<string, { left: number; top: number }> } };
        const tiles = [...document.querySelectorAll<HTMLImageElement>('#map-container img')];
        if (!map || tiles.length === 0) { return; }
        const moves = tiles.flatMap((tile) => {
            const then = left.tiles[tile.src];
            if (!then) { return []; }
            const { left: x, top: y } = tile.getBoundingClientRect();
            return [Math.hypot(x - then.left, y - then.top)];
        });
        return { zoom: Math.abs(map.getZoom() - left.zoom), centre: moves.length === 0 ? Infinity : Math.max(...moves) };
    });
}

Then('the Map view looks where I left it', async ({ page }) => {
    await expect(page.locator(MAP_IN_PAGE)).toBeVisible();
    await expect.poll(async () => { const off = await offLook(page); return off !== undefined && off.zoom < 0.01 && off.centre < 2; }).toBe(true);
});

Then('the Map view no longer looks where I left it', async ({ page }) => {
    await expect(page.locator(MAP_IN_PAGE)).toBeVisible();
    await expect.poll(async () => { const off = await offLook(page); return off !== undefined && (off.zoom > 0.01 || off.centre > 1); }).toBe(true);
});

When('I note where the Map view looks and where its Nearby circle is', async ({ page }) => {
    await expect(page.locator('#map-container .results-map-origin')).toBeAttached();
    await noteLookLeft(page);
    circleLeft.set(page, await originOnScreen(page));
});

/** Where the Map view's Nearby circle was noted, on the screen */
const circleLeft = new WeakMap<Page, { x: number; y: number }>();

/**
 * Where the Map view's Nearby circle (its middle's marker) is drawn
 * @param page - Page
 * @returns Its middle on the screen
 */
async function originOnScreen(page: Page): Promise<{ x: number; y: number }> {
    const box = await page.locator('#map-container .results-map-origin').boundingBox();
    return box ? { x: box.x + (box.width / 2), y: box.y + (box.height / 2) } : { x: Number.NaN, y: Number.NaN };
}

Then('the Map view\'s Nearby circle moved east', async ({ page }) => {
    await expect.poll(async () => {
        const [now, left] = [await originOnScreen(page), circleLeft.get(page)];
        return left !== undefined && now.x > left.x + 5 && Math.abs(now.y - left.y) < 2;
    }).toBe(true);
});

When('I mark the Map view\'s map and its tiles', async ({ page }) => {
    // Tiles load as the map settles: mark them once some show
    await expect(page.locator('#map-container img').first()).toBeAttached();
    await page.evaluate(() => {
        const tiles = [...document.querySelectorAll<HTMLImageElement>('#map-container img')];
        for (const tile of tiles) { tile.dataset['marked'] = 'true'; }
        Object.assign(globalThis, { __markedMap: (globalThis as unknown as { __leafletMap?: TestMap }).__leafletMap, __markedTiles: tiles.length });
    });
});

Then('the Map view\'s map is the one I marked, its tiles in place', async ({ page }) => {
    // Shown in place: the same map, none of its tiles taken off and fetched again
    const kept = await page.evaluate(() => {
        const { __leafletMap: map, __markedMap: marked, __markedTiles: tiles } = globalThis as unknown as { __leafletMap?: TestMap; __markedMap?: TestMap; __markedTiles: number };
        return { sameMap: map !== undefined && map === marked, tiles: document.querySelectorAll('#map-container img[data-marked]').length, marked: tiles };
    });
    expect(kept.sameMap).toBe(true);
    expect(kept.tiles).toBe(kept.marked);
});

Then('the Map view is zoomed in as I left it', async ({ page }) => {
    await expect(page.locator(MAP_IN_PAGE)).toBeVisible();
    await expect.poll(async () => {
        const off = await offLook(page);
        return off?.zoom;
    }).toBeLessThan(0.01);
});

When('I pick a shop on the Map view', async ({ page }) => {
    // A shop's own dot: not stacked (that zooms in)
    await page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden):not([data-behind])').first().click();
});

Then('a shop is selected on the Map view', async ({ page }) => {
    await expect(page.locator('#map-container .leaflet-pin-marker')).toHaveCSS('opacity', '1');
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toBeVisible();
});
Then('the view\'s filter has the focus on {string}', async ({ page }, label: string) => {
    const focused = page.locator('.dialog-segment:focus');
    await expect(focused).toHaveAttribute('aria-checked', 'true');
    await expect(focused).toContainText(label);
});

