/**
 * Step definitions for unified multi-world navigation
 * All shops displayed on a single map using overworld-equivalent coordinates
 */
import { expect, type Page } from '@playwright/test';

import { Given, Then,When } from './fixtures';
import { expectMarkerAt, waitForPlayerPosition } from './helpers/navigation';

// Constants
const NETHER_RATIO = 8;
const SELECTOR_NAV_ROUTE_MARKER = '.nav-route-marker';
const SELECTOR_NAV_PLAYER_MARKER = '.nav-player-marker';
const SELECTOR_NETHER_MARKER = '.nav-route-marker--nether';
const DEFAULT_TIMEOUT = 5000;
const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_CART_DIALOG = '#cart-dialog';
const SELECTOR_ADD_TO_CART = '.add-to-cart-btn';
const SELECTOR_LEAFLET_TOOLTIP = '.leaflet-tooltip';
const SELECTOR_OPEN_CART = '#open-cart';
const SELECTOR_TAB_NAVIGATE = '#tab-navigate';

// ============================================================================
// GIVEN Steps
// ============================================================================

/**
 * Whether the shop data has a trade at a place: trade keys start with x,y,z,world
 * @param page - Page
 * @param place - The shop's coordinates and whether it is in the nether
 * @param place.x - Its x
 * @param place.z - Its z
 * @param place.nether - True for a nether shop
 * @returns True when a trade row is there
 */
async function hasShopAt(page: Page, place: { readonly x: number; readonly z: number; readonly nether: boolean }): Promise<boolean> {
    const keys = await page.locator(SELECTOR_ADD_TO_CART).evaluateAll(buttons => buttons.map(button => (button as HTMLElement).dataset['tradeKey'] ?? ''));
    return keys.some((key) => {
        const [x, , z, world = ''] = key.split(',', 4);
        return Number(x) === place.x && Number(z) === place.z && /nether/iu.test(world) === place.nether;
    });
}

Given(String.raw`there is a nether shop at \({int}, {int}\)`, async ({ page }, x: number, z: number) => {
    await page.waitForSelector(SELECTOR_TRADE_ROW, { state: 'visible', timeout: DEFAULT_TIMEOUT });
    expect(await hasShopAt(page, { x, z, nether: true }), `a nether shop at (${String(x)}, ${String(z)}) in the mock data`).toBe(true);
});

Given(String.raw`there is an overworld shop at \({int}, {int}\)`, async ({ page }, x: number, z: number) => {
    await page.waitForSelector(SELECTOR_TRADE_ROW, { state: 'visible', timeout: DEFAULT_TIMEOUT });
    expect(await hasShopAt(page, { x, z, nether: false }), `an overworld shop at (${String(x)}, ${String(z)}) in the mock data`).toBe(true);
});

Given('I open the navigation dialog with the nether shop', async ({ page }) => {
    // Background step already set up the app with mock data
    // Add nether item to cart - Netherite Scrap is in World_nether in mock data
    const netherRow = page.locator(SELECTOR_TRADE_ROW).filter({ hasText: 'Netherite' });
    await netherRow.first().locator(SELECTOR_ADD_TO_CART).click();
    
    // Open cart and navigate
    await page.locator(SELECTOR_OPEN_CART).click();
    await page.waitForSelector(SELECTOR_CART_DIALOG, { state: 'visible' });
    await page.locator(SELECTOR_TAB_NAVIGATE).click();
    await page.locator('#player-name-input').fill('TestPlayer');
    await page.locator('#start-navigation').click();
    await page.waitForSelector('#nav-dialog[open]', { state: 'visible', timeout: DEFAULT_TIMEOUT });
});

