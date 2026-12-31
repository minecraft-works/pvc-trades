/**
 * Personal bookmarks & in-page Map view E2E tests:
 * - Header button to the left of Watchlist opens `#bookmarks-dialog` with default Y = 128
 * - Add, edit, disable/enable, and delete (with Undo) in the dialog
 * - Right-clicking the Map view offers "Add bookmark" which opens ONLY the add
 *   form (no list), prefilled with X, Z, World and Y = 128, and closes on Add
 * - "Show on map" opens the in-page Map view (not a modal), preserves layer
 *   settings, shows the clicked bookmark even when Bookmarks layer is OFF,
 *   highlights it, ignores Escape, and returns to the bookmark on Back
 * - Clicking a trade row opens the in-page Map view (not a modal), ignores
 *   Escape, and returns to the exact trade row on Back
 */

import type { Page } from '@playwright/test';

import { setupAdminShopDataMock } from './helpers/admin-shop-mocks';
import { PLAYERS_ROUTE_PATTERN } from './helpers/endpoints';
import { expect, test } from './helpers/global-setup';

async function readMapState(page: Page): Promise<{ lat: number; lng: number; zoom: number } | undefined> {
    return page.evaluate(() => {
        const map = globalThis.__leafletMap;
        if (!map) { return; }
        const center = map.getCenter();
        return { lat: center.lat, lng: center.lng, zoom: map.getZoom() };
    });
}

async function waitForMapSettled(page: Page): Promise<{ lat: number; lng: number; zoom: number }> {
    let previous: { lat: number; lng: number; zoom: number } | undefined;
    let settled: { lat: number; lng: number; zoom: number } | undefined;
    await expect.poll(async () => {
        const current = await readMapState(page);
        if (!current) { return false; }
        const same = current.lat === previous?.lat && current.lng === previous.lng && current.zoom === previous.zoom;
        previous = current;
        if (same) { settled = current; }
        return same;
    }).toBe(true);
    return settled ?? { lat: 0, lng: 0, zoom: 0 };
}