Given('I open the navigation dialog with both shops', async ({ page }) => {
    // Background step already set up the app with mock data
    // Add overworld item (Emerald trade)
    const overworldButton = page.locator(`${SELECTOR_ADD_TO_CART}[data-trade-key*="Emerald,Diamond"]`);
    await overworldButton.click();
    
    // Add nether item - Netherite Scrap is in World_nether in mock data
    const netherRow = page.locator(SELECTOR_TRADE_ROW).filter({ hasText: 'Netherite' });
    await netherRow.first().locator(SELECTOR_ADD_TO_CART).click();
    
    // Open cart and navigate
    await page.locator(SELECTOR_OPEN_CART).click();
    await page.waitForSelector(SELECTOR_CART_DIALOG, { state: 'visible' });
    await page.locator(SELECTOR_TAB_NAVIGATE).click();
    await page.locator('#player-name-input').fill('TestPlayer');
    await page.locator('#start-navigation').click();
    await page.waitForSelector('#nav-dialog[open]', { state: 'visible', timeout: DEFAULT_TIMEOUT });
});

// ============================================================================
// THEN Steps - Unified Map Display
// ============================================================================

Then('the map should show markers for both worlds', async ({ page }) => {
    const markers = page.locator(SELECTOR_NAV_ROUTE_MARKER);
    await expect(markers).toHaveCount(2, { timeout: DEFAULT_TIMEOUT });
});

Then('overworld shop markers should be visible', async ({ page }) => {
    // Overworld markers don't have --nether modifier
    const overworldMarkers = page.locator(`${SELECTOR_NAV_ROUTE_MARKER}:not(${SELECTOR_NETHER_MARKER})`);
    await expect(overworldMarkers.first()).toBeVisible({ timeout: DEFAULT_TIMEOUT });
});

Then('nether shop markers should be visible with nether styling', async ({ page }) => {
    const netherMarkers = page.locator(SELECTOR_NETHER_MARKER);
    await expect(netherMarkers.first()).toBeVisible({ timeout: DEFAULT_TIMEOUT });
});

Then('only overworld tiles should be loaded', async ({ page }) => {
    // Verify the map is using overworld tiles by checking the exposed world
    const mapWorld = await page.evaluate(() => {
        return globalThis.__navMapWorld;
    });
    
    expect(mapWorld).toBe('overworld');
});

Then('the map should use the nether world', async ({ page }) => {
    // When the player is in nether, the map auto-detects and shows nether tiles
    const mapWorld = await page.evaluate(() => {
        return globalThis.__navMapWorld;
    });
    
    expect(mapWorld).toBe('the_nether');
});

Then('nether shops should appear on overworld tiles', async ({ page }) => {
    // Nether shop markers exist and are visible
    const netherMarkers = page.locator(SELECTOR_NETHER_MARKER);
    await expect(netherMarkers.first()).toBeVisible({ timeout: DEFAULT_TIMEOUT });
});

/**
 * Nether coordinates of the nether stop in the navigation route, once the map has its route.
 * @param page
 */
async function netherStopInRoute(page: import('@playwright/test').Page): Promise<{ x: number; z: number } | undefined> {
    return page.evaluate(() => {
        const stop = globalThis.__navCurrentWorldRoute?.find(s => s.world.toLowerCase().includes('nether'));
        return stop ? { x: stop.x, z: stop.z } : undefined;
    });
}

Then('the nether shop marker should be positioned at 8x nether coordinates', async ({ page }) => {
    let netherShop: { x: number; z: number } | undefined;
    await expect.poll(async () => {
        netherShop = await netherStopInRoute(page);
        return netherShop !== undefined;
    }, { message: 'nether stop in the navigation route' }).toBe(true);
    if (!netherShop) { throw new Error('No nether stop in the route'); }

    // Drawn on the overworld map at 8× its nether coordinates
    await expectMarkerAt(page, {
        markerClass: 'nav-route-marker--nether',
        x: netherShop.x * NETHER_RATIO,
        z: netherShop.z * NETHER_RATIO,
    });
});

// ============================================================================
// THEN Steps - Nether Visual Distinction
// ============================================================================

Then(String.raw`nether shop markers should have a red\/nether tint`, async ({ page }) => {
    const netherMarker = page.locator(SELECTOR_NETHER_MARKER).first();
    await expect(netherMarker).toBeVisible();
    
    // Check for nether styling class
    await expect(netherMarker).toHaveClass(/nether/);
});

Then('nether shop markers should show a nether icon indicator', async ({ page }) => {
    // Check for nether icon in marker (could be 🔥 emoji or portal icon)
    const netherMarker = page.locator(SELECTOR_NETHER_MARKER).first();
    const markerHtml = await netherMarker.innerHTML();
    
    // Should have some nether indicator (icon, emoji, or class)
    const hasNetherIndicator = 
        markerHtml.includes('nether') || 
        markerHtml.includes('🔥') ||
        markerHtml.includes('portal');
    
    expect(hasNetherIndicator).toBe(true);
});

Then('the tooltip should show nether coordinates', async ({ page }) => {
    const tooltip = page.locator(SELECTOR_LEAFLET_TOOLTIP);
    await expect(tooltip).toContainText('Nether:');
});

Then('the tooltip should show overworld equivalent coordinates', async ({ page }) => {
    const tooltip = page.locator(SELECTOR_LEAFLET_TOOLTIP);
    await expect(tooltip).toContainText('(OW:');
});

// ============================================================================
// THEN Steps - Player Position
// ============================================================================

Then(String.raw`the player marker should be at position \({int}, {int}\)`, async ({ page }, expectedX: number, expectedZ: number) => {
    // In the coordinates of the world the map shows; the marker eases into place
    await expectMarkerAt(page, { markerClass: 'nav-player-marker', x: expectedX, z: expectedZ, tolerance: 2 });
});

Then(String.raw`the player marker should be at overworld-equivalent position \({int}, {int}\)`, async ({ page }, expectedX: number, expectedZ: number) => {
    await expectMarkerAt(page, { markerClass: 'nav-player-marker', x: expectedX, z: expectedZ, overworldEquivalent: true, tolerance: 16 });
});

Then('the player marker should have nether styling', async ({ page }) => {
    const playerMarker = page.locator(SELECTOR_NAV_PLAYER_MARKER);
    await expect(playerMarker).toBeVisible();
    await expect(playerMarker).toHaveClass(/nether/);
});

Then('the player marker should change to nether styling', async ({ page }) => {
    await expect.poll(async () => {
        const playerMarker = page.locator(SELECTOR_NAV_PLAYER_MARKER);
        const classes = await playerMarker.getAttribute('class');
        return classes?.includes('nether') ?? false;
    }, { timeout: DEFAULT_TIMEOUT }).toBe(true);
});

Then('the player marker should change to overworld styling', async ({ page }) => {
    await expect.poll(async () => {
        const playerMarker = page.locator(SELECTOR_NAV_PLAYER_MARKER);
        const classes = await playerMarker.getAttribute('class');
        // Check that classes exist and don't include nether
        return classes !== null && !classes.includes('nether');
    }, { timeout: DEFAULT_TIMEOUT }).toBe(true);
});

Then('the player marker should stay at approximately the same map position', async ({ page, playerMock }) => {
    // Nether (100, 50) and overworld (800, 400) are the same place on the
    // unified map, so after the portal the marker is still drawn there
    const scale = playerMock.state.world?.toLowerCase().includes('nether') ? NETHER_RATIO : 1;
    await waitForPlayerPosition(page, playerMock.state.position);
    await expectMarkerAt(page, {
        markerClass: 'nav-player-marker',
        x: playerMock.state.position.x * scale,
        z: playerMock.state.position.z * scale,
        overworldEquivalent: true,
        tolerance: 16,
    });
});

// ============================================================================
// THEN Steps - Route Display
// ============================================================================