test.describe('Personal bookmarks', () => {
    test('adds (with default Y=128), edits, disables, and deletes bookmarks from the header dialog', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Bookmarks button sits immediately to the left of Watchlist
        const bookmarksBox = await page.locator('#open-bookmarks').boundingBox();
        const watchlistBox = await page.locator('#open-watchlist').boundingBox();
        expect(bookmarksBox).not.toBeNull();
        expect(watchlistBox).not.toBeNull();
        expect((bookmarksBox?.x ?? 0)).toBeLessThan(watchlistBox?.x ?? 0);

        await page.click('#open-bookmarks');
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
        // Default Y is 128
        expect(await page.inputValue('#bookmark-y-input')).toBe('128');

        // Clearing Y triggers validation
        await page.fill('#bookmark-label-input', 'Iron farm');
        await page.fill('#bookmark-x-input', '120');
        await page.fill('#bookmark-y-input', '');
        await page.fill('#bookmark-z-input', '-340');
        await page.click('.bookmark-form button[type="submit"]');
        await expect(page.locator('.bookmark-form-error')).toContainText('Y');

        // Enter Y and save
        await page.fill('#bookmark-y-input', '64');
        await page.click('.bookmark-form button[type="submit"]');
        await expect(page.locator('.bookmark-row')).toHaveCount(1);
        await expect(page.locator('.bookmark-row-label')).toHaveText('Iron farm');
        await expect(page.locator('#bookmarks-badge')).toHaveText('1');
        // Badge stays anchored to the top-right corner of #open-bookmarks (not escaped to the header)
        const badgeBox = await page.locator('#bookmarks-badge').boundingBox();
        const buttonBox = await page.locator('#open-bookmarks').boundingBox();
        if (!badgeBox || !buttonBox) { throw new Error('Bookmarks button or badge missing'); }
        expect(badgeBox.x).toBeGreaterThanOrEqual(buttonBox.x - 8);
        expect(badgeBox.x).toBeLessThanOrEqual(buttonBox.x + buttonBox.width + 8);
        expect(badgeBox.y).toBeGreaterThanOrEqual(buttonBox.y - 8);
        expect(badgeBox.y).toBeLessThanOrEqual(buttonBox.y + buttonBox.height + 8);

        // Edit label in place (top Add row stays untouched)
        await page.click('.bookmark-row button[title="Edit bookmark"]');
        await expect(page.locator('.bookmark-inline-edit')).toBeVisible();
        expect(await page.inputValue('#bookmark-label-input')).toBe('');
        await page.fill('.bookmark-inline-edit .bookmark-edit-label', 'Gold farm');
        await page.click('.bookmark-inline-edit .bookmark-edit-save');
        await expect(page.locator('.bookmark-row-label')).toHaveText('Gold farm');

        // Disable (kept in list, dimmed)
        await page.click('.bookmark-enabled-toggle');
        await expect(page.locator('.bookmark-row')).toHaveClass(/bookmark-row--disabled/u);

        // Delete and undo
        await page.click('.bookmark-delete-btn');
        await expect(page.locator('.bookmark-row')).toHaveCount(0);
        await page.click('.toast-action');
        await expect(page.locator('.bookmark-row')).toHaveCount(1);
    });

    test('links an existing Overworld bookmark with an existing Nether bookmark (merging labels, keeping Overworld colour), renders in both worlds, and unlinks cleanly', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        await page.click('#open-bookmarks');
        // Add Overworld bookmark
        await page.fill('#bookmark-label-input', 'Portal Base');
        await page.fill('#bookmark-x-input', '800');
        await page.fill('#bookmark-y-input', '64');
        await page.fill('#bookmark-z-input', '-160');
        await page.click('.bookmark-form button[type="submit"]');

        // Switch to Nether and add Nether bookmark (offset portal)
        await page.click('#bookmark-world-toggle');
        await page.fill('#bookmark-label-input', 'Hub');
        await page.fill('#bookmark-x-input', '96');
        await page.fill('#bookmark-y-input', '128');
        await page.fill('#bookmark-z-input', '-20');
        await page.click('.bookmark-form button[type="submit"]');
        await expect(page.locator('.bookmark-row')).toHaveCount(2);

        // Link Overworld bookmark with Nether bookmark directly in the list:
        // other buttons are disabled while selectable opposite-world link buttons stay enabled
        const owRow = page.locator('.bookmark-row', { hasText: 'Portal Base' });
        const netherRow = page.locator('.bookmark-row', { hasText: 'Hub' });
        await owRow.locator('.bookmark-link-btn').click();
        await expect(owRow.locator('button[title="Edit bookmark"]')).toBeDisabled();
        await expect(netherRow.locator('button[title="Edit bookmark"]')).toBeDisabled();
        await expect(netherRow.locator('.bookmark-link-btn')).toBeEnabled();
        await netherRow.locator('.bookmark-link-btn').click();

        // Merged into 1 bookmark with combined label and both coordinates
        await expect(page.locator('.bookmark-row')).toHaveCount(1);
        await expect(page.locator('.bookmark-row-label')).toHaveText('Portal Base / Hub');
        await expect(page.locator('.bookmark-row-coords')).toContainText('800, 64, -160');
        await expect(page.locator('.bookmark-row-coords')).toContainText('96, 128, -20');
        await page.keyboard.press('Escape');

        // Map view renders the bookmark in Overworld AND when switching to Nether
        await page.click('#view-tab-map');
        await expect(page.locator('#map-container .bookmark-map-marker')).toHaveCount(1);
        await page.click('#map-world-toggle');
        await expect(page.locator('#map-container .bookmark-map-marker')).toHaveCount(1);
        await page.locator('#map-container .bookmark-map-marker').first().click();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText('Portal Base / Hub');
        await expect(page.locator('#map-coords')).toContainText('Nether: 96, 128, -20');
        // Right-clicking the bookmark opens its context menu with Edit and Hide
        await page.locator('#map-container .bookmark-map-marker').first().click({ button: 'right' });
        await expect(page.locator('.context-menu')).toContainText('Portal Base / Hub');
        await expect(page.locator('.context-menu').getByRole('menuitem', { name: 'Edit' })).toBeVisible();
        await expect(page.locator('.context-menu').getByRole('menuitem', { name: 'Hide' })).toBeVisible();
        await page.keyboard.press('Escape');

        // Break the link back into 2 standalone bookmarks
        await page.click('#open-bookmarks');
        await page.locator('.bookmark-unlink-btn').click();
        await expect(page.locator('.bookmark-row')).toHaveCount(2);
    });

    test('right-clicking the map opens only the add form (Y=128), closes on Add, and renders on the map layer', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Open Map view
        await page.click('#view-tab-map');
        await expect(page.locator('#map-container')).toBeVisible();
        await expect.poll(() => page.evaluate(() => globalThis.__leafletMap !== undefined)).toBe(true);

        // Right-click on map ground
        const mapBox = await page.locator('#map-container').boundingBox();
        expect(mapBox).not.toBeNull();
        await page.mouse.click((mapBox?.x ?? 0) + (mapBox?.width ?? 100) / 2, (mapBox?.y ?? 0) + (mapBox?.height ?? 100) / 2, { button: 'right' });
        await expect(page.locator('[data-action="add-bookmark"]')).toBeVisible();
        await page.click('[data-action="add-bookmark"]');

        // Dialog opens with X, Z, World prefilled, Y=128, and NO bookmark list
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
        expect(await page.inputValue('#bookmark-x-input')).not.toBe('');
        expect(await page.inputValue('#bookmark-z-input')).not.toBe('');
        expect(await page.inputValue('#bookmark-y-input')).toBe('128');
        await expect(page.locator('.bookmarks-list')).toHaveCount(0);
        await expect(page.locator('.bookmarks-empty')).toHaveCount(0);

        await page.fill('#bookmark-label-input', 'Spawn Base');
        await page.click('.bookmark-form button[type="submit"]');
        // Dialog closes automatically after adding from the map
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();

        // Enabled bookmark appears as a glowing bookmark icon on the map
        await expect(page.locator('.bookmark-map-marker')).toHaveCount(1);

        // Toggling Bookmarks layer off hides the marker
        await page.click('.map-layers-toggle');
        await page.locator('.map-layer', { hasText: 'Bookmarks' }).click();
        await expect(page.locator('.bookmark-map-marker')).toHaveCount(0);
    });

    test('Show on map opens in-page Map view (not modal), keeps layer settings, ignores Escape, and Back returns to the bookmark', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Turn Bookmarks layer OFF on Map view first
        await page.click('#view-tab-map');
        await expect(page.locator('#map-container')).toBeVisible();
        await page.click('.map-layers-toggle');
        await page.locator('.map-layer', { hasText: 'Bookmarks' }).click();
        await page.click('#view-tab-trades');

        // Add two bookmarks
        await page.click('#open-bookmarks');
        await page.fill('#bookmark-label-input', 'First');
        await page.fill('#bookmark-x-input', '100');
        await page.fill('#bookmark-z-input', '100');
        await page.click('.bookmark-form button[type="submit"]');
        await page.fill('#bookmark-label-input', 'Second');
        await page.fill('#bookmark-x-input', '200');
        await page.fill('#bookmark-z-input', '200');
        await page.click('.bookmark-form button[type="submit"]');

        // Click Show on map on "Second"
        await page.locator('.bookmark-row', { hasText: 'Second' }).locator('button[title="Show on map"]').click();
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('#map-dialog')).toBeVisible();
        // In-page Map view, NOT modal
        expect(await page.evaluate(() => document.querySelector('#map-dialog')?.matches(':modal'))).toBe(false);
        // Bookmarks layer is still OFF, so ONLY the clicked bookmark is shown and highlighted
        await expect(page.locator('.bookmark-map-marker')).toHaveCount(1);
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(1);

        // Escape does NOT leave the Map view
        await page.keyboard.press('Escape');
        await expect(page.locator('#map-dialog')).toBeVisible();

        // Back returns to the Bookmarks dialog focused on that bookmark
        await page.goBack();
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
        await expect(page.locator('.bookmark-row', { hasText: 'Second' }).locator('button[title="Show on map"]')).toBeFocused();

        // Forward closes the Bookmarks dialog and shows the Map view focused on "Second" again
        await page.goForward();
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('#map-dialog')).toBeVisible();
        await expect(page.locator('.bookmark-map-marker')).toHaveCount(1);
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(1);

        // Back a second time still reopens the Bookmarks dialog
        await page.goBack();
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
    });

    test('Trade row opens in-page Map view, ignores Escape, and Back/Forward round-trips cleanly', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        const firstRow = page.locator('.trade-row').first();
        await firstRow.click();
        await expect(page.locator('#map-dialog')).toBeVisible();
        expect(await page.evaluate(() => document.querySelector('#map-dialog')?.matches(':modal'))).toBe(false);

        // Escape does not leave the Map view
        await page.keyboard.press('Escape');
        await expect(page.locator('#map-dialog')).toBeVisible();

        // Back returns to Trades
        await page.goBack();
        await expect(page.locator('#map-dialog')).toBeHidden();
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Forward returns to Map view
        await page.goForward();
        await expect(page.locator('#map-dialog')).toBeVisible();
        expect(await page.evaluate(() => document.querySelector('#map-dialog')?.matches(':modal'))).toBe(false);
    });
});