/**
 * The points of the dashed route line (nav-map.ts) and the stops of the route, read from Leaflet: the line may lie outside the view
 * @param page - Page
 * @returns Both counts; points undefined without a line
 */
async function routeLineAndStops(page: Page): Promise<{ stops: number; points: number | undefined }> {
    return page.evaluate(() => {
        const stops = globalThis.__navCurrentWorldRoute?.length ?? 0;
        const layers: unknown[] = [];
        globalThis.__navMap?.eachLayer((layer) => { layers.push(layer); });
        const line = layers.find((layer): layer is { getLatLngs: () => unknown[] } =>
            (layer as { options?: { dashArray?: unknown } }).options?.dashArray === '10, 5' && typeof (layer as { getLatLngs?: unknown }).getLatLngs === 'function');
        return { stops, points: line?.getLatLngs().length };
    });
}

Then('the route line should connect all stops', async ({ page }) => {
    await expect.poll(() => routeLineAndStops(page), { message: 'route line points and stops' }).toEqual({ stops: 2, points: 2 });
});

/**
 * Whether the navigation's first open stop is the nearest to a place (overworld-equivalent)
 * @param page - Page
 * @param from - The player's place
 * @param from.x - Its x
 * @param from.z - Its z
 * @param from.world - Its world
 * @returns True when it is
 */
async function firstStopIsNearest(page: Page, from: { readonly x: number; readonly z: number; readonly world: string }): Promise<boolean> {
    return page.evaluate((place) => {
        const route = globalThis.__navCurrentRoute ?? [];
        const scale = /nether/iu.test(place.world) ? 8 : 1;
        const distances = route.map(stop => Math.hypot(stop.displayX - place.x * scale, stop.displayZ - place.z * scale));
        const first = distances[0];
        return first !== undefined && first <= Math.min(...distances);
    }, from);
}

Then('the route should go from player to nearest shop', async ({ page, playerMock }) => {
    const { x, z } = playerMock.state.position;
    const world = playerMock.state.world ?? 'World';
    await expect.poll(() => firstStopIsNearest(page, { x, z, world }), { message: 'the first stop is the nearest (overworld-equivalent)' }).toBe(true);
});

Then('the distance should be calculated using 8x nether coordinates', async ({ page }) => {
    // Wait for the route to be populated
    await expect.poll(async () => {
        return await page.evaluate(() => {
            return globalThis.__navCurrentWorldRoute?.length ?? 0;
        });
    }, { timeout: DEFAULT_TIMEOUT }).toBeGreaterThan(0);
    
    // Get the nether shop's coordinates and the displayed distance
    const data = await page.evaluate(() => {
        const route = globalThis.__navCurrentWorldRoute;
        if (!route) { return; }
        // Find nether shop
        const netherStop = route.find((s: { world: string }) => s.world.toLowerCase().includes('nether'));
        if (!netherStop) { return; }
        return {
            rawX: netherStop.x,
            rawZ: netherStop.z,
            displayX: netherStop.displayX,
            displayZ: netherStop.displayZ
        };
    });
    
    expect(data).toBeDefined();
    // Use optional chaining with defaults after expect check
    const validDisplayX = data?.displayX ?? 0;
    const validDisplayZ = data?.displayZ ?? 0;
    
    // The distance from origin (0,0) should use display coords (overworld-equivalent)
    const expectedDistanceUsing8x = Math.hypot(validDisplayX, validDisplayZ);
    
    // Get just the distance element which contains "X blocks" or "X,XXX blocks"
    const distanceElement = page.locator('.nav-info-distance');
    const distanceText = await distanceElement.textContent() ?? '';
    
    // Extract numeric portion before "blocks" - split approach to avoid regex backtracking
    const blocksIndex = distanceText.toLowerCase().indexOf('blocks');
    const numericPart = blocksIndex > 0 ? distanceText.slice(0, blocksIndex).trim() : '';
    expect(numericPart).toBeTruthy();
    
    // Remove commas and parse
    const actualDistance = Number.parseInt(numericPart.replaceAll(',', ''), 10);
    // Allow 15% tolerance for rounding
    expect(actualDistance).toBeGreaterThan(expectedDistanceUsing8x * 0.85);
    expect(actualDistance).toBeLessThan(expectedDistanceUsing8x * 1.15);
});

// ============================================================================
// THEN Steps - Timeline
// ============================================================================

When('I open the cart with items from both worlds', async ({ page }) => {
    // Background step already set up the app with mock data
    // Add overworld item
    const overworldButton = page.locator('.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]');
    await overworldButton.click();
    
    // Add nether item - Netherite Scrap is in World_nether in mock data
    const netherRow = page.locator(SELECTOR_TRADE_ROW).filter({ hasText: 'Netherite' });
    await netherRow.first().locator(SELECTOR_ADD_TO_CART).click();
    
    // Open cart
    await page.locator(SELECTOR_OPEN_CART).click();
    await page.waitForSelector('#cart-dialog', { state: 'visible' });
});

When('I switch to the Route tab', async ({ page }) => {
    await page.locator(SELECTOR_TAB_NAVIGATE).click();
    await page.waitForSelector('#tab-content-navigate.active', { state: 'visible' });
});

Then('the route preview should show overworld stops without nether styling', async ({ page }) => {
    // Look in the nav-timeline for overworld stops
    const overworldStop = page.locator('#nav-timeline .timeline-stop:not(.timeline-stop-nether)');
    await expect(overworldStop.first()).toBeVisible();
});

Then('the route preview should show nether stops with nether styling', async ({ page }) => {
    // Look in the nav-timeline for nether stops
    const netherStop = page.locator('#nav-timeline .timeline-stop.timeline-stop-nether');
    await expect(netherStop.first()).toBeVisible();
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I hover over the nether shop marker', async ({ page }) => {
    const netherMarker = page.locator(SELECTOR_NETHER_MARKER).first();
    
    // Get the map center tile info and marker position to calculate where to pan
    const markerInfo = await page.evaluate(() => {
        const map = globalThis.__navMap;
        const route = globalThis.__navCurrentRoute;
        const centerTileX = globalThis.__navMapCenterTileX;
        const centerTileZ = globalThis.__navMapCenterTileZ;
        
        if (!map || !route) { return; }
        
        const netherStop = route.find((s: { world: string }) => s.world.toLowerCase().includes('nether'));
        if (!netherStop) { return; }
        
        // Calculate the Leaflet coords for the nether marker
        const tileSize = 512;
        const centerOriginX = centerTileX * tileSize;
        const centerOriginZ = centerTileZ * tileSize;
        const relativeX = netherStop.displayX - centerOriginX;
        const relativeZ = netherStop.displayZ - centerOriginZ;
        
        return {
            lat: -relativeZ, // Invert Z for screen coords
            lng: relativeX
        };
    });
    
    if (markerInfo) {
        // Centre the map on the nether marker without animation, so it is in view straight away
        await page.evaluate((coords) => {
            const map = globalThis.__navMap;
            map?.setView([coords.lat, coords.lng], map.getZoom(), { animate: false });
        }, markerInfo);
    }
    
    await expect(netherMarker).toBeVisible({ timeout: 3000 });

    // Leaflet markers are CSS-positioned within the map pane — Playwright's hover
    // fails when the element is outside the viewport even with force:true.
    // Dispatch mouseover/mouseenter directly to trigger the Leaflet tooltip without
    // requiring the element to be within browser viewport bounds.
    await page.evaluate((selector) => {
        const element = document.querySelector(selector);
        if (element) {
            element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
            element.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, cancelable: true }));
        }
    }, SELECTOR_NETHER_MARKER);

    // Wait for tooltip to appear
    await page.waitForSelector('.leaflet-tooltip', { state: 'visible', timeout: 2000 });
});