test.describe('Map view dialog history and single-entity selection', () => {
    test('Opening a bookmark while already on the Map view reopens the dialog on Back without jumping the background map, and closes on Forward', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Start on the Map view
        await page.click('#view-tab-map');
        await expect(page.locator('#map-container')).toBeVisible();
        await expect.poll(() => page.evaluate(() => globalThis.__leafletMap !== undefined)).toBe(true);

        // Open Bookmarks dialog from the Map view, add two bookmarks, and show "Portal" on map
        await page.click('#open-bookmarks');
        await page.fill('#bookmark-label-input', 'Portal');
        await page.fill('#bookmark-x-input', '320');
        await page.fill('#bookmark-z-input', '-160');
        await page.click('.bookmark-form button[type="submit"]');
        await page.fill('#bookmark-label-input', 'Outpost');
        await page.fill('#bookmark-x-input', '-800');
        await page.fill('#bookmark-z-input', '640');
        await page.click('.bookmark-form button[type="submit"]');

        await page.locator('.bookmark-row', { hasText: 'Portal' }).locator('button[title="Show on map"]').click();
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(1);

        // Capture exact map center and zoom once settled at Portal
        const atPortal = await waitForMapSettled(page);

        // Back while still on #map reopens the Bookmarks dialog focused on Portal AND keeps the background map still
        await page.goBack();
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
        await expect(page.locator('.bookmark-row', { hasText: 'Portal' }).locator('button[title="Show on map"]')).toBeFocused();
        expect(await waitForMapSettled(page)).toEqual(atPortal);

        // Forward closes the dialog and keeps Portal focused on the map at the same position
        await page.goForward();
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(1);
        expect(await waitForMapSettled(page)).toEqual(atPortal);

        // Open Bookmarks again from Portal, jump to Outpost, and press Back: dialog reopens on Outpost without jumping back to Portal
        await page.click('#open-bookmarks');
        await page.locator('.bookmark-row', { hasText: 'Outpost' }).locator('button[title="Show on map"]').click();
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('#map-coords')).toContainText('-800, 128, 640');
        const atOutpost = await waitForMapSettled(page);

        await page.goBack();
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
        await expect(page.locator('.bookmark-row', { hasText: 'Outpost' }).locator('button[title="Show on map"]')).toBeFocused();
        expect(await waitForMapSettled(page)).toEqual(atOutpost);

        // Dismissing the dialog manually clears the returnTo marker so future Back steps stay clean
        await page.keyboard.press('Escape');
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('#map-dialog')).toBeVisible();
    });

    test('Opening a shop from the Cart dialog while on the Map view reopens Cart on Back without jumping the map and closes on Forward', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Add first trade to cart
        await page.locator('.trade-row').first().locator('.add-to-cart-btn').click();

        // Go to Map view and open Cart -> Route tab -> show stop on map
        await page.click('#view-tab-map');
        await expect(page.locator('#map-container')).toBeVisible();
        await expect.poll(() => page.evaluate(() => globalThis.__leafletMap !== undefined)).toBe(true);

        await page.click('#open-cart');
        await expect(page.locator('#cart-dialog')).toBeVisible();
        await page.click('#tab-navigate');
        await page.locator('#cart-dialog .timeline-content').first().click();

        await expect(page.locator('#cart-dialog')).toBeHidden();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toBeVisible();

        const atStop = await waitForMapSettled(page);

        // Back reopens Cart without jumping the background map
        await page.goBack();
        await expect(page.locator('#cart-dialog')).toBeVisible();
        expect(await waitForMapSettled(page)).toEqual(atStop);

        // Forward closes Cart and shows the focused shop on Map view
        await page.goForward();
        await expect(page.locator('#cart-dialog')).toBeHidden();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toBeVisible();

        // Opening a bookmark after a shop was selected replaces the selected tooltip cleanly
        await page.click('#open-bookmarks');
        await page.fill('#bookmark-x-input', '450');
        await page.fill('#bookmark-z-input', '-250');
        await page.click('.bookmark-form button[type="submit"]');
        await page.locator('.bookmark-row button[title="Show on map"]').first().click();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText('450, 128, -250');
        // Unlabelled bookmark context menu omits redundant coordinates (already on tooltip)
        await page.locator('#map-container .bookmark-map-marker').first().click({ button: 'right' });
        await expect(page.locator('.context-menu').getByRole('menuitem', { name: 'Edit' })).toBeVisible();
        await expect(page.locator('.context-menu .map-shop-name')).toHaveCount(0);
    });

    test('Only one entity (shop, player, bookmark) can be selected at a time on the map, and clicking empty ground deselects it', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: {
                players: [{
                    uuid: '00000000-0000-0000-0000-000000000001',
                    name: 'Alice',
                    foreign: false,
                    world: 'World',
                    position: { x: 50, y: 64, z: 50 },
                    rotation: { pitch: 0, yaw: 0, roll: 0 },
                }],
            },
        }));
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        // Add two bookmarks near spawn
        await page.click('#open-bookmarks');
        await page.fill('#bookmark-label-input', 'North');
        await page.fill('#bookmark-x-input', '0');
        await page.fill('#bookmark-z-input', '-80');
        await page.click('.bookmark-form button[type="submit"]');
        await page.fill('#bookmark-label-input', 'South');
        await page.fill('#bookmark-x-input', '0');
        await page.fill('#bookmark-z-input', '80');
        await page.click('.bookmark-form button[type="submit"]');
        await page.keyboard.press('Escape');

        // Open Map view
        await page.click('#view-tab-map');
        await expect(page.locator('#map-container')).toBeVisible();
        await expect(page.locator('.bookmark-map-marker')).toHaveCount(2);

        // 1. Select a shop dot: pin and persistent tooltip appear
        await page.locator('#map-container .shop-dot-marker').first().click();
        await expect(page.locator('#map-container .leaflet-pin-marker')).toHaveCSS('opacity', '1');
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(1);
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(0);

        // 2. Select a player marker: replaces shop selection cleanly
        await page.locator('#map-container .leaflet-player-marker').first().click();
        await expect(page.locator('#map-container .leaflet-player-marker[data-player="Alice"].is-selected')).toBeVisible();
        await expect(page.locator('#map-container .leaflet-pin-marker')).toHaveCSS('opacity', '0');
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(0);
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(0);

        // 3. Select first bookmark (newest first: South): replaces player selection cleanly
        await page.locator('#map-container .bookmark-map-marker').first().click();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText('South');
        await expect(page.locator('#map-container .leaflet-player-marker.is-selected')).toHaveCount(0);
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(1);

        // 4. Select second bookmark (North): moves highlight and tooltip so only one bookmark is selected
        await page.locator('#map-container .bookmark-map-marker').nth(1).click();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(1);
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText('North');
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(1);

        // 5. Click empty map ground: deselects the bookmark and hides its persistent tooltip
        const mapBox = await page.locator('#map-container').boundingBox();
        if (!mapBox) { throw new Error('Map container missing'); }
        const emptyX = mapBox.x + 24;
        const emptyY = mapBox.y + mapBox.height - 24;
        await page.mouse.click(emptyX, emptyY);
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(0);
        await expect(page.locator('.bookmark-map-marker--selected')).toHaveCount(0);

        // 6. Select a shop again, then click empty ground: deselects the shop
        await page.locator('#map-container .shop-dot-marker').first().click();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(1);
        await page.mouse.click(emptyX, emptyY);
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(0);
    });

    test('Bookmark context menu Edit/Hide and forgiving touch long-press work cleanly', async ({ page }) => {
        await setupAdminShopDataMock(page);
        await page.goto('./');
        await expect(page.locator('.trade-row')).toHaveCount(5);

        await page.click('#open-bookmarks');
        await page.fill('#bookmark-label-input', 'Home Base');
        await page.fill('#bookmark-x-input', '100');
        await page.fill('#bookmark-z-input', '100');
        await page.click('.bookmark-form button[type="submit"]');
        await page.locator('.bookmark-row', { hasText: 'Home Base' }).locator('button[title="Show on map"]').click();
        await expect(page.locator('#map-container .bookmark-map-marker')).toHaveCount(1);

        // Verify forgiving touch long-press slightly off the selected bookmark opens its menu
        const marker = page.locator('#map-container .bookmark-map-marker').first();
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText('Home Base');
        await waitForMapSettled(page);
        const box = await marker.boundingBox();
        if (!box) { throw new Error('Bookmark marker missing'); }
        const touch = { clientX: box.x + box.width / 2 + 22, clientY: box.y + box.height / 2 + 12, pointerType: 'touch', pointerId: 31, isPrimary: true, bubbles: true };
        await page.locator('#map-container').dispatchEvent('pointerdown', touch);
        await expect(page.locator('.context-menu')).toBeVisible();
        await page.locator('#map-container').dispatchEvent('pointerup', touch);

        // Edit from context menu opens inline edit in Bookmarks dialog; closing returns to Map view
        await page.locator('.context-menu').getByRole('menuitem', { name: 'Edit' }).click();
        await expect(page.locator('#bookmarks-dialog')).toBeVisible();
        await expect(page.locator('.bookmark-inline-edit .bookmark-edit-label')).toHaveValue('Home Base');
        await page.locator('.bookmark-inline-edit .bookmark-edit-cancel').click();
        await page.locator('#close-bookmarks').click();
        await expect(page.locator('#bookmarks-dialog')).toBeHidden();
        await expect(page.locator('#map-dialog')).toBeVisible();

        // Hide from context menu disables the bookmark and removes it from the map
        await marker.click({ button: 'right' });
        await page.locator('.context-menu').getByRole('menuitem', { name: 'Hide' }).click();
        await expect(page.locator('#map-container .bookmark-map-marker')).toHaveCount(0);
        await expect(page.locator('#map-container .map-shop-tooltip--selected')).toHaveCount(0);
    });
});
